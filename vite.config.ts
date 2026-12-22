import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const SYNC_ORIGIN = 'wss://api.simperium.com';

function buildName(): string {
  if (process.env.BUILD_NAME) {
    return process.env.BUILD_NAME;
  }
  try {
    return `local-${execSync('git rev-parse --short=7 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })}`.trim();
  } catch {
    return 'local';
  }
}

/** Only the published page gets the policy: the development server needs inline scripts. */
function contentSecurityPolicy(connections: string[]): Plugin {
  const policy = [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "manifest-src 'self'",
    "worker-src 'self'",
    `connect-src ${["'self'", ...connections].join(' ')}`,
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
  return {
    name: 'content-security-policy',
    apply: 'build',
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend' },
    ],
  };
}

export default defineConfig(() => {
  const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
  const loginUrl = (process.env.VITE_LOGIN_URL ?? '').trim();
  const syncUrl = (process.env.VITE_SYNC_URL ?? '').trim();
  const connections = [syncUrl ? new URL(syncUrl).origin : SYNC_ORIGIN];
  if (loginUrl) {
    connections.push(new URL(loginUrl).origin);
  }
  return {
    // Relative, so the site works at the root of its domain and under /web-Notes/.
    base: './',
    define: {
      __APP_VERSION__: JSON.stringify(version),
      __BUILD_NAME__: JSON.stringify(buildName()),
    },
    plugins: [
      svelte(),
      contentSecurityPolicy(connections),
      VitePWA({
        registerType: 'autoUpdate',
        injectRegister: 'script-defer',
        includeAssets: ['icon.svg', 'apple-touch-icon.png'],
        manifest: {
          name: 'Notes by Leonera Labs',
          short_name: 'Notes',
          description: 'Your Simplenote notes, on the web.',
          start_url: './',
          scope: './',
          display: 'standalone',
          background_color: '#ffffff',
          theme_color: '#f16b4a',
          icons: [
            { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
      }),
    ],
    test: {
      include: ['tests/unit/**/*.test.ts'],
      environment: 'node',
    },
  };
});
