import {debounce} from './performance.js?v=1';
import {initialLetter} from './workspace-tools.js?v=20261221';
import {matchesSearch, readingIndex, smartMatch, sortCollection, duplicateGroups, duplicateMergePreview, resolveDuplicateGroup, bulkEdit, suggestedMetadata, fillMetadata} from './library-tools.js?v=20261218';
import { classificationText } from './book-details.js?v=20261211';
import { tagOptions } from './insights.js?v=20261236';
import { canonicalIsbn, changeShelf, importOwned, localBookMatches, searchKey, ownedBook, ownedIdentity, readInventory, safeCover } from './inventory-model.js?v=20261217';
import { searchBookCatalogs, searchEditions } from './catalog.js?v=20261217';
import { bindOwnedCsv } from './owned-csv.js?v=20261223';
import { bindDeviceCoverEditor, readDeviceCover } from './device-cover.js?v=20261211';

const $ = id => document.getElementById(id);
const fields = ['title', 'author', 'publisher', 'isbn', 'pages', 'shelf', 'genre', 'language', 'tags'];
const byName = (a, b) => a.localeCompare(b, 'tr');
const sameName = (a, b) => a.trim().toLocaleLowerCase('tr') === b.trim().toLocaleLowerCase('tr');
const pageSize = 50;
const coverCacheSize = pageSize * 3;

