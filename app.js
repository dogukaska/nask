import {bindHeaderSearch} from './header-search.js?v=2';
import {readingAnnual,renderAnnual,loadCulture} from './annual-insights.js?v=2';
import {cachedSearch,renderWindow,debounce} from './performance.js?v=1';
import {bindRating} from './rating.js?v=1';
import {openStory} from './story-card.js?v=2';
import {unifiedSearch,quickProgress,authorBooks,seriesTags,seriesBooks,timeline,quoteKey,exportQuotes,initialLetter} from './workspace-tools.js?v=20261222';
import {matchesSearch} from './library-tools.js?v=20261219';
import {quoteEntries, quoteBookOptions, quoteSelectionForOwned, writeQuote, removeQuote} from './quote-tools.js?v=20261220';
import { classificationText, formatQuotes, parseQuotes } from './book-details.js?v=20261211';
import { renderInsights, tagOptions } from './insights.js?v=20261237';
import { readStoredLibrary, storeLibrary } from './library-storage.js?v=20261212';
import { setupInventory } from './inventory.js?v=20261226';
import { blankLibrary, finishDates, pauseDates, readingDates, readingRuns, startReadingSession, lastPage, readLibrary, saveBook, states, today, totalReadPages, yearStats } from './model.js?v=20261237';
import { canonicalIsbn, localBookMatches, safeCover, searchKey } from './inventory-model.js?v=20261217';
import { findReadingCovers, searchBookCatalogs, searchEditions } from './catalog.js?v=20261217';
import { setupUserMenu } from './user-menu.js?v=20261211';
import { setupAccount } from './account.js?v=20261211';
import { createSync } from './sync.js?v=20261236';
import { importReadingBooks, readReadingCsv } from './reading-csv.js?v=20261224';
import { readAccountCache, writeAccountCache } from './account-cache.js?v=20261236';

import { bindDeviceCoverEditor, readDeviceCover, legacyDeviceCovers } from './device-cover.js?v=20261211';
import { bindShelf } from './shelf.js?v=20261211';

const $ = id => document.getElementById(id);
const bookRating = bindRating($('book-rating'));
const guestKey = 'okuma-rafi-v1';
let storageKey = guestKey;
const currentYear = today().slice(0, 4);
const amount = new Intl.NumberFormat('tr-TR');
const percent = new Intl.NumberFormat('tr-TR', { style: 'percent' });
const dayLabel = new Intl.DateTimeFormat('tr-TR', { timeZone: 'UTC' });
const bookColors = ['#2f5b61', '#854435', '#475577', '#6d4a68', '#426347',
  '#785c32', '#315778', '#753e50', '#4f625a', '#66513e'];
const closeUserMenu = setupUserMenu($('user-control'));
let library = blankLibrary();
let base = blankLibrary();
let year = currentYear;
let editing;
let controller;
let searchResults = [];
let noticeTimer;
let storageProblem = false;
let storageRaw;
let loadingStorage = false;
const defaultStatusFilter = 'finished';
let statusFilter = defaultStatusFilter;
let pendingSpine;
let readingPanel='books', quoteSelection=null, quoteReference=null;
async function loadStorage() {
  const key = storageKey;
  loadingStorage = true;
  try {
    const raw = await readStoredLibrary(key);
    if (key !== storageKey) return;
    storageRaw = raw;
    storageProblem = false;
    library = blankLibrary();
    base = blankLibrary();
    if (storageRaw) {
      const data = JSON.parse(storageRaw);
      if (storageKey === guestKey) library = readLibrary(data);
      else ({ library, base } = readAccountCache(data));
    }
  } catch { if (key === storageKey) storageProblem = true; }
  finally { if (key === storageKey) loadingStorage = false; }
}
await loadStorage();

const editDialogs = ['editor', 'finder', 'goal-dialog', 'backup', 'reading-import', 'sync-conflict', 'owned-editor', 'shelf-editor', 'shelf-manage', 'account-dialog', 'book-detail', 'bulk-dialog', 'duplicates-dialog', 'metadata-dialog', 'quote-editor', 'quick-progress', 'workspace-profile', 'timeline-dialog', 'quote-export', 'owned-filters-dialog', 'owned-actions-dialog'];
const sync = createSync({
  read: () => ({ key: storageKey, raw: storageRaw, library, base }),
  async store(snapshot, next, remote) {
    if (snapshot.key !== storageKey || snapshot.raw !== storageRaw) return false;
    const changed = JSON.stringify(next) !== JSON.stringify(library);
    // Keep the object bound to the annual summary on a base-only sync.
    if (!await writeLibrary(changed ? next : library, remote)) return false;
    if (changed) render();
    return true;
  },
  ready: () => !loadingStorage && !storageProblem && !editDialogs.some(id => $(id).open),
  report: message => { $('sync-status').textContent = message; },
  showConflicts(conflicts) {
    $('sync-review').hidden = !conflicts.length;
    $('sync-conflict-list').replaceChildren(...conflicts.map(({ label }) => make('li', label)));
  },
});

function make(tag, value, className) {
  const node = document.createElement(tag);
  if (value) node.textContent = value;
  if (className) node.className = className;
  return node;
}
function action(value, callback, className = 'quiet') {
  const node = make('button', value, className);
  node.type = 'button';
  node.addEventListener('click', callback);
  return node;
}
function notice(message) {
  const node = $('notice');
  node.textContent = message;
  node.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { node.hidden = true; }, 5500);
}
async function writeLibrary(next, remote = base, forceBackup=false) {
  const key = storageKey;
  const expected = storageRaw ?? null;
  const serialized = storageKey === guestKey ? JSON.stringify(next) : writeAccountCache(next, remote);
  if (!await storeLibrary(key, expected, serialized,{suffix:forceBackup?":before-restore":":checkpoint",date:today(),force:forceBackup})) return false;
  if (key !== storageKey) return false;
  storageRaw = serialized;
  library = next;
  base = remote;
  if (serialized !== expected) try { localStorage.setItem(key + ":changed", crypto.randomUUID()); } catch {}
  return true;
}
async function commit(next, forceBackup=false) {
  try {
    if (loadingStorage) throw new Error('Kitaplık yükleniyor. Biraz sonra tekrar dene.');
    if (storageProblem) throw new Error('Kayıtlar açılamadı. Yedeğini yükleyerek geri dönebilirsin.');
    if (!await writeLibrary(next,base,forceBackup)) throw new Error('Kitaplık başka bir sekmede değişti. Sayfayı yenile.');
    sync.refresh(true);
  } catch (error) {
    throw new Error(error.name === 'QuotaExceededError' ? 'Tarayıcıda kayıt için yer kalmadı.' : error.message);
  }
}

async function migrateDeviceCovers() {
  const key = storageKey;
  try {
    const [reading, owned] = await Promise.all([legacyDeviceCovers(key + ':reading'), legacyDeviceCovers(key)]);
    if (key !== storageKey || loadingStorage || storageProblem) return;
    const migrate = (books, covers) => books.map(book => {
      const image = covers.get(book.id);
      return !Object.hasOwn(book, 'customCover') && image ? { ...book, customCover: image } : book;
    });
    if (editDialogs.some(id => $(id).open)) return;
    const next = readLibrary({ ...library, books: migrate(library.books, reading), owned: migrate(library.owned, owned) });
    if (JSON.stringify(next) !== JSON.stringify(library)) {
      await commit(next);
      render();
    }
  } catch { notice('Eski cihaz kapakları taşınamadı; cihazdaki kopyalar korundu.'); }
}

