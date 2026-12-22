/** Renders public/icon.svg to the PNG icons of the web app. Run it after changing the SVG: node scripts/make-icons.mjs */
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const directory = new URL('../public/', import.meta.url).pathname;
const svg = readFileSync(`${directory}icon.svg`, 'utf8');
const icons = [
  // Browsers show these as they are, so they get round corners.
  { file: 'icon-192.png', size: 192, radius: 0.225 },
  { file: 'icon-512.png', size: 512, radius: 0.225 },
  // The system cuts these to its own shape.
  { file: 'icon-maskable-512.png', size: 512, radius: 0 },
  { file: 'apple-touch-icon.png', size: 180, radius: 0 },
];

const browser = await chromium.launch();
for (const { file, size, radius } of icons) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(
    `<style>body{margin:0}svg{display:block;width:${size}px;border-radius:${size * radius}px}</style>${svg}`,
  );
  await page.screenshot({ path: directory + file, omitBackground: true });
  await page.close();
}
await browser.close();