export function setupInventory({ getLibrary, getScope, commit, listRow, notice, isReading, onReadingScan, showDetail }) {
  let editing;
  let filter = '*';
  let camera;
  let page = 1;
  let indexedBooks;
  let preferenceScope;
  let displayed = [], visible = [];
  let selecting = false;
  const selected = new Set();
  function updateSelection() {
    $('owned-select').setAttribute('aria-pressed',String(selecting));
    $('owned-selection').hidden=!selecting;
    $('owned-selection-count').textContent=selected.size+' kitap seçildi';
    $('owned-bulk').disabled=!selected.size;
  }
  let sortedBooks = [], indexedReading, cachedReadingIndex, sortedModes=new Map(), duplicateIds;
  const searchTexts = new WeakMap();
  const rowCache = new Map();
  const pagers = [...document.querySelectorAll('[data-owned-pages]')];
  const selectedShelf = () => filter.startsWith(':') ? filter.slice(1) : '';

  function render() {
    const { shelves, owned } = getLibrary();
    if(preferenceScope!==getScope()){
      preferenceScope=getScope();let prefs={};try{prefs=JSON.parse(localStorage.getItem(preferenceScope+':owned-view')||'{}');}catch{}
      filter=typeof prefs.filter==='string'?prefs.filter:'*';
      for(const [id,key,fallback] of [['owned-sort','sort','title'],['owned-smart','smart',''],['owned-layout','layout','list']]){const c=$(id);c.value=[...c.options].some(o=>o.value===prefs[key])?prefs[key]:fallback;}
      $('owned-tag').dataset.saved=prefs.tag||'';$('owned-letter').dataset.saved=prefs.letter||'';
    }
    tagOptions($('owned-tag'), owned);
    const t=$('owned-tag');if(t.dataset.saved!==undefined){if([...t.options].some(o=>o.value===t.dataset.saved))t.value=t.dataset.saved;delete t.dataset.saved;}
    const names = [...shelves].sort(byName);
    if (filter.startsWith(':') && !names.includes(selectedShelf())) { filter = '*'; page = 1; }
    const selector = $('owned-filter');
    selector.replaceChildren(new Option('Tüm raflar', '*'), new Option('Henüz rafa konmamış', ''),
      ...names.map(name => new Option(name, ':' + name)));
    selector.value = filter;
    $('shelf-names').replaceChildren(...names.map(name => new Option(name, name)));
    $('manage-shelves').disabled = !names.length;
    renderBooks();
  }
  function rowFor(book) {
    let entry = rowCache.get(book.id);
    if (!entry || ['title', 'author', 'shelf', 'cover', 'customCover', 'genre', 'language', 'tags'].some(key => entry.book[key] !== book[key])) {
      const added = { book };
      const scope = getScope();
      added.node = listRow(book, [book.author, book.shelf, classificationText(book)].filter(Boolean).join(' · '),
        'Ayrıntılar', () => showDetail(added.book,()=>edit(added.book)), '#i-info', () => readDeviceCover(scope, book.id));
      entry = added;
    }
    entry.book = book;
    rowCache.delete(book.id);
    rowCache.set(book.id, entry);
    if (rowCache.size > coverCacheSize) rowCache.delete(rowCache.keys().next().value);
    const node=entry.node;
    node.querySelector('.owned-checkbox')?.remove();
    if(selecting) {
      const control=document.createElement('input');control.type='checkbox';control.className='owned-checkbox';control.checked=selected.has(book.id);
      control.setAttribute('aria-label',book.title+' seç');
      control.onchange=()=>{if(control.checked) selected.add(book.id);else selected.delete(book.id);updateSelection();};
      node.prepend(control);
    }
    return node;
  }
  function renderPagers(last) {
    const start = Math.max(1, Math.min(page - 1, last - 3));
    const middle = Array.from({ length: Math.min(4, last) }, (_, i) => start + i);
    const numbers = [...new Set([1, ...middle, last])];
    for (const pager of pagers) {
      const button = (label, destination) => {
        const control = document.createElement('button');
        control.type = 'button';
        control.textContent = label;
        control.dataset.page = destination;
        return control;
      };
      const previous = button('‹', page - 1);
      previous.setAttribute('aria-label', 'Önceki sayfa');
      previous.disabled = page === 1;
      const next = button('›', page + 1);
      next.setAttribute('aria-label', 'Sonraki sayfa');
      next.disabled = page === last;
      const controls = [previous];
      numbers.forEach((number, i) => {
        if (i > 0 && number - numbers[i - 1] > 1) {
          const gap = document.createElement('span');
          gap.textContent = '…';
          gap.setAttribute('aria-hidden', 'true');
          controls.push(gap);
        }
        const control = button(number.toLocaleString('tr'), number);
        control.setAttribute('aria-label', number + '. sayfa');
        if (number === page) control.setAttribute('aria-current', 'page');
        controls.push(control);
      });
      pager.replaceChildren(...controls, next);
      pager.hidden = last === 1;
    }
  }
  function renderBooks() {
    const { owned, books } = getLibrary();
    if(selected.size){const ids=new Set(owned.map(b=>b.id));for(const id of selected) if(!ids.has(id))selected.delete(id);}
    if (owned !== indexedBooks) {
      indexedBooks = owned;sortedModes.clear();duplicateIds=undefined;
      sortedBooks = [...owned].sort((a, b) => byName(a.title, b.title));
      const letter=$('owned-letter'),prior=letter.dataset.saved??letter.value;
      letter.replaceChildren(new Option('Tümü',''),...[...new Set(owned.map(b=>initialLetter(b.title)).filter(Boolean))].sort(byName).map(l=>new Option(l,l)));
      letter.value=[...letter.options].some(o=>o.value===prior)?prior:'';delete letter.dataset.saved;
    }
    const query = searchKey($('owned-search').value);
    const terms = query ? query.split(' ') : [];
    if(indexedReading!==books){indexedReading=books;cachedReadingIndex=readingIndex(books);sortedModes.clear();}
    const index=cachedReadingIndex;
    const mode=$('owned-smart').value;
    const duplicates=mode==='duplicates'?(duplicateIds??=new Set(duplicateGroups(owned).flat().map(b=>b.id))):null;
    const sort=$('owned-sort').value;
    if(sort!=='title'&&!sortedModes.has(sort))sortedModes.set(sort,sortCollection(owned,sort,index));
    const shown = (sort==='title'?sortedBooks:sortedModes.get(sort)).filter(book => {
      if(duplicates ? !duplicates.has(book.id) : mode&&!smartMatch(book,mode,index)) return false;
      if (filter !== '*' && book.shelf !== selectedShelf()) return false;
      if ($('owned-letter').value && initialLetter(book.title)!==$('owned-letter').value)return false;
      if ($('owned-tag').value && !(book.tags ?? []).some(t=>t.toLocaleLowerCase('tr')===$('owned-tag').value)) return false;
      if (!terms.length) return true;
      let text = searchTexts.get(book);
      if (text === undefined) {
        text = searchKey([book.title, book.author, book.isbn, book.publisher, classificationText(book)].join(' '));
        searchTexts.set(book, text);
      }
      return matchesSearch(text,query,true);
    });
    const last = Math.max(1, Math.ceil(shown.length / pageSize));
    page = Math.min(page, last);
    const offset = (page - 1) * pageSize;
    const range = last > 1 ? ' · ' + (offset + 1).toLocaleString('tr') + '–'
      + Math.min(offset + pageSize, shown.length).toLocaleString('tr') : '';
    $('owned-count').textContent = shown.length ? shown.length.toLocaleString('tr') + ' kitap' + range
      : query || mode || $('owned-tag').value ? 'Eşleşen kitap bulunamadı.'
      : filter === '*' ? 'Sahip olduğun ilk kitabı + ile ekleyebilirsin.' : 'Bu rafta henüz kitap yok.';
    displayed=shown; visible=shown.slice(offset,offset+pageSize);
    $('owned-books').dataset.layout=$('owned-layout').value;
    $('owned-books').replaceChildren(...visible.map(rowFor));
    updateSelection();
    const active = [];
    for(const [id,defaultValue] of [['owned-smart',''],['owned-tag',''],['owned-sort','title'],['owned-layout','list'],['owned-letter','']]) {
      const control=$(id);
      if(control.value!==defaultValue) active.push(control.selectedOptions[0]?.textContent || control.value);
    }
    const count=$('owned-filter-count');
    count.hidden=!active.length;count.textContent=active.length;
    const summary=$('owned-active-options');summary.hidden=!active.length;summary.textContent=active.join(' · ');
    renderPagers(last);
    if(preferenceScope===getScope())try{localStorage.setItem(preferenceScope+':owned-view',JSON.stringify({filter,sort:$('owned-sort').value,smart:$('owned-smart').value,layout:$('owned-layout').value,tag:$('owned-tag').value,letter:$('owned-letter').value}));}catch{}
  }
  for (const pager of pagers) {
    pager.addEventListener('click', event => {
      const control = event.target.closest('button[data-page]');
      if (!control || control.disabled || control.hasAttribute('aria-current')) return;
      page = Number(control.dataset.page);
      renderBooks();
      pagers[0].querySelector('[aria-current="page"]').focus({ preventScroll: true });
      $('owned-count').scrollIntoView({ block: 'start' });
    });
  }
  function showFirstPage() {
    page = 1;
    renderBooks();
  }
  async function saveRows(rows) {
    const { next, added, updated, skipped } = importOwned(getLibrary(), rows);
    if (added || updated) await commit(next);
    render();
    return { added, updated, skipped };
  }
  const resetCsv = bindOwnedCsv($('owned-csv'), {
    getBooks: () => getLibrary().owned, importRows: saveRows, notify: notice,
  });
  const search = $('owned-search');
  const filterDialog = $('owned-filters-dialog');
  const actionsDialog = $('owned-actions-dialog');
  $('owned-filters-open').onclick = () => filterDialog.showModal();
  $('owned-actions-open').onclick = () => actionsDialog.showModal();
  for(const id of ['new-shelf','manage-shelves','owned-select','owned-random','owned-duplicates']) {
    $(id).addEventListener('click',()=>actionsDialog.close(),{capture:true});
  }
  $('owned-filters-reset').onclick = () => {
    $('owned-smart').value=''; $('owned-tag').value=''; $('owned-letter').value=''; $('owned-sort').value='title';
    filter='*'; $('owned-filter').value=filter;
    showFirstPage();
  };
  search.addEventListener('input', debounce(showFirstPage));
  search.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    event.preventDefault(); search.value=''; showFirstPage();
  });
  $('owned-select-cancel').onclick=()=>{selecting=false;selected.clear();renderBooks();};
  for(const id of ['owned-smart','owned-sort','owned-layout','owned-letter']) $(id).addEventListener('change',showFirstPage);
  $('owned-select').onclick=()=>{selecting=!selecting; selected.clear();renderBooks();};
  $('owned-select-page').onclick=()=>{for(const b of visible) selected.add(b.id);renderBooks();};
  $('owned-bulk').onclick=()=>{$('bulk-summary').textContent=selected.size+' kitap güncellenecek.';$('bulk-value').value='';$('bulk-error').hidden=true;$('bulk-dialog').showModal();};
  $('bulk-form').onsubmit=async event=>{
    event.preventDefault();const ids=[...selected];
    try {await commit(bulkEdit(getLibrary(),ids,$('bulk-key').value,$('bulk-value').value));selected.clear();selecting=false;$('bulk-dialog').close();render();notice('Seçilen kitaplar güncellendi.');}
    catch(error){showError('bulk-error',error.message);}
  };
  $('owned-random').onclick=()=>{
    const index=readingIndex(getLibrary().books);
    const pool=displayed.filter(b=>smartMatch(b,'unread',index));
    if(!pool.length){notice('Bu seçimde bitirilmemiş kitap bulunamadı.');return;}
    const book=pool[Math.floor(Math.random()*pool.length)];showDetail(book,()=>edit(book));
  };
  const duplicateDialog=$('duplicates-dialog');
  const fieldLabels={author:'Yazar',publisher:'Yayınevi',isbn:'ISBN',pages:'Sayfa sayısı',cover:'Kapak',customCover:'Özel kapak',shelf:'Raf',genre:'Tür',language:'Dil',tags:'Etiketler'};
  const describeChanges=plan=>plan.changes.map(key=>{
    const value=plan.book[key];
    return fieldLabels[key]+(['cover','customCover'].includes(key)?' eklenecek':': '+(Array.isArray(value)?value.join(', '):value));
  }).join(' · ');
  const editionLabel=b=>[b.title,b.author,b.publisher||'Yayınevi belirtilmemiş',b.pages?b.pages+' sayfa':'Sayfa belirtilmemiş',b.isbn?'ISBN '+b.isbn:'',b.shelf].filter(Boolean).join(' · ');
  let duplicateBusy=false;
  function renderDuplicates(){
    const groups=duplicateGroups(getLibrary().owned), target=$('duplicate-results');
    target.replaceChildren();
    if(!groups.length){target.textContent='Olası mükerrer kitap bulunamadı.';return;}
    for(const [index,group] of groups.entries()){
      const section=document.createElement('section');section.className='stats-card duplicate-group';
      const title=document.createElement('h3');title.textContent=group[0].title;section.append(title);
      const list=document.createElement('div');list.className='duplicate-editions';section.append(list);
      const ids=group.map(b=>b.id);
      let keeperId='';
      const controls=document.createElement('div');controls.className='actions duplicate-actions';
      const preview=document.createElement('p');preview.className='muted duplicate-preview';preview.hidden=true;
      const button=(label,mode,style)=>{
        const el=document.createElement('button');el.type='button';el.className=style;el.textContent=label;
        el.disabled=mode!=='keep-all';
        el.onclick=async()=>{
          if(duplicateBusy)return;
          const keeper=group.find(b=>b.id===keeperId), others=group.filter(b=>b.id!==keeperId);
          try{
            if(mode!=='keep-all'){
              if(!keeper)return;
              const plan=mode==='merge'?duplicateMergePreview(keeper,others):null;
              const additions=(plan&&describeChanges(plan))||'Yok';
              if(!confirm('Korunacak kayıt:\n'+editionLabel(keeper)+'\n\nKaldırılacak '+others.length+' kayıt:\n'+others.map(editionLabel).join('\n')+(plan?'\n\nTamamlanacak alanlar: '+additions:'')+'\n\nOkuma kayıtları değişmeyecek. Onaylıyor musun?'))return;
            }
            const next=resolveDuplicateGroup(getLibrary(),ids,mode,keeperId);
            duplicateBusy=true;target.setAttribute('aria-busy','true');
            for(const b of target.querySelectorAll('button,input'))b.disabled=true;
            await commit(next);
            for(const id of ids)rowCache.delete(id);
            render();renderDuplicates();
            notice(mode==='keep-all'?'Baskılar korundu, tekrar önerilmeyecek.':mode==='merge'?'Kayıtlar birleştirildi.':'Seçilen baskı korundu.');
          }catch(error){notice(error.message);renderDuplicates();}
          finally{duplicateBusy=false;target.removeAttribute('aria-busy');}
        };
        controls.append(el);return el;
      };
      const keep=button('Bu baskı bende var','keep-one','primary');
      const merge=button('Bilgileri birleştir','merge','quiet');
      button('Tüm baskılar bende var','keep-all','quiet');
      for(const book of group){
        const row=document.createElement('label');row.className='duplicate-edition';
        const radio=document.createElement('input');radio.type='radio';radio.name='duplicate-'+index;radio.value=book.id;
        const copy=document.createElement('span');copy.textContent=editionLabel(book);
        radio.onchange=()=>{
          keeperId=book.id;keep.disabled=merge.disabled=false;
          const plan=duplicateMergePreview(book,group.filter(b=>b.id!==book.id));
          preview.textContent='Birleştirme: '+(plan.changes.length?describeChanges(plan):'Güvenle doldurulabilecek boş alan yok.');
          preview.hidden=false;
        };
        row.append(radio);
        const src=book.customCover||safeCover(book.cover);
        if(src){const image=document.createElement('img');image.className='duplicate-cover';image.alt='';image.loading='lazy';image.src=src;image.onerror=()=>image.remove();row.append(image);}
        row.append(copy);list.append(row);
      }
      section.append(preview,controls);target.append(section);
    }
  }
  $('owned-duplicates').onclick=()=>{renderDuplicates();duplicateDialog.showModal();};
  $('owned-tag').addEventListener('change', showFirstPage);
  $('owned-filter').addEventListener('change', event => { filter = event.target.value; showFirstPage(); });
  $('new-shelf').addEventListener('click', () => {
    $('shelf-name').value = '';
    $('shelf-error').hidden = true;
    $('shelf-editor').showModal();
  });
  $('new-shelf-form').addEventListener('submit', async event => {
    event.preventDefault();
    try {
      const name = $('shelf-name').value.trim();
      if (!name) throw new Error('Raf adını gir.');
      const library = getLibrary();
      if (library.shelves.some(value => sameName(value, name))) throw new Error('Bu isimde bir raf zaten var.');
      await commit({ ...library, ...readInventory({ ...library, shelves: [...library.shelves, name] }) });
      filter = ':' + name;
      page = 1;
      $('shelf-editor').close();
      render();
    } catch (error) { showError('shelf-error', error.message); }
  });
  const sourceShelf = $('manage-shelf-source');
  const shelfMode = $('manage-shelf-mode');
  const renamedShelf = $('manage-shelf-name');
  const mergedShelf = $('manage-shelf-target');
  const saveShelf = $('manage-shelf-save');
  const isMerge = () => shelfMode.value === 'merge';
  function showShelfMode() {
    const merge = isMerge();
    renamedShelf.closest('label').hidden = renamedShelf.disabled = merge;
    mergedShelf.closest('label').hidden = mergedShelf.disabled = !merge;
    saveShelf.textContent = merge ? 'Rafları birleştir' : 'Adı kaydet';
    $('manage-shelf-error').hidden = true;
    showShelfSummary();
  }
  function showShelfSummary() {
    const count = getLibrary().owned.filter(book => book.shelf === sourceShelf.value).length;
    const label = count.toLocaleString('tr') + ' kitap';
    $('manage-shelf-summary').textContent = isMerge() && mergedShelf.value
      ? label + ' seçtiğin hedef rafa taşınır.' : 'Bu rafta ' + label + ' var.';
  }
  function showShelfSource() {
    renamedShelf.value = sourceShelf.value;
    const names = getLibrary().shelves.filter(shelf => shelf !== sourceShelf.value).sort(byName);
    mergedShelf.replaceChildren(new Option('Hedef rafı seç', ''), ...names.map(name => new Option(name, name)));
    showShelfMode();
  }
  $('manage-shelves').addEventListener('click', () => {
    const names = [...getLibrary().shelves].sort(byName);
    if (!names.length) return;
    sourceShelf.replaceChildren(...names.map(name => new Option(name, name)));
    sourceShelf.value = selectedShelf() || names[0];
    shelfMode.value = 'rename';
    shelfMode.querySelector('[value="merge"]').disabled = names.length < 2;
    showShelfSource();
    $('shelf-manage').showModal();
  });
  sourceShelf.addEventListener('change', showShelfSource);
  shelfMode.addEventListener('change', showShelfMode);
  mergedShelf.addEventListener('change', showShelfSummary);
  $('manage-shelf-form').addEventListener('submit', async event => {
    event.preventDefault();
    try {
      const library = getLibrary();
      const merge = isMerge();
      const { target, shelves, owned } = changeShelf(library, sourceShelf.value,
        (merge ? mergedShelf : renamedShelf).value, merge);
      await commit({ ...library, shelves, owned });
      search.value='';
      filter = ':' + target;
      page = 1;
      $('shelf-manage').close();
      render();
      notice(merge ? 'Raflar birleştirildi.' : 'Raf adı güncellendi.');
    } catch (error) { showError('manage-shelf-error', error.message); }
  });
  function showError(id, message) {
    $(id).textContent = message;
    $(id).hidden = false;
  }
  const coverEditor = bindDeviceCoverEditor($('owned-form'), $('book-cover-fields'), getScope, safeCover);

  function edit(book = {}, hint) {
    stopScan();
    if ($('finder').open) $('finder').close();
    editing = book;
    coverEditor.open(book);
    for (const key of fields) $('owned-' + key).value = key === 'tags' ? (book.tags ?? []).join(', ') : book[key] ?? (key === 'shelf' ? selectedShelf() : '');
    $('owned-editor-title').textContent = book.id ? 'Kitabı düzenle' : 'Kütüphaneme ekle';
    $('owned-delete').hidden = !book.id;
    $('owned-error').hidden = true;
    if (hint) showError('owned-error', hint);
    $('owned-editor').showModal();
  }
  let enrichment;
  $('metadata-dialog').addEventListener('close',()=>enrichment?.abort());
  $('owned-enrich').onclick=async()=>{
    enrichment?.abort();const controller=enrichment=new AbortController();
    const book=Object.fromEntries(fields.map(k=>[k,$('owned-'+k).value]));
    if(!book.isbn&&(!book.title.trim()||!book.author.trim())) {showError('owned-error','Güvenilir eşleşme için kitap adı ve yazar veya ISBN gir.');return;}
    const target=$('metadata-results'),status=$('metadata-status');
    target.replaceChildren(); status.textContent='Open Library ve Google Books aranıyor…';$('metadata-dialog').showModal();
    try{
      const candidates=await searchBookCatalogs(book.isbn || [book.title,book.author].join(' '),controller.signal);
      const works=candidates.filter(c=>!c.edition&&c.key&&suggestedMetadata(book,[{...c,pages:1}]).length).slice(0,3);
      const editions=await Promise.allSettled(works.map(c=>searchEditions(c,controller.signal)));
      const matches=suggestedMetadata(book,[...candidates.filter(c=>c.edition),...editions.flatMap(r=>r.status==='fulfilled'?r.value.map(c=>({...c,source:'Open Library'})):[])]);

      if(controller.signal.aborted)return;
      status.textContent=matches.length?'Baskıyı kontrol edip seç. Yalnızca boş alanlar doldurulur.':'Güvenilir eşleşme bulunamadı.';
      for(const candidate of matches){
        const row=listRow(candidate,[candidate.author,candidate.publisher,candidate.pages?candidate.pages+' sayfa':'',candidate.isbn,candidate.published,candidate.source].filter(Boolean).join(' · '),'Boş alanları doldur',()=>{
          let result;try{result=fillMetadata({...editing,...book},candidate);}catch(error){status.textContent=error.message;return;}
          for(const key of ['author','publisher','isbn','pages']) if(!$('owned-'+key).value && result[key]) $('owned-'+key).value=result[key];
          if(!editing.cover && result.cover) editing={...editing,cover:result.cover};
          $('metadata-dialog').close();
          notice('Bilgileri kontrol edip kaydet.');
        });target.append(row);
      }
    }catch(error){if(!controller.signal.aborted)status.textContent=error.message;}
  };
  $('owned-form').addEventListener('submit', async event => {
    event.preventDefault();
    if (coverEditor.busy()) return;
    try {
      const library = getLibrary();
      const book = ownedBook({ ...editing, ...Object.fromEntries(fields.map(key => [key, $('owned-' + key).value])) });
      if ((!editing.id || ownedIdentity(editing) !== ownedIdentity(book)) && library.owned.some(row => row.id !== editing.id && ownedIdentity(row) === ownedIdentity(book))) {
        throw new Error('Bu kitap kütüphanende zaten var.');
      }
      if (!editing.id && library.owned.some(row => row.id === book.id)) book.id = crypto.randomUUID();
      const owned = editing.id ? library.owned.map(row => row.id === editing.id ? book : row) : [...library.owned, book];
      const inventory = readInventory({ ...library, owned });
      if (!await coverEditor.save(book.id, (customCover) => commit({ ...library, ...inventory, owned: inventory.owned.map(row => row.id === book.id && customCover !== undefined ? { ...row, customCover } : row) }))) return;
      rowCache.delete(book.id);
      const savedShelf = inventory.owned.find(row => row.id === book.id).shelf;
      if (filter !== '*') {
        const nextFilter = savedShelf ? ':' + savedShelf : '';
        if (nextFilter !== filter) page = 1;
        filter = nextFilter;
      }
      $('owned-editor').close();
      render();
      notice('Kitap kütüphanene kaydedildi.');
    } catch (error) {
      if ($('owned-editor').open) showError('owned-error', error.message || 'Kapak kaydedilemedi.');
    }
  });
  $('owned-delete').addEventListener('click', async () => {
    if (coverEditor.busy()) return;
    if (!confirm('Kitap fiziksel kütüphanenden kaldırılsın mı?')) return;
    try {
      const library = getLibrary();
      const id = editing.id;
      await commit({ ...library, owned: library.owned.filter(row => row.id !== id) });
      $('owned-editor').close();
      render();
      notice('Kitap kütüphanenden kaldırıldı.');
    } catch (error) { showError('owned-error', error.message); }
  });

  function stopScan() {
    camera?.abort();
    camera = undefined;
    $('scan-video').hidden = true;
    $('scan-isbn').textContent = 'Barkod okut';
    $('scan-status').textContent = '';
  }
  async function lookupScan(isbn, signal) {
    if (signal.aborted || !$('finder').open) return;
    $('scan-video').hidden = true;
    $('scan-status').textContent = 'Barkod okundu. Kitap aranıyor…';
    $('query').value = isbn;
    const library = getLibrary();
    const reading = isReading();
    if (reading) {
      const [existing] = localBookMatches(library.books, isbn, 1);
      if (existing) { onReadingScan(existing); return; }
    }
    const existing = reading ? null : library.owned.find(book => book.isbn === isbn);
    if (existing) {
      $('finder').close();
      stopScan();
      notice(existing.title + ' zaten kütüphanende.');
      return;
    }
    let [book] = localBookMatches(reading ? library.owned : library.books, isbn, 1);
    try { if (!book) [book] = await searchBookCatalogs(isbn, signal); }
    catch {
      if (signal.aborted) return;
    }
    if (signal.aborted || !$('finder').open) return;
    if (reading) {
      onReadingScan({ ...book, id: undefined, isbn, status: 'finished' });
      if (!book) notice('Bu ISBN için künye bulunamadı. Kitap bilgilerini girebilirsin.');
      return;
    }
    if (!book) { edit({ isbn }, 'Katalogda bu ISBN bulunamadı. Kitap bilgilerini girebilirsin.'); return; }
    try {
      const { added } = await saveRows([{ ...book, isbn, shelf: selectedShelf() }]);
      $('finder').close();
      stopScan();
      notice(book.title + (added ? ' kütüphanene eklendi.' : ' zaten kütüphanende.'));
    } catch (error) { edit({ ...book, isbn }, error.message); }
  }
  $('scan-isbn').addEventListener('click', async () => {
    if (camera) { stopScan(); return; }
    const { signal } = camera = new AbortController();
    $('scan-isbn').textContent = 'Taramayı durdur';
    $('scan-video').hidden = false;
    $('scan-status').textContent = 'Kitabın arkasındaki ISBN barkodunu kameraya göster.';
    try {
      const { startIsbnScanner } = await import('./scanner.js?v=20261211');
      if (!signal.aborted) await startIsbnScanner($('scan-video'), isbn => lookupScan(isbn, signal), signal);
    } catch (error) {
      if (signal.aborted) return;
      stopScan();
      $('scan-status').textContent = error.message || 'Kamera açılamadı. ISBN ile arayabilir veya kitabı elle ekleyebilirsin.';
    }
  });
  $('finder').addEventListener('close', stopScan);
  function reset() {
    stopScan();
    filter = '*';preferenceScope=undefined;
    $('owned-tag').value='';$('owned-letter').value='';
    $('owned-smart').value='';$('owned-sort').value='title';selecting=false;selected.clear();
    page = 1;
    indexedBooks = undefined;
    sortedBooks = [];
    rowCache.clear();
    $('owned-books').replaceChildren();
    for (const pager of pagers) { pager.replaceChildren(); pager.hidden = true; }
    search.value='';
    resetCsv();
  }
  function manual(query) {
    let isbn;
    try { isbn = canonicalIsbn(query); } catch {}
    edit(isbn ? { isbn } : { title: query });
  }
  return { render, edit, stopScan, reset, manual };
}
