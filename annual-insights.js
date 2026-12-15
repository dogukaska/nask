import {finishDates,pauseDates,readingRuns,readingPageEntries} from './model.js?v=20261237';
import {viewingEvents,summarizeViewings} from './media-insights-model.js?v=2';
const fmt=new Intl.NumberFormat('tr-TR',{maximumFractionDigits:1});
export function readingAnnual(books){
 const years=new Map();
 const get=y=>{if(!years.has(y))years.set(y,{year:y,books:new Map(),paused:0,completions:0,pages:0,months:Array.from({length:12},()=>({completed:0,pages:0}))});return years.get(y);};
 for(const b of books){
  for(const d of finishDates(b)){const r=get(d.slice(0,4));r.books.set(b.id,b);r.completions++;r.months[Number(d.slice(5,7))-1].completed++;}
  for(const y of new Set(pauseDates(b).map(d=>d.slice(0,4)))){
   const r=get(y);
   if(!r.books.has(b.id))r.paused++;
  }
  for(const run of readingRuns(b))for(const e of readingPageEntries(run)){const r=get(e.date.slice(0,4));r.pages+=e.pages;r.months[Number(e.date.slice(5,7))-1].pages+=e.pages;}
 }
 return [...years.values()].sort((a,b)=>b.year.localeCompare(a.year));
}
export function mediaAnnual(items){
 const years=new Map();
 for(const e of viewingEvents(items)){const y=e.date.slice(0,4);if(!years.has(y))years.set(y,[]);years.get(y).push(e);}
 return [...years.entries()].map(([year,events])=>({year,items:[...new Map(events.map(e=>[e.item.id,e.item])).values()],...summarizeViewings(events),months:Array.from({length:12},(_,i)=>summarizeViewings(events.filter(e=>Number(e.date.slice(5,7))===i+1)))})).sort((a,b)=>b.year.localeCompare(a.year));
}
export function ratingGroups(items,group,max){
 const out=new Map();
 for(const i of items){
  if(!Number.isFinite(i.rating)||i.rating<1||i.rating>max)continue;
  const labels=new Map(group(i).map(s=>s.trim()).filter(Boolean).map(s=>[s.toLocaleLowerCase('tr'),s]));
  if(!labels.size)labels.set('belirtilmemiş','Belirtilmemiş');
  for(const [key,label] of labels){const r=out.get(key)||{label,count:0,sum:0,ratings:{}};r.count++;r.sum+=i.rating;r.ratings[i.rating]=(r.ratings[i.rating]||0)+1;out.set(key,r);}
 }
 return [...out.values()].map(r=>({...r,average:r.sum/r.count})).sort((a,b)=>b.count-a.count||a.label.localeCompare(b.label,'tr'));
}
function rows(target,entries){
 const fragment=document.createDocumentFragment();
 for(const [label,value] of entries){const row=document.createElement('div'),name=document.createElement('span'),v=document.createElement('strong');name.textContent=label;v.textContent=value;row.append(name,v);fragment.append(row);}
 target.replaceChildren(fragment);
 if(!entries.length)target.textContent='Henüz kayıt yok.';
}
const score=(r,max)=>fmt.format(r.average)+'/'+max+' · '+r.count+' puan · '+Object.entries(r.ratings).sort((a,b)=>Number(a[0])-Number(b[0])).map(([p,n])=>p+': '+n).join(' · ');
export function renderAnnual(target,annual,year,kind){
 const isBook=kind==='book',max=isBook?5:10,records=r=>isBook?[...r.books.values()]:r.items;
 rows(target.querySelector('[data-year-comparison]'),annual.map(r=>[r.year,isBook?fmt.format(r.completions)+' bitiriş · '+fmt.format(r.pages)+' sayfa'+(r.paused?' · '+fmt.format(r.paused)+' yarıda bırakılan':''):fmt.format(r.filmViewings)+' film izlemesi · '+fmt.format(r.episodes)+' bölüm · '+fmt.format(r.completions)+' dizi bitirişi · '+fmt.format(r.minutes)+' dk']));
 rows(target.querySelector('[data-year-rating]'),annual.flatMap(r=>ratingGroups(records(r),()=>[r.year],max).map(g=>[r.year,score(g,max)])));
 const selected=annual.find(r=>r.year===year),previous=annual.find(r=>Number(r.year)===Number(year)-1),items=selected?records(selected):[];
 const metric=(r,i)=>{const m=r?.months[i];if(!m)return '—';return isBook?fmt.format(m.completed)+' bitiriş / '+fmt.format(m.pages)+' sf.':fmt.format(m.filmViewings)+' film / '+fmt.format(m.episodes)+' bölüm / '+fmt.format(m.minutes)+' dk';};
 rows(target.querySelector('[data-month-comparison]'),Array.from({length:12},(_,i)=>[new Intl.DateTimeFormat('tr',{month:'long',timeZone:'UTC'}).format(new Date(Date.UTC(2000,i,1))),year+': '+metric(selected,i)+' · '+(Number(year)-1)+': '+metric(previous,i)]));
 rows(target.querySelector('[data-genre-rating]'),ratingGroups(items,i=>String((isBook?i.genre:i.genres)||'').split(','),max).map(g=>[g.label,score(g,max)]));
 const labels=isBook?['author']:['director','cast'];
 for(const key of labels){
  const counts=new Map();for(const item of items)for(const name of new Set(String(item[key]||'').split(',').map(s=>s.trim()).filter(Boolean))){const id=name.toLocaleLowerCase('tr'),r=counts.get(id)||{name,count:0};r.count++;counts.set(id,r);}
  rows(target.querySelector('[data-top="'+key+'"]'),[...counts.values()].sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name,'tr')).slice(0,10).map(r=>[r.name,fmt.format(r.count)+(isBook?' kitap':' yapım')]));
 }
}
export function cultureSummary(book,media,year){
 const b=book&&readingAnnual(book.books).find(r=>r.year===year),m=media&&mediaAnnual(media.items).find(r=>r.year===year);
 return [['Okuma',book?fmt.format(b?.completions||0)+' bitiriş · '+fmt.format(b?.pages||0)+' sayfa':'Bu cihazda kitap arşivi açılmamış'],['İzleme',media?fmt.format(m?.filmViewings||0)+' film izlemesi · '+fmt.format(m?.episodes||0)+' bölüm · '+fmt.format(m?.completions||0)+' dizi bitirişi · '+fmt.format(m?.minutes||0)+' dk':'Bu cihazda film-dizi arşivi açılmamış']];
}
export function renderCulture(target,book,media,year){rows(target,cultureSummary(book,media,year));}
export async function loadCulture(target,kind,scope,current,year,isCurrent){
 // Read only the matching account's existing local cache, never fetch or switch accounts.
 const {readStoredLibrary}=await import('./library-storage.js?v=20261212');
 const otherKey=kind==='book'?(scope==='okuma-rafi-v1'?'nask-media-v1:guest':scope.replace('okuma-rafi-v1','nask-media-v1')):(scope==='nask-media-v1:guest'?'okuma-rafi-v1':scope.replace('nask-media-v1','okuma-rafi-v1'));
 let other=null;
 try{
  const raw=await readStoredLibrary(otherKey);
  if(raw){
   const parsed=JSON.parse(raw);
   if(kind==='book'){const {readMedia}=await import('./media-model.js?v=5');other=readMedia(parsed.archive);}
   else {const {readLibrary}=await import('./model.js?v=20261237');other=readLibrary(parsed.library??parsed);}
  }
 }catch{/* Missing or invalid local cache is reported as unavailable. */}
 if(isCurrent())renderCulture(target,kind==='book'?current:other,kind==='book'?other:current,year);
}
