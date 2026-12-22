declare module 'simperium/lib/simperium/jsondiff/diff_match_patch.js' {
  type Diff = [operation: -1 | 0 | 1, text: string];

  /** Simperium's build of diff-match-patch, whose deltas never split a surrogate pair. */
  export default class DiffMatchPatch {
    diff_main(text1: string, text2: string): Diff[];
    diff_cleanupEfficiency(diffs: Diff[]): void;
    diff_toDelta(diffs: Diff[]): string;
    diff_fromDelta(text1: string, delta: string): Diff[];
    diff_text2(diffs: Diff[]): string;
    diff_xIndex(diffs: Diff[], location: number): number;
    patch_make(text1: string, diffs: Diff[]): unknown[];
    patch_apply(patches: unknown[], text: string): [text: string, applied: boolean[]];
  }
}
