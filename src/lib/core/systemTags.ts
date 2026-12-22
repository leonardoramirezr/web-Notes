export const PINNED_TAG = 'pinned';

/** Returns the list with `tag` added or removed, keeping every other value and its order. */
export function withTag(tags: string[], tag: string, enabled: boolean): string[] {
  const others = tags.filter((value) => value !== tag);
  return enabled ? [...others, tag] : others;
}
