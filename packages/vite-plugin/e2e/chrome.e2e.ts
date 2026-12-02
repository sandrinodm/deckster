import type { ViteDevServer } from 'vite-plus';

import { afterAll, beforeAll, expect } from 'e2e';
import path from 'node:path';
import { createServer, mergeConfig } from 'vite-plus';

import { deckViteConfig } from '#vite-config.ts';

import { test } from './support/page-problems.ts';
import { openDeck } from './support/presenter-deck.ts';

/**
 * The workspace containing the Nocturne chrome demo.
 */
const WORKSPACE_ROOT = path.resolve(import.meta.dirname, '../../..');

/**
 * The port reserved for the chrome demo's server.
 */
const CHROME_PORT = 5391;

/**
 * Opens a particular slide on the demo deck.
 */
function demoUrl(slide: number, staticMode: boolean): string {
  return `http://localhost:${CHROME_PORT}/${staticMode ? '?static' : ''}#/${slide}/0`;
}

/**
 * The active classification label, excluding the previous layer during a cross-fade.
 */
const CLASSIFICATION =
  '.kit-chrome-layer[data-leaving="false"] [data-chrome-item="classification"]';

/**
 * The footer text on the current chrome layer.
 */
const FOOTER = '.kit-chrome-layer[data-leaving="false"] [data-chrome-item="footer"]';

/**
 * The top margin decoration on the current chrome layer.
 */
const TOP_BAND = '.kit-chrome-layer[data-leaving="false"] .kit-chrome-band[data-band="top"]';

let server: ViteDevServer | undefined;
beforeAll(async () => {
  const config = deckViteConfig({ workspaceRoot: WORKSPACE_ROOT, deck: 'chrome-demo' });
  server = await createServer(
    mergeConfig(config, {
      logLevel: 'error',
      server: { port: CHROME_PORT, strictPort: true },
    }),
  );
  await server.listen();
});
afterAll(async () => {
  await server?.close();
});

test('centres the cover label in static mode and renders a numeric footer on content slides', async (fixtures) => {
  const { browser } = fixtures;
  await openDeck(fixtures, demoUrl(1, true));
  await expect(browser.locator(CLASSIFICATION)).toHaveText('CONFIDENTIAL · BOARD ONLY');
  await expect(browser.locator(TOP_BAND)).toHaveCount(0);
  await expect(browser.locator('.kit-chrome [data-chrome-kind="page"]')).toHaveCount(0);
  const position = await browser.evaluate(() => {
    const label = document.querySelector('[data-chrome-item="classification"]');
    const canvas = label?.closest('.deck-canvas')?.getBoundingClientRect();
    const box = label?.getBoundingClientRect();
    if (box === undefined || canvas === undefined) {
      return null;
    }

    return {
      position: label?.closest('[data-position]')?.getAttribute('data-position') ?? null,
      centreOffset: Math.abs(box.left + box.width / 2 - canvas.left - canvas.width / 2),
    };
  });
  expect(position?.position).toBe('bottom');
  expect(position?.centreOffset).toBeLessThan(1);

  await openDeck(fixtures, demoUrl(2, true));
  const band = browser.locator(TOP_BAND);
  await expect(band).toHaveAttribute('data-chrome-item', 'band-top');
  await expect(band).toHaveAttribute('data-chrome-kind', 'band');
  const paint = await browser.evaluate((selector) => {
    const element = document.querySelector(selector);
    if (element === null) {
      return null;
    }

    const style = getComputedStyle(element);
    return {
      width: style.width,
      height: style.height,
      margin: style.getPropertyValue('--brand-margin-y').trim(),
      borderBottom: style.borderBottomWidth,
      borderTop: style.borderTopWidth,
    };
  }, TOP_BAND);
  expect(paint).toMatchObject({
    width: '1920px',
    height: paint?.margin,
    borderBottom: '1px',
    borderTop: '0px',
  });
  await expect(browser.locator('[data-chrome-item="footer"][data-chrome-kind="text"]')).toHaveText(
    'Q4 2026',
  );
  await expect(browser.locator('[data-chrome-item="page"][data-chrome-kind="page"]')).toHaveText(
    'NO. 2',
  );
});

test('updates the live chrome when a slide replaces or removes a named item', async (fixtures) => {
  const { browser } = fixtures;
  await openDeck(fixtures, demoUrl(2, false));
  await expect(browser.locator(CLASSIFICATION)).toHaveText('CONFIDENTIAL');
  await browser.keyboard.press('ArrowRight');
  await expect(browser.locator(CLASSIFICATION)).toHaveText('DRAFT');
  await expect(
    browser.locator('.kit-chrome-layer[data-leaving="false"] [data-chrome-item="page"]'),
  ).toHaveCount(0);
  await browser.keyboard.press('ArrowRight');
  await expect(browser.locator(CLASSIFICATION)).toHaveCount(0);
  await expect(browser.locator('.kit-chrome')).toHaveAttribute(
    'data-chrome-removed-keep',
    'classification',
  );
});

test('shows the section title on its divider and skips a hidden divider', async (fixtures) => {
  const { browser } = fixtures;
  await openDeck(fixtures, demoUrl(5, false));
  await expect(browser.locator(FOOTER)).toHaveText('Q4 2026 NEXT QUARTER');
  await expect(browser.locator(TOP_BAND)).toHaveCount(1);
  await browser.keyboard.press('ArrowRight');
  await expect(browser.locator('section[data-slide-active="true"]')).toContainText('Delivery');
  await expect(browser.locator(FOOTER)).toHaveText('Q4 2026 NEXT QUARTER');

  await openDeck(fixtures, demoUrl(6, true));
  await expect(browser.locator(FOOTER)).toHaveText('Q4 2026 NEXT QUARTER');
});
