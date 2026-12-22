import DiffMatchPatchModule from 'simperium/lib/simperium/jsondiff/diff_match_patch.js';
import type { DiffOperation, ObjectDiff } from './types.ts';

/*
 * The JSON diff format of Simperium. Text deltas come from the simperium package. The rest is written here
 * because the package's version loses data: it overwrites list items instead of inserting them, and it only
 * rebases the first member that two devices changed.
 */

// The package is CommonJS: depending on the bundler the class is the default export or a member of it.
const DiffMatchPatch =
  (DiffMatchPatchModule as unknown as { default?: typeof DiffMatchPatchModule }).default ?? DiffMatchPatchModule;
const dmp = new DiffMatchPatch();

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Deep equality. Booleans equal 0 and 1, because old clients store `deleted` as a number. */
export function equals(a: unknown, b: unknown): boolean {
  if (a === b) {
    return true;
  }
  if (typeof a === 'boolean' && typeof b === 'number') {
    return Number(a) === b;
  }
  if (typeof a === 'number' && typeof b === 'boolean') {
    return a === Number(b);
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, index) => equals(item, b[index]));
  }
  if (isObject(a) && isObject(b)) {
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((key) => key in b && equals(a[key], b[key]));
  }
  return false;
}

// MARK: Creating diffs

function textDelta(from: string, to: string): DiffOperation {
  const diffs = dmp.diff_main(from, to);
  if (diffs.length > 2) {
    dmp.diff_cleanupEfficiency(diffs);
  }
  try {
    const delta = dmp.diff_toDelta(diffs);
    if (applyDelta(from, delta) === to) {
      return { o: 'd', v: delta };
    }
  } catch {
    // Some emoji cannot be split into a delta: replace the whole text instead.
  }
  return { o: 'r', v: to };
}

function listDiff(from: unknown[], to: unknown[]): Record<string, DiffOperation> {
  let start = 0;
  while (start < Math.min(from.length, to.length) && equals(from[start], to[start])) {
    start += 1;
  }
  let end = 0;
  while (
    end < Math.min(from.length, to.length) - start &&
    equals(from[from.length - 1 - end], to[to.length - 1 - end])
  ) {
    end += 1;
  }
  const removed = from.slice(start, from.length - end);
  const added = to.slice(start, to.length - end);
  const diff: Record<string, DiffOperation> = {};
  for (let index = 0; index < Math.max(removed.length, added.length); index += 1) {
    if (index >= added.length) {
      diff[start + index] = { o: '-' };
    } else if (index >= removed.length) {
      diff[start + index] = { o: '+', v: added[index] };
    } else if (!equals(removed[index], added[index])) {
      diff[start + index] = { o: 'r', v: added[index] };
    }
  }
  return diff;
}

function valueDiff(from: unknown, to: unknown): DiffOperation {
  if (typeof from === 'string' && typeof to === 'string') {
    return textDelta(from, to);
  }
  if (Array.isArray(from) && Array.isArray(to)) {
    return { o: 'L', v: listDiff(from, to) };
  }
  if (isObject(from) && isObject(to)) {
    return { o: 'O', v: diffObjects(from, to) };
  }
  return { o: 'r', v: to };
}

/** The operations that turn `from` into `to`; empty when they are equal. */
export function diffObjects(from: JsonObject, to: JsonObject): ObjectDiff {
  const diff: ObjectDiff = {};
  for (const key of Object.keys(from)) {
    if (!(key in to)) {
      diff[key] = { o: '-' };
    } else if (!equals(from[key], to[key])) {
      diff[key] = valueDiff(from[key], to[key]);
    }
  }
  for (const key of Object.keys(to)) {
    if (!(key in from)) {
      diff[key] = { o: '+', v: to[key] };
    }
  }
  return diff;
}

// MARK: Applying diffs

/** Throws when the delta was made for another text. */
function applyDelta(text: string, delta: string): string {
  return dmp.diff_text2(dmp.diff_fromDelta(text, delta));
}

