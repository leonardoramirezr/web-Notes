<script lang="ts">
  import { onDestroy } from 'svelte';
  import type { Attachment } from 'svelte/attachments';
  import { clipboardText, noteTitle } from '../lib/core/noteText.ts';
  import { PINNED_TAG } from '../lib/core/systemTags.ts';
  import { t } from '../lib/i18n/index.ts';
  import { app } from '../lib/state/app.svelte.ts';
  import { router } from '../lib/state/router.svelte.ts';
  import { mapPosition, mergeText } from '../lib/sync/jsondiff.ts';
  import ConfirmDialog from './ConfirmDialog.svelte';
  import Icon from './Icon.svelte';
  import Spinner from './Spinner.svelte';

  const initialId = router.route.name === 'note' ? router.route.id : null;
  const initialNote = initialId === null ? undefined : app.note(initialId);

  /** Null until a new note has text. */
  let id = $state(initialId);
  let note = $state.raw(initialNote);
  let confirmsTrash = $state(false);
  let deletedElsewhere = $state(false);
  let menu = $state<HTMLElement>();

  /** What the text area shows, with the line endings of the note. */
  let text = $state(initialNote?.content ?? '');
  /** The saved content that `text` stands for, or null when it has remote changes that are not on screen yet. */
  let savedContent: string | null = initialNote?.content ?? '';
  let area: HTMLTextAreaElement | undefined;
  let isComposing = false;

  let isPinned = $derived(note?.systemTags?.includes(PINNED_TAG) ?? false);
  let isMissing = $derived(id !== null && !note && !deletedElsewhere);

  const setUpArea: Attachment<HTMLTextAreaElement> = (element) => {
    area = element;
    element.value = text;
    if (id === null) {
      element.focus();
    }
    return () => (area = undefined);
  };

  /** Saves what was typed, combined with remote changes that could not be shown yet. */
  function save() {
    if (!area) {
      return;
    }
    // Text areas turn every line ending into "\n".
    const current = savedContent?.includes('\r\n') ? area.value.replaceAll('\n', '\r\n') : area.value;
    if (current === text) {
      return;
    }
    if (id === null) {
      if (current.trim() !== '') {
        id = app.createNote(current);
        router.noteCreated(id);
        savedContent = current;
      }
    } else {
      const content = app.note(id)?.content ?? text;
      if (content === savedContent) {
        app.updateContent(id, current);
        savedContent = current;
      } else {
        app.updateContent(id, mergeText(text, current, content));
        savedContent = null;
      }
    }
    text = current;
    readNote();
  }

  function readNote() {
    note = id === null ? undefined : app.note(id);
  }

  /** Shows the saved text without moving the caret away from the words next to it. */
  function show(content: string) {
    if (area && content !== text) {
      const { selectionStart, selectionEnd, scrollTop } = area;
      const before = area.value;
      area.value = content;
      if (document.activeElement === area) {
        const after = area.value;
        area.setSelectionRange(mapPosition(before, after, selectionStart), mapPosition(before, after, selectionEnd));
        area.scrollTop = scrollTop;
      }
    }
    text = content;
    savedContent = content;
  }

  const stopListening = app.onRemoteChange((ids) => {
    if (id === null || !ids.includes(id)) {
      return;
    }
    const existed = note !== undefined;
    readNote();
    if (!note) {
      deletedElsewhere = existed;
    } else if (!isComposing) {
      show(note.content ?? '');
    }
  });

  function finishComposing() {
    isComposing = false;
    save();
    if (note) {
      show(note.content ?? '');
    }
  }

  onDestroy(() => {
    stopListening();
    app.sendPendingEdits();
  });

  function togglePinned() {
    menu?.hidePopover();
    if (id !== null) {
      app.setPinned(id, !isPinned);
      readNote();
    }
  }

  function trash() {
    if (id !== null) {
      app.moveToTrash(id);
      router.close();
    }
  }

  async function copy(includingTitle: boolean) {
    menu?.hidePopover();
    try {
      await navigator.clipboard.writeText(clipboardText(text, includingTitle));
      app.showNotice(t.copied);
    } catch {
      app.showNotice(t.copyFailed);
    }
  }
