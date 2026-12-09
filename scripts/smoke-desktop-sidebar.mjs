/// <reference lib="dom" />
/* global window, document */
// Run against the Vite dev server; set CHROMIUM_CHANNEL for installed Chrome/Edge.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const channel = process.env['CHROMIUM_CHANNEL'];
const browser = await chromium.launch(channel ? { channel } : {});
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 800 } });
  const errors = new Set();
  page.on('pageerror', (error) => errors.add(error.message));
  await page.addInitScript(() => {
    Object.assign(window, { __TAURI_INTERNALS__: { invoke: () => Promise.resolve([]) } });
  });
  await page.goto(process.argv[2] ?? 'http://127.0.0.1:5173', { waitUntil: 'domcontentloaded' });

  const toggle = page.getByRole('button', { name: /^(Collapse|Expand) local workspace$/ });
  const library = page.locator('.desktop-ws__files');
  const entry = page.getByRole('button', { name: 'New / Import' });
  const divider = page.getByRole('separator', { name: 'Resize the local workspace' });
  await toggle.waitFor();
  const start = await toggle.boundingBox();
  assert(start);
  const shell = await page.locator('.desktop-shell').boundingBox();
  assert(shell);
  const verify = async () => {
    const box = await toggle.boundingBox();
    assert.deepEqual(box, start, 'toggle moved');
    assert(box.x - shell.x < 12 && box.y - shell.y < 12, 'toggle is not at the shell origin');
    for (const control of [library, entry]) {
      const other = await control.boundingBox();
      assert(other);
      assert(
        box.x + box.width <= other.x ||
          other.x + other.width <= box.x ||
          box.y + box.height <= other.y ||
          other.y + other.height <= box.y,
        'toggle overlaps another control',
      );
    }
  };

  const handle = await divider.boundingBox();
  assert(handle);
  await page.mouse.move(handle.x + handle.width / 2, handle.y + 24);
  await page.mouse.down();
  await page.mouse.move(handle.x + 130, handle.y + 24, { steps: 8 });
  await page.mouse.up();
  assert(Number(await divider.getAttribute('aria-valuenow')) > 300, 'divider did not resize');
  await verify();
  for (const width of [1440, 900, 640]) {
    await page.setViewportSize({ width, height: 800 });
    await verify();
    await toggle.press('Enter');
    await page.getByRole('button', { name: 'Expand local workspace' }).waitFor();
    assert(await toggle.evaluate((button) => button === document.activeElement));
    await verify();
    await toggle.press('Enter');
    await page.getByRole('button', { name: 'Collapse local workspace' }).waitFor();
    await verify();
  }

  await toggle.click();
  await page.getByRole('button', { name: 'File library' }).press('Enter');
  const dialog = page.getByRole('dialog', { name: 'All files' });
  await dialog.getByText('Nothing is stored.').waitFor();
  await dialog.getByRole('searchbox').press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  assert(await library.evaluate((button) => button === document.activeElement));
  await entry.press('Enter');
  const menu = page.getByRole('menu', { name: 'New / Import' });
  await menu.waitFor();
  await menu.getByRole('menuitem', { name: 'New sequence' }).press('Escape');
  await menu.waitFor({ state: 'hidden' });
  assert(await entry.evaluate((button) => button === document.activeElement));
  assert.deepEqual([...errors], []);
  process.stdout.write(
    `Desktop sidebar smoke passed at 1440, 900 and 640 px: ${JSON.stringify(start)}\n`,
  );
} finally {
  await browser.close();
}
