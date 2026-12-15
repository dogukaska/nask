export const statuses = {planned:'İzlenecek', watching:'İzleniyor', finished:'Bitirildi', paused:'Ara verildi', dropped:'Bırakıldı'};
export const day = () => new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Istanbul'});
const str = (v,n=500) => typeof v==='string'?v.trim().slice(0,n):'';
const num = v => Number.isSafeInteger(v)&&v>=0?v:0;
export const validViewingDate = v => typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v?v:'';
const safePoster = v => {try{const u=new URL(v);return u.protocol==='https:'&&['image.tmdb.org','static.tvmaze.com','m.media-amazon.com','ia.media-imdb.com'].includes(u.hostname)?u.href:'';}catch{return '';}};
const ids = v => ({tmdb:num(v?.tmdb), imdb:/^tt\d+$/.test(v?.imdb??'')?v.imdb:'',tvmaze:num(v?.tvmaze)});
export function normalizeMedia(v) {
  if(!v||!['movie','tv'].includes(v.kind)||!str(v.title)||!str(v.id)) throw Error('Geçersiz yapım kaydı.');
  const episodes = Array.isArray(v.episodes)?v.episodes.filter(e=>e&&num(e.season)===e.season&&num(e?.number)>0).map(e=>({season:e.season,number:e.number,title:str(e.title),runtime:num(e.runtime),airDate:validViewingDate(e.airDate)})):[];
  const watched = Array.isArray(v.watched)?v.watched.filter(e=>e&&num(e.season)===e.season&&num(e?.number)>0).map(e=>({season:e.season,number:e.number,date:validViewingDate(e.date)})):[];
  const unique = a=>[...new Map(a.map(e=>[e.season+':'+e.number,e])).values()].sort((a,b)=>a.season-b.season||a.number-b.number);
  return {id:str(v.id),kind:v.kind,title:str(v.title),originalTitle:str(v.originalTitle),year:num(v.year),poster:safePoster(v.poster),overview:str(v.overview,4000),director:str(v.director),cast:str(v.cast,1000),genres:str(v.genres),country:str(v.country),runtime:num(v.runtime),seasonCount:num(v.seasonCount),episodeCount:num(v.episodeCount),sourceIds:ids(v.sourceIds),tmdbRating:typeof v.tmdbRating==='number'&&v.tmdbRating>0&&v.tmdbRating<=10?v.tmdbRating:null,imdbRating:typeof v.imdbRating==='number'&&v.imdbRating>0&&v.imdbRating<=10?v.imdbRating:null,status:Object.hasOwn(statuses,v.status)?v.status:'planned',rating:typeof v.rating==='number'&&v.rating>=1&&v.rating<=10?v.rating:null,review:str(v.review,10000),quotes:str(v.quotes,10000),favorite:!!v.favorite,completedWithoutEpisodes:!!v.completedWithoutEpisodes,episodes:unique(episodes),watched:unique(watched),viewings:Array.isArray(v.viewings)?v.viewings.map(x=>({id:str(x?.id),date:validViewingDate(x?.date)})).filter(x=>x.id&&x.date):[]};
}
export function readMedia(raw) {
 if(!raw||raw.version!==1||!Array.isArray(raw.items))throw Error('Sinema arşivi biçimi geçersiz.');
 const items=raw.items.map(normalizeMedia);if(new Set(items.map(x=>x.id)).size!==items.length)throw Error('Mükerrer kayıt kimliği.');return {version:1,items};
}
// Strict import validation: reject malformed histories rather than silently dropping events.
export function readMediaBackup(raw){
 const result=readMedia(raw);
 for(const [index,item] of raw.items.entries()){
  const parsed=result.items[index];
  for(const key of ['viewings','watched','episodes']){
   if(item[key]!==undefined&&(!Array.isArray(item[key])||item[key].length!==parsed[key].length))throw Error('Yedekte geçersiz veya mükerrer izleme kaydı var.');
  }
  if(new Set(parsed.viewings.map(v=>v.id)).size!==parsed.viewings.length||item.watched?.some(w=>w.date&&!validViewingDate(w.date)))throw Error('Yedekte geçersiz izleme geçmişi var.');
 }
 return result;
}
export const emptyMedia=()=>({version:1,items:[]});
function matchKeys(item) {
 const keys=['tmdb','imdb','tvmaze'].filter(k=>item.sourceIds?.[k])
   .map(k=>JSON.stringify([item.kind,k,item.sourceIds[k]]));
 return keys.length?keys:[JSON.stringify([item.kind,'title',item.title.toLocaleLowerCase('tr'),item.year])];
}
export function sameTitle(a,b){
 const right=matchKeys(b);
 return matchKeys(a).some(k=>right.includes(k));
}
// Plan against normalized records, including accepted rows from this same file.
export function planMediaImport(archive,incoming){
 const ids=new Set(archive.items.map(i=>i.id)), keys=new Set(archive.items.flatMap(matchKeys));
 const additions=[];
 for(const item of incoming.items){
  const candidates=matchKeys(item);
  if(ids.has(item.id)||candidates.some(k=>keys.has(k)))continue;
  ids.add(item.id);
  for(const key of candidates)keys.add(key);
  additions.push(item);
 }
 return {archive:{...archive,items:[...additions,...archive.items]},added:additions.length,skipped:incoming.items.length-additions.length};
}
export function saveMedia(archive,item){const normalized=normalizeMedia(item);if(archive.items.some(x=>x.id!==normalized.id&&sameTitle(x,normalized)))throw Error('Bu yapım zaten arşivinde.');return {...archive,items:[normalized,...archive.items.filter(x=>x.id!==normalized.id)]};}
export function toggleEpisode(item,season,number,checked,when=day()){
 const old=item.watched.find(e=>e.season===season&&e.number===number);
 const watched=item.watched.filter(e=>e.season!==season||e.number!==number);
 if(checked)watched.push(old??{season,number,date:when});
 return normalizeMedia({...item,watched,status:checked&&item.status==='planned'?'watching':item.status});
}
// Preserve previously stored manual episodes and known values when a catalog is incomplete.
export function mergeEpisodes(item,incoming,season){
 const rows=new Map(item.episodes.map(e=>[e.season+':'+e.number,e]));
 for(const e of incoming){
  if(e?.season!==season||!Number.isSafeInteger(e.number)||e.number<1)continue;
  const key=e.season+':'+e.number,old=rows.get(key);
  rows.set(key,{...old,...e,title:str(e.title)||old?.title||'',runtime:num(e.runtime)||old?.runtime||0,airDate:validViewingDate(e.airDate)||old?.airDate||''});
 }
 return normalizeMedia({...item,episodes:[...rows.values()]});
}
// Prevent a form opened before a concurrent sync from overwriting newer data.
export function saveMediaEdit(archive,item,original){
 if(item.viewings?.some(v=>!validViewingDate(v?.date)))throw Error('Geçerli bir izleme tarihi seç.');
 const current=archive.items.find(x=>x.id===item.id);
 if(JSON.stringify(current)!==JSON.stringify(original))throw Error('Kayıt başka bir cihazda değişti. Düzenleyiciyi yeniden aç.');
 return saveMedia(archive,item);
}
export function changeViewingDate(item,id,when){
 if(!validViewingDate(when))throw Error('Geçerli bir izleme tarihi seç.');
 if(!item.viewings.some(v=>v.id===id))throw Error('İzleme kaydı bulunamadı.');
 return normalizeMedia({...item,viewings:item.viewings.map(v=>v.id===id?{...v,date:when}:v)});
}
export function progress(item){const total=item.episodeCount||item.episodes.filter(e=>e.season>0).length;const count=item.watched.filter(e=>e.season>0).length;const watched=new Set(item.watched.map(w=>w.season+':'+w.number));const next=item.episodes.find(e=>e.season>0&&!watched.has(e.season+':'+e.number));return {count,total,next};}
export function mergeMedia(base,local,remote){
 // A missing row is not an explicit deletion. Only an actual archive can remove records.
 remote ??= base;
 const maps=[base,local,remote].map(a=>new Map(a.items.map(x=>[x.id,x])));
 const equal=(a,b)=>a===b||JSON.stringify(a)===JSON.stringify(b);
 const items=[],conflicts=[];
 const order=equal(remote,base)?[maps[1],maps[2]]:[maps[2],maps[1]];
 for(const id of new Set(order.flatMap(m=>[...m.keys()]))){
  const [b,l,r]=maps.map(m=>m.get(id));
  let chosen;
  if(equal(l,r)||equal(r,b))chosen=l;
  else if(equal(l,b))chosen=r;
  else{conflicts.push((l??r)?.title??id);chosen=l;}
  if(chosen)items.push(chosen);
 }
 return {archive:{version:1,items},conflicts};
}
export function mediaStats(items,year){
const completed=items.filter(i=>i.viewings.some(v=>v.date.startsWith(year)));const films=completed.filter(i=>i.kind==='movie'),series=completed.filter(i=>i.kind==='tv');let filmMinutes=0,seriesMinutes=0,filmViewings=0;
for(const i of items){if(i.kind==='movie'){const n=i.viewings.filter(v=>v.date.startsWith(year)).length;filmViewings+=n;filmMinutes+=i.runtime*n;}else {const episodes=new Map(i.episodes.map(e=>[e.season+':'+e.number,e.runtime]));for(const w of i.watched)if(w.date.startsWith(year))seriesMinutes+=episodes.get(w.season+':'+w.number)||0;}}
return {films:films.length,series:series.length,minutes:filmMinutes+seriesMinutes,filmMinutes,seriesMinutes,filmViewings,episodes:items.filter(i=>i.kind==='tv').reduce((n,i)=>n+i.watched.filter(w=>w.date.startsWith(year)).length,0)};}
