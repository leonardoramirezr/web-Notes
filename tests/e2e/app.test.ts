import { expect, test as base, type Page } from '@playwright/test';

interface Device {
  account: string;
  /** Calls a method of the fake sync server for this account, as another device would. */
  server(method: string, ...args: unknown[]): Promise<any>;
}

const test = base.extend<{ device: Device }>({
  device: async ({ request }, use, info) => {
    // Every test of every project gets its own account.
    const account = `${info.testId}-${info.repeatEachIndex}@example.com`;
    await use({
      account,
      server: async (method, ...args) =>
        (await request.post('/control', { data: { name: account, method, args } })).json(),
    });
  },
});

const note = (content: string, members = {}) => ({
  content,
  creationDate: 1_700_000_000,
  modificationDate: 1_700_000_000,
  deleted: false,
  publishURL: '',
  shareURL: '',
  systemTags: [],
  tags: [],
  ...members,
});

/** Opens the app with a session, as if the user had logged in before. */
async function open(page: Page, account: string, path = '/') {
  await page.addInitScript((session) => {
    if (!sessionStorage.getItem('prepared')) {
      sessionStorage.setItem('prepared', 'yes');
      localStorage.setItem('web-notes.session', session);
    }
  }, JSON.stringify({ username: account, token: `token-${account}` }));
  await page.goto(path);
}

const editor = (page: Page) => page.getByRole('textbox', { name: 'Write your note…' });
const rowTitles = (page: Page) => page.locator('li .title').allInnerTexts();

// Any script, style or connection that the security policy blocks is a bug.
test.beforeEach(({ page }) => {
  page.on('console', (message) => {
    if (message.text().includes('Content Security Policy')) {
      throw new Error(message.text());
    }
  });
  page.on('pageerror', (error) => {
    throw error;
  });
});

test('logs in with the emailed code and logs out @mobile', async ({ page }, info) => {
  const email = `user${info.project.name === 'mobile' ? 1 : 0}@example.com`;
  await page.goto('/');
  const send = page.getByRole('button', { name: 'Send login code' });
  await expect(send).toBeDisabled();
  await page.getByLabel('Email').fill('stranger@example.com');
  await send.click();
  await expect(page.getByRole('alert')).toHaveText('This email cannot log in to this app.');

  await page.getByLabel('Email').fill(` ${email} `);
  await page.keyboard.press('Enter');
  await expect(page.getByText(`We sent a code to ${email}.`)).toBeVisible();
  const code = page.getByLabel('6-character code');
  await expect(code).toBeFocused();
  await code.fill('ZZZ999');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('The code is not correct. Check it and try again.');
  await code.fill('abc-123');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByText('No notes yet')).toBeVisible();

  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByText(email)).toBeVisible();
  await page.getByRole('button', { name: 'Log out' }).click();
  await page.getByRole('dialog').last().getByRole('button', { name: 'Log out' }).click();
  await expect(page.getByLabel('Email')).toBeVisible();
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
});