const unavailableCovers = new Map();
function colorFor(book) {
  let hash = 0;
  for (const character of book.id || book.title) hash = (Math.imul(hash, 31) + character.codePointAt(0)) >>> 0;
  return hash % bookColors.length;
}
function cover(book, className = 'cover', color = colorFor(book)) {
  const jacket = make('span', '', 'book-cover ' + className);
  jacket.setAttribute('aria-hidden', 'true');
  jacket.style.setProperty('--book-color', bookColors[color]);
  const design = make('span', '', 'cover-design');
  design.toggleAttribute('data-long-title', book.title.length > 30);
  design.append(make('span', book.title, 'cover-title'));
  if (book.author) design.append(make('span', book.author, 'cover-author'));
  jacket.append(design);
  const url = safeCover(book.cover);
  if (url && (book.id === undefined || unavailableCovers.get(book.id) !== url)) {
    const image = make('img');
    image.alt = '';
    image.loading = 'lazy';
    image.referrerPolicy = 'no-referrer';
    image.className = 'cover-photo';
    const failed = () => {
      image.remove();
      if (book.id) unavailableCovers.set(book.id, url);
    };
    image.addEventListener('error', failed, { once: true });
    image.addEventListener('load', () => {
      if (image.naturalWidth < 16 || image.naturalHeight < 20) failed();
      else image.classList.add('ready');
    }, { once: true });
    const address = new URL(url);
    if (address.origin === 'https://covers.openlibrary.org') address.searchParams.set('default', 'false');
    image.src = address.href;
    jacket.append(image);
  }
  return jacket;
}
const coverPreview = $('cover-preview');
async function openCoverPreview(book, thumbnail, localCover) {
  const frame = $('cover-preview-frame');
  const jacket = cover({ ...book, cover: '' }, 'cover-preview-jacket');
  const photo = thumbnail.querySelector('.cover-photo.ready:last-child');
  const ratio = photo ? Math.max(.45, Math.min(1.65, photo.naturalWidth / photo.naturalHeight)) : 2 / 3;
  coverPreview.style.setProperty('--cover-ratio', ratio);
  coverPreview.setAttribute('aria-label', book.title + ' kitap kapağı');
  if (photo) jacket.append(photo.cloneNode());
  frame.replaceChildren(jacket);
  const start = thumbnail.getBoundingClientRect();
  coverPreview.showModal();
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const end = frame.getBoundingClientRect();
    frame.animate([
      { transform: `translate(${start.left - end.left}px, ${start.top - end.top}px)
        scale(${start.width / end.width}, ${start.height / end.height})` },
      { transform: 'none' },
    ], { duration: 290, easing: 'cubic-bezier(.22, .76, .3, 1)' });
  }

  const savedCover = await localCover;
  if (!coverPreview.open || jacket.parentNode !== frame) return;
  if (savedCover) {
    jacket.querySelector('img')?.remove();
    jacket.append(deviceCoverImage(savedCover));
    return;
  }
  const url = safeCover(book.cover);
  if (!url) return;
  const original = new URL(url);
  const large = new URL(url);
  if (original.origin === 'https://covers.openlibrary.org') {
    original.searchParams.set('default', 'false');
    large.searchParams.set('default', 'false');
    large.pathname = large.pathname.replace(/-[SM](?=\.[a-z]+$)/i, '-L');
  } else if (original.origin === 'https://img.kitapyurdu.com') {
    large.pathname = large.pathname.replace(/\/wi:(\d+)\//, (size, width) => width < 600 ? '/wi:600/' : size);
  } else if (/^image0[1-9]\.idefix\.com$/.test(original.hostname)) {
    large.pathname = large.pathname.replace(/^\/resize\/(\d+)\/0\//, (size, width) => width < 600 ? '/resize/600/0/' : size);
  }
  const image = make('img', '', 'cover-photo ready');
  image.alt = '';
  image.referrerPolicy = 'no-referrer';
  const useOriginal = () => {
    if (!photo && jacket.parentNode === frame && image.src !== original.href) image.src = original.href;
  };
  image.addEventListener('error', useOriginal);
  image.addEventListener('load', () => {
    if (jacket.parentNode !== frame) return;
    if (image.naturalWidth < 16 || image.naturalHeight < 20) useOriginal();
    else {
      jacket.querySelector('img')?.remove();
      jacket.append(image);
    }
  });
  image.src = large.href;
}
coverPreview.addEventListener('click', event => {
  if (event.target === coverPreview) coverPreview.close();
});
coverPreview.addEventListener('close', () => {
  if (coverPreview.open) return;
  const frame = $('cover-preview-frame');
  frame.getAnimations().forEach(animation => animation.cancel());
  frame.replaceChildren();
});
function deviceCoverImage(src) {
  const image = make('img', '', 'cover-photo ready');
  image.alt = '';
  image.src = src;
  return image;
}
function listRow(book, description, label, click, symbol, loadDeviceCover) {
  const item = make('li', '', 'book-row');
  const copy = make('div', '', 'book-copy');
  copy.append(make('strong', book.title));
  if (description) copy.append(make('span', description, 'muted'));
  const button = action(symbol ? '' : label, click, symbol ? 'quiet icon-action' : 'quiet');
  button.setAttribute('aria-label', label + ' · ' + book.title);
  if (symbol) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const use = document.createElementNS(svg.namespaceURI, 'use');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('aria-hidden', 'true');
    use.setAttribute('href', symbol);
    svg.append(use);
    button.append(svg);
    button.title = label;
  }
  const jacket = cover(book);
  if (loadDeviceCover) {
    const localCover = Object.hasOwn(book, "customCover") ? Promise.resolve(book.customCover) : loadDeviceCover().catch(() => undefined);
    localCover.then(src => { if (src) jacket.append(deviceCoverImage(src)); });
    const preview = action('', () => openCoverPreview(book, jacket, localCover), 'cover-preview-trigger');
    preview.setAttribute('aria-label', 'Kapağı büyüt · ' + book.title);
    preview.setAttribute('aria-haspopup', 'dialog');
    preview.append(jacket);
    item.append(preview);
  } else item.append(jacket);
  item.append(copy, button);
  return item;
}
let editDetail;
function showBookDetail(book, edit) {
  const body=$('detail-body');body.replaceChildren();
  const head=make('div','','detail-header');
  const jacket=cover(book,'detail-cover');
  const scope=book.status?readingCoverScope():storageKey;
  (Object.hasOwn(book,'customCover')?Promise.resolve(book.customCover):readDeviceCover(scope,book.id)).then(src=>{if(src)jacket.append(deviceCoverImage(src));}).catch(()=>{});
  const content=make('div','','detail-info');
  content.append(make('h3',book.title));
  if(book.author)content.append(action(book.author,()=>{$('book-detail').close();openProfile(book.author,authorBooks(library,book.author));},'book-title-link'));
  if(book.publisher)content.append(make('p',book.publisher,'muted'));
  content.append(make('p',[book.pages?amount.format(book.pages)+' sayfa':'',book.shelf,classificationText(book),book.isbn?'ISBN '+book.isbn:''].filter(Boolean).join(' · '),'muted'));
  if(book.rating)content.append(make('p','Puan: '+book.rating+'/5'));
  if (book.status) content.append(make('p', states[book.status] + ' · ' + amount.format(totalReadPages(book)) + ' okunan sayfa', 'muted'));
  for (const tag of seriesTags(book)) {
    content.append(action(tag, () => { $('book-detail').close(); openProfile(tag, seriesBooks(library, tag)); }, 'book-title-link'));
  }
  head.append(jacket, content);
  body.append(head);

  const sections = make('div', '', 'book-editor-sections detail-sections');
  const detailSections = [
    ['Notlar', book.notes],
    ['Değerlendirme', book.review],
    ['Alıntılar', (book.quotes ?? []).map(quote => (quote.page ? 's. ' + quote.page + ' · ' : '') + quote.text).join('\n\n')],
    ['Okuma geçmişi', book.status && (finishDates(book).join(' · ') || 'Henüz bitirme tarihi yok.')],
  ];
  for (const [heading, value] of detailSections) {
    if (!value) continue;
    const details = make('details', '', 'book-extra');
    details.append(make('summary', heading), make('p', value));
    sections.append(details);
  }
  if (sections.childElementCount) body.append(sections);

  const detailActions = $('detail-actions');
  detailActions.replaceChildren();
  if (book.status === 'reading') {
    detailActions.append(action('Sayfa güncelle', () => { $('book-detail').close(); openProgress(book); }, 'quiet'));
  }
  detailActions.append(action('Alıntı ekle', () => {
    $('book-detail').close();
    openQuoteEditor(book.status ? { source: 'reading', book } : quoteSelectionForOwned(library, book));
  }, 'quiet'));
  if(book.status==='finished') detailActions.append(action('Hikâye görseli',()=>{const key=storageKey;return openStory({title:book.title,subtitle:book.author,label:'Okuduğum kitap',rating:book.rating?book.rating+'/5':'',poster:safeCover(book.cover)},()=>key===storageKey&&$('book-detail').open).catch(()=>notice('Hikâye görseli oluşturulamadı.'));},'quiet'));
  editDetail=edit;$('book-detail').showModal();
}
$('detail-edit').onclick=()=>{$('book-detail').close();editDetail?.();};
function openWorkspaceBook(entry) {
  if(entry.source==='quote'){openQuoteEditor({source:'reading',book:entry.book},entry.quote);return;}
  showBookDetail(entry.book,()=>entry.source==='owned'?inventory.edit(entry.book):openEditor(entry.book));
}
function openProfile(title,entries){
  $('profile-title').textContent=title;
  $('profile-summary').textContent=entries.filter(e=>e.source==='owned').length+' kütüphane kaydı · '+entries.filter(e=>e.source==='reading').length+' okuma kaydı';
  const target=$('profile-results');target.replaceChildren();
  for(const entry of entries){
    const button=action('',()=>{$('workspace-profile').close();openWorkspaceBook(entry);},'workspace-result');
    button.append(make('strong',entry.book.title),make('span',[entry.source==='owned'?'Kütüphanem':states[entry.book.status],entry.book.publisher,entry.book.quotes?.length?entry.book.quotes.length+' alıntı':''].filter(Boolean).join(' · '),'muted'));target.append(button);
    for(const [index,q] of (entry.book.quotes??[]).entries()){
      const quote=action(q.text,()=>{$('workspace-profile').close();openWorkspaceBook({...entry,source:'quote',quote:{...q,index,bookId:entry.book.id}});},'workspace-result profile-quote');target.append(quote);
    }
  }
  $('workspace-profile').showModal();
}
function renderTimeline(){
  const target=$('timeline-results'),selected=$('timeline-year').value;target.replaceChildren();
  const events=timeline(library).filter(e=>!selected||e.date.startsWith(selected));
  for(const event of events){
    const button=action('',()=>{$('timeline-dialog').close();openWorkspaceBook({source:'reading',book:event.book});},'workspace-result');
    button.append(make('strong',event.book.title),make('span',dayLabel.format(new Date(event.date))+' · '+event.label,'muted'));target.append(button);
  }
  if(!events.length)target.append(make('p','Bu dönemde tarihli kayıt yok.','muted'));
}
$('timeline-open').onclick=()=>{
  const years=[...new Set(timeline(library).map(e=>e.date.slice(0,4)))];
  $('timeline-year').replaceChildren(new Option('Tüm yıllar',''),...years.map(y=>new Option(y,y)));
  renderTimeline();$('timeline-dialog').showModal();
};
$('timeline-year').onchange=renderTimeline;
function renderGlobalSearch() {
  const target=$('global-results'),query=$('global-search-query').value.trim();target.replaceChildren();
  if(!query)return;
  const results=unifiedSearch(library,query);
  for(const entry of results){
    const button=action('',()=>{headerSearch.close();openWorkspaceBook(entry);},'workspace-result');
    button.append(make('strong',entry.book.title),make('span',[entry.book.author,entry.source==='quote'?'Alıntı · '+entry.quote.text:entry.source==='owned'?'Kütüphanem':'Okuma Listem'].filter(Boolean).join(' · '),'muted'));target.append(button);
  }
  if(!results.length)target.append(make('p','Sonuç bulunamadı.','muted'));
}
const headerSearch=bindHeaderSearch($('global-search-open'),$('book-header-search'),[$('global-search-query'),$('library-query'),$('quotes-query'),$('owned-search')]);
function updateHeaderSearch(){
 const field=!$('stats-view').hidden?null:!$('shelf-view').hidden?$('global-search-query'):!$('owned-view').hidden?$('owned-search'):$(readingPanel==='quotes'?'quotes-query':'library-query');
 headerSearch.show(field);
 $('global-results').hidden=field!==$('global-search-query');
 if(!$('global-results').hidden)renderGlobalSearch();
}
$('global-search-query').oninput=renderGlobalSearch;
let progressBookId;
function openProgress(book){
  progressBookId=book.id;$('progress-book').textContent=book.title+' · '+lastPage(book)+(book.pages?' / '+book.pages:'')+' sayfa';
  const input=$('progress-page');input.value=lastPage(book);input.min=lastPage(book);input.max=book.pages??100000;
  $('progress-error').hidden=true;$('quick-progress').showModal();input.focus();input.select();
}
$('progress-form').onsubmit=async event=>{
  event.preventDefault();const button=event.submitter;if(button.disabled)return;button.disabled=true;
  try{await commit(quickProgress(library,progressBookId,$('progress-page').value));$('quick-progress').close();render();notice('Okuma ilerlemesi kaydedildi.');}
  catch(e){$('progress-error').textContent=e.message;$('progress-error').hidden=false;}finally{button.disabled=false;}
};
function updateReadingPanel() {
  for(const panel of ['books','quotes']){
    $('reading-'+panel+'-panel').hidden=readingPanel!==panel;
    $('reading-'+panel+'-tab').setAttribute('aria-pressed',String(readingPanel===panel));
  }
  const label=!$('books-view').hidden&&readingPanel==='quotes'?'Alıntı ekle':'Kitap ekle';
  $('add').setAttribute('aria-label',label);$('add').title=label;
  updateHeaderSearch();
  if(!$('books-view').hidden)(readingPanel==='quotes'?renderQuotes:renderBookList)();
}
for(const panel of ['books','quotes'])$('reading-'+panel+'-tab').onclick=()=>{readingPanel=panel;updateReadingPanel();saveReadingPreferences();};
let favoritesOnly=false;
function readFavorites(){try{return new Set(JSON.parse(localStorage.getItem(storageKey+':quote-favorites')||'[]'));}catch{return new Set();}}
function visibleQuotes(){
  const quotes=quoteEntries(library,$('quotes-query').value);
  if(!favoritesOnly)return quotes;
  const favorites=readFavorites();return quotes.filter(q=>favorites.has(quoteKey(q)));
}
function toggleFavorite(q){
  const set=readFavorites(),key=quoteKey(q);
  if(set.has(key))set.delete(key);else set.add(key);
  try{localStorage.setItem(storageKey+':quote-favorites',JSON.stringify([...set]));renderQuotes();}catch{notice('Favori bu cihazda kaydedilemedi.');}
}
$('quote-favorites').onclick=()=>{favoritesOnly=!favoritesOnly;$('quote-favorites').setAttribute('aria-pressed',String(favoritesOnly));renderQuotes();};
$('quote-export-open').onclick=()=>{if(!visibleQuotes().length){notice('İndirilecek alıntı yok.');return;}$('quote-export').showModal();};
function downloadQuotes(markdown){
  const data=exportQuotes(visibleQuotes(),markdown),url=URL.createObjectURL(new Blob([data],{type:'text/plain;charset=utf-8'}));
  const link=make('a');link.href=url;link.download='nask-alintilar-'+today()+(markdown?'.md':'.txt');link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);$('quote-export').close();
}
$('quote-export-txt').onclick=()=>downloadQuotes(false);
$('quote-export-md').onclick=()=>downloadQuotes(true);
function renderQuotes() {
  const target=$('quote-results');target.replaceChildren();
  const quotes=visibleQuotes(),favorites=readFavorites();
  $('quote-count').textContent=amount.format(quotes.length)+' alıntı';
  if(!quotes.length)target.append(make('p',$('quotes-query').value?'Aramana uygun alıntı yok.':'Henüz alıntın yok. + ile ilk alıntını ekle.','muted'));
  for(const q of quotes){
    const section=make('article','','quote-row');
    const source=action(q.book.title,()=>showBookDetail(q.book,()=>openEditor(q.book)),'quote-source');
    section.append(source,make('p',[q.book.author,q.page?'s. '+q.page:''].filter(Boolean).join(' · '),'muted'),make('p',q.text,'quote-text'));
    const actions=make('div','','quote-actions');
    const favorite=action(favorites.has(quoteKey(q))?'★':'☆',()=>toggleFavorite(q),'quiet');favorite.setAttribute('aria-label','Favori alıntı');favorite.setAttribute('aria-pressed',String(favorites.has(quoteKey(q))));actions.append(favorite,action('Düzenle',()=>openQuoteEditor({source:'reading',book:q.book},q)),
      action('Kopyala',async()=>{try{await navigator.clipboard.writeText(q.text);notice('Alıntı kopyalandı.');}catch{notice('Kopyalanamadı. Metni seçerek kopyalayabilirsin.');}}),
      action('Sil',async()=>{if(!confirm('Bu alıntı silinsin mi?'))return;try{await commit(removeQuote(library,q));renderQuotes();notice('Alıntı silindi.');}catch(e){notice(e.message);}}));
    section.append(actions);target.append(section);
  }
}
function renderQuoteOptions() {
  const target=$('quote-book-options');target.replaceChildren();
  const query=$('quote-book-query').value.trim();
  target.hidden=!query;
  if(!query)return;
  const options=quoteBookOptions(library,query);
  if(!options.length)target.append(make('p','Kitap bulunamadı.','muted'));
  for(const option of options){
    const b=option.book,button=action('',()=>{selectQuoteBook(option);$('quote-text').focus();},'quote-option');
    button.append(make('strong',b.title),make('span',[b.author,b.publisher,option.source==='reading'?states[b.status]:'Kütüphanem'].filter(Boolean).join(' · '),'muted'));target.append(button);
  }
}
function selectQuoteBook(option) {
  quoteSelection=option;
  $('quote-book-picker').hidden=!!option;$('quote-selected').hidden=!option;
  $('quote-owned-hint').hidden=option?.source!=='owned';
  $('quote-book-change').hidden=!!quoteReference;
  if(option){$('quote-book-options').replaceChildren();$('quote-selected-title').textContent=option.book.title;$('quote-selected-meta').textContent=[option.book.author,option.book.publisher].filter(Boolean).join(' · ');}
  else renderQuoteOptions();
}
function openQuoteEditor(option=null,ref=null) {
  quoteReference=ref; $('quotes-title').textContent=ref?'Alıntıyı düzenle':'Alıntı ekle';
  $('quote-book-query').value='';$('quote-text').value=ref?.text||'';$('quote-page').value=ref?.page??'';
  $('quote-error').hidden=true;selectQuoteBook(option);$('quote-editor').showModal();
  $(option?'quote-text':'quote-book-query').focus();
}
$('quote-book-change').onclick=()=>{$('quote-book-query').value='';selectQuoteBook(null);$('quote-book-query').focus();};
$('quote-book-query').addEventListener('input',renderQuoteOptions);
$('quotes-query').addEventListener('input',renderQuotes);
$('quote-form').addEventListener('submit',async event=>{
  event.preventDefault();const button=$('quote-save');if(button.disabled)return;button.disabled=true;
  try{const ref=quoteReference,key=storageKey,data={text:$('quote-text').value,page:$('quote-page').value};
    await commit(writeQuote(library,quoteSelection,data,ref));
    if(ref&&key===storageKey){const favorites=readFavorites(),old=quoteKey(ref);if(favorites.has(old)){favorites.delete(old);favorites.add(quoteKey({bookId:ref.bookId,text:data.text.trim(),page:data.page===''?null:Number(data.page)}));try{localStorage.setItem(key+':quote-favorites',JSON.stringify([...favorites]));}catch{}}}
    $('quote-editor').close();render();notice('Alıntı kaydedildi.');}
  catch(e){$('quote-error').textContent=e.message;$('quote-error').hidden=false;}
  finally{button.disabled=false;}
});
const readingCoverScope = () => storageKey + ':reading';
const readingCoverEditor = bindDeviceCoverEditor($('book-form'), $('book-cover-fields'), readingCoverScope, safeCover);
function libraryRow(book) {
  const page = lastPage(book);
  const progress = book.pages ? amount.format(page) + ' / ' + amount.format(book.pages) + ' sayfa'
    : page ? amount.format(page) + ' sayfa' : '';
  const dated = finishDates(book).length;
  const status = book.readTwice || (book.status === 'finished' && finishDates(book).length>1) ? 'Birden fazla okudum' : states[book.status];
  const date = book.pausedOn || book.finishedOn;
  const dateLabel = date ? dayLabel.format(new Date(date)) : '';
  const note = book.readTwice && dated < 2 ? (dated ? 'Bir okumanın tarihi eksik' : 'Bitirme tarihleri eksik') : '';
  const row=listRow(book, [book.author, status, dateLabel, note, progress, classificationText(book), book.rating ? book.rating + '/5' : ''].filter(Boolean).join(' · '),
    'Kitabı düzenle', () => openEditor(book), '#i-pencil', () => readDeviceCover(readingCoverScope(), book.id));
  if(book.status==='reading')row.append(action('Sayfa',()=>openProgress(book),'quiet'));
  const titleNode=row.querySelector('.book-copy strong');titleNode.replaceWith(action(book.title,()=>showBookDetail(book,()=>openEditor(book)),'book-title-link'));return row;
}
const inventory = setupInventory({
  getLibrary: () => library, getScope: () => storageKey, commit, listRow, notice,
  showDetail: showBookDetail,
  isReading: () => $('owned-view').hidden, onReadingScan: openEditor,
});
function localSearch(query) {
  const reading = $('owned-view').hidden;
  const fromOwned = localBookMatches(library.owned, query, 12).map(book => ({
    ...book, id: reading ? undefined : book.id, source: 'Kütüphanem', local: true,
  }));
  const fromReading = localBookMatches(library.books, query, 12).map(book => ({
    ...book, id: reading ? book.id : undefined, source: 'Okuma Listem', local: true,
  }));
  return reading ? [...fromOwned, ...fromReading] : [...fromReading, ...fromOwned];
}
function chooseBook(book) {
  if ($('owned-view').hidden) openEditor(book);
  else inventory.edit(book);
}
function loadReadingPreferences(){
  let prefs={};try{prefs=JSON.parse(localStorage.getItem(storageKey+':reading-view')||'{}');}catch{}
  statusFilter=['','twice',...Object.keys(states)].includes(prefs.status)?prefs.status:defaultStatusFilter;
  readingPanel=prefs.panel==='quotes'?'quotes':'books';
  if([...$('reading-sort').options].some(o=>o.value===prefs.sort))$('reading-sort').value=prefs.sort;else $('reading-sort').value='recent';
  $('reading-tag').dataset.saved=prefs.tag||'';$('reading-letter').dataset.saved=prefs.letter||'';
  updateFilterTrigger();
}
function saveReadingPreferences(){try{localStorage.setItem(storageKey+':reading-view',JSON.stringify({panel:readingPanel,status:statusFilter,sort:$('reading-sort').value,tag:$('reading-tag').dataset.saved??$('reading-tag').value,letter:$('reading-letter').dataset.saved??$('reading-letter').value}));}catch{}}
const readingMatches=cachedSearch(b=>[b.title,b.author,b.publisher,b.isbn,classificationText(b)],(text,q)=>matchesSearch(text,q,true));
let readingLimit=100, readingQueryKey, readingOptionsBooks;
function renderBookList() {
  const books = library.books;
  const query = searchKey($('library-query').value);
  const optionsChanged=readingOptionsBooks!==books;readingOptionsBooks=books;
  if(optionsChanged)tagOptions($('reading-tag'), books);
  const letterControl=$('reading-letter'),selectedLetter=letterControl.dataset.saved??letterControl.value;
  if(optionsChanged)letterControl.replaceChildren(new Option('Tümü',''),...[...new Set(books.map(b=>initialLetter(b.title)).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'tr')).map(l=>new Option(l,l)));
  letterControl.value=[...letterControl.options].some(o=>o.value===selectedLetter)?selectedLetter:'';
  delete letterControl.dataset.saved;
  const tagControl=$('reading-tag');
  if(tagControl.dataset.saved!==undefined){if([...tagControl.options].some(o=>o.value===tagControl.dataset.saved))tagControl.value=tagControl.dataset.saved;delete tagControl.dataset.saved;}
  const tag = $('reading-tag').value;
  const filtered = statusFilter === 'twice' ? books.filter(book => book.readTwice || finishDates(book).length>1)
    : statusFilter ? books.filter(book => book.status === statusFilter) : books;
  const shown = filtered.filter(book => (!letterControl.value||initialLetter(book.title)===letterControl.value) && (!tag || (book.tags ?? []).some(t=>t.toLocaleLowerCase('tr')===tag)) && (!query || readingMatches(book,query)));
  $('books-status').textContent = [statusLabel(), amount.format(shown.length) + ' kitap'].filter(Boolean).join(' · ');
  $('empty-books').hidden = shown.length > 0;
  $('empty-books').textContent = !books.length ? 'Kitap ekleyerek okumalarını kaydetmeye başla.'
    : query ? 'Aramana uyan kitap bulunamadı.'
    : statusFilter === 'reading' ? 'Şu anda okuduğun bir kitap yok.' : 'Bu durumda kayıtlı kitap yok.';
  const mode=$('reading-sort').value;
  const title=(a,b)=>a.title.localeCompare(b.title,'tr');
  const ordered=[...shown];
  if(mode==='recent')ordered.reverse();
  else ordered.sort((a,b)=>mode==='author'?a.author.localeCompare(b.author,'tr')||title(a,b):mode==='pages'?(a.pages??Infinity)-(b.pages??Infinity)||title(a,b):mode==='rating'?(b.rating||0)-(a.rating||0)||title(a,b):title(a,b));
  const filterKey=JSON.stringify([storageKey,query,tag,letterControl.value,statusFilter,mode]);
  if(filterKey!==readingQueryKey){readingLimit=100;readingQueryKey=filterKey;}
  renderWindow($('books'),$('books-more'),ordered,libraryRow,readingLimit);
  saveReadingPreferences();
}
$('books-more').onclick=()=>{readingLimit+=100;renderBookList();};
$('library-query').addEventListener('input', debounce(renderBookList));
$('reading-tag').addEventListener('change', renderBookList);
$('reading-sort').addEventListener('change',renderBookList);
$('reading-letter').addEventListener('change',renderBookList);
let annualBookSource,annualBookRows;
function renderBookInsights(){
 renderInsights(library);
 const target=$('stats-annual'),selected=$('stats-year').value,scope=storageKey,current=library;
 if(annualBookSource!==library.books){annualBookSource=library.books;annualBookRows=readingAnnual(library.books);}
 renderAnnual(target,annualBookRows,selected,'book');
 const details=target.querySelector('[data-culture]'),result=details.querySelector('[data-culture-result]');
 result.textContent='';const load=()=>loadCulture(result,'book',scope,current,selected,()=>storageKey===scope&&library===current&&$('stats-year').value===selected&&!$('stats-view').hidden);
 details.ontoggle=()=>{if(details.open)void load();};if(details.open)void load();
}
$('stats-year').addEventListener('change',()=>renderBookInsights());
function renderGoal(id, current, target) {
  $(id + '-value').textContent = target ? amount.format(current) + ' / ' + amount.format(target) : '—';
  const meter = $(id + '-progress');
  const complete = Boolean(target && current >= target);
  meter.max = target || 1;
  meter.value = Math.min(current, target);
  const fraction = meter.value / meter.max;
  const row = $(id + '-meter');
  row.hidden = !target;
  row.style.setProperty('--goal-fill', fraction * 100 + '%');
  row.toggleAttribute('data-complete', complete);
  $(id + '-percent').textContent = complete ? 'Hedefe ulaştın' : percent.format(fraction);
}