function applyList(list: unknown[], diff: Record<string, DiffOperation>): unknown[] {
  const result = [...list];
  const indexes = Object.keys(diff)
    .map(Number)
    .sort((a, b) => a - b);
  let removed = 0;
  for (const index of indexes) {
    const operation = diff[index]!;
    const position = index - removed;
    if (operation.o === '+') {
      result.splice(position, 0, operation.v);
    } else if (operation.o === '-') {
      result.splice(position, 1);
      removed += 1;
    } else {
      result[position] = applyOperation(result[position], operation);
    }
  }
  return result;
}

function applyOperation(value: unknown, operation: DiffOperation): unknown {
  switch (operation.o) {
    case 'd':
      if (typeof value !== 'string') {
        throw new Error('A text delta needs a text');
      }
      return applyDelta(value, operation.v as string);
    case 'I':
      return (value as number) + (operation.v as number);
    case 'L':
      return applyList(value as unknown[], operation.v as Record<string, DiffOperation>);
    case 'O':
      return applyDiff(value as JsonObject, operation.v as ObjectDiff);
    default:
      return operation.v;
  }
}

/** Returns a copy of `object` with the operations applied. Throws when they do not fit it. */
export function applyDiff(object: JsonObject, diff: ObjectDiff): JsonObject {
  const result = { ...object };
  for (const [key, operation] of Object.entries(diff)) {
    if (operation.o === '-') {
      delete result[key];
    } else {
      result[key] = applyOperation(result[key], operation);
    }
  }
  return result;
}

// MARK: Merging

/** Applies the edits made between `base` and `local` on top of `remote`. */
export function mergeText(base: string, local: string, remote: string): string {
  if (local === remote || base === local) {
    return remote;
  }
  if (base === remote) {
    return local;
  }
  const diffs = dmp.diff_main(base, local);
  if (diffs.length > 2) {
    dmp.diff_cleanupEfficiency(diffs);
  }
  return dmp.patch_apply(dmp.patch_make(base, diffs), remote)[0];
}

function mergeList(base: unknown[], local: unknown[], remote: unknown[]): unknown[] {
  const has = (list: unknown[], item: unknown) => list.some((other) => equals(other, item));
  const kept = remote.filter((item) => has(local, item) || !has(base, item));
  const added = local.filter((item) => !has(base, item) && !has(kept, item));
  return [...kept, ...added];
}

function mergeValue(key: string, base: unknown, local: unknown, remote: unknown): unknown {
  if (typeof local === 'string' && typeof remote === 'string') {
    // Without a common version there is nothing to compare with: the text on this device wins.
    return typeof base === 'string' ? mergeText(base, local, remote) : local;
  }
  if (Array.isArray(local) && Array.isArray(remote)) {
    return mergeList(Array.isArray(base) ? base : [], local, remote);
  }
  if (key === 'modificationDate' && typeof local === 'number' && typeof remote === 'number') {
    return Math.max(local, remote);
  }
  return local;
}

/** Three-way merge: members changed on one side are kept, and members changed on both sides are combined. */
export function mergeObjects(base: JsonObject, local: JsonObject, remote: JsonObject): JsonObject {
  const merged: JsonObject = {};
  for (const key of new Set([...Object.keys(remote), ...Object.keys(local)])) {
    const unchangedHere = equals(base[key], local[key]) && key in base === key in local;
    const unchangedThere = equals(base[key], remote[key]) && key in base === key in remote;
    if (unchangedHere || equals(local[key], remote[key])) {
      if (key in remote) {
        merged[key] = remote[key];
      }
    } else if (unchangedThere || !(key in remote)) {
      if (key in local) {
        merged[key] = local[key];
      }
    } else if (key in local) {
      merged[key] = mergeValue(key, base[key], local[key], remote[key]);
    } else {
      merged[key] = remote[key];
    }
  }
  return merged;
}

/** Where a caret at `position` of `from` belongs after the text changes to `to`. */
export function mapPosition(from: string, to: string, position: number): number {
  return Math.min(to.length, dmp.diff_xIndex(dmp.diff_main(from, to), position));
}
