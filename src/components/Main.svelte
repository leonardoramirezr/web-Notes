<script lang="ts">
  import { t } from '../lib/i18n/index.ts';
  import { router } from '../lib/state/router.svelte.ts';
  import Icon from './Icon.svelte';
  import NoteEditor from './NoteEditor.svelte';
  import NotesList from './NotesList.svelte';

  let showsEditor = $derived(router.route.name !== 'list');
</script>

<!-- Side by side on wide screens. On narrow ones the editor covers the list, which keeps its scroll position. -->
<main class={{ showsEditor }}>
  <div class="list"><NotesList /></div>
  <div class="editor">
    {#if showsEditor}
      {#key router.editorKey}
        <NoteEditor />
      {/key}
    {:else}
      <div class="placeholder"><Icon name="note" size={44} />{t.editorNothingOpen}</div>
    {/if}
  </div>
</main>

<style>
  main {
    height: 100%;
    position: relative;
  }

  .list,
  .editor {
    inset: 0;
    position: absolute;
  }

  main:not(.showsEditor) .editor,
  .showsEditor .list {
    visibility: hidden;
  }

  .placeholder {
    align-items: center;
    color: var(--secondary);
    display: flex;
    flex-direction: column;
    gap: 12px;
    height: 100%;
    justify-content: center;
  }

  @media (min-width: 800px) {
    main {
      display: grid;
      grid-template-columns: clamp(300px, 32vw, 400px) minmax(0, 1fr);
    }

    .list,
    .editor {
      height: 100%;
      min-height: 0;
      position: relative;
      visibility: visible !important;
    }

    .list {
      border-right: 1px solid var(--separator);
    }
  }
</style>
