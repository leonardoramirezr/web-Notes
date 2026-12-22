import { describe, expect, it } from 'vitest';
import { clipboardText, noteBody, notePreview, noteTitle } from '../../src/lib/core/noteText.ts';
import { foldText, matchesWords, searchWords } from '../../src/lib/core/search.ts';
import { withTag } from '../../src/lib/core/systemTags.ts';

// Ported from NoteDocumentTests.swift of the iOS app.
describe('note text', () => {
  it('skips blank lines and heading markers in titles', () => {
    expect(noteTitle('\n\n  # Muebles  \n- item')).toBe('Muebles');
    expect(noteTitle('#hashtag')).toBe('#hashtag');
    expect(noteTitle('')).toBe('');
  });

  it('joins body lines in previews', () => {
    expect(notePreview('Súper\n- Leche\n\n- Pan  \n')).toBe('- Leche - Pan');
    expect(notePreview('Only title')).toBe('');
    expect(notePreview(`Title\n${'a'.repeat(500)}`)).toHaveLength(200);
  });

  it('trims copied text at both ends', () => {
    const note = '  \n# Muebles  \n\n- Leche\n- Pan \n\n  ';
    expect(clipboardText(note, true)).toBe('# Muebles  \n\n- Leche\n- Pan');
    expect(clipboardText(note, false)).toBe('- Leche\n- Pan');
  });

  it('copies no body from notes that only have a title', () => {
    expect(clipboardText('  Súper \n\n', false)).toBe('');
    expect(clipboardText('  Súper \n\n', true)).toBe('Súper');
    expect(clipboardText(' \n ', true)).toBe('');
    expect(clipboardText(' \n ', false)).toBe('');
  });

  it('keeps line endings in the body', () => {
    expect(noteBody('Title\r\n- one\r\n- two\r\n')).toBe('- one\r\n- two');
  });
});

describe('search', () => {
  it('ignores case and diacritics and needs every word', () => {
    const content = foldText('Súper Mercado\nLeche');
    expect(matchesWords(content, searchWords('SUPER leche'))).toBe(true);
    expect(matchesWords(content, searchWords('súper pan'))).toBe(false);
    expect(searchWords('   ')).toEqual([]);
  });
});

describe('system tags', () => {
  it('keeps the other tags', () => {
    expect(withTag(['markdown'], 'pinned', true)).toEqual(['markdown', 'pinned']);
    expect(withTag(['pinned', 'markdown'], 'pinned', false)).toEqual(['markdown']);
    expect(withTag(['pinned'], 'pinned', true)).toEqual(['pinned']);
  });
});
