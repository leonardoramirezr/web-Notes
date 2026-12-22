<script lang="ts">
  import { t } from '../lib/i18n/index.ts';
  import { app } from '../lib/state/app.svelte.ts';
  import { router } from '../lib/state/router.svelte.ts';
  import Icon from './Icon.svelte';

  let isSearching = $state(false);
  let field = $state<HTMLInputElement>();

  function clear() {
    app.setSearch('');
    field?.focus();
  }

  function close() {
    app.setSearch('');
    isSearching = false;
  }

  function handleKey(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      close();
    } else if (event.key === 'Enter') {
      // The results are already there: hide the keyboard to show them.
      field?.blur();
    }
  }

  const focus = (input: HTMLInputElement) => input.focus();
</script>

<div class="bar">
  {#if isSearching}
    <div class="glass field" role="search">
      <Icon name="search" size={20} />
      <input
        bind:this={field}
        type="text"
        inputmode="search"
        enterkeyhint="search"
        autocomplete="off"
        spellcheck="false"
        placeholder={t.menuSearchPlaceholder}
        aria-label={t.menuSearchPlaceholder}
        value={app.search}
        oninput={(event) => app.setSearch(event.currentTarget.value)}
        onkeydown={handleKey}
        {@attach focus}
      />
      {#if app.search}
        <button class="clear" aria-label={t.menuClearSearch} onclick={clear}><Icon name="clear" size={22} /></button>
      {/if}
    </div>
    <button class="glass round" aria-label={t.menuCloseSearch} onclick={close}><Icon name="close" size={22} /></button>
  {:else}
    <div class="glass menu">
      <button aria-label={t.menuSearch} title={t.menuSearch} onclick={() => (isSearching = true)}>
        <Icon name="search" />
      </button>
      <button class="new" aria-label={t.menuNewNote} title={t.menuNewNote} onclick={() => router.open({ name: 'new' })}>
        <Icon name="compose" />
      </button>
    </div>
  {/if}
</div>

<style>
  .bar {
    bottom: calc(14px + env(safe-area-inset-bottom));
    display: flex;
    gap: 12px;
    justify-content: center;
    left: 20px;
    pointer-events: none;
    position: absolute;
    right: 20px;
  }

  .glass {
    -webkit-backdrop-filter: blur(20px) saturate(1.6);
    backdrop-filter: blur(20px) saturate(1.6);
    background: var(--glass);
    border: 1px solid var(--separator);
    border-radius: 27px;
    box-shadow: var(--shadow);
    height: 54px;
    pointer-events: auto;
  }

  .menu {
    display: flex;
    padding: 0 8px;
  }

  .menu button {
    align-items: center;
    border-radius: 22px;
    display: flex;
    justify-content: center;
    margin: 4px 0;
    width: 72px;
  }

  .new {
    color: var(--accent-strong);
  }

  .field {
    align-items: center;
    color: var(--secondary);
    display: flex;
    flex: 1;
    gap: 8px;
    max-width: 460px;
    min-width: 0;
    padding: 0 6px 0 18px;
  }

  .field:focus-within {
    border-color: var(--accent);
  }

  input {
    background: none;
    border: 0;
    color: var(--text);
    flex: 1;
    height: 100%;
    min-width: 0;
    outline: 0;
  }

  .clear,
  .round {
    align-items: center;
    display: flex;
    justify-content: center;
  }

  .clear {
    height: 44px;
    width: 40px;
  }

  .round {
    flex: none;
    width: 54px;
  }

  @media (hover: hover) {
    .menu button:hover {
      background: var(--hover);
    }
  }
</style>