function render(animated) {
  if (!$('shelf-view').hidden) renderGlobalSearch();
  if (animated) pendingSpine = animated;
  const arriving = $('shelf-view').hidden ? undefined : pendingSpine;
  if (arriving) pendingSpine = undefined;
  const years = new Set([currentYear, year, ...Object.keys(library.goals), ...Object.keys(library.pageGoals ?? {})]);
  for (const book of library.books) {
    for (const date of finishDates(book)) years.add(date.slice(0, 4));
    for (const date of [...pauseDates(book), ...readingDates(book)]) years.add(date.slice(0, 4));
  }
  $('year').replaceChildren(...[...years].sort().reverse().map(item => new Option(item, item)));
  $('year').value = year;
  const stats = yearStats(library, year);
  $('count').textContent = amount.format(stats.finished.length);
  $('paused-count').hidden = !stats.paused;
  $('paused-count').textContent = 'Yarıda bırakılan · ' + amount.format(stats.paused);
  $('all-books').textContent = 'Tüm yıllar · ' + amount.format(library.books.filter(book => book.status === 'finished' || finishDates(book).length).length);
  $('pages-read').textContent = stats.pages || !stats.missingPages ? amount.format(stats.pages) : '—';
  const allPages = library.books.reduce((sum, book) => sum + totalReadPages(book), 0);
  $('all-pages').textContent = 'Tüm yıllar · ' + (allPages || !library.books.some(book => book.finishedOn && !book.pages)
    ? amount.format(allPages) : '—');
  $('missing-pages').hidden = !stats.missingPages;
  $('missing-pages').textContent = amount.format(stats.missingPages) + ' kitabın sayfa bilgisi eksik';
  renderGoal('goal', stats.finished.length, stats.goal);
  renderGoal('page-goal', stats.pages, stats.pageGoal);
  const dateInYear = book => finishDates(book).find(date => date.startsWith(year + '-'));
  const finished = stats.finished.sort((a, b) => (a.shelfIndex ?? Infinity) - (b.shelfIndex ?? Infinity)
    || dateInYear(a).localeCompare(dateInYear(b)));
  $('empty-shelf').hidden = finished.length > 0;
  const shelf = $('shelf');
  shelf.toggleAttribute('data-overlap', finished.length > 3);
  let lastColor;
  if(!$('shelf-view').hidden)shelf.replaceChildren(...finished.map(book => {
    const item = make('li');
    const spine = make('button', '', 'spine' + (arriving === book.id ? ' arriving' : ''));
    spine.type = 'button';
    spine.dataset.bookId = book.id;
    spine.setAttribute('aria-keyshortcuts', 'Alt+ArrowLeft Alt+ArrowRight');
    spine.title = book.title;
    spine.setAttribute('aria-label', [book.title, book.author, book.readTwice ? 'Birden fazla okudum' : 'Okudum'].filter(Boolean).join(' · '));
    let color = colorFor(book);
    if (color === lastColor) color = (color + 1) % bookColors.length;
    lastColor = color;
    const jacket = cover(book, 'shelf-cover', color);
    (Object.hasOwn(book, "customCover") ? Promise.resolve(book.customCover) : readDeviceCover(readingCoverScope(), book.id)).then(src => {
      if (src) jacket.append(deviceCoverImage(src));
    }).catch(() => {});
    spine.append(jacket);
    item.append(spine);
    return item;
  }));
  if (!$('books-view').hidden) updateReadingPanel();
  if (!$('owned-view').hidden) inventory.render();
  if (!$('stats-view').hidden) renderBookInsights();
}
bindShelf($('shelf'), {
  open(id) {
    const book = library.books.find(book => book.id === id);
    if (book) openEditor(book);
  },
  async move(id, targetId) {
    const ids = [...$('shelf').querySelectorAll('[data-book-id]')].map(button => button.dataset.bookId);
    const from = ids.indexOf(id);
    const to = ids.indexOf(targetId);
    if (from < 0 || to < 0 || from === to) return;
    ids.splice(from, 1);
    ids.splice(to, 0, id);
    const ranks = new Map(ids.map((bookId, index) => [bookId, index]));
    try {
      await commit({ ...library, books: library.books.map(book => ranks.has(book.id)
        ? { ...book, shelfIndex: ranks.get(book.id) } : book) });
      render();
      $('shelf').querySelector('[data-book-id="' + CSS.escape(id) + '"]').focus({ preventScroll: true });
      notice('Raftaki sıra kaydedildi.');
    } catch (error) { notice(error.message); }
  },
});
function resetSearch() {
  controller?.abort();
  controller = undefined;
  $('results').replaceChildren();
  $('search-status').textContent = '';
  $('search-back').hidden = true;
}
function showResults(message) {
  $('search-back').hidden = true;
  $('search-status').textContent = message ?? (searchResults.length ? '' : 'Kitap bulunamadı. Başka bir ad dene veya elle ekle.');
  $('results').replaceChildren(...searchResults.map(book => {
    const ready = book.local || Boolean(book.edition);
    const description = [book.author, book.publisher, book.pages ? amount.format(book.pages) + ' sayfa' : '', book.source]
      .filter(Boolean).join(' · ');
    return listRow(book, description, ready ? 'Seç' : 'Baskıları gör', () => ready ? chooseBook(book) : openEditions(book));
  }));
}
async function catalogRequest(label, run, then) {
  controller?.abort();
  const request = new AbortController();
  controller = request;
  $('results').replaceChildren();
  $('search-status').textContent = label;
  try {
    const result = await run(request.signal);
    if (controller === request && $('finder').open) then(result);
  } catch (error) {
    if (controller === request && !request.signal.aborted) {
      $('search-status').textContent = error.message.startsWith('Kitap ') || error.message.startsWith('Katalog ')
        ? error.message : 'Kataloğa ulaşılamadı. Yeniden deneyebilir veya elle ekleyebilirsin.';
    }
  }
}
function openEditions(book) {
  $('search-back').hidden = false;
  catalogRequest('Baskılar aranıyor…', signal => searchEditions(book, signal), editions => {
    $('search-status').textContent = editions.length ? 'Yayınevi, ISBN veya sayfa sayısıyla kendi baskını seç.'
      : 'Bu kitap için baskı bilgisi bulunamadı.';
    const manual = listRow(book, 'Yayınevini ve sayfa sayısını istersen kendin girebilirsin.', 'Baskı seçmeden ekle',
      () => chooseBook(book));
    $('results').replaceChildren(...editions.map(row => listRow(row,
      [row.publisher, row.pages ? amount.format(row.pages) + ' sayfa' : 'Sayfa sayısı bilinmiyor', row.isbn].filter(Boolean).join(' · '),
      'Bu baskıyı seç', () => chooseBook(row))), manual);
  });
}
function editorFields() {
  const status = $('status').value;
  const finished = status === 'finished';
  const twice = finished && $('read-twice').checked;
  const automatic = finished && Number($('book-pages').value) > 0;
  $('read-twice-field').hidden = !finished;
  $('first-finish-field').hidden = !twice;
  $('first-finish').disabled = !twice;
  $('earlier-finish-field').hidden = !twice;
  $('earlier-finish').disabled = !twice;
  $('current-field').hidden = status === 'planned' || automatic;
  $('current-page').disabled = $('current-field').hidden;
  $('current-label').textContent = status === 'paused' ? 'Bıraktığın sayfa (isteğe bağlı)' : 'Okuduğum sayfa';
  $('date-field').hidden = status === 'planned';
  $('read-date').disabled = status === 'planned';
  $('date-label').textContent = twice ? 'Kayıtlı bitirme tarihi' : finished ? 'Bitiş tarihi'
    : status === 'paused' ? 'Yarıda bırakma tarihi' : 'İlerleme tarihi';
  $('book-hint').textContent = automatic ? 'Bittiğinde baskının toplam sayfası ilerlemene işlenir.'
    : status === 'planned' ? (editing.id && lastPage(editing) ? 'Önceki okuma ilerlemen saklanır.' : '')
    : status === 'paused' ? 'Boş bırakırsan yeni sayfa eklenmez. Toplam sayfa, baskının uzunluğudur.'
    : 'Ulaştığın sayfayı gir. Yıllık toplam yalnızca yeni okunan sayfalarla artar.';
}
let autoClearedPage=false, initialReadDate='', dateEdited=false;
$('read-date').addEventListener('input',()=>{dateEdited=true;});
$('current-page').addEventListener('input',()=>{autoClearedPage=false;});
function openEditor(book = {}) {
  const existing = book.id ? book : null;
  const match = !existing && library.books.find(row => (book.key && row.key === book.key)
    || (book.edition && row.edition === book.edition) || (book.isbn && row.isbn === book.isbn));
  if (match) {
    notice('Bu kitap zaten kitaplığında. Kaydını açtım.');
    openEditor(match);
    return;
  }
  if ($('finder').open) $('finder').close();
  editing = book;
  readingCoverEditor.open(book);
  $('editor-title').textContent = existing ? 'Kitabı düzenle' : 'Kitap ekle';
  $('book-title').value = book.title || '';
  $('author').value = book.author || '';
  $('publisher').value = book.publisher || '';
  $('book-isbn').value = book.isbn || '';
  $('status').value = book.status || 'planned';
  $('book-pages').value = book.pages ?? '';
  $('current-page').value = (existing && lastPage(existing)) || '';
  $('read-date').max = today();
  initialReadDate = book.finishedOn || book.pausedOn || (book.readTwice ? '' : today());
  $('read-date').value = initialReadDate;
  dateEdited=false;
  autoClearedPage=false;
  $('read-twice').checked = Boolean(book.readTwice);
  $('first-finish').max = today();
  $('first-finish').value = book.firstFinishedOn || '';
  $('earlier-finish').value = (book.earlierFinishedOn ?? []).join('\n');
  for (const key of ['genre','language','notes','review']) $('book-'+key).value=book[key] ?? '';
  bookRating.set(book.rating);
  $('book-tags').value=(book.tags ?? []).join(', ');
  $('book-quotes').value=formatQuotes(book.quotes);
  $('session-panel').hidden=!existing;
  $('new-session').hidden=!['finished','paused'].includes(book.status);
  $('session-history').replaceChildren(...(existing ? readingRuns(book).map((run,i)=>{
    const item=document.createElement('li');
    item.textContent=(i+1)+'. '+states[run.status]+' · '+lastPage(run)+' sayfa'+(run.finishedOn||run.pausedOn?' · '+(run.finishedOn||run.pausedOn):'');
    return item;
  }) : []));
  $('delete-book').hidden = !existing;
  $('book-error').hidden = true;
  editorFields();
  $('editor').showModal();
}

