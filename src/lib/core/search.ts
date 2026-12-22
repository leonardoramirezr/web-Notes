/** Text without case or diacritics, so "súper" matches "SUPER". */
export function foldText(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/** The folded words of a query; a note matches when it contains every one of them. */
export function searchWords(query: string): string[] {
  return foldText(query)
    .split(/\s+/)
    .filter((word) => word !== '');
}

export function matchesWords(foldedContent: string, words: string[]): boolean {
  return words.every((word) => foldedContent.includes(word));
}
