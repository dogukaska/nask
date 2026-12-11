export const statuses = {planned:'İzlenecek', watching:'İzleniyor', finished:'Bitirildi', paused:'Ara verildi', dropped:'Bırakıldı'};
export const day = () => new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Istanbul'});
const str = (v,n=500) => typeof v==='string'?v.trim().slice(0,n):'';
const num = v => Number.isSafeInteger(v)&&v>=0?v:0;
const date = v => typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v?v:'';
const safePoster = v => {try{const u=new URL(v);return u.protocol==='https:'&&['image.tmdb.org','static.tvmaze.com','m.media-amazon.com','ia.media-imdb.com'].includes(u.hostname)?u.href:'';}catch{return '';}};
const ids = v => ({tmdb:num(v?.tmdb), imdb:/^tt\d+$/.test(v?.imdb??'')?v.imdb:'',tvmaze:num(v?.tvmaze)});
export function normalizeMedia(v) {
  if(!v||!['movie','tv'].includes(v.kind)||!str(v.title)||!str(v.id)) throw Error('Geçersiz yapım kaydı.');
  const episodes = Array.isArray(v.episodes)?v.episodes.filter(e=>e&&num(e.season)===e.season&&num(e?.number)>0).map(e=>({season:e.season,number:e.number,title:str(e.title),runtime:num(e.runtime),airDate:date(e.airDate)})):[];
  const watched = Array.isArray(v.watched)?v.watched.filter(e=>e&&num(e.season)===e.season&&num(e?.number)>0).map(e=>({season:e.season,number:e.number,date:date(e.date)})):[];
  const unique = a=>[...new Map(a.map(e=>[e.season+':'+e.number,e])).values()].sort((a,b)=>a.season-b.season||a.number-b.number);
  return {id:str(v.id),kind:v.kind,title:str(v.title),originalTitle:str(v.originalTitle),year:num(v.year),poster:safePoster(v.poster),overview:str(v.overview,4000),director:str(v.director),cast:str(v.cast,1000),genres:str(v.genres),country:str(v.country),runtime:num(v.runtime),seasonCount:num(v.seasonCount),episodeCount:num(v.episodeCount),sourceIds:ids(v.sourceIds),tmdbRating:typeof v.tmdbRating==='number'&&v.tmdbRating>0&&v.tmdbRating<=10?v.tmdbRating:null,imdbRating:typeof v.imdbRating==='number'&&v.imdbRating>0&&v.imdbRating<=10?v.imdbRating:null,status:Object.hasOwn(statuses,v.status)?v.status:'planned',rating:typeof v.rating==='number'&&v.rating>=1&&v.rating<=10?v.rating:null,review:str(v.review,10000),quotes:str(v.quotes,10000),favorite:!!v.favorite,completedWithoutEpisodes:!!v.completedWithoutEpisodes,episodes:unique(episodes),watched:unique(watched),viewings:Array.isArray(v.viewings)?v.viewings.map(x=>({id:str(x?.id),date:date(x?.date)})).filter(x=>x.id&&x.date):[]};
}
export function readMedia(raw) {
 if(!raw||raw.version!==1||!Array.isArray(raw.items))throw Error('Sinema arşivi biçimi geçersiz.');
 const items=raw.items.map(normalizeMedia);if(new Set(items.map(x=>x.id)).size!==items.length)throw Error('Mükerrer kayıt kimliği.');return {version:1,items};
}
export const emptyMedia=()=>({version:1,items:[]});
export function sameTitle(a,b){return a.kind===b.kind&&(['tmdb','imdb','tvmaze'].some(k=>a.sourceIds?.[k]&&a.sourceIds[k]===b.sourceIds?.[k])||(!Object.values(a.sourceIds??{}).some(Boolean)&&!Object.values(b.sourceIds??{}).some(Boolean)&&a.title.toLocaleLowerCase('tr')===b.title.toLocaleLowerCase('tr')&&a.year===b.year));}
export function saveMedia(archive,item){const normalized=normalizeMedia(item);if(archive.items.some(x=>x.id!==normalized.id&&sameTitle(x,normalized)))throw Error('Bu yapım zaten arşivinde.');return {...archive,items:[normalized,...archive.items.filter(x=>x.id!==normalized.id)]};}
export function toggleEpisode(item,season,number,checked,when=day()){const watched=item.watched.filter(e=>e.season!==season||e.number!==number);if(checked)watched.push({season,number,date:when});return normalizeMedia({...item,watched,status:checked&&item.status==='planned'?'watching':item.status});}
export function progress(item){const total=item.episodeCount||item.episodes.filter(e=>e.season>0).length;const count=item.watched.filter(e=>e.season>0).length;const next=item.episodes.find(e=>e.season>0&&!item.watched.some(w=>w.season===e.season&&w.number===e.number));return {count,total,next};}
export function mergeMedia(base,local,remote){const maps=[base,local,remote].map(a=>new Map(a.items.map(x=>[x.id,x])));const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);const items=[],conflicts=[];for(const id of new Set(maps.flatMap(m=>[...m.keys()]))){const [b,l,r]=maps.map(m=>m.get(id));let chosen;if(equal(l,r)||equal(r,b))chosen=l;else if(equal(l,b))chosen=r;else{conflicts.push((l??r)?.title??id);chosen=l;}if(chosen)items.push(chosen);}return {archive:{version:1,items},conflicts};}
export function mediaStats(items,year){
const completed=items.filter(i=>i.viewings.some(v=>v.date.startsWith(year)));const films=completed.filter(i=>i.kind==='movie'),series=completed.filter(i=>i.kind==='tv');let filmMinutes=0,seriesMinutes=0,filmViewings=0;
for(const i of items){if(i.kind==='movie'){const n=i.viewings.filter(v=>v.date.startsWith(year)).length;filmViewings+=n;filmMinutes+=i.runtime*n;}else for(const w of i.watched.filter(w=>w.date.startsWith(year)))seriesMinutes+=i.episodes.find(e=>e.season===w.season&&e.number===w.number)?.runtime||0;}
return {films:films.length,series:series.length,minutes:filmMinutes+seriesMinutes,filmMinutes,seriesMinutes,filmViewings,episodes:items.filter(i=>i.kind==='tv').reduce((n,i)=>n+i.watched.filter(w=>w.date.startsWith(year)).length,0)};}
