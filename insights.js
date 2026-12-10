import { finishDates, readingDates, runPages, readingRuns, yearStats, today } from './model.js?v=20261211';
const fmt = new Intl.NumberFormat('tr');
export function distribution(books, key) {
  const counts = new Map();
  for (const book of books) for (const raw of new Set(Array.isArray(book[key]) ? book[key] : [book[key]])) {
    const value = raw || 'Belirtilmemiş';
    const id = value.toLocaleLowerCase('tr');
    const entry = counts.get(id) || {label: value, value: 0};
    entry.value++;
    counts.set(id, entry);
  }
  return [...counts.values()].sort((a,b) => b.value-a.value || a.label.localeCompare(b.label,'tr'));
}
export function readingTimeline(library, prefixes) {
  return prefixes.map(prefix => ({
    label: prefix,
    completed: library.books.reduce((n,b) => n+finishDates(b).filter(d => d.startsWith(prefix)).length,0),
    pages: library.books.reduce((n,b) => n+readingRuns(b).reduce((s,r)=>s+runPages(r,prefix),0),0)
  }));
}
export function tagOptions(select, books) {
  const current = select.value;
  select.replaceChildren(new Option('Tüm etiketler',''), ...distribution(books,'tags').filter(x=>x.label!=='Belirtilmemiş').map(x=>new Option(x.label,x.label.toLocaleLowerCase('tr'))));
  select.value = [...select.options].some(o=>o.value===current) ? current : '';
}
// Each share is the fraction of all owned books, not of the largest group.
export function collectionDistribution(books, key) {
  const normalized = books.map(book => {
    const values = Array.isArray(book[key]) ? book[key] : [book[key]];
    const unique = new Map();
    for (const raw of values) {
      const value = raw || 'Belirtilmemiş';
      unique.set(value.toLocaleLowerCase('tr'), value);
    }
    return { [key]: unique.size ? [...unique.values()] : ['Belirtilmemiş'] };
  });
  return distribution(normalized, key).map(item => ({ ...item, share: item.value / books.length }));
}
const collectionPageSize = 8;
const percent = new Intl.NumberFormat('tr', {style:'percent', maximumFractionDigits:1});
const $ = id => document.getElementById(id);
function chart(target, items) {
  const max = Math.max(1,...items.map(x=>x.value));
  target.replaceChildren(...items.map(({label,value})=>{
    const row=document.createElement('div'); row.className='insight-row';
    const name=document.createElement('span'); name.textContent=label;
    const bar=document.createElement('progress'); bar.max=max; bar.value=value; bar.setAttribute('aria-label',label);
    const count=document.createElement('span'); count.textContent=fmt.format(value);
    row.append(name,bar,count); return row;
  }));
  if (!items.length) target.textContent='Henüz kayıt yok.';
}
function timelineChart(target, items, metric) {
  const max = Math.max(1, ...items.map(item => item[metric]));
  const unit = metric === 'completed' ? 'bitirme' : 'sayfa';
  const detail = $('stats-chart-detail');
  const describe = (item) => item.label + ' · ' + fmt.format(item[metric]) + ' ' + unit;
  const total = items.reduce((sum, item) => sum + item[metric], 0);
  const defaultDetail = total ? 'Toplam ' + fmt.format(total) + ' ' + unit + ' · ayrıntı için bir sütuna dokun.' : 'Bu dönemde henüz kayıt yok.';
  detail.textContent = defaultDetail;
  target.replaceChildren(...items.map(item => {
    const control=document.createElement('button');
    control.type='button';
    control.className='stats-bar';
    control.title=describe(item);
    control.setAttribute('aria-label', describe(item));
    const track=document.createElement('span');
    track.className='stats-bar-track';
    const fill=document.createElement('span');
    fill.className='stats-bar-fill';
    fill.style.setProperty('--bar-height', (item[metric]/max*100)+'%');
    if (item[metric]===0) fill.hidden=true;
    track.append(fill);
    const label=document.createElement('span');
    label.className='stats-bar-label';
    label.textContent=item.label;
    control.append(track,label);
    const activate=()=>{
      for(const other of target.children) other.removeAttribute('data-active');
      control.setAttribute('data-active','');
      detail.textContent=describe(item);
    };
    control.addEventListener('click',activate);
    control.addEventListener('focus',activate);
    return control;
  }));
}
export function renderInsights(library) {
  const current=today().slice(0,4);
  const years=[...new Set([current,...library.books.flatMap(b=>[...finishDates(b),...readingDates(b)].map(d=>d.slice(0,4)))])].sort().reverse();
  const select=$('stats-year'), previous=select.value;
  select.replaceChildren(...years.map(y=>new Option(y,y)));
  select.value=years.includes(previous)?previous:current;
  const year=select.value;
  const stats=yearStats(library,year);
  $('stats-book-count').textContent=fmt.format(stats.finished.length);
  $('stats-page-count').textContent=fmt.format(stats.pages);
  $('stats-goal').textContent=stats.goal ? fmt.format(stats.finished.length)+'/'+fmt.format(stats.goal) : '—';
  $('stats-reading-summary').textContent=stats.missingPages ? fmt.format(stats.missingPages)+' kitabın sayfa bilgisi eksik. ' : 'Grafikte yeniden okumalar da sayılır.';
  $('stats-owned-count').textContent=fmt.format(library.owned.length);
  $('stats-owned-pages').textContent=fmt.format(library.owned.reduce((s,b)=>s+(b.pages||0),0));
  $('stats-owned-shelves').textContent=fmt.format(library.shelves.length);
  const missing=library.owned.filter(b=>!b.pages).length;
  $('stats-owned-summary').textContent=missing ? fmt.format(missing)+' kitabın sayfa bilgisi eksik.' : 'Bilinen toplam sayfa sayısı.';
  function renderChart() {
    const monthly=$('stats-period').value==='monthly';
    const prefixes=monthly?Array.from({length:12},(_,i)=>year+'-'+String(i+1).padStart(2,'0')):[...years].reverse();
    const monthLabel=i=>new Intl.DateTimeFormat('tr',{month:'short',timeZone:'UTC'}).format(new Date(Date.UTC(2000,i,1)));
    const items=readingTimeline(library,prefixes).map((item,i)=>({...item,label:monthly?monthLabel(i):item.label}));
    const target=$('stats-chart');
    target.toggleAttribute('data-yearly',!monthly);
    timelineChart(target,items,$('stats-metric').value);
  }
  function readingRank() { chart($('stats-reading-rank'),distribution(stats.finished,$('stats-reading-kind').value).slice(0,10)); }
  let collectionItems = [], collectionPage = 0;
  function renderCollectionPage() {
    const target = $('stats-collection-rank');
    const start = collectionPage * collectionPageSize;
    const items = collectionItems.slice(start, start + collectionPageSize);
    target.replaceChildren(...items.map(({label,value,share}) => {
      const row = document.createElement('div'); row.className = 'collection-distribution-row';
      row.setAttribute('role','listitem');
      const name = document.createElement('span'); name.className = 'collection-distribution-name'; name.textContent = label;
      const count = document.createElement('strong'); count.textContent = fmt.format(value);
      const ratio = document.createElement('span'); ratio.className = 'collection-distribution-share';
      ratio.textContent = share > 0 && share < .001 ? '<%0,1' : percent.format(share);
      const bar = document.createElement('progress'); bar.max = 1; bar.value = share; bar.setAttribute('aria-hidden','true');
      row.append(name,count,ratio,bar);
      return row;
    }));
    if (!items.length) {
      const empty = document.createElement('p'); empty.className = 'muted'; empty.textContent = 'Henüz kayıt yok.';
      target.append(empty);
    }
    $('stats-collection-pages').hidden = collectionItems.length <= collectionPageSize;
    $('stats-collection-prev').disabled = start === 0;
    $('stats-collection-next').disabled = start + collectionPageSize >= collectionItems.length;
    $('stats-collection-range').textContent = fmt.format(start+1) + '–' + fmt.format(start+items.length) + ' / ' + fmt.format(collectionItems.length);
  }
  function ownedRank() {
    const kind = $('stats-collection-kind').value;
    collectionItems = collectionDistribution(library.owned, kind);
    collectionPage = 0;
    $('stats-collection-summary').textContent = fmt.format(collectionItems.length) + ' grup · ' + fmt.format(library.owned.length) + ' kitap' + (kind === 'tags' ? ' · Bir kitap birden fazla etikette olabilir.' : '');
    renderCollectionPage();
  }
  $('stats-collection-prev').onclick = () => { if(collectionPage > 0) { collectionPage--; renderCollectionPage(); } };
  $('stats-collection-next').onclick = () => { if((collectionPage+1)*collectionPageSize < collectionItems.length) { collectionPage++; renderCollectionPage(); } };
  $('stats-period').onchange=renderChart;
  $('stats-metric').onchange=renderChart;
  $('stats-reading-kind').onchange=readingRank;
  $('stats-collection-kind').onchange=ownedRank;
  const switches=document.querySelectorAll('[data-stats-panel]');
  for(const button of switches) button.onclick=()=>{
    for(const other of switches) {
      const active=other===button;
      other.setAttribute('aria-pressed',String(active));
      $('stats-'+other.dataset.statsPanel+'-panel').hidden=!active;
    }
  };
  renderChart();
  readingRank();
  ownedRank();
}