test('creates, edits and copies a note @mobile', async ({ page, device, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page, device.account);
  await page.getByRole('button', { name: 'New note' }).click();
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type('Shopping\nMilk 🥛');
  await expect(page).toHaveURL(/#\/note\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { name: 'Shopping' })).toBeVisible();
  await expect.poll(() => device.server('contents')).toEqual(['Shopping\nMilk 🥛']);

  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Copy body without title' }).click();
  await expect(page.getByText('Copied')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('Milk 🥛');

  await page.keyboard.press('Escape');
  if (await page.getByRole('button', { name: 'Back' }).isVisible()) {
    await page.getByRole('button', { name: 'Back' }).click();
    await expect(editor(page)).toBeHidden();
  }
  await expect(page.getByRole('link', { name: /Shopping/ })).toBeVisible();
});

test('leaves nothing behind when a new note stays blank', async ({ page, device }) => {
  await open(page, device.account);
  await page.getByRole('button', { name: 'New note' }).click();
  await page.keyboard.type('  \n ');
  await page.goBack();
  await expect(page.getByText('No notes yet')).toBeVisible();
  expect(await device.server('contents')).toEqual([]);
});

test('pins, sorts, searches and trashes', async ({ page, device }) => {
  await device.server('edit', 'old', note('Súper mercado\nLeche', { modificationDate: 1_700_000_000 }));
  await device.server('edit', 'new', note('Ideas\nPan', { modificationDate: 1_700_000_500 }));
  await device.server('edit', 'gone', note('Trashed', { deleted: true }));
  await open(page, device.account);
  await expect.poll(() => rowTitles(page)).toEqual(['Ideas', 'Súper mercado']);

  await page.getByRole('link', { name: /Súper/ }).hover();
  await page.getByRole('listitem').filter({ hasText: 'Súper' }).getByRole('button', { name: 'Pin' }).click();
  await expect(page.getByRole('heading', { name: 'Pinned' })).toBeVisible();
  expect(await rowTitles(page)).toEqual(['Súper mercado', 'Ideas']);
  expect(await device.server('note', 'old')).toMatchObject({ systemTags: ['pinned'], content: 'Súper mercado\nLeche' });

  await page.getByRole('button', { name: 'Search' }).click();
  await page.getByPlaceholder('Search notes').fill('LECHE super');
  expect(await rowTitles(page)).toEqual(['Súper mercado']);
  await page.getByPlaceholder('Search notes').fill('nothing');
  await expect(page.getByText('No results for “nothing”')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('li')).toHaveCount(2);

  await page.getByRole('link', { name: /Ideas/ }).click();
  await expect(editor(page)).toHaveValue('Ideas\nPan');
  await page.getByRole('listitem').filter({ hasText: 'Ideas' }).getByRole('button', { name: 'Move to Trash' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('li')).toHaveCount(2);
  await page.getByRole('listitem').filter({ hasText: 'Ideas' }).getByRole('button', { name: 'Move to Trash' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Move to Trash' }).click();
  await expect(page.locator('li')).toHaveCount(1);
  await expect(editor(page)).toHaveCount(0);
  expect(await device.server('note', 'new')).toMatchObject({ deleted: true, content: 'Ideas\nPan' });
});

test('shows remote changes while typing without moving the caret', async ({ page, device }) => {
  await device.server('edit', 'n1', note('Title\none two'));
  await open(page, device.account, '/#/note/n1');
  await expect(editor(page)).toHaveValue('Title\none two');
  await editor(page).click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(' three');
  await device.server('edit', 'n1', { content: 'New title\none two' });
  await expect(editor(page)).toHaveValue('New title\none two three');
  await page.keyboard.type(' four');
  await expect(editor(page)).toHaveValue('New title\none two three four');
  await expect.poll(async () => (await device.server('note', 'n1')).content).toBe('New title\none two three four');

  await device.server('remove', 'n1');
  await expect(page.getByText('This note was deleted on another device.')).toBeVisible();
  await page.getByRole('button', { name: 'OK' }).click();
  await expect(page.getByText('No notes yet')).toBeVisible();
});

test('keeps line endings that other apps wrote', async ({ page, device }) => {
  await device.server('edit', 'n1', note('a\r\nb\r\n'));
  await open(page, device.account, '/#/note/n1');
  await editor(page).click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type('c\nd');
  await expect.poll(async () => (await device.server('note', 'n1')).content).toBe('a\r\nb\r\nc\r\nd');
});

test('edits offline, even after a reload, and syncs later @mobile', async ({ page, device, context }) => {
  await device.server('edit', 'n1', note('Trip'));
  await open(page, device.account);
  await expect(page.locator('li')).toHaveCount(1);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await page.getByRole('link', { name: /Trip/ }).click();
  await editor(page).focus();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(' to Oaxaca');
  await page.reload();
  await expect(editor(page)).toHaveValue('Trip to Oaxaca');
  expect((await device.server('note', 'n1')).content).toBe('Trip');
  await device.server('edit', 'n1', { content: 'Our Trip' });
  await context.setOffline(false);
  await expect.poll(async () => (await device.server('note', 'n1')).content).toBe('Our Trip to Oaxaca');
  await expect(editor(page)).toHaveValue('Our Trip to Oaxaca');
});

test('asks to log in again when the session expires and keeps unsent edits', async ({ page, request }) => {
  const account = 'user2@example.com';
  const server = async (method: string, ...args: unknown[]) =>
    (await request.post('/control', { data: { name: account, method, args } })).json();
  await server('edit', 'n1', note('Kept'));
  await open(page, account, '/#/note/n1');
  await expect(editor(page)).toHaveValue('Kept');
  await server('revokeSessions');
  await editor(page).fill('Kept safe');
  await expect(page.getByText('Your session expired. Log in again to keep syncing.')).toBeVisible();
  await expect(page.getByLabel('Email')).toHaveValue(account);
  await page.getByRole('button', { name: 'Send login code' }).click();
  await page.getByLabel('6-character code').fill('ABC123');
  await page.keyboard.press('Enter');
  await expect(editor(page)).toHaveValue('Kept safe');
  await expect.poll(async () => (await server('note', 'n1')).content).toBe('Kept safe');
});

test('lets only one tab edit at a time', async ({ page, device, context }) => {
  await device.server('edit', 'n1', note('Shared'));
  await open(page, device.account);
  await expect(page.locator('li')).toHaveCount(1);
  const other = await context.newPage();
  await other.goto('/');
  await expect(other.getByText('Your notes are open in another tab')).toBeVisible();
  await other.getByRole('button', { name: 'Use here' }).click();
  await expect(other.locator('li')).toHaveCount(1);
  await expect(page.getByText('Your notes are open in another tab')).toBeVisible();
  await other.close();
  await expect(page.locator('li')).toHaveCount(1);
});

test('works under the project address and in Spanish', async ({ browser, device }) => {
  const context = await browser.newContext({ locale: 'es-MX', baseURL: test.info().project.use.baseURL });
  const page = await context.newPage();
  await open(page, device.account, '/web-Notes/');
  await expect(page.getByRole('heading', { name: 'Notas' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  await context.close();
});

test('reveals the row actions with a swipe @mobile', async ({ page, device }, info) => {
  test.skip(info.project.name !== 'mobile');
  await device.server('edit', 'n1', note('Swipe me'));
  await open(page, device.account);
  const pin = page.getByRole('button', { name: 'Pin' });
  await expect(pin).not.toBeInViewport();
  await page.locator('li').evaluate((row) => row.scrollTo({ left: 400 }));
  await pin.click();
  await expect(page.getByRole('heading', { name: 'Pinned' })).toBeVisible();
});
