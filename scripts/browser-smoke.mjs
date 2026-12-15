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
  // A temporary status change must not silently clear all previously read pages.
  await page.locator('#status').selectOption('paused');
  assert.equal(await page.locator('#current-page').inputValue(),'');
  await page.locator('#status').selectOption('reading');
  assert.equal(await page.locator('#current-page').inputValue(),'100');
  await page.locator('#status').selectOption('finished');
  await page.locator('#book-form [data-cover-file]').setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await page.waitForFunction(() => document.querySelector('#book-form [data-cover-status]').textContent !== '' && !document.querySelector('#book-form button[type=submit]').disabled);
  assert.match(await page.locator('#book-form [data-cover-status]').textContent(), /hazır/);
  await page.locator('#book-form button[type=submit]').click();
  await page.locator('#editor').waitFor({ state: 'hidden' });
  const readSaved = () => page.evaluate(async () => {
    const { readStoredLibrary } = await import('/library-storage.js?v=20261212');
    return JSON.parse(await readStoredLibrary('okuma-rafi-v1'));
  });
  assert.match((await readSaved()).books[0].customCover, /^data:image\/jpeg;base64,/);
  // Compare-and-swap prevents an old tab from replacing a newer write.
  assert.equal(await page.evaluate(async () => {
    const { storeLibrary } = await import('/library-storage.js?v=20261212');
    return (await storeLibrary('test-cas', null, 'first')) && !(await storeLibrary('test-cas', null, 'stale'));
  }), true);
  assert.deepEqual(await page.evaluate(async()=>{
    const {storeLibrary,readStoredLibrary}=await import('/library-storage.js?v=20261212');
    const backup={suffix:':checkpoint',date:'2026-01-01'};
    await storeLibrary('test-backup',null,'one');
    await storeLibrary('test-backup','one','two',backup);
    await storeLibrary('test-backup','two','three',backup);
    const rejected=await storeLibrary('test-backup','one','stale',{...backup,force:true});
    const first=JSON.parse(await readStoredLibrary('test-backup:checkpoint')).raw;
    await storeLibrary('test-backup','three','four',{...backup,suffix:':before-restore',force:true});
    return {first,rejected,current:await readStoredLibrary('test-backup'),restore:JSON.parse(await readStoredLibrary('test-backup:before-restore')).raw};
  }),{first:'one',rejected:false,current:'four',restore:'three'});
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller && document.querySelector('#count').textContent === '1');
  await context.setOffline(true);
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#count').textContent === '1');
  await page.locator('#goal-open').click();
  await page.locator('#page-goal-input').fill('150');
  await page.locator('#goal-form button[type=submit]').click();
  await page.waitForFunction(() => document.querySelector('#page-goal-value').textContent === '100 / 150');
  await addBook('Çevrimdışı kitap');
  assert.equal(await page.locator('#page-goal-percent').textContent(), 'Hedefe ulaştın');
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
  await page.locator('[data-rating=book-rating] [role=slider]').press('End');
  assert.equal(await page.locator('#book-rating').inputValue(),'5');
  await page.locator('#book-quotes').fill('12 | Test alıntısı');
  await page.locator('#book-form button[type=submit]').click();
  await page.locator('#editor').waitFor({state:'hidden'});
  const detailed=(await readSaved()).books.find(b=>b.notes==='Test notu');
  assert.equal(detailed.rating,5);
  assert.deepEqual(detailed.tags,['tarih','klasik']);
  assert.equal(detailed.quotes[0].page,12);
  await page.locator('button[aria-controls="stats-view"]').click();
  assert.equal(await page.locator('#global-search-open').isVisible(),false);
  assert.equal(await page.locator('#add').isVisible(),false);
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
    const { renderInsights } = await import('/insights.js?v=20261237');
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
  assert.equal(await page.locator('#book-header-search').isVisible(),false);
  await page.locator('#global-search-open').click();
  assert.equal(await page.locator('#quotes-query').isVisible(),true);
  assert.equal(await page.locator('#library-query:visible, #owned-search:visible').count(),0);
  assert.equal(await page.locator('#quotes-query').evaluate(el=>document.activeElement===el),true);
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
  await page.locator('button[aria-controls="shelf-view"]').click();
  assert.equal(await page.locator('#book-header-search').isVisible(),false);
  await page.locator('#global-search-open').click();
  await page.locator('#global-search-query').fill('Yeni alıntı');
  assert.match(await page.locator('#global-results').textContent(),/Yeni alıntı/);
  assert.equal(await page.locator('#global-search-open use').getAttribute('href'),'#i-search-close');
  await page.locator('#global-search-open').click();
  assert.equal(await page.locator('#global-search-query').isVisible(),false);
  await page.locator('button[aria-controls="books-view"]').click();
  assert.equal(await page.locator('#quotes-query').inputValue(),'Yeni alıntı');
  assert.equal(await page.locator('#quotes-query').isVisible(),true);
  page.once('dialog',dialog=>dialog.accept());
  await page.locator('#quote-results').getByRole('button',{name:'Sil',exact:true}).click();
  await page.waitForFunction(()=>!document.querySelector('#quote-results').textContent.includes('Yeni alıntı'));
  assert.equal(await page.locator('#trash-open, #trash-dialog').count(),0);
  assert.equal((await readSaved()).books.find(b=>b.title==='Test kitabı').quotes.some(q=>q.text==='Yeni alıntı'),false);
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
    const {readStoredLibrary,storeLibrary}=await import('/library-storage.js?v=20261212');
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
  const booksBeforeMedia = await readSaved();
  await page.goto(origin + '/media.html');
  await page.waitForFunction(() => document.querySelector('#media-sync').textContent.includes('Bu cihazda'));
  await page.locator('#media-add').click();
  assert.ok(await page.locator('#media-finder.compact-dialog').isVisible());
  assert.ok((await page.getByRole('button',{name:'Ara',exact:true}).boundingBox()).width <= 44);
  assert.ok((await page.locator('#media-manual').boundingBox()).width < 150);
  await page.locator('#media-manual').click();
  await page.locator('#media-title').fill('Test dizisi');
  await page.locator('[data-rating=media-rating] [role=slider]').press('End');
  await page.locator('[data-rating=media-rating] [role=slider]').press('ArrowLeft');
  assert.equal(await page.locator('#media-rating').inputValue(),'9.5');
  await page.locator('#media-edit-kind').selectOption('tv');
  await page.locator('#media-edit-status').selectOption('watching');
  await page.locator('#media-form button[type=submit]').click();
  await page.locator('#media-editor').waitFor({state:'hidden'});
  await page.getByRole('button',{name:'Ayrıntılar · Test dizisi',exact:true}).click();
  await page.getByText('Bölümler · 0/—',{exact:true}).click();
  await page.getByRole('spinbutton',{name:'Bölüm numarası'}).fill('1');
  await page.getByRole('button',{name:'İzledim',exact:true}).click();
  await page.waitForFunction(() => document.querySelector('.media-episode input')?.checked);
  assert.match(await page.locator('#media-detail-body').textContent(), /Bölümler · 1\/1/);
  await page.getByRole('button',{name:'Diziyi bitirdim'}).click();
  await page.waitForFunction(() => document.querySelector('#media-detail-body').textContent.includes('Bitirildi'));
  await page.getByRole('button',{name:'Hikâye görseli'}).click();
  await page.getByRole('heading',{name:'Hikâye görseli'}).waitFor();
  await page.getByRole('dialog').filter({has:page.getByRole('heading',{name:'Hikâye görseli'})}).getByRole('button',{name:'Kapat'}).click();
  await page.locator('#media-detail [data-close]').click();
  await page.reload();
  await page.locator('[data-panel=tv]').click();
  await page.waitForFunction(() => document.querySelector('#media-list').textContent.includes('Test dizisi'));
  assert.match(await page.locator('#media-list').textContent(), /Bitirildi/);
  assert.equal(await page.locator('#media-query').isVisible(),false);
  await page.locator('#media-search-open').click();
  assert.equal(await page.locator('#media-query').isVisible(),true);
  await page.locator('#media-query').fill('olmayan yapım');
  await page.waitForFunction(()=>document.querySelector('#media-list').children.length===0);
  await page.locator('#media-search-open').click();
  await page.waitForFunction(()=>document.querySelector('#media-list').textContent.includes('Test dizisi'));
  assert.equal(await page.locator('#media-query').isVisible(),false);
  await page.locator('#media-filter-trigger').click();
  await page.locator('#media-status').selectOption('finished');
  assert.match(await page.locator('#media-list-count').textContent(),/Bitirildi/);
  await page.locator('#media-status').press('Escape');
  assert.equal(await page.locator('#media-filter').evaluate(d=>d.open),false);
  await page.locator('[data-panel=stats]').click();
  assert.equal(await page.locator('#media-search-open').isVisible(),false);
  assert.equal(await page.locator('#media-add').isVisible(),false);
  assert.equal(await page.locator('#media-chart button').count(),12);
  assert.ok([365,366].includes(await page.locator('#media-calendar button').count()));
  await page.locator('[data-media-scope=tv]').click();
  await page.locator('#media-stats-metric').selectOption('episodes');
  assert.match(await page.locator('#media-chart-detail').textContent(), /Toplam 1 bölüm/);
  await page.locator('#media-timeline-open').click();
  assert.match(await page.locator('#media-timeline-results').textContent(), /Test dizisi/);
  await page.locator('#media-timeline-dialog [data-close]').click();
  await page.locator('#media-distribution-kind').selectOption('rating');
  assert.match(await page.locator('#media-distribution').textContent(), /9,5\/10/);
  await page.locator('#media-stats-period').selectOption('yearly');
  assert.equal(await page.locator('#media-chart button').count(),1);
  // Independent tabs share an offline guest archive. Neither tab may clobber an open edit.
  await page.locator('[data-panel=tv]').click();
  const sibling=await context.newPage();
  sibling.on('pageerror',error=>errors.push(error.message));
  await sibling.goto(origin+'/media.html');
  await sibling.waitForFunction(()=>document.querySelector('#media-sync').textContent.includes('Bu cihazda'));
  await sibling.locator('[data-panel=tv]').click();
  async function editSeries(tab,title){
    await tab.getByRole('button',{name:'Ayrıntılar · '+title,exact:true}).click();
    await tab.locator('#media-detail-actions').getByRole('button',{name:'Düzenle',exact:true}).click();
  }
  async function renameSeries(tab,title){
    await tab.locator('#media-title').fill(title);
    await tab.locator('#media-form button[type=submit]').click();
  }
  await editSeries(sibling,'Test dizisi');
  await renameSeries(sibling,'Yeni başlık');
  await page.waitForFunction(()=>document.querySelector('#media-list').textContent.includes('Yeni başlık'));
  await editSeries(page,'Yeni başlık');
  await editSeries(sibling,'Yeni başlık');
  await renameSeries(sibling,'Son başlık');
  await sibling.locator('#media-editor').waitFor({state:'hidden'});
  assert.equal(await page.locator('#media-title').inputValue(),'Yeni başlık');
  await renameSeries(page,'Eski kopya');
  await page.waitForFunction(()=>document.querySelector('#media-editor-error').textContent.includes('başka bir sekmede'));
  await page.locator('#media-editor [data-close]').click();
  await page.waitForFunction(()=>document.querySelector('#media-list').textContent.includes('Son başlık'));
  await sibling.close();

  await page.locator('a.media-switch').click();
  await page.waitForSelector('#main-title');
  assert.deepEqual(await readSaved(), booksBeforeMedia);
  // Both workspaces share the anthracite dark palette and browser color.
  await page.evaluate(()=>localStorage.setItem('okuma-rafi-tema','dark'));
  await page.reload();
  await page.waitForFunction(()=>document.documentElement.dataset.theme==='dark');
  assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--background').trim()),'#303234');
  assert.equal(await page.locator('meta[name=theme-color]').getAttribute('content'),'#303234');
  await page.locator('a.media-switch').click();
  await page.waitForFunction(()=>document.documentElement.dataset.area==='media'&&document.documentElement.dataset.theme==='dark');
  assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--background').trim()),'#303234');
  assert.equal(await page.locator('meta[name=theme-color]').getAttribute('content'),'#303234');
  await page.evaluate(()=>localStorage.setItem('okuma-rafi-tema','light'));
  await page.reload();
  await page.waitForFunction(()=>document.documentElement.dataset.theme==='light');
  assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--background').trim()),'#f0f4ed');
  await page.evaluate(()=>localStorage.removeItem('okuma-rafi-tema'));
  await page.emulateMedia({colorScheme:'dark'});
  await page.reload();
  await page.waitForFunction(()=>getComputedStyle(document.documentElement).getPropertyValue('--background').trim()==='#303234');
  assert.equal(await page.locator('meta[name=theme-color]').getAttribute('content'),'#303234');


  // Compare computed controls in both workspaces at phone and desktop widths.
  for(const width of [320,390,1100]){
    await page.setViewportSize({width,height:800});
    let reference;
    for(const media of [false,true]){
      await page.goto(origin+(media?'/media.html':'/'));
      await page.waitForSelector('.intro-actions button[aria-expanded=false]');
      if(media)await page.waitForFunction(()=>document.querySelector('#media-sync').textContent.includes('Bu cihazda'));
      const search=page.locator('.intro-actions button').first();
      await search.click();
      assert.equal(await page.locator('.header-search-strip input:visible').count(),1);
      assert.equal(await page.locator('.header-search-strip input:visible').evaluate(e=>e===document.activeElement),true);
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('.header-search-strip').isVisible(),false);
      await page.locator('.intro-actions .primary').click();
      const finder=page.locator(media?'#media-finder':'#finder');
      await finder.waitFor({state:'visible'});
      const sizes=await page.evaluate(()=>{
        const read=sel=>{const e=document.querySelector(sel),s=getComputedStyle(e);return [s.width,sel==='.page-tabs'?s.minHeight:s.height,s.fontSize,s.borderRadius,s.padding];};
        return ['.intro-actions .quiet','.intro-actions .primary','.page-tabs','dialog[open] .search-form input','dialog[open] .search-form button','dialog[open] .manual-action','dialog[open] .dialog-close'].map(read);
      });
      if(!media)reference=sizes;else assert.deepEqual(sizes,reference);
      // Navigation labels may wrap to different row heights on different fonts.
      assert.ok(await page.locator('.page-tabs').evaluate(nav => {
        const bounds = nav.getBoundingClientRect();
        return [...nav.querySelectorAll('button')].every(button => {
          const box = button.getBoundingClientRect();
          return box.left >= bounds.left && box.right <= bounds.right && box.height >= 44
            && button.scrollWidth <= button.clientWidth + 1;
        });
      }));
      assert.ok(await finder.evaluate(d=>d.scrollWidth<=d.clientWidth));
      await finder.locator('.manual-action').click();
      const editor=page.locator(media?'#media-editor':'#editor');
      await editor.waitFor({state:'visible'});
      assert.ok(await editor.evaluate(d=>d.querySelector('.dialog-body').scrollWidth<=d.querySelector('.dialog-body').clientWidth+1));
      await editor.locator('.dialog-close').click();
      await page.locator('.user-toggle').click();
      await page.locator('#backup-open').click();
      await page.locator(media?'#media-backup':'#backup').waitFor({state:'visible'});
      await page.keyboard.press('Escape');
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }
  }
  assert.deepEqual(errors, []);
  console.log('Browser migration, persistence, offline launch and save: passed');
} finally {
  await browser?.close();
  server.kill();
}
