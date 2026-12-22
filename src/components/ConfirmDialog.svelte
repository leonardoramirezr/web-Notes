<script lang="ts">
  import type { Attachment } from 'svelte/attachments';
  import { t } from '../lib/i18n/index.ts';

  interface Props {
    title: string;
    message?: string;
    /** The label of the destructive button. Without it the dialog only informs. */
    action?: string;
    onconfirm?: () => void;
    onclose: () => void;
  }

  let { title, message = '', action, onconfirm, onclose }: Props = $props();

  const showModal: Attachment<HTMLDialogElement> = (dialog) => dialog.showModal();

  function confirm() {
    onconfirm?.();
    onclose();
  }
</script>

<dialog {@attach showModal} {onclose} aria-labelledby="dialog-title">
  <h2 id="dialog-title">{title}</h2>
  {#if message}
    <p>{message}</p>
  {/if}
  <form method="dialog">
    <button class="text-button">{action ? t.cancel : t.ok}</button>
    {#if action}
      <button type="button" class="text-button danger" onclick={confirm}>{action}</button>
    {/if}
  </form>
</dialog>

<style>
  dialog {
    background: var(--elevated);
    border: 0;
    border-radius: 20px;
    box-shadow: var(--shadow);
    color: inherit;
    max-width: min(360px, calc(100vw - 40px));
    padding: 22px 22px 12px;
  }

  dialog::backdrop {
    background: rgb(0 0 0 / 40%);
  }

  h2 {
    font-size: 1.0625rem;
  }

  p {
    color: var(--secondary);
    margin-top: 8px;
  }

  form {
    display: flex;
    gap: 24px;
    justify-content: flex-end;
    margin-top: 14px;
  }

  button {
    font-weight: 600;
  }
</style>
