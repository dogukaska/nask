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
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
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
  // Create a real image using the browser, then exercise the private cover editor.
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 100; canvas.height = 150;
    const ctx = canvas.getContext('2d'); ctx.fillStyle = '#286c44'; ctx.fillRect(0, 0, 100, 150);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await page.locator('#shelf [data-book-id]').click();
  await page.locator('#editor').waitFor({ state: 'visible' });
  await page.locator('#book-form [data-cover-file]').setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await page.waitForFunction(() => document.querySelector('#book-form [data-cover-status]').textContent !== '' && !document.querySelector('#book-form button[type=submit]').disabled);
  assert.match(await page.locator('#book-form [data-cover-status]').textContent(), /hazır/);
  await page.locator('#book-form button[type=submit]').click();
  await page.locator('#editor').waitFor({ state: 'hidden' });
  const readSaved = () => page.evaluate(async () => {
    const { readStoredLibrary } = await import('/library-storage.js?v=20261211');
    return JSON.parse(await readStoredLibrary('okuma-rafi-v1'));
  });
  assert.match((await readSaved()).books[0].customCover, /^data:image\/jpeg;base64,/);
  // Compare-and-swap prevents an old tab from replacing a newer write.
  assert.equal(await page.evaluate(async () => {
    const { storeLibrary } = await import('/library-storage.js?v=20261211');
    return (await storeLibrary('test-cas', null, 'first')) && !(await storeLibrary('test-cas', null, 'stale'));
  }), true);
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
  assert.match((await readSaved()).books.find(book => book.title === 'Test kitabı').customCover, /^data:image\/jpeg;base64,/);
  // New details and statistics also work offline, without touching a real account.
  await page.locator('#shelf [data-book-id]').first().click();
  await page.locator('#editor .book-extra summary').first().click();
  await page.locator('#book-genre').fill('Roman');
  await page.locator('#book-tags').fill('tarih, klasik');
  await page.locator('#editor .book-extra summary').nth(1).click();
  await page.locator('#book-notes').fill('Test notu');
  await page.locator('#book-rating').selectOption('5');
  await page.locator('#book-quotes').fill('12 | Test alıntısı');
  await page.locator('#book-form button[type=submit]').click();
  await page.locator('#editor').waitFor({state:'hidden'});
  const detailed=(await readSaved()).books.find(b=>b.notes==='Test notu');
  assert.deepEqual(detailed.tags,['tarih','klasik']);
  assert.equal(detailed.quotes[0].page,12);
  await page.locator('button[aria-controls="stats-view"]').click();
  assert.equal(await page.locator('#stats-book-count').textContent(), '2');
  assert.equal(await page.locator('#stats-chart button').count(), 12);
  await page.locator('#stats-metric').selectOption('pages');
  await page.locator('#stats-chart button').first().click();
  assert.match(await page.locator('#stats-chart-detail').textContent(), /sayfa/);
  await page.locator('#stats-period').selectOption('yearly');
  assert.equal(await page.locator('#stats-chart button').count(), 1);
  await page.locator('#stats-reading-kind').selectOption('genre');
  assert.match(await page.locator('#stats-reading-rank').textContent(), /Roman/);
  assert.equal(await page.locator('#reading-calendar button').count() >= 365,true);
  assert.match(await page.locator('#year-report').textContent(), /Okunan sayfa/);
  await page.locator('[data-stats-panel="collection"]').click();
  assert.equal(await page.locator('#stats-reading-panel').isVisible(), false);
  assert.equal(await page.locator('#stats-collection-panel').isVisible(), true);
  assert.equal(await page.locator('#stats-owned-count').textContent(), '0');
  assert.match(await page.locator('#stats-collection-rank').textContent(), /Henüz kayıt yok/);
  // Exercise all groups, true percentage shares and filtering with an isolated synthetic collection.
  await page.evaluate(async () => {
    const { renderInsights } = await import('/insights.js?v=20261217');
    renderInsights({books:[], goals:{}, shelves:[], owned:Array.from({length:9},(_,i)=>({title:'Kitap '+i, shelf:'Raf '+i, author:'Aynı Yazar', pages:100}))});
  });
  assert.equal(await page.locator('#stats-collection-rank [role=listitem]').count(),9);
  assert.match(await page.locator('#stats-collection-rank').textContent(), /11,1/);
  assert.equal(await page.locator('#stats-collection-pages').count(),0);
  await page.locator('#stats-collection-kind').selectOption('author');
  assert.equal(await page.locator('#stats-collection-rank [role=listitem]').count(),1);
  assert.match(await page.locator('#stats-collection-rank').textContent(), /100/);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth), true);
  await page.locator('[data-stats-panel="reading"]').click();
  assert.equal(await page.locator('#stats-reading-panel').isVisible(), true);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth), true);
  await page.locator('button[aria-controls="books-view"]').click();
  await page.locator('#reading-quotes-tab').click();
  await page.locator('#quotes-query').fill('Test alıntısı');
  assert.match(await page.locator('#quote-results').textContent(), /Test alıntısı/);
  assert.equal(await page.locator('#reading-quotes-tab').evaluate(el=>el.parentElement.className),'stats-switch');
  await page.locator('#add').click();
  assert.equal(await page.locator('#quote-book-options').isVisible(),false);
  assert.equal(await page.locator('#quote-book-options button').count(),0);
  await page.locator('#quote-book-query').fill('Test kitabı');
  assert.equal(await page.locator('#quote-book-options button').count(),1);
  await page.locator('#quote-book-query').fill(' ');
  assert.equal(await page.locator('#quote-book-options').isVisible(),false);
  await page.locator('#quote-book-query').fill('Test kitabı');
  await page.locator('#quote-book-options button').first().click();
  assert.equal(await page.locator('#quote-text').evaluate(el=>document.activeElement===el),true);
  await page.locator('#quote-text').fill('Yeni alıntı');
  await page.locator('#quote-page').fill('20');
  await page.locator('#quote-save').click();
  await page.locator('#quote-editor').waitFor({state:'hidden'});
  assert.equal((await readSaved()).books.find(b=>b.title==='Test kitabı').quotes.at(-1).page,20);
  await page.locator('#quotes-query').fill('Yeni alıntı');
  await page.locator('#quote-results button[aria-label="Favori alıntı"]').click();
  await page.locator('#quote-favorites').click();
  assert.match(await page.locator('#quote-results').textContent(),/Yeni alıntı/);
  await page.locator('#quote-export-open').click();
  const downloadPromise=page.waitForEvent('download');
  await page.locator('#quote-export-md').click();
  assert.match((await downloadPromise).suggestedFilename(),/\.md$/);
  await page.locator('#quote-favorites').click();
  await page.locator('#global-search-open').click();
  await page.locator('#global-search-query').fill('Yeni alıntı');
  assert.match(await page.locator('#global-results').textContent(),/Yeni alıntı/);
  await page.locator('#global-search [data-close]').click();
  page.once('dialog',dialog=>dialog.accept());
  await page.locator('#quote-results').getByRole('button',{name:'Sil',exact:true}).click();
  await page.waitForFunction(()=>!document.querySelector('#quote-results').textContent.includes('Yeni alıntı'));
  await page.locator('#user-toggle').click();
  await page.locator('#trash-open').click();
  await page.locator('#trash-results').getByRole('button',{name:'Geri yükle'}).first().click();
  await page.waitForFunction(()=>document.querySelector('#trash-results').textContent.includes('Silinen kayıt yok'));
  await page.locator('#trash-dialog [data-close]').click();
  assert.match(await page.locator('#quote-results').textContent(),/Yeni alıntı/);
  await page.locator('#reading-books-tab').click();
  await page.locator('button[aria-controls="owned-view"]').click();
  assert.equal(await page.locator('#owned-layout').isVisible(),false);
  await page.locator('#owned-filters-open').click();
  await page.locator('#owned-layout').selectOption('grid');
  await page.locator('#owned-filters-dialog button.primary').click();
  assert.equal(await page.locator('#owned-filter-count').textContent(),'1');
  assert.equal(await page.locator('#owned-books').getAttribute('data-layout'),'grid');
  await page.locator('#owned-actions-open').click();
  await page.locator('#owned-duplicates').click();
  assert.match(await page.locator('#duplicate-results').textContent(), /bulunamadı/);
  await page.locator('#duplicates-dialog [data-close]').click();
  // Seed two different editions in isolated browser storage, then review them without deleting.
  await page.evaluate(async()=>{
    const {readStoredLibrary,storeLibrary}=await import('/library-storage.js?v=20261211');
    const key='okuma-rafi-v1',raw=await readStoredLibrary(key),lib=JSON.parse(raw);
    lib.owned=[{id:'edition-a',title:'Aynı eser',author:'Yazar',publisher:'A',pages:100},{id:'edition-b',title:'Aynı eser',author:'Yazar',publisher:'B',pages:120}];
    if(!await storeLibrary(key,raw,JSON.stringify(lib)))throw Error('Seed failed');
  });
  await page.reload();
  await page.locator('button[aria-controls="owned-view"]').click();
  await page.locator('#owned-actions-open').click();
  await page.locator('#owned-duplicates').click();
  assert.equal(await page.locator('#duplicate-results input[type=radio]').count(),2);
  await page.getByRole('button',{name:'Tüm baskılar bende var'}).click();
  await page.waitForFunction(()=>document.querySelector('#duplicate-results').textContent.includes('bulunamadı'));
  assert.equal((await readSaved()).owned.length,2);
  assert.equal((await readSaved()).owned[0].duplicateReviewedWith[0],'edition-b');
  await page.reload();
  await page.locator('button[aria-controls="owned-view"]').click();
  await page.locator('#owned-actions-open').click();
  await page.locator('#owned-duplicates').click();
  assert.match(await page.locator('#duplicate-results').textContent(), /bulunamadı/);
  await page.locator('#duplicates-dialog [data-close]').click();
  assert.deepEqual(errors, []);
  console.log('Browser migration, persistence, offline launch and save: passed');
} finally {
  await browser?.close();
  server.kill();
}
