<script lang="ts">
  import { formatRelative, t } from '../lib/i18n/index.ts';
  import { app, type NoteItem } from '../lib/state/app.svelte.ts';
  import { router } from '../lib/state/router.svelte.ts';
  import Icon from './Icon.svelte';

  interface Props {
    note: NoteItem;
    /** Seconds since 1970. */
    now: number;
    ontrash: (note: NoteItem) => void;
  }

  let { note, now, ontrash }: Props = $props();

  let isOpen = $derived(router.route.name === 'note' && router.route.id === note.id);
  let row: HTMLLIElement;

  function open(event: MouseEvent) {
    if (!event.metaKey && !event.ctrlKey && !event.shiftKey) {
      event.preventDefault();
      router.open({ name: 'note', id: note.id });
    }
  }

  function togglePinned() {
    row.scrollTo({ left: 0 });
    app.setPinned(note.id, !note.isPinned);
  }

  function trash() {
    row.scrollTo({ left: 0 });
    ontrash(note);
  }
</script>

<!-- On touch screens the row scrolls sideways to show its actions; with a mouse they appear on hover. -->
<li bind:this={row}>
  <a href={`#/note/${encodeURIComponent(note.id)}`} aria-current={isOpen ? 'page' : undefined} onclick={open}>
    <span class="heading">
      <span class="title">{note.title || t.notesUntitled}</span>
      {#if note.isPinned}
        <span class="pinned" role="img" aria-label={t.notesPinned}><Icon name="pin" size={15} /></span>
      {/if}
      <time datetime={new Date(note.modificationDate * 1000).toISOString()}>
        {formatRelative(note.modificationDate, now)}
      </time>
    </span>
    {#if note.preview}
      <span class="preview">{note.preview}</span>
    {/if}
  </a>
  <div class="actions">
    <button
      class="pin"
      title={note.isPinned ? t.notesUnpin : t.notesPin}
      aria-label={note.isPinned ? t.notesUnpin : t.notesPin}
      onclick={togglePinned}
    >
      <Icon name={note.isPinned ? 'unpin' : 'pin'} size={20} />
    </button>
    <button class="trash" title={t.notesTrash} aria-label={t.notesTrash} onclick={trash}>
      <Icon name="trash" size={20} />
    </button>
  </div>
</li>

<style>
  li {
    border-radius: 12px;
    contain-intrinsic-size: auto 84px;
    content-visibility: auto;
    display: flex;
    overflow-x: auto;
    overscroll-behavior-x: contain;
    position: relative;
    scroll-snap-type: x mandatory;
    scrollbar-width: none;
  }

  li::-webkit-scrollbar {
    display: none;
  }

  a {
    border-radius: 12px;
    color: inherit;
    display: grid;
    flex: 0 0 100%;
    gap: 3px;
    min-height: 56px;
    align-content: center;
    padding: 11px 14px;
    scroll-snap-align: start;
    text-decoration: none;
    -webkit-tap-highlight-color: transparent;
  }

  a:active {
    background: var(--hover);
  }

  a[aria-current] {
    background: var(--selected);
  }

  a:focus-visible {
    outline-offset: -2px;
  }

  .heading {
    align-items: baseline;
    display: flex;
    gap: 8px;
    min-width: 0;
  }

  .title {
    flex: 1;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .pinned {
    align-self: center;
    color: var(--accent);
  }

  time {
    color: var(--secondary);
    font-size: 0.8125rem;
    white-space: nowrap;
  }

  .preview {
    -webkit-box-orient: vertical;
    color: var(--secondary);
    display: -webkit-box;
    font-size: 0.9375rem;
    line-clamp: 2;
    -webkit-line-clamp: 2;
    overflow: hidden;
    overflow-wrap: anywhere;
  }

  .actions {
    display: flex;
    flex: none;
    scroll-snap-align: end;
  }

  .actions button {
    align-items: center;
    color: #ffffff;
    display: flex;
    justify-content: center;
    width: 72px;
  }

  .pin {
    background: #b45a00;
  }

  .trash {
    background: #c62828;
    border-radius: 0 12px 12px 0;
  }

  @media (hover: hover) {
    li {
      overflow: hidden;
    }

    li:hover a:not([aria-current]) {
      background: var(--hover);
    }

    .actions {
      align-items: center;
      background: var(--elevated);
      border: 1px solid var(--separator);
      border-radius: 10px;
      bottom: 7px;
      box-shadow: 0 1px 6px rgb(0 0 0 / 18%);
      opacity: 0;
      position: absolute;
      right: 8px;
    }

    li:hover .actions,
    .actions:focus-within {
      opacity: 1;
    }

    .actions button {
      background: none;
      border-radius: 10px;
      color: var(--text);
      height: 34px;
      width: 38px;
    }

    .actions button:hover {
      background: var(--hover);
    }

    .actions .trash {
      color: var(--danger);
    }
  }
</style>
