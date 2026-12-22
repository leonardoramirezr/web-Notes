/** Helpers to derive titles and previews from note content, the way Simplenote presents notes. */

/** The plain text of a note split into lines, remembering its line ending. */
interface NoteLines {
  lines: string[];
  lineEnding: '\n' | '\r\n';
}

/** Maximum number of characters kept in a list preview. */
const PREVIEW_LIMIT = 200;

function splitLines(content: string): NoteLines {
  const lineEnding = content.includes('\r\n') ? '\r\n' : '\n';
  if (content === '') {
    return { lines: [], lineEnding };
  }
  const lines = content.replaceAll('\r\n', '\n').split('\n');
  if (lines.length > 1 && lines.at(-1) === '') {
    lines.pop();
  }
  return { lines, lineEnding };
}

function titleIndex(lines: string[]): number {
  return lines.findIndex((line) => line.trim() !== '');
}

function stripHeading(line: string): string {
  const match = /^#+ (.*)$/.exec(line);
  return match ? match[1]!.trim() : line;
}

/** The first non-blank line, trimmed, without a leading Markdown heading marker. */
export function noteTitle(content: string): string {
  const { lines } = splitLines(content);
  const index = titleIndex(lines);
  return index < 0 ? '' : stripHeading(lines[index]!.trim());
}

/** The text after the title line with line breaks collapsed into spaces. */
export function notePreview(content: string, limit = PREVIEW_LIMIT): string {
  const { lines } = splitLines(content);
  const index = titleIndex(lines);
  if (index < 0) {
    return '';
  }
  let preview = '';
  for (const line of lines.slice(index + 1)) {
    const text = line.trim();
    if (text !== '') {
      preview += (preview === '' ? '' : ' ') + text;
    }
    if (preview.length >= limit) {
      break;
    }
  }
  return preview.slice(0, limit);
}

/** The text after the title line, keeping its line endings. Empty when nothing follows the title. */
export function noteBody(content: string): string {
  const { lines, lineEnding } = splitLines(content);
  const index = titleIndex(lines);
  return index < 0 ? '' : lines.slice(index + 1).join(lineEnding);
}

/** The text to copy from a note: all of it or only its body, without whitespace at either end. */
export function clipboardText(content: string, includingTitle: boolean): string {
  return (includingTitle ? content : noteBody(content)).trim();
}
