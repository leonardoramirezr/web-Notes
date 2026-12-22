import { describe, expect, it } from 'vitest';
import { applyDiff, diffObjects, mapPosition, mergeObjects, mergeText } from '../../src/lib/sync/jsondiff.ts';

function roundTrip(from: Record<string, unknown>, to: Record<string, unknown>) {
  expect(applyDiff(from, JSON.parse(JSON.stringify(diffObjects(from, to))))).toEqual(to);
}

describe('diffs', () => {
  it('rebuilds the new object', () => {
    roundTrip({ content: 'one two', a: 1 }, { content: 'one 2 two', b: true });
    roundTrip({ tags: ['x', 'y'] }, { tags: ['x', 'new', 'y'] });
    roundTrip({ tags: ['a', 'b', 'c', 'd'] }, { tags: ['a', 'd'] });
    roundTrip({ tags: [] }, { tags: Array.from({ length: 12 }, (_, index) => `tag${index}`) });
    roundTrip({ nested: { a: 'x' } }, { nested: { a: 'xy', b: null } });
  });

  it('survives emoji that share half of their code units', () => {
    for (const [from, to] of [['😀', '😁'], ['😀', '🨀'], ['a😀b', 'a🧀b'], ['👩‍👩‍👧', '👩‍👩‍👦'], ['x', '😀x😀']]) {
      roundTrip({ content: from }, { content: to });
    }
  });

  it('writes text deltas and treats 0 and false as equal', () => {
    expect(diffObjects({ content: 'ab' }, { content: 'abc' })).toEqual({ content: { o: 'd', v: '=2\t+c' } });
    expect(diffObjects({ deleted: 0 }, { deleted: false })).toEqual({});
  });

  it('rejects a delta made for another text', () => {
    expect(() => applyDiff({ content: 'longer text' }, { content: { o: 'd', v: '=2\t+c' } })).toThrow();
  });
});

describe('merges', () => {
  const base = { modificationDate: 1, content: 'one two', tags: ['x'], systemTags: [] };

  it('combines edits of the same text whatever the order of the members', () => {
    const merged = mergeObjects(
      base,
      { ...base, content: 'one two LOCAL', modificationDate: 2 },
      { ...base, content: 'REMOTE one two', modificationDate: 3 },
    );
    expect(merged).toEqual({ ...base, content: 'REMOTE one two LOCAL', modificationDate: 3 });
  });

  it('keeps changes to different members', () => {
    const merged = mergeObjects(base, { ...base, content: 'changed' }, { ...base, systemTags: ['pinned'] });
    expect(merged).toEqual({ ...base, content: 'changed', systemTags: ['pinned'] });
  });

  it('combines tags from both sides', () => {
    const merged = mergeObjects(base, { ...base, tags: ['x', 'local'] }, { ...base, tags: ['remote'] });
    expect(merged.tags).toEqual(['remote', 'local']);
  });

  it('keeps unknown members and removals', () => {
    expect(mergeObjects({ a: 1, b: 1 }, { a: 1 }, { a: 1, b: 1, c: 2 })).toEqual({ a: 1, c: 2 });
    expect(mergeObjects({ a: 1, b: 1 }, { a: 1, b: 1 }, { a: 1 })).toEqual({ a: 1 });
  });

  it('does not repeat an edit that both sides have', () => {
    expect(mergeText('a', 'a b', 'a b')).toBe('a b');
  });
});

describe('caret', () => {
  it('stays next to the same text', () => {
    expect(mapPosition('hello world', 'oh, hello world', 5)).toBe(9);
    expect(mapPosition('hello world', 'hello', 11)).toBe(5);
  });
});
