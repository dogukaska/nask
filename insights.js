import { finishDates, readingDates, runPages, readingRuns, yearStats } from './model.js?v=20261211';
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
export function renderInsights(library) {
  const current=new Date().getFullYear().toString();
  const years=[...new Set([current,...library.books.flatMap(b=>[...finishDates(b),...readingDates(b)].map(d=>d.slice(0,4)))])].sort().reverse();
  const select=$('stats-year'), previous=select.value;
  select.replaceChildren(...years.map(y=>new Option(y,y)));
  select.value=years.includes(previous)?previous:current;
  const year=select.value;
  const months=Array.from({length:12},(_,i)=>year+'-'+String(i+1).padStart(2,'0'));
  const monthly=readingTimeline(library,months), yearly=readingTimeline(library,years);
  const monthLabel=i=>new Intl.DateTimeFormat('tr',{month:'short',timeZone:'UTC'}).format(new Date(Date.UTC(2000,i,1)));
  for(const [id,items,metric] of [['monthly-books',monthly,'completed'],['monthly-pages',monthly,'pages'],['yearly-books',yearly,'completed'],['yearly-pages',yearly,'pages']]) {
    chart($(id),items.map((x,i)=>({label: id.startsWith('monthly')?monthLabel(i):x.label,value:x[metric]})));
  }
  const stats=yearStats(library,year);
  $('stats-reading-summary').textContent=fmt.format(stats.finished.length)+' farklı kitap · '+fmt.format(stats.pages)+' bilinen okunan sayfa'+(stats.missingPages?' · '+stats.missingPages+' kitabın sayfa bilgisi eksik':'');
  $('stats-owned-summary').textContent=fmt.format(library.owned.length)+' kitap · '+fmt.format(library.owned.reduce((s,b)=>s+(b.pages||0),0))+' bilinen toplam sayfa · '+fmt.format(library.owned.filter(b=>!b.pages).length)+' sayfa bilgisi eksik';
  for(const [prefix,books] of [['reading',stats.finished],['collection',library.owned]]) for(const key of ['author','publisher','genre','language','tags',...(prefix==='collection'?['shelf']:[])]) chart($('stats-'+prefix+'-'+key),distribution(books,key).slice(0,10));
}
