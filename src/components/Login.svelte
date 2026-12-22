<script lang="ts">
  import {
    CODE_LENGTH,
    completeLogin,
    isLoginConfigured,
    isValidEmail,
    LoginClientError,
    normalizeCode,
    requestLoginCode,
  } from '../lib/auth/loginClient.ts';
  import { t } from '../lib/i18n/index.ts';
  import { app } from '../lib/state/app.svelte.ts';
  import Spinner from './Spinner.svelte';

  const isExpired = app.screen === 'sessionExpired';

  let step = $state<'email' | 'code'>('email');
  let email = $state(isExpired ? app.account : '');
  let code = $state('');
  let isWorking = $state(false);
  let error = $state(isLoginConfigured ? '' : t.loginNotConfigured);

  let canSendCode = $derived(isLoginConfigured && !isWorking && isValidEmail(email));
  let canLogIn = $derived(!isWorking && normalizeCode(code).length === CODE_LENGTH);

  async function run(action: () => Promise<void>) {
    isWorking = true;
    error = '';
    try {
      await action();
    } catch (failure) {
      error = describe(failure);
    } finally {
      isWorking = false;
    }
  }

  function sendCode(event?: Event) {
    event?.preventDefault();
    if (canSendCode) {
      void run(async () => {
        await requestLoginCode(email);
        code = '';
        step = 'code';
      });
    }
  }

  function logIn(event: Event) {
    event.preventDefault();
    if (canLogIn) {
      void run(async () => app.didLogIn(await completeLogin(email, code)));
    }
  }

  function useDifferentEmail() {
    step = 'email';
    code = '';
    error = '';
  }

  function describe(failure: unknown): string {
    if (!(failure instanceof LoginClientError)) {
      return t.loginFailed;
    }
    switch (failure.code) {
      case 'not-configured':
        return t.loginNotConfigured;
      case 'email-not-allowed':
        return t.loginEmailNotAllowed;
      case 'invalid-email':
        return t.loginInvalidEmail;
      case 'invalid-code':
        return t.loginInvalidCode;
      case 'code-expired':
        return t.loginCodeExpired;
      case 'too-many-attempts':
        return t.loginTooManyAttempts;
      case 'network':
        return t.networkError;
      case 'invalid-response':
        return t.loginUnexpectedResponse;
      case 'rejected':
        return failure.status ? t.loginServerError(failure.status) : t.loginFailed;
      default:
        return t.loginFailed;
    }
  }

  const focus = (field: HTMLInputElement) => field.focus();
</script>

<main>
  <div class="content">
    <header>
      <img src="./icon.svg" alt="" width="96" height="96" />
      <h1>{t.appName}</h1>
      <p>{t.loginSubtitle}</p>
    </header>

    {#if isExpired}
      <p class="warning">{t.loginSessionExpired}</p>
    {/if}

    {#if step === 'email'}
      <form onsubmit={sendCode}>
        <input
          type="email"
          name="email"
          autocomplete="username"
          autocapitalize="none"
          spellcheck="false"
          enterkeyhint="send"
          placeholder={t.loginEmail}
          aria-label={t.loginEmail}
          bind:value={email}
          {@attach focus}
        />
        <button class="primary-button" disabled={!canSendCode}>
          {#if isWorking}<Spinner />{/if}
          {t.loginSendCode}
        </button>
      </form>
    {:else}
      <form onsubmit={logIn}>
        <p>{t.loginCodeSent(email.trim())}</p>
        <input
          class="code"
          type="text"
          name="code"
          autocomplete="one-time-code"
          autocapitalize="characters"
          spellcheck="false"
          enterkeyhint="go"
          placeholder={t.loginCode}
          aria-label={t.loginCode}
          bind:value={code}
          {@attach focus}
        />
        <button class="primary-button" disabled={!canLogIn}>
          {#if isWorking}<Spinner />{/if}
          {t.loginLogIn}
        </button>
        <div class="alternatives">
          <button type="button" class="text-button" disabled={isWorking} onclick={sendCode}>{t.loginResendCode}</button>
          <button type="button" class="text-button" disabled={isWorking} onclick={useDifferentEmail}>
            {t.loginDifferentEmail}
          </button>
        </div>
      </form>
    {/if}

    <p class="danger" role="alert">{error}</p>
    <a href="https://app.simplenote.com/signup" target="_blank" rel="noreferrer">{t.loginCreateAccount}</a>
  </div>
</main>

<style>
  main {
    height: 100%;
    overflow-y: auto;
  }

  .content {
    display: flex;
    flex-direction: column;
    gap: 26px;
    margin: 0 auto;
    max-width: 440px;
    padding: max(48px, 10vh) 24px 32px;
    text-align: center;
  }

  header {
    display: grid;
    gap: 10px;
    justify-items: center;
  }

  header p {
    color: var(--secondary);
  }

  img {
    border-radius: 22px;
    box-shadow: 0 4px 14px rgb(0 0 0 / 16%);
  }

  h1 {
    font-size: 2rem;
    line-height: 1.15;
  }

  form {
    display: grid;
    gap: 14px;
  }

  input {
    background: var(--field);
    border: 0;
    border-radius: 14px;
    min-height: 50px;
    padding: 0 16px;
    width: 100%;
  }

  .code {
    font-family: ui-monospace, Menlo, Consolas, monospace;
    text-align: center;
    text-transform: uppercase;
  }

  .code::placeholder {
    font-family: system-ui, sans-serif;
    text-transform: none;
  }

  .alternatives {
    display: flex;
    flex-wrap: wrap;
    gap: 0 22px;
    justify-content: center;
  }

  .alternatives,
  a {
    font-size: 0.875rem;
  }

  .warning {
    color: var(--warning);
  }

  [role='alert']:empty {
    display: none;
  }
</style>