$('add').addEventListener('click', () => {
  if(!$('books-view').hidden&&readingPanel==='quotes'){openQuoteEditor();return;}
  resetSearch();
  $('owned-scan').hidden = false;
  searchResults = [];
  const query = $('query');
  query.value = '';
  $('finder').showModal();
  if (document.activeElement !== query) query.focus({ preventScroll: true });
});
$('finder').addEventListener('close', () => controller?.abort());
$('search-form').addEventListener('submit', event => {
  event.preventDefault();
  inventory.stopScan();
  const query = $('query').value.trim();
  if (query.length < 2) return;
  $('search-back').hidden = true;
  const local = localSearch(query);
  catalogRequest('Kataloglar aranıyor…', signal => searchBookCatalogs(query, signal), results => {
    searchResults = [...local, ...results];
    showResults();
  });
  if (local.length) {
    searchResults = local;
    showResults('Kataloglar aranıyor…');
  }
});
$('search-back').addEventListener('click', () => { controller?.abort(); showResults(); });
$('manual').addEventListener('click', () => {
  const query = $('query').value.trim();
  if (!$('owned-view').hidden) { inventory.manual(query); return; }
  let isbn;
  try { isbn = canonicalIsbn(query); } catch {}
  openEditor(isbn ? { isbn } : { title: query });
});
$('status').addEventListener('change', () => {
  const status=$('status').value;
  if (!dateEdited && editing.pausedOn) {
    $('read-date').value = status === 'paused' ? initialReadDate : today();
  }
  if (status === 'paused' && editing.finishedOn && editing.pages
      && $('current-page').valueAsNumber === lastPage(editing)) {
    $('current-page').value = '';
    autoClearedPage = true;
  } else if (status !== 'paused' && autoClearedPage) {
    $('current-page').value = lastPage(editing);
    autoClearedPage = false;
  }
  editorFields();
});
$('read-twice').addEventListener('change', editorFields);
$('book-pages').addEventListener('input', editorFields);
$('book-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (readingCoverEditor.busy()) return;
  try {
    const status = $('status').value;
    const enteredIsbn = $('book-isbn').value;
    const isbn = enteredIsbn === editing.isbn ? editing.isbn : canonicalIsbn(enteredIsbn);
    const next = saveBook(library, { ...editing, isbn, title: $('book-title').value, author: $('author').value,
      publisher: $('publisher').value, ...Object.fromEntries(['genre','language','tags','notes','review','rating'].map(k=>[k,$('book-'+k).value])), quotes:$('book-quotes').value===formatQuotes(editing.quotes)?editing.quotes:parseQuotes($('book-quotes').value), pages: $('book-pages').value, status,
      readTwice: $('read-twice').checked, firstFinishedOn: $('first-finish').disabled ? '' : $('first-finish').value,
      earlierFinishedOn: $('earlier-finish').disabled ? [] : $('earlier-finish').value.split(/\s+/).filter(Boolean),
      current: status === 'planned' ? 0 : $('current-page').value, date: $('read-date').disabled ? '' : $('read-date').value });
    const book = next.books.at(-1);
    const newSpine = book.finishedOn && !editing.finishedOn;
    if (!await readingCoverEditor.save(book.id, (customCover) => commit(customCover === undefined ? next : readLibrary({ ...next, books: next.books.map(row => row.id === book.id ? { ...row, customCover } : row) })))) return;
    if (newSpine) year = book.finishedOn.slice(0, 4);
    else if (book.pausedOn && book.pausedOn !== editing.pausedOn) year = book.pausedOn.slice(0, 4);
    $('editor').close();
    render(newSpine ? book.id : '');
    $('add').focus({ preventScroll: true });
    notice(newSpine ? 'Kitap rafına eklendi.' : 'Kitap kaydedildi.');
  } catch (error) {
    $('book-error').textContent = error.message;
    $('book-error').hidden = false;
  }
});
$('new-session').addEventListener('click', async ()=>{
  if (readingCoverEditor.busy() || !confirm('Kaydedilmiş okuma arşivlenecek. Kaydedilmemiş değişiklikler varsa önce Kaydet. Devam edilsin mi?')) return;
  try {
    const id=editing.id;
    await commit(startReadingSession(library,id));
    $('editor').close(); render(); openEditor(library.books.find(b=>b.id===id));
    notice('Yeni okuma oturumu başlatıldı.');
  } catch(error) { $('book-error').textContent=error.message; $('book-error').hidden=false; }
});
$('delete-book').addEventListener('click', async () => {
  if (readingCoverEditor.busy()) return;
  if (!confirm('Bu kitabı ve okuma ilerlemesini kaldırmak istiyor musun?')) return;
  try {
    const id = editing.id;
    await commit({ ...library, books: library.books.filter(book => book.id !== id) });
    $('editor').close();
    render();
  } catch (error) {
    $('book-error').textContent = error.message;
    $('book-error').hidden = false;
  }
});
$('year').addEventListener('change', event => { year = event.target.value; render(); $('year').focus(); });
const filterPanel = $('status-filter');
const filterTrigger = $('filter-trigger');
const filterOptions = $('filter-options');
function statusLabel() {
  return statusFilter === 'twice' ? 'Birden fazla okudum' : states[statusFilter];
}
function updateFilterTrigger() {
  const name = statusFilter ? 'Filtrele ve sırala · ' + statusLabel() : 'Filtrele ve sırala';
  filterTrigger.setAttribute('aria-label', name);
  filterTrigger.title = name;
  filterPanel.toggleAttribute('data-filtered', Boolean(statusFilter));
  for (const option of filterOptions.querySelectorAll('.filter-option')) option.setAttribute('aria-pressed', String(option.value === statusFilter));
}
for (const [value, label] of [['', 'Tümü'], ...Object.entries(states), ['twice', 'Birden fazla okudum']]) {
  const option = action(label, () => {
    statusFilter = value;
    updateFilterTrigger();
    filterPanel.open = false;
    filterTrigger.focus({ preventScroll: true });
    renderBookList();
  }, 'filter-option');
  option.value = value;
  filterOptions.insertBefore(option,filterOptions.querySelector('.reading-filter-controls'));
}
updateFilterTrigger();
const pageTabs = document.querySelectorAll('.page-tabs button');
for (const tab of pageTabs) {
  tab.addEventListener('click', () => {
    if (tab.getAttribute('aria-pressed') === 'true') return;
    filterPanel.open = false;
    for (const button of pageTabs) {
      button.setAttribute('aria-pressed', String(button === tab));
      $(button.getAttribute('aria-controls')).hidden = button !== tab;
    }
    const showBooks = !$('books-view').hidden;
    $('add').hidden = !$('stats-view').hidden;
    $('main-title').textContent = tab.textContent.trim();
    if (!$('owned-view').hidden) inventory.render();
    if (!$('stats-view').hidden) renderBookInsights();
    if (showBooks) {
      updateFilterTrigger();
      updateReadingPanel();
    } else {updateReadingPanel();if(!$('shelf-view').hidden)render();}
    window.scrollTo(0, 0);
  });
}
filterPanel.addEventListener('keydown', event => {
  if (event.key === 'Escape' && filterPanel.open) {
    event.preventDefault();
    filterPanel.open = false;
    filterTrigger.focus({ preventScroll: true });
  }
});
document.addEventListener('pointerdown', event => {
  if (filterPanel.open && !filterPanel.contains(event.target)) filterPanel.open = false;
});
filterPanel.addEventListener('focusout', event => {
  if (event.relatedTarget && !filterPanel.contains(event.relatedTarget)) filterPanel.open = false;
});
function positionFilter() {
  if (!filterPanel.open) return;
  const { top, bottom } = filterTrigger.getBoundingClientRect();
  const below = window.innerHeight - bottom;
  const above = top;
  const opensUp = filterOptions.scrollHeight + 16 > below && above > below;
  filterPanel.toggleAttribute('data-opens-up', opensUp);
  filterPanel.style.setProperty('--filter-panel-space', Math.max(0, (opensUp ? above : below) - 14) + 'px');
}
filterPanel.addEventListener('toggle', positionFilter);
window.addEventListener('resize', positionFilter);
$('goal-open').addEventListener('click', () => {
  $('goal-title').textContent = year + ' okuma hedefleri';
  $('goal-input').value = library.goals[year] ?? '';
  $('page-goal-input').value = library.pageGoals?.[year] ?? '';
  $('goal-dialog').showModal();
});
$('goal-form').addEventListener('submit', async event => {
  event.preventDefault();
  const submit = event.submitter ?? $('goal-form').querySelector('[type="submit"]');
  if (submit.disabled) return;
  submit.disabled = true;
  try {
    const goals = { ...library.goals };
    const pageGoals = { ...library.pageGoals };
    for (const [targets, input] of [[goals, 'goal-input'], [pageGoals, 'page-goal-input']]) {
      if ($(input).value) targets[year] = $(input).valueAsNumber;
      else delete targets[year];
    }
    await commit(readLibrary({ ...library, goals, pageGoals }));
    $('goal-dialog').close();
    render();
    notice('Okuma hedefleri güncellendi.');
  } catch (error) {
    $('goal-dialog').close();
    notice(error.message);
  } finally {
    submit.disabled = false;
  }
});
$('book-refresh').onclick=()=>{closeUserMenu();void refreshSync();};
$('reload-page').addEventListener('click', () => location.reload());
async function downloadCheckpoint(suffix){
 const key=storageKey;
 try{
  const raw=await readStoredLibrary(key+suffix);if(key!==storageKey)return;
  if(!raw){notice('Henüz otomatik yedek yok.');return;}
  const snapshot=JSON.parse(raw),parsed=snapshot.raw?JSON.parse(snapshot.raw):snapshot.library;
  const verified=readLibrary(parsed.library??parsed),url=URL.createObjectURL(new Blob([JSON.stringify(verified,null,2)],{type:'application/json'}));
  const link=make('a');link.href=url;link.download='nask-otomatik-'+snapshot.date+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }catch{notice('Otomatik yedek doğrulanamadı.');}
}
$('checkpoint-download').onclick=()=>downloadCheckpoint(':checkpoint');
$('restore-checkpoint-download').onclick=()=>downloadCheckpoint(':before-restore');
$('backup-open').addEventListener('click', () => {
  closeUserMenu();
  $('backup').showModal();
});
$('download').addEventListener('click', () => {
  if(loadingStorage){notice('Kitaplık henüz açılmadı.');return;}
  const blob = new Blob([storageProblem && storageRaw ? storageRaw : JSON.stringify(library, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = make('a');
  link.href = url;
  link.download = 'nask-' + today() + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
$('restore').addEventListener('click', () => $('backup-file').click());
$('backup-file').addEventListener('change', async event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  const targetKey = storageKey;
  if (/\.csv$/i.test(file.name) || (!/\.json$/i.test(file.name) && file.type === 'text/csv')) {
    await previewReadingCsv(file, targetKey);
    return;
  }
  try {
    if (file.size > 250_000_000) throw new Error('Yedek dosyası 250 MB sınırını aşıyor.');
    const next = readLibrary(JSON.parse(await file.text()));
    if (targetKey !== storageKey) return;
    if(!confirm('Yedek: '+next.books.length+' okuma kaydı, '+next.owned.length+' kütüphane kaydı, '+next.shelves.length+' raf.\nMevcut: '+library.books.length+' okuma kaydı, '+library.owned.length+' kütüphane kaydı.\nMevcut kitaplığın yerine geçecek'+(storageKey===guestKey?'':', diğer cihazlara da yansıyacak')+'. Önceki kopya cihazda saklanır. Devam edilsin mi?'))return;
    const wasProblem = storageProblem;
    try { if(targetKey!==storageKey)return;storageProblem = false; await commit(next,true); }
    catch (error) { storageProblem = wasProblem; throw error; }
    $('backup').close();
    render();
    notice('Kitaplık yedekten açıldı.');
  } catch (error) { $('backup').close(); notice(error instanceof SyntaxError ? 'Yedek dosyası okunamadı.' : error.message); }
});
let readingImport;
let coverLookup;
$('reading-import').addEventListener('close', () => coverLookup?.abort());
async function previewReadingCsv(file, targetKey) {
  try {
    if (file.size > 8 * 1024 * 1024) throw new Error('8 MB veya daha küçük bir CSV dosyası seç.');
    const parsed = readReadingCsv(await file.text());
    if (storageKey !== targetKey || !$('backup').open) return;
    if (!parsed.books.length) throw new Error(parsed.errors[0] || 'Aktarılacak okuma kaydı bulunamadı.');
    readingImport = { ...parsed, targetKey };
    const finished = parsed.books.filter(book => book.status === 'finished').length;
    const twice = parsed.books.filter(book => book.readTwice).length;
    const paused = parsed.books.filter(book => book.status === 'paused').length;
    const coverChanges = parsed.books.filter(book => book.previousCover).length;
    const summary = finished || paused ? finished + ' okunan kitap (' + twice + ' tekrar okunan), '
      + paused + ' yarıda bırakılan kitap.' : '';
    $('reading-import-summary').textContent = [summary, coverChanges ? coverChanges + ' kapak güncellemesi.' : '']
      .filter(Boolean).join(' ');
    const undated = parsed.books.filter(book => book.status === 'finished' && !book.finishedOn).length;
    $('reading-import-detail').textContent = 'Mevcut kayıtların korunur. '
      + (undated ? undated + ' tarihsiz kitap Okuma Listem’de görünür. ' : '')
      + (parsed.errors.length ? parsed.errors.length + ' satırda geçersiz veri bulundu. ' + parsed.errors[0] : '');
    $('reading-import-error').hidden = true;
    $('reading-import-progress').hidden = true;
    $('reading-import-save').disabled = false;
    $('backup').close();
    $('reading-import').showModal();
  } catch (error) { notice(error.message); }
}
$('reading-import-save').addEventListener('click', async () => {
  if (!readingImport || readingImport.targetKey !== storageKey || !$('reading-import').open) return;
  const pending = readingImport;
  const request = new AbortController();
  coverLookup = request;
  $('reading-import-save').disabled = true;
  $('reading-import-error').hidden = true;
  $('reading-import-progress').hidden = false;
  try {
    const covers = await findReadingCovers(pending.books, AbortSignal.any([request.signal, AbortSignal.timeout(18_000)]),
      { moreSources: true });
    if (request.signal.aborted || pending.targetKey !== storageKey || !$('reading-import').open) return;
    const books = pending.books.map(book => covers.has(book.id) ? { ...book, cover: covers.get(book.id) } : book);
    const { next, added, updated, skipped } = importReadingBooks(library, books);
    if (added || updated) await commit(next);
    $('reading-import').close();
    render();
    notice(added + ' kitap eklendi, ' + updated + ' kayıt tamamlandı, ' + skipped + ' mevcut kayıt korundu.');
  } catch (error) {
    $('reading-import-error').textContent = error.message;
    $('reading-import-error').hidden = false;
  } finally {
    if (coverLookup === request) {
      coverLookup = undefined;
      $('reading-import-save').disabled = false;
      $('reading-import-progress').hidden = true;
    }
  }
});
for (const button of document.querySelectorAll('[data-close]')) {
  button.addEventListener('click', () => button.closest('dialog').close());
}
const accountDialog = $('account-dialog');
for (const link of $('account-guest').querySelectorAll('a')) {
  link.addEventListener('click', event => {
    if (!navigator.standalone && !matchMedia('(display-mode: standalone)').matches) return;
    event.preventDefault();
    closeUserMenu();
    $('account-frame').src = link.href;
    accountDialog.showModal();
  });
}
accountDialog.addEventListener('close', () => $('account-frame').removeAttribute('src'));
const themeButtons = [...document.querySelectorAll('[data-theme-choice]')];
const systemTheme = matchMedia('(prefers-color-scheme: dark)');
function applyTheme(theme) {
  const root = document.documentElement;
  if (theme === 'system') delete root.dataset.theme;
  else root.dataset.theme = theme;
  const dark = theme === 'dark' || (theme === 'system' && systemTheme.matches);
  document.querySelector('meta[name="theme-color"]').content = dark ? '#303234' : '#f4f2ee';
  for (const button of themeButtons) {
    const chosen = button.dataset.themeChoice === theme;
    button.setAttribute('aria-pressed', String(chosen));
    button.tabIndex = chosen ? 0 : -1;
  }
}
let initialTheme;
try { initialTheme = localStorage.getItem('okuma-rafi-tema'); } catch {}
applyTheme(initialTheme === 'light' || initialTheme === 'dark' ? initialTheme : 'system');
systemTheme.addEventListener('change', () => {
  if (!document.documentElement.dataset.theme) applyTheme('system');
});
for (const button of themeButtons) {
  button.addEventListener('click', () => {
    const theme = button.dataset.themeChoice;
    applyTheme(theme);
    try { localStorage.setItem('okuma-rafi-tema', theme); } catch {}
  });
}
$('sync-review').addEventListener('click', () => {
  closeUserMenu();
  $('sync-conflict').showModal();
});
for (const button of document.querySelectorAll('[data-sync-choice]')) {
  button.addEventListener('click', () => {
    $('sync-conflict').close();
    sync.resolve(button.dataset.syncChoice);
  });
}
async function refreshLocal() {
  if (loadingStorage || editDialogs.some(id => $(id).open)) return;
  try {
    const key = storageKey;
    const previous = storageRaw;
    const raw = await readStoredLibrary(key);
    if (key !== storageKey || previous !== storageRaw || raw === storageRaw || editDialogs.some(id => $(id).open)) return;
    await loadStorage();
    render();
    if (storageProblem) notice('Bu cihazdaki kayıtlar okunamadı.');
  } catch { notice('Bu cihazdaki kayıtlar okunamadı.'); }
}
async function refreshSync() {
  await refreshLocal();
  sync.refresh();
}
for (const id of editDialogs) $(id).addEventListener('close', refreshSync);
for (const dialog of document.querySelectorAll('.compact-dialog')) {
  dialog.addEventListener('close', () => {
    dialog.querySelector('.dialog-body').scrollTop = 0;
  });
}
window.addEventListener('storage', event => {
  if (event.key === storageKey + ":changed") refreshSync();
});
for (const event of ['pageshow', 'focus', 'online', 'offline']) window.addEventListener(event, refreshSync);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshSync(); });
setInterval(() => { if (!document.hidden) refreshSync(); }, 20_000);

loadReadingPreferences();
updateHeaderSearch();
render();
void migrateDeviceCovers();
setupAccount({ notice, closeUserMenu, async onSession(id, client) {
  $('book-refresh').hidden=!id;
  const nextKey = id ? guestKey + ':account:' + id : guestKey;
  if (nextKey === storageKey) return;
  for (const dialog of editDialogs) $(dialog).close();
  for (const dialog of document.querySelectorAll('dialog[data-story-card][open]')) dialog.close();
  coverPreview.close();
  inventory.reset();
  headerSearch.reset();
  $('reading-tag').value='';
  readingPanel='books';quoteSelection=null;quoteReference=null;favoritesOnly=false;$('quote-favorites').setAttribute('aria-pressed','false');$('quotes-query').value='';$('quote-results').replaceChildren();
  sync.connect(null);
  storageKey = nextKey;
  library = blankLibrary(); base = blankLibrary(); storageRaw = null;
  for(const id of ['books','owned-books','shelf','detail-body','profile-results','timeline-results','global-results'])$(id).replaceChildren();
  render();
  await loadStorage();
  if (storageKey !== nextKey) return;
  loadReadingPreferences();
  render();
  await migrateDeviceCovers();
  if (storageKey === nextKey) sync.connect(id, client);
} });
import('/hesap/portrait.js?v=1').then(({ bindPortraits }) => bindPortraits(document.querySelectorAll('[data-dc-portrait]'))).catch(() => {});
if (storageProblem) notice('Kitaplık açılamadı. Yedekler bölümünden mevcut veriyi indirebilirsin.');

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
