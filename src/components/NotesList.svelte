<script lang="ts">
  import { t } from '../lib/i18n/index.ts';
  import { app, type NoteItem } from '../lib/state/app.svelte.ts';
  import { router } from '../lib/state/router.svelte.ts';
  import ConfirmDialog from './ConfirmDialog.svelte';
  import FloatingMenu from './FloatingMenu.svelte';
  import Icon from './Icon.svelte';
  import NoteRow from './NoteRow.svelte';
  import Settings from './Settings.svelte';
  import Spinner from './Spinner.svelte';

  let now = $state(Date.now() / 1000);
  let showsSettings = $state(false);
  let noteToTrash = $state.raw<NoteItem | null>(null);

  let pinned = $derived(app.items.filter((note) => note.isPinned));
  let others = $derived(app.items.filter((note) => !note.isPinned));
  let query = $derived(app.search.trim());

  $effect(() => {
    const timer = setInterval(() => (now = Date.now() / 1000), 30_000);
    return () => clearInterval(timer);
  });

  function trash() {
    const id = noteToTrash!.id;
    if (router.route.name === 'note' && router.route.id === id) {
      router.close();
    }
    app.moveToTrash(id);
  }
</script>

{#snippet rows(notes: NoteItem[], label: string)}
  <ul aria-label={label}>
    {#each notes as note (note.id)}
      <NoteRow {note} now={Math.max(now, note.modificationDate)} ontrash={(item) => (noteToTrash = item)} />
    {/each}
  </ul>
{/snippet}

<section>
  <header>
    <h1>{t.notesTitle}</h1>
    {#if app.isIndexing && app.items.length > 0}
      <span class="status" role="status"><Spinner />{t.notesSyncing}</span>
    {:else if app.showsOffline}
      <span class="status" role="status">{t.notesOffline}</span>
    {/if}
    <button class="icon-button" aria-label={t.settingsTitle} title={t.settingsTitle} onclick={() => (showsSettings = true)}>
      <Icon name="settings" />
    </button>
  </header>

  <div class="scroll">
    {#if app.storageFailed}
      <p class="banner" role="alert">{t.storageFailed}</p>
    {/if}
    {#if app.hasRefusedChanges}
      <p class="banner" role="alert">{t.settingsRefused}</p>
    {/if}
    {#if pinned.length > 0}
      <h2>{t.notesPinned}</h2>
      {@render rows(pinned, t.notesPinned)}
    {/if}
    {#if others.length > 0}
      {#if pinned.length > 0}
        <h2>{t.notesOthers}</h2>
      {/if}
      {@render rows(others, t.notesOthers)}
    {/if}
    {#if app.items.length === 0}
      <div class="empty" role="status">
        {#if query}
          <Icon name="search" size={44} />
          <strong>{t.notesNoResults(query)}</strong>
          <span>{t.notesNoResultsHint}</span>
        {:else if app.isIndexing}
          <Spinner />
          <span>{t.notesSyncing}</span>
        {:else}
          <Icon name="note" size={44} />
          <strong>{t.notesEmptyTitle}</strong>
          <span>{t.notesEmptyMessage}</span>
        {/if}
      </div>
    {/if}
  </div>

  <FloatingMenu />
</section>

{#if showsSettings}
  <Settings onclose={() => (showsSettings = false)} />
{/if}
{#if noteToTrash}
  <ConfirmDialog
    title={t.editorTrashConfirm}
    message={noteToTrash.title}
    action={t.editorMoveToTrash}
    onconfirm={trash}
    onclose={() => (noteToTrash = null)}
  />
{/if}

<style>
  section {
    background: var(--pane);
    display: flex;
    flex-direction: column;
    height: 100%;
    position: relative;
  }

  header {
    align-items: center;
    display: flex;
    gap: 10px;
    padding: calc(10px + env(safe-area-inset-top)) 10px 6px 22px;
  }

  h1 {
    flex: 1;
    font-size: 1.75rem;
    line-height: 1.2;
  }

  .status {
    align-items: center;
    color: var(--secondary);
    display: flex;
    font-size: 0.8125rem;
    gap: 8px;
  }

  .scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 0 8px calc(90px + env(safe-area-inset-bottom));
  }

  h2 {
    color: var(--secondary);
    font-size: 0.8125rem;
    font-weight: 600;
    padding: 14px 14px 6px;
  }

  ul {
    display: grid;
    gap: 2px;
    grid-template-columns: minmax(0, 1fr);
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .banner {
    background: var(--field);
    border-radius: 12px;
    color: var(--warning);
    font-size: 0.875rem;
    margin: 6px;
    padding: 12px 14px;
  }

  .empty {
    align-items: center;
    color: var(--secondary);
    display: flex;
    flex-direction: column;
    gap: 8px;
    justify-content: center;
    min-height: 60%;
    overflow-wrap: anywhere;
    padding: 24px;
    text-align: center;
  }

  .empty strong {
    color: var(--text);
    font-size: 1.125rem;
  }
</style>
