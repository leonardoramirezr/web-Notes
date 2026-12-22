<script lang="ts">
  import Login from './components/Login.svelte';
  import Main from './components/Main.svelte';
  import Spinner from './components/Spinner.svelte';
  import { t } from './lib/i18n/index.ts';
  import { app } from './lib/state/app.svelte.ts';

  // iOS covers the page with the keyboard instead of resizing it.
  $effect(() => {
    const viewport = window.visualViewport;
    if (!viewport) {
      return;
    }
    const fit = () => {
      if (viewport.scale === 1) {
        document.documentElement.style.setProperty('--app-height', `${viewport.height}px`);
        window.scrollTo(0, 0);
      }
    };
    fit();
    viewport.addEventListener('resize', fit);
    return () => viewport.removeEventListener('resize', fit);
  });

  function warnBeforeLosingNotes(event: BeforeUnloadEvent) {
    if (app.storageFailed && app.pendingCount > 0) {
      event.preventDefault();
    }
  }
</script>

<svelte:window onpagehide={() => app.saveAll()} onbeforeunload={warnBeforeLosingNotes} />
<svelte:document onvisibilitychange={() => document.hidden && app.saveAll()} />

{#if app.screen === 'ready'}
  <Main />
{:else if app.screen === 'loggedOut' || app.screen === 'sessionExpired'}
  <Login />
{:else}
  <main>
    {#if app.screen === 'otherTab'}
      <h1>{t.otherTabTitle}</h1>
      <p>{t.otherTabMessage}</p>
      <button class="primary-button" onclick={() => app.useThisTab()}>{t.otherTabUseHere}</button>
    {:else if app.screen === 'failed'}
      <h1>{t.startupFailed}</h1>
      <p>{t.startupFailedHint}</p>
      <code>{app.failure}</code>
    {:else}
      <Spinner />
      {#if app.screen === 'signingOut'}
        <p role="status">{t.signingOut}</p>
      {/if}
    {/if}
  </main>
{/if}

<div class="notice" role="status">
  {#if app.notice}<span>{app.notice}</span>{/if}
</div>

<style>
  main {
    align-items: center;
    display: flex;
    flex-direction: column;
    gap: 14px;
    height: 100%;
    justify-content: center;
    margin: 0 auto;
    max-width: 420px;
    padding: 24px;
    text-align: center;
  }

  h1 {
    font-size: 1.375rem;
  }

  p {
    color: var(--secondary);
  }

  .primary-button {
    margin-top: 8px;
    max-width: 240px;
  }

  .notice {
    bottom: calc(90px + env(safe-area-inset-bottom));
    display: flex;
    justify-content: center;
    left: 0;
    pointer-events: none;
    position: fixed;
    right: 0;
  }

  .notice span {
    background: var(--text);
    border-radius: 20px;
    color: var(--background);
    font-size: 0.9375rem;
    padding: 9px 18px;
  }
</style>
