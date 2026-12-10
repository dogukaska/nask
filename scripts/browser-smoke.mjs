import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
const port = 3211;
const origin = 'http://127.0.0.1:' + port;
const server = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { stdio: 'ignore' });
let browser;
try {
  for (let tries = 0; ; tries++) {
    try { if ((await fetch(origin)).ok) break; } catch {}
    if (tries >= 40) throw new Error('Test server failed to start');
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await context.addInitScript(() => {
    if (localStorage.getItem('seeded')) return;
    localStorage.setItem('seeded', 'yes');
    localStorage.setItem('okuma-rafi-v1', JSON.stringify({ version: 1, books: [], goals: { [new Date().getFullYear()]: 20 }, shelves: [], owned: [] }));
  });
  await page.goto(origin);
  await page.waitForFunction(() => document.querySelector('#goal-value').textContent.includes('20'));
  async function addBook(title) {
    await page.locator('#add').click();
    await page.locator('#manual').click();
    await page.locator('#book-title').fill(title);
    await page.locator('#book-pages').fill('100');
    await page.locator('#status').selectOption('finished');
    await page.locator('#book-form button[type=submit]').click();
    await page.locator('#editor').waitFor({ state: 'hidden' });
  }
  await addBook('Test kitabı');
  assert.equal(await page.locator('#count').textContent(), '1');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller && document.querySelector('#count').textContent === '1');
  await context.setOffline(true);
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#count').textContent === '1');
  await addBook('Çevrimdışı kitap');
  assert.equal(await page.locator('#count').textContent(), '2');
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#count').textContent === '2');
  assert.deepEqual(errors, []);
  console.log('Browser migration, persistence, offline launch and save: passed');
} finally {
  await browser?.close();
  server.kill();
}
