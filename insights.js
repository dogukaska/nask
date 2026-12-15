import {dailyReading} from './library-tools.js?v=20261219';
import { finishDates, pauseDates, readingDates, runPages, readingRuns, readingPageEntries, yearStats, today } from './model.js?v=20261237';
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
  const rows=new Map(prefixes.map(label=>[label,{label,completed:0,pages:0}]));
  const lengths=[...new Set(prefixes.map(p=>p.length))];
  for(const b of library.books){
    for(const d of finishDates(b))for(const n of lengths){const r=rows.get(d.slice(0,n));if(r)r.completed++;}
    for(const run of readingRuns(b))for(const e of readingPageEntries(run))for(const n of lengths){const r=rows.get(e.date.slice(0,n));if(r)r.pages+=e.pages;}
  }
  return [...rows.values()];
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
function renderCalendar(library,year) {
  const daily=dailyReading(library.books,year), target=$('reading-calendar'), detail=$('calendar-detail');
  const start=new Date(year+'-01-01T00:00:00Z'), end=new Date(start);
  end.setUTCFullYear(start.getUTCFullYear()+1);
  const dayLabel=new Intl.DateTimeFormat('tr',{dateStyle:'medium',timeZone:'UTC'});
  const weekday=(start.getUTCDay()+6)%7;
  const max=Math.max(1,...daily.values()), fragment=document.createDocumentFragment();
  for(let i=0;i<weekday;i++){const space=document.createElement('span');space.setAttribute('aria-hidden','true');fragment.append(space);}
  for(let d=new Date(start);d<end;d.setUTCDate(d.getUTCDate()+1)){
    const date=d.toISOString().slice(0,10), count=daily.get(date)||0;
    const button=document.createElement('button');button.type='button';button.className='calendar-day';
    const label=dayLabel.format(d)+' · '+fmt.format(count)+' sayfa';
    button.title=label;button.setAttribute('aria-label',label);
    button.dataset.level=count?String(Math.max(1,Math.ceil(count/max*4))):'0';
    button.onclick=button.onfocus=()=>{detail.textContent=label;};
    fragment.append(button);
  }
  target.replaceChildren(fragment);
  detail.textContent=fmt.format(daily.size)+' kayıtlı okuma günü · Gün seçerek ayrıntıyı gör.';
  return daily;
}
function renderYearReport(library,year,stats,daily) {
  const top=distribution(stats.finished,'author').find(x=>x.label!=='Belirtilmemiş');
  const longest=stats.finished.filter(b=>b.pages).sort((a,b)=>b.pages-a.pages)[0];
  const rereads=library.books.reduce((n,b)=>n+finishDates(b).filter(x=>x.startsWith(year+'-')).length,0);
  const report=[['Bitirilen kitap',fmt.format(stats.finished.length)],...(stats.paused?[['Yarıda bırakılan',fmt.format(stats.paused)]]:[]),['Okuma bitirişi',fmt.format(rereads)],['Okunan sayfa',fmt.format(stats.pages)],['Kayıtlı okuma günü',fmt.format(daily.size)],['Kitap hedefi',stats.goal?fmt.format(stats.finished.length)+' / '+fmt.format(stats.goal):'Belirlenmedi'],['Sayfa hedefi',stats.pageGoal?fmt.format(stats.pages)+' / '+fmt.format(stats.pageGoal):'Belirlenmedi'],['En çok okunan yazar',top?top.label+' · '+fmt.format(top.value):'—'],['En uzun kitap',longest?longest.title+' · '+fmt.format(longest.pages)+' sayfa':'—']];
  const target=$('year-report');target.replaceChildren(...report.map(([label,value])=>{const row=document.createElement('div');const name=document.createElement('span');name.textContent=label;const text=document.createElement('strong');text.textContent=value;row.append(name,text);return row;}));
  $('download-year-report').onclick=()=>{
    const text='NASK · '+year+' okuma özeti\n\n'+report.map(([label,value])=>label+': '+value).join('\n')+(stats.missingPages?'\nEksik sayfa bilgisi: '+stats.missingPages:'');
    const url=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='nask-'+year+'-okuma-ozeti.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
}
export function renderInsights(library) {
  const current=today().slice(0,4);
  const years=[...new Set([current,...Object.keys(library.goals),...Object.keys(library.pageGoals ?? {}),...library.books.flatMap(b=>[...finishDates(b),...pauseDates(b),...readingDates(b)].map(d=>d.slice(0,4)))])].sort().reverse();
  const select=$('stats-year'), previous=select.value;
  select.replaceChildren(...years.map(y=>new Option(y,y)));
  select.value=years.includes(previous)?previous:current;
  const year=select.value;
  const stats=yearStats(library,year);
  const daily=renderCalendar(library,year);
  renderYearReport(library,year,stats,daily);
  $('stats-book-count').textContent=fmt.format(stats.finished.length);
  $('stats-page-count').textContent=fmt.format(stats.pages);
  $('stats-goal').textContent=stats.goal ? fmt.format(stats.finished.length)+'/'+fmt.format(stats.goal) : '—';
  $('stats-page-goal').textContent=stats.pageGoal ? fmt.format(stats.pages)+'/'+fmt.format(stats.pageGoal) : '—';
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
  function ownedRank() {
    const kind = $('stats-collection-kind').value;
    const items = collectionDistribution(library.owned, kind);
    const target = $('stats-collection-rank');
    const rows = document.createDocumentFragment();
    for (const {label,value,share} of items) {
      const row = document.createElement('div'); row.className = 'collection-distribution-row';
      row.setAttribute('role','listitem');
      const name = document.createElement('span'); name.className = 'collection-distribution-name'; name.textContent = label;
      const count = document.createElement('strong'); count.textContent = fmt.format(value);
      const ratio = document.createElement('span'); ratio.className = 'collection-distribution-share';
      ratio.textContent = share > 0 && share < .001 ? '<%0,1' : percent.format(share);
      const bar = document.createElement('progress'); bar.max = 1; bar.value = share; bar.setAttribute('aria-hidden','true');
      row.append(name,count,ratio,bar);
      rows.append(row);
    }
    if (!items.length) {
      const empty = document.createElement('p'); empty.className = 'muted'; empty.textContent = 'Henüz kayıt yok.';
      rows.append(empty);
    }
    target.replaceChildren(rows);
    $('stats-collection-summary').textContent = fmt.format(items.length) + ' grup · ' + fmt.format(library.owned.length) + ' kitap' + (kind === 'tags' ? ' · Bir kitap birden fazla etikette olabilir.' : '');
  }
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
