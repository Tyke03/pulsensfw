#!/usr/bin/env node
/**
 * Cold-cache, throttled page-weight probe (DEC-20261206-03 acceptance).
 *
 * Launches system Chrome through puppeteer-core with a fresh profile (empty
 * HTTP cache), disables cache, throttles to ~1 Mbps, and sums image bytes
 * loaded before any scroll. Then sweeps the page and reports broken images,
 * LCP and CLS.
 *
 * Usage: node scripts/media/measure-page-weight.mjs [baseUrl]
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const base = process.argv[2] ?? 'http://127.0.0.1:4321';
const targetPath = process.argv[3] ?? '/';
const targetWidth = Number(process.argv[4] ?? 1366);
const targetHeight = Number(process.argv[5] ?? 900);
const userDataDir = mkdtempSync(join(tmpdir(), 'pulse-weight-'));

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  userDataDir,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
try {
  const page = await browser.newPage();
  await page.setViewport({ width: targetWidth, height: targetHeight, deviceScaleFactor: 1 });
  await page.evaluateOnNewDocument(() => {
    window.__lcp = 0;
    window.__cls = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) window.__lcp = entry.startTime;
    }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.__cls += entry.value;
    }).observe({ type: 'layout-shift', buffered: true });
  });
  const cdp = await page.createCDPSession();
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 150,
    downloadThroughput: (1 * 1024 * 1024) / 8,
    uploadThroughput: (256 * 1024) / 8,
    connectionType: 'cellular3g',
  });

  await page.goto(`${base}${targetPath}`, { waitUntil: 'load', timeout: 180000 });
  // Cold visitor: pass the 18+ gate so the measured first screen is the
  // reader's page, not the gate overlay.
  const gated = await page.evaluate(() => Boolean(document.querySelector('#site[inert]')));
  if (gated) {
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'load', timeout: 120000 }),
      page.evaluate(() => {
        const box = document.querySelector('.age-gate input[type=checkbox]');
        if (box) box.click();
        const button = [...document.querySelectorAll('.age-gate button')].find((item) => /enter/i.test(item.textContent ?? ''));
        if (button) button.click();
      }),
    ]);
  }
  // Dev-mode module waterfall keeps the network busy; wait on the images
  // themselves (eager ones first), not networkidle.
  await page.waitForFunction(
    () => [...document.images].every((img) => img.loading === 'lazy' || img.complete),
    { timeout: 90000 },
  );
  await new Promise((resolve) => setTimeout(resolve, 2500));
  const summarize = () => page.evaluate(() => {
    const imgs = [...document.querySelectorAll('img')];
    const entries = performance.getEntriesByType('resource')
      .filter((entry) => entry.initiatorType === 'img' || /\/media\/|_astro\//.test(entry.name));
    const byName = new Map(entries.map((entry) => [entry.name, entry.transferSize || 0]));
    const inFirstScreen = (img) => {
      const rect = img.getBoundingClientRect();
      return rect.bottom > 0 && rect.top < window.innerHeight && rect.right > 0 && rect.left < window.innerWidth;
    };
    const firstScreen = imgs.filter(inFirstScreen);
    const firstScreenBytes = firstScreen.reduce((sum, img) => sum + (byName.get(img.currentSrc) ?? 0), 0);
    const first20 = imgs.slice(0, 20);
    const first20Seen = new Set();
    let first20Bytes = 0;
    for (const img of first20) {
      const key = img.currentSrc || img.src;
      if (!key || first20Seen.has(key)) continue;
      first20Seen.add(key);
      first20Bytes += byName.get(key) ?? 0;
    }
    return {
      imgTags: imgs.length,
      lazyImgs: imgs.filter((img) => img.loading === 'lazy').length,
      eagerImgs: imgs.filter((img) => img.loading !== 'lazy').length,
      avifSources: document.querySelectorAll('source[type="image/avif"]').length,
      imageRequests: entries.length,
      imageBytes: entries.reduce((sum, entry) => sum + (entry.transferSize || 0), 0),
      firstScreenImages: firstScreen.length,
      firstScreenBytes,
      first20Images: first20.length,
      first20Bytes,
      broken: imgs.filter((img) => img.getAttribute('src') && img.complete && img.naturalWidth === 0).length,
      missingSrc: imgs.filter((img) => !img.getAttribute('src')).length,
      lcp: Math.round(window.__lcp),
      cls: Number(window.__cls.toFixed(4)),
      topRequests: entries
        .map((entry) => ({ name: entry.name.replace(location.origin, ''), kb: Math.round((entry.transferSize || 0) / 1024) }))
        .sort((a, b) => b.kb - a.kb)
        .slice(0, 8),
      requests: entries
        .map((entry) => ({ name: entry.name.replace(location.origin, ''), kb: Math.round((entry.transferSize || 0) / 1024) }))
        .sort((a, b) => b.kb - a.kb),
    };
  });

  const before = await summarize();
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 700) {
      window.scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
    window.scrollTo(0, 0);
  });
  await new Promise((resolve) => setTimeout(resolve, 1500));
  const after = await summarize();

  console.log(JSON.stringify({
    url: `${base}/`,
    beforeScroll: { ...before, imageKB: Math.round(before.imageBytes / 1024) },
    afterSweep: { ...after, imageKB: Math.round(after.imageBytes / 1024) },
  }, null, 2));
} finally {
  await browser.close();
  rmSync(userDataDir, { recursive: true, force: true });
}
