<script lang="ts">
  import type { Attachment } from 'svelte/attachments';
  import { t } from '../lib/i18n/index.ts';
  import { app } from '../lib/state/app.svelte.ts';
  import ConfirmDialog from './ConfirmDialog.svelte';

  let { onclose }: { onclose: () => void } = $props();

  let confirmsSignOut = $state(false);

  const showModal: Attachment<HTMLDialogElement> = (dialog) => dialog.showModal();
</script>

<dialog {@attach showModal} {onclose} aria-labelledby="settings-title">
  <header>
    <h2 id="settings-title">{t.settingsTitle}</h2>
    <form method="dialog"><button class="text-button">{t.done}</button></form>
  </header>

  <h3>{t.settingsAccount}</h3>
  <div class="group">
    <p class="account">{app.account}</p>
    <p class="secondary">
      {#if app.hasRefusedChanges}
        {t.settingsRefused}
      {:else if app.pendingCount > 0}
        {t.settingsPending(app.pendingCount)}
      {:else if app.showsOffline}
        {t.notesOffline}
      {:else}
        {t.settingsSynced}
      {/if}
    </p>
    <button class="danger" onclick={() => (confirmsSignOut = true)}>{t.settingsSignOut}</button>
  </div>

  <h3>{t.settingsAbout}</h3>
  <dl class="group">
    <div><dt>{t.settingsVersion}</dt><dd>{__APP_VERSION__}</dd></div>
    <div><dt>{t.settingsBuildName}</dt><dd>{__BUILD_NAME__}</dd></div>
  </dl>
</dialog>

{#if confirmsSignOut}
  <ConfirmDialog
    title={t.settingsSignOutConfirm}
    message={app.pendingCount > 0 ? t.settingsSignOutPending(app.pendingCount) : ''}
    action={t.settingsSignOut}
    onconfirm={() => {
      onclose();
      void app.signOut();
    }}
    onclose={() => (confirmsSignOut = false)}
  />
{/if}

<style>
  dialog {
    background: var(--pane);
    border: 0;
    border-radius: 24px;
    box-shadow: var(--shadow);
    color: inherit;
    padding: 12px 20px 28px;
    width: min(460px, calc(100vw - 24px));
  }

  dialog::backdrop {
    background: rgb(0 0 0 / 40%);
  }

  header {
    align-items: center;
    display: flex;
    justify-content: space-between;
  }

  header button {
    font-weight: 600;
  }

  h2 {
    font-size: 1.25rem;
  }

  h3 {
    color: var(--secondary);
    font-size: 0.8125rem;
    font-weight: 600;
    margin: 18px 14px 6px;
  }

  .group {
    background: var(--elevated);
    border-radius: 14px;
    margin: 0;
    padding: 0 14px;
  }

  .group > * + * {
    border-top: 1px solid var(--separator);
  }

  .group p {
    padding: 12px 0;
  }

  .account {
    overflow-wrap: anywhere;
  }

  .secondary {
    color: var(--secondary);
    font-size: 0.9375rem;
  }

  .group button {
    min-height: 46px;
    text-align: start;
    width: 100%;
  }

  dl div {
    display: flex;
    gap: 16px;
    justify-content: space-between;
    padding: 12px 0;
  }

  dd {
    color: var(--secondary);
    margin: 0;
    overflow-wrap: anywhere;
  }
</style>