</script>

<section>
  <header>
    <button class="icon-button back" aria-label={t.back} onclick={() => router.close()}><Icon name="back" /></button>
    <h1>{noteTitle(text) || (id === null ? t.editorNewNote : t.notesUntitled)}</h1>
    <button class="icon-button" aria-label={t.editorMenu} title={t.editorMenu} popovertarget="note-menu" disabled={isMissing}>
      <Icon name="menu" />
    </button>
  </header>

  <div class="menu" id="note-menu" popover="auto" bind:this={menu}>
    {#if note}
      <button onclick={togglePinned}>
        <Icon name={isPinned ? 'unpin' : 'pin'} size={20} />{isPinned ? t.notesUnpin : t.notesPin}
      </button>
      <button
        class="danger"
        onclick={() => {
          menu?.hidePopover();
          confirmsTrash = true;
        }}
      >
        <Icon name="trash" size={20} />{t.notesTrash}
      </button>
      <hr />
    {/if}
    <button disabled={!clipboardText(text, true)} onclick={() => copy(true)}>
      <Icon name="copy" size={20} />{t.editorCopyWithTitle}
    </button>
    <button disabled={!clipboardText(text, false)} onclick={() => copy(false)}>
      <Icon name="text" size={20} />{t.editorCopyBody}
    </button>
  </div>

  {#if isMissing}
    <div class="missing" role="status">
      {#if app.isIndexing}<Spinner />{t.notesSyncing}{:else}{t.editorNothingOpen}{/if}
    </div>
  {:else}
    <textarea
      placeholder={t.editorPlaceholder}
      aria-label={t.editorPlaceholder}
      oninput={save}
      oncompositionstart={() => (isComposing = true)}
      oncompositionend={finishComposing}
      {@attach setUpArea}
    ></textarea>
  {/if}
</section>

{#if confirmsTrash}
  <ConfirmDialog
    title={t.editorTrashConfirm}
    action={t.editorMoveToTrash}
    onconfirm={trash}
    onclose={() => (confirmsTrash = false)}
  />
{/if}
{#if deletedElsewhere}
  <ConfirmDialog
    title={t.editorDeletedElsewhere}
    onclose={() => {
      deletedElsewhere = false;
      router.close();
    }}
  />
{/if}

<style>
  section {
    background: var(--background);
    display: flex;
    flex-direction: column;
    height: 100%;
  }

  header {
    align-items: center;
    display: flex;
    gap: 6px;
    padding: calc(6px + env(safe-area-inset-top)) 8px 6px;
  }

  h1 {
    flex: 1;
    font-size: 1.0625rem;
    overflow: hidden;
    text-align: center;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  textarea {
    background: none;
    border: 0;
    display: block;
    flex: 1;
    font-size: 1.0625rem;
    line-height: 1.5;
    min-height: 0;
    outline: 0;
    padding: 8px max(20px, calc((100% - 720px) / 2)) calc(24px + env(safe-area-inset-bottom));
    resize: none;
    width: 100%;
  }

  textarea::placeholder {
    color: var(--secondary);
  }

  .missing {
    align-items: center;
    color: var(--secondary);
    display: flex;
    flex: 1;
    gap: 10px;
    justify-content: center;
  }

  .menu {
    background: var(--elevated);
    border: 1px solid var(--separator);
    border-radius: 16px;
    box-shadow: var(--shadow);
    color: inherit;
    inset: calc(52px + env(safe-area-inset-top)) 12px auto auto;
    margin: 0;
    padding: 6px;
  }

  .menu button {
    align-items: center;
    border-radius: 10px;
    display: flex;
    gap: 12px;
    min-height: 44px;
    padding: 0 16px 0 12px;
    text-align: start;
    width: 100%;
  }

  .menu button:hover:not(:disabled) {
    background: var(--hover);
  }

  hr {
    border: 0;
    border-top: 1px solid var(--separator);
    margin: 6px;
  }

  @media (min-width: 800px) {
    .back {
      visibility: hidden;
    }
  }
</style>
