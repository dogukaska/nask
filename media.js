import {bindHeaderSearch} from './header-search.js?v=2';
import {mediaAnnual,renderAnnual,loadCulture} from './annual-insights.js?v=2';
import {cachedSearch,renderWindow,debounce} from './performance.js?v=1';
import {searchKey} from './inventory-model.js?v=20261217';
import {renderMediaInsights} from './media-insights.js?v=3';
import {bindRating} from './rating.js?v=1';
import {setupUserMenu} from './user-menu.js?v=20261211';
import {setupAccount} from './account.js?v=20261211';
import {openStory} from './story-card.js?v=2';
import {statuses,day,normalizeMedia,planMediaImport,readMediaBackup,emptyMedia,sameTitle,saveMedia,toggleEpisode,progress,mergeMedia,mediaStats,mergeEpisodes,saveMediaEdit,changeViewingDate} from './media-model.js?v=5';
import {readStoredLibrary,storeLibrary} from './library-storage.js?v=20261212';
const $=id=>document.getElementById(id);
const mediaRating=bindRating($('media-rating'));
const el=(tag,text='',cls='')=>{const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n;};
const btn=(text,fn,cls='quiet')=>{const b=el('button',text,cls);b.type='button';b.onclick=fn;return b;};
const uid=()=>crypto.randomUUID();
const guest='nask-media-v1:guest';
let key=guest,client,userId,raw=null,archive=emptyMedia(),base=emptyMedia(),loaded=false,working=false,syncing=false,scopeVersion=0,panel='movie',editItem,editOriginal,editScope,detailId,seasonRequest=0,searchRequest=0,detailRequestVersion=0;
const set=(id,msg)=>$(id).textContent=msg;
const headerSearch=bindHeaderSearch($('media-search-open'),$('media-header-search'),[$('media-query')]);
const mediaFilter=$('media-filter'),mediaFilterTrigger=$('media-filter-trigger');
mediaFilter.addEventListener('keydown',e=>{if(e.key==='Escape'&&mediaFilter.open){e.preventDefault();mediaFilter.open=false;mediaFilterTrigger.focus();}});
document.addEventListener('pointerdown',e=>{if(mediaFilter.open&&!mediaFilter.contains(e.target))mediaFilter.open=false;});
mediaFilter.addEventListener('focusout',e=>{if(e.relatedTarget&&!mediaFilter.contains(e.relatedTarget))mediaFilter.open=false;});
function positionMediaFilter(){if(!mediaFilter.open)return;const {top,bottom}=mediaFilterTrigger.getBoundingClientRect(),below=innerHeight-bottom,up=$('media-filter-options').scrollHeight+16>below&&top>below;mediaFilter.toggleAttribute('data-opens-up',up);mediaFilter.style.setProperty('--filter-panel-space',Math.max(0,(up?top:below)-14)+'px');}
mediaFilter.addEventListener('toggle',positionMediaFilter);window.addEventListener('resize',positionMediaFilter);
function notify(msg){set('notice',msg);$('notice').hidden=false;setTimeout(()=>$('notice').hidden=true,4000);}
function poster(item){if(!item.poster)return el('div','Nask','media-poster');const img=el('img','','media-poster');img.src=item.poster;img.alt='';img.loading='lazy';img.referrerPolicy='no-referrer';img.onerror=()=>img.replaceWith(el('div','Nask','media-poster'));return img;}
function row(item,handler,mode='archive'){
 const li=el('li','','book-row media-row'),copy=el('div','','book-copy media-copy');copy.append(el('strong',item.title),el('small',[item.year||'',item.kind==='tv'?'Dizi':'Film',mode==='archive'?statuses[item.status]:item.originalTitle].filter(Boolean).join(' · ')));if(mode==='archive'&&item.kind==='tv'){const p=progress(item);copy.append(el('small',item.completedWithoutEpisodes?'Tamamlandı':p.count+' / '+(p.total||'—')+' bölüm'+(p.next?' · S'+p.next.season+' B'+p.next.number:'')));}if(item.rating)copy.append(el('small','★ '+item.rating+'/10'));const control=btn(mode==='archive'?'':'Seç',handler);
 if(mode==='archive'){
  control.classList.add('icon-action');
  control.title='Ayrıntılar';
  control.setAttribute('aria-label','Ayrıntılar · '+item.title);
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  const use=document.createElementNS(svg.namespaceURI,'use');
  svg.setAttribute('class','icon');svg.setAttribute('aria-hidden','true');
  use.setAttribute('href','#i-info');svg.append(use);control.append(svg);
 }
 li.append(poster(item),copy,control);return li;
}
const mediaMatches=cachedSearch(i=>[i.title,i.originalTitle,i.director,i.genres,i.cast,i.country],(text,q)=>q.split(' ').every(t=>text.includes(t)));
let mediaLimit=100,mediaFilterKey,yearItems;
function renderList(){
 if(panel==='stats')return;
 const q=searchKey($('media-query').value),kind=panel==='movie'||panel==='tv'?panel:$('media-kind').value,status=$('media-status').value;
 const filterKey=JSON.stringify([key,panel,q,kind,status]);if(filterKey!==mediaFilterKey){mediaFilterKey=filterKey;mediaLimit=100;}
 const rows=archive.items.filter(i=>(panel==='watchlist'?i.status==='planned':i.status!=='planned')&&(!kind||i.kind===kind)&&(!status||(status==='favorite'?i.favorite:i.status===status))&&mediaMatches(i,q));
 const active=panel==='watchlist'?$('media-kind'):$('media-status');
 mediaFilter.toggleAttribute('data-filtered',Boolean(active.value));
 set('media-list-count',rows.length.toLocaleString('tr-TR')+' '+(panel==='movie'?'film':panel==='tv'?'dizi':'yapım')+(active.value?' · '+active.selectedOptions[0].textContent:''));
 renderWindow($('media-list'),$('media-more'),rows,i=>row(i,()=>openDetail(i.id)),mediaLimit);$('media-empty').hidden=rows.length>0;
}
$('media-more').onclick=()=>{mediaLimit+=100;renderList();};
function render(){
 renderList();
 if(yearItems!==archive.items){
  yearItems=archive.items;const years=[...new Set([day().slice(0,4),...archive.items.flatMap(i=>[...i.viewings,...i.watched].map(v=>v.date.slice(0,4)).filter(Boolean))])].sort().reverse();
  for(const id of ['media-year','media-summary-year']){const select=$(id),prev=select.value;select.replaceChildren(...years.map(y=>new Option(y,y)));if(years.includes(prev))select.value=prev;}
 }
 if(['movie','tv'].includes(panel))renderSummary();renderStats();
}
const minuteLabel=n=>n.toLocaleString('tr-TR')+' dk';
function metrics(target,rows){
 $(target).dataset.count=rows.length;
 $(target).replaceChildren(...rows.map(([label,value])=>{const d=el('div','',target==='media-metrics'?'':'metric');d.append(el('span',label),el('strong',String(value)));return d;}));}
function renderSummary(){const year=$('media-summary-year').value||day().slice(0,4),s=mediaStats(archive.items,year);metrics('media-summary-metrics',panel==='tv'?[['Bitirilen dizi',s.series],['İzlenen bölüm',s.episodes],['İzlenen süre',minuteLabel(s.seriesMinutes)]]:[['İzlenen film',s.films],['Toplam izleme',s.filmViewings],['İzlenen süre',minuteLabel(s.filmMinutes)]]);}
let annualMediaSource,annualMediaScope,annualMediaRows;
function renderStats(){if(panel!=='stats')return;const year=$('media-year').value||day().slice(0,4),years=[...$('media-year').options].map(o=>o.value),s=renderMediaInsights(archive.items,year,years),scope=$('media-stats-scope').value;
const target=$('media-annual'),current=archive,currentKey=key;
 if(annualMediaSource!==archive.items||annualMediaScope!==scope){annualMediaSource=archive.items;annualMediaScope=scope;annualMediaRows=mediaAnnual(archive.items.filter(i=>!scope||i.kind===scope));}
 renderAnnual(target,annualMediaRows,year,'media');
 for(const name of ['director','cast'])target.querySelector('[data-top="'+name+'"]').closest('details').hidden=false;
 const details=target.querySelector('[data-culture]'),result=details.querySelector('[data-culture-result]');result.textContent='';
 const load=()=>loadCulture(result,'media',currentKey,current,year,()=>key===currentKey&&archive===current&&$('media-year').value===year&&panel==='stats');
 details.ontoggle=()=>{if(details.open)void load();};if(details.open)void load();
 metrics('media-metrics',scope==='movie'?[['İzlenen film',s.films],['Toplam izleme',s.filmViewings],['Süre',minuteLabel(s.filmMinutes)]]:scope==='tv'?[['İzlenen dizi',s.seriesWatched],['Bitirilen dizi',s.series],['İzlenen bölüm',s.episodes],['Süre',minuteLabel(s.seriesMinutes)]]:[['İzlenen film',s.films],['İzlenen dizi',s.seriesWatched],['İzlenen bölüm',s.episodes],['Toplam süre',minuteLabel(s.minutes)],['Film süresi',minuteLabel(s.filmMinutes)],['Dizi süresi',minuteLabel(s.seriesMinutes)]]);
}
const panelQueries=new Map();
function switchPanel(p){
 if(panel!==p){
  panelQueries.set(panel,$('media-query').value);
  headerSearch.show(null);
  $('media-query').value=panelQueries.get(p)||'';
  mediaFilter.open=false;
 }
 panel=p;
 const label=({movie:'Filmlerde ara',tv:'Dizilerde ara',watchlist:'İzleme listesinde ara'})[p]||'Arşivde ara';
 $('media-query').placeholder=label;$('media-query').setAttribute('aria-label',label);
 headerSearch.show(p==='stats'?null:$('media-query'));$('media-add').hidden=p==='stats';for(const b of document.querySelectorAll('[data-panel]'))b.setAttribute('aria-pressed',String(b.dataset.panel===p));$('media-list-panel').hidden=p==='stats';$('media-stats').hidden=p!=='stats';$('media-year-summary').hidden=!['movie','tv'].includes(p);$('media-kind-field').hidden=p!=='watchlist';$('media-status-field').hidden=p==='watchlist';$('media-status').value='';$('media-kind').value='';set('media-heading',({movie:'Filmlerim',tv:'Dizilerim',watchlist:'İzleme Listem',stats:'İstatistikler'})[p]);render();}
async function loadScope(id,c){const version=++scopeVersion;loaded=false;$('media-refresh').hidden=!id;panelQueries.clear();headerSearch.reset();mediaFilter.open=false;client=c;userId=id;key=id?'nask-media-v1:account:'+id:guest;archive=emptyMedia();base=emptyMedia();raw=null;for(const d of document.querySelectorAll('dialog[open]'))d.close();render();set('media-sync','Arşiv açılıyor…');try{const stored=await readStoredLibrary(key);if(version!==scopeVersion)return;raw=stored;if(stored)readSnapshot(stored);loaded=true;set('media-sync',id?'Cihazdaki arşiv · eşitleme bekleniyor':'Bu cihazda saklanıyor · otomatik arama için giriş yap');render();if(id)void sync();}catch{if(version===scopeVersion)set('media-sync','Arşiv açılamadı; veri üzerine yazılmadı.');}}
async function persist(next,nextBase=base){const k=key,v=scopeVersion,expected=raw;const serialized=JSON.stringify({archive:next,base:nextBase});if(!await storeLibrary(k,expected,serialized,{suffix:":checkpoint",date:day()}))throw Error('Arşiv başka bir sekmede değişti. Sayfayı yenile; verinin üzerine yazılmadı.');if(v!==scopeVersion)return false;if(serialized===expected)return true;raw=serialized;archive=next;base=nextBase;
 try{localStorage.setItem(k+':changed',uid());}catch{}
 render();return true;}
async function mutate(fn){const v=scopeVersion;for(let tries=0;syncing&&tries<60;tries++)await new Promise(r=>setTimeout(r,100));if(v!==scopeVersion||!loaded||working||syncing)throw Error('Arşiv şu anda meşgul. Tekrar dene.');working=true;try{const next=fn(archive);if(!await persist(next))throw Error('Oturum değişti.');set('media-sync',userId?'Cihaza kaydedildi · eşitleme bekleniyor':'Bu cihazda kaydedildi.');}finally{working=false;}if(userId)void sync();}
function readSnapshot(stored){
 const data=JSON.parse(stored);
 const next=readMediaBackup(data.archive),nextBase=readMediaBackup(data.base);
 archive=next;base=nextBase;raw=stored;
}
const editingMedia=()=>['media-editor','media-detail','media-finder','media-backup'].some(id=>$(id).open);
let pendingSync=false;
async function sync(){
 if(!loaded||working||editingMedia())return;
 if(syncing){pendingSync=true;return;}
 syncing=true;
 const c=client,id=userId,v=scopeVersion,k=key,controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),20000);
 const stale=()=>v!==scopeVersion||controller.signal.aborted||editingMedia();
 try{
  // Always reconcile with this device first, including offline and guest tabs.
  const stored=await readStoredLibrary(k);
  if(stale())return;
  if(stored!==raw){
   if(!stored)throw Error('Arşiv okunamadı.');
   readSnapshot(stored);
   render();
   set('media-sync',id?'Cihazdaki arşiv · eşitleme bekleniyor':'Bu cihazda saklanıyor · otomatik arama için giriş yap');
  }
  if(!c||!id||navigator.onLine===false)return;
  const {data,error}=await c.from('nask_media_archives').select('revision,archive').eq('user_id',id).abortSignal(controller.signal).maybeSingle();
  if(error)throw error;
  if(stale())return;
  const remote=data?readMediaBackup(data.archive):null;
  const merged=mergeMedia(base,archive,remote);
  if(merged.conflicts.length){
   set('media-sync','Eşitleme çakışması: '+merged.conflicts.join(', ')+'. Cihaz verisi korundu; yedek al.');
   return;
  }
  const next=merged.archive;
  if(data?JSON.stringify(next)!==JSON.stringify(remote):next.items.length>0){
   const latest=await readStoredLibrary(k);
   if(stale())return;
   if(latest!==raw){pendingSync=true;return;}
   const revision=uid();
   const query=data?c.from('nask_media_archives').update({revision,archive:next}).eq('user_id',id).eq('revision',data.revision)
     :c.from('nask_media_archives').insert({user_id:id,revision,archive:next});
   const result=await query.select('revision').abortSignal(controller.signal).maybeSingle();
   if(result.error||!result.data)throw Error('Eşitleme değişti');
  }
  if(stale())return;
  if(await persist(next,next))set('media-sync','Hesapla eşitlendi.');
 }catch{
  if(v===scopeVersion)set('media-sync',id?'Eşitleme bekliyor · cihaz verisi korundu.':'Arşiv yenilenemedi; kayıtların üzerine yazılmadı.');
 }finally{
  clearTimeout(timer);syncing=false;
  const retry=pendingSync||v!==scopeVersion;
  pendingSync=false;
  if(retry)void sync();
 }
}
async function catalog(body){if(!client||!userId)throw Error('Otomatik arama için Dijital Çakı hesabına giriş yap. Manuel kayıt ekleyebilirsin.');const {data,error}=await client.functions.invoke('nask-media-catalog',{body});if(error||data?.error)throw Error(data?.error||'Katalog şu anda erişilemiyor. Manuel ekleyebilirsin.');return data;}
function openEditor(item){item=archive.items.find(x=>x.id===item.id)??item;editItem=normalizeMedia({...item,id:item.id||uid(),title:item.title||'Yeni yapım'});editOriginal=archive.items.find(x=>x.id===editItem.id);editScope=scopeVersion;
 set('media-editor-title',editOriginal?'Yapımı düzenle':'Yapım ekle');
 $('media-form').querySelector('details').open=false;
 $('media-title').value=item.title||'';$('media-edit-kind').value=editItem.kind;updateKindFields();$('media-edit-year').value=editItem.year||'';$('media-edit-status').value=editItem.status;mediaRating.set(editItem.rating);$('media-date').value='';$('media-favorite').checked=editItem.favorite;$('media-original').value=editItem.originalTitle;$('media-director').value=editItem.director;$('media-edit-genres').value=editItem.genres;$('media-runtime').value=editItem.runtime||'';$('media-season-count').value=editItem.seasonCount||'';$('media-review').value=editItem.review;$('media-quotes').value=editItem.quotes;set('media-editor-error','');$('media-finder').close();$('media-detail').close();$('media-editor').showModal();}
async function addViewing(id,date=day(),complete=false){await mutate(a=>{const i=a.items.find(x=>x.id===id);if(!i)throw Error('Kayıt bulunamadı.');return saveMedia(a,{...i,status:'finished',completedWithoutEpisodes:i.kind==='tv'&&complete&&!i.watched.length,viewings:[...i.viewings,{id:uid(),date}]});});}
function openDetail(id){const item=archive.items.find(i=>i.id===id);if(!item)return;detailId=id;seasonRequest++;const body=$('media-detail-body');body.replaceChildren();const head=el('div','','detail-header'),copy=el('div','','detail-info');const statusLine=el('p');
 const updateStatus=current=>{statusLine.textContent=[statuses[current.status],current.rating?'Puanım '+current.rating+'/10':'',current.tmdbRating?'TMDB '+current.tmdbRating.toFixed(1):'',current.imdbRating?'IMDb '+current.imdbRating.toFixed(1):''].filter(Boolean).join(' · ');};
 updateStatus(item);
 copy.append(el('h3',item.title),el('p',[item.year,item.kind==='tv'?'Dizi':'Film',item.director,item.runtime?item.runtime+' dk':''].filter(Boolean).join(' · ')),statusLine);head.append(poster(item),copy);const sections=el('div','','book-editor-sections detail-sections');body.append(head,sections);
 for(const [label,value] of [['Konusu',item.overview],['Oyuncular',item.cast],['Türler',item.genres],['Değerlendirme',item.review],['Alıntılar',item.quotes]])if(value){const d=el('details','','book-extra media-section');d.append(el('summary',label),el('p',value));sections.append(d);}
 const history=el('details','','book-extra media-section');history.append(el('summary','İzleme geçmişi ('+item.viewings.length+')'));for(const v of item.viewings){const r=el('div','','book-row'),d=el('input');d.type='date';d.value=v.date;d.setAttribute('aria-label','İzleme tarihi');d.onchange=()=>run(async()=>{try{await mutate(a=>saveMedia(a,changeViewingDate(a.items.find(x=>x.id===id),v.id,d.value)));openDetail(id);}catch(err){d.value=v.date;throw err;}});r.append(d,btn('Sil',()=>run(async()=>{if(!confirm('Bu izleme tarihi silinsin mi?'))return;await mutate(a=>saveMedia(a,{...a.items.find(x=>x.id===id),viewings:a.items.find(x=>x.id===id).viewings.filter(w=>w.id!==v.id)}));openDetail(id);})));history.append(r);}sections.append(history);
 if(item.kind==='tv'){const p=progress(item),section=el('details','','book-extra media-section');
 const summary=el('summary');
 section.append(summary);
 const refreshProgress=current=>{
  updateStatus(current);
  const {count,total}=progress(current);
  summary.textContent='Bölümler · '+count+'/'+(total||'—')+(current.completedWithoutEpisodes?' · tamamlandı':'');
 };
 refreshProgress(item);
 const controls=el('div','','actions'),season=el('input');season.type='number';season.min='0';season.max='1000';season.value=String(p.next?.season||item.watched.at(-1)?.season||1);season.setAttribute('aria-label','Sezon numarası');season.style.width='80px';const list=el('div'),note=el('p','','muted');const renderSeason=()=>{list.replaceChildren();const current=archive.items.find(x=>x.id===id);if(!current)return;refreshProgress(current);for(const e of current.episodes.filter(e=>e.season===Number(season.value))){const l=el('label','','media-episode');const ck=el('input');ck.type='checkbox';ck.checked=current.watched.some(w=>w.season===e.season&&w.number===e.number);ck.onchange=()=>run(async()=>{try{await mutate(a=>saveMedia(a,toggleEpisode(a.items.find(x=>x.id===id),e.season,e.number,ck.checked)));refreshProgress(archive.items.find(x=>x.id===id));}catch(err){ck.checked=!ck.checked;throw err;}});l.append(ck,el('span','B'+e.number+' · '+(e.title||'Bölüm '+e.number)));list.append(l);}};season.onchange=()=>{seasonRequest++;renderSeason();};controls.append(el('span','Sezon'),season,btn('Bölümleri getir',()=>run(async()=>{const n=Number(season.value),v=scopeVersion,r=++seasonRequest;if(!season.value||!season.checkValidity()){note.textContent='Geçerli bir sezon gir.';return;}note.textContent='Bölümler aranıyor…';try{const data=await catalog({action:'season',kind:'tv',ids:item.sourceIds,season:n});if(v!==scopeVersion||r!==seasonRequest||detailId!==id||!$('media-detail').open)return;await mutate(a=>{const x=a.items.find(x=>x.id===id);return saveMedia(a,mergeEpisodes(x,data.episodes,n));});renderSeason();note.textContent='';}catch(e){note.textContent=e.message;}})));section.append(controls,note,list);const manual=el('div','','actions'),number=el('input');number.type='number';number.min='1';number.placeholder='Bölüm';number.setAttribute('aria-label','Bölüm numarası');number.style.width='90px';manual.append(number,btn('İzledim',()=>run(async()=>{const n=Number(number.value),s=Number(season.value);if(!Number.isSafeInteger(n)||n<1||!Number.isSafeInteger(s)||s<0||s>1000||season.value==='')throw Error('Geçerli sezon ve bölüm gir.');await mutate(a=>{let x=a.items.find(x=>x.id===id);if(!x.episodes.some(e=>e.season===s&&e.number===n))x=normalizeMedia({...x,episodes:[...x.episodes,{season:s,number:n,title:'Bölüm '+n}]});return saveMedia(a,toggleEpisode(x,s,n,true));});renderSeason();number.value='';})));section.append(manual);section.ontoggle=()=>{if(section.open)renderSeason();};sections.append(section);}
 const actions=$('media-detail-actions'),secondary=el('div','','detail-actions');secondary.append(btn('Hikâye görseli',()=>run(()=>{const v=scopeVersion;return openStory({title:item.title,subtitle:[item.year,item.director].filter(Boolean).join(' · '),label:item.kind==='tv'?'İzlediğim dizi':'İzlediğim film',rating:item.rating?item.rating+'/10':'',poster:item.poster},()=>v===scopeVersion&&detailId===id&&$('media-detail').open);})),btn(item.kind==='tv'?'Diziyi bitirdim':'İzledim',()=>run(async()=>{await addViewing(id,day(),item.kind==='tv');openDetail(id);}), 'quiet'),btn('Sil',()=>run(async()=>{if(!confirm(item.title+' arşivden silinsin mi?'))return;await mutate(a=>({...a,items:a.items.filter(x=>x.id!==id)}));$('media-detail').close();}),'quiet danger'));actions.replaceChildren(secondary,btn('Düzenle',()=>openEditor(item),'primary'));if(!$('media-detail').open)$('media-detail').showModal();}
const run=async fn=>{try{await fn();}catch(e){notify(e.message||'İşlem tamamlanamadı.');}};
for(const b of document.querySelectorAll('[data-close]'))b.onclick=()=>b.closest('dialog').close();for(const b of document.querySelectorAll('[data-panel]'))b.onclick=()=>switchPanel(b.dataset.panel);$('media-query').addEventListener('input',debounce(renderList));for(const id of ['media-kind','media-status'])$(id).addEventListener('input',renderList);$('media-year').onchange=renderStats;for(const b of document.querySelectorAll('[data-media-scope]'))b.onclick=()=>{$('media-stats-scope').value=b.dataset.mediaScope;for(const other of document.querySelectorAll('[data-media-scope]'))other.setAttribute('aria-pressed',String(other===b));const metric=$('media-stats-metric');for(const o of metric.options)o.hidden=(b.dataset.mediaScope==='movie'&&['episodes','completions'].includes(o.value))||(b.dataset.mediaScope==='tv'&&o.value==='filmViewings');if(metric.selectedOptions[0]?.hidden)metric.value='minutes';renderStats();};$('media-summary-year').onchange=renderSummary;
function updateKindFields(){$('media-season-field').hidden=$('media-edit-kind').value!=='tv';}
$('media-edit-kind').onchange=updateKindFields;
$('media-edit-status').replaceChildren(...Object.entries(statuses).map(([v,l])=>new Option(l,v)));
$('media-add').onclick=()=>{if(!loaded)return;searchRequest++;set('media-search-note','');$('media-search-results').replaceChildren();$('media-search').value='';$('media-finder').showModal();};
$('media-manual').onclick=()=>openEditor({kind:panel==='tv'?'tv':'movie',status:'planned'});
$('media-search-form').onsubmit=e=>{e.preventDefault();void run(async()=>{const v=scopeVersion,r=++searchRequest;set('media-search-note','Aranıyor…');$('media-search-results').replaceChildren();try{const data=await catalog({action:'search',query:$('media-search').value});if(v!==scopeVersion||r!==searchRequest||!$('media-finder').open)return;const providers=Object.entries(data.sources??{}).filter(([,ok])=>ok).map(([name])=>({tmdb:'TMDB',omdb:'OMDb',tvmaze:'TVmaze'})[name]);set('media-search-note',(data.items.length?'': 'Sonuç bulunamadı. ')+(providers.length?'Erişilen kaynaklar: '+providers.join(' · '):'Katalog kaynaklarına erişilemedi.'));$('media-search-results').replaceChildren(...data.items.map(x=>{const item=normalizeMedia({...x,id:uid()});return row(item,()=>run(async()=>{if(v!==scopeVersion||r!==searchRequest||!$('media-finder').open)return;const detailRequest=++detailRequestVersion;set('media-search-note','Ayrıntılar getiriliyor…');let details;try{details=(await catalog({action:'details',kind:item.kind,ids:item.sourceIds})).item;}catch{}if(v!==scopeVersion||r!==searchRequest||detailRequest!==detailRequestVersion||!$('media-finder').open)return;const next=normalizeMedia({...item,...details,id:item.id});const existing=archive.items.find(i=>sameTitle(i,next));if(existing){$('media-finder').close();openDetail(existing.id);}else openEditor(next);}), 'search');}));}catch(err){if(v===scopeVersion&&r===searchRequest&&$('media-finder').open)set('media-search-note',err.message);}});};
$('media-form').onsubmit=e=>{e.preventDefault();void run(async()=>{try{if(editScope!==scopeVersion)throw Error('Oturum değişti.');const status=$('media-edit-status').value,date=$('media-date').value,kind=$('media-edit-kind').value;let viewings=editItem.viewings;if(date)viewings=[...viewings,{id:uid(),date}];else if(status==='finished'&&editItem.status!=='finished'&&!viewings.length)viewings=[{id:uid(),date:day()}];const item={...editItem,title:$('media-title').value,kind,year:Number($('media-edit-year').value),status,rating:Number($('media-rating').value)||null,originalTitle:$('media-original').value,director:$('media-director').value,genres:$('media-edit-genres').value,runtime:Number($('media-runtime').value),seasonCount:Number($('media-season-count').value),favorite:$('media-favorite').checked,review:$('media-review').value,quotes:$('media-quotes').value,viewings,completedWithoutEpisodes:kind==='tv'&&status==='finished'&&(editItem.completedWithoutEpisodes||!editItem.watched.length)};if(kind!==editItem.kind&&(Object.values(editItem.sourceIds).some(Boolean)||editItem.watched.length||editItem.viewings.length))throw Error('Katalog veya izleme geçmişi olan yapımın türü değiştirilemez.');const original=editOriginal;await mutate(a=>saveMediaEdit(a,item,original));$('media-editor').close();switchPanel(status==='planned'?'watchlist':kind);}catch(err){set('media-editor-error',err.message);}});};
$('media-export').onclick=()=>{if(!loaded){notify('Arşiv henüz açılmadı.');return;}const url=URL.createObjectURL(new Blob([JSON.stringify(archive,null,2)],{type:'application/json'}));const a=el('a');a.href=url;a.download='nask-film-dizi-'+day()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};$('media-import').onclick=()=>$('media-file').click();$('media-file').onchange=()=>run(async()=>{const file=$('media-file').files[0],v=scopeVersion;$('media-file').value='';if(!file)return;if(file.size>250_000_000)throw Error('Yedek dosyası 250 MB sınırını aşıyor.');const data=readMediaBackup(JSON.parse(await file.text()));if(v!==scopeVersion)return;const initial=archive,plan=planMediaImport(initial,data);
 if(!plan.added){notify('Yeni kayıt bulunamadı.');return;}
 if(!confirm(data.items.length+' kayıt bulundu. '+plan.added+' yeni kayıt birleştirilecek; mevcut kayıtlar korunacak. Devam edilsin mi?'))return;
 await mutate(a=>{
  if(a!==initial)throw Error('Arşiv değişti. Lütfen dosyayı tekrar seç.');
  return plan.archive;
 });
 notify('Yeni kayıtlar birleştirildi; mevcut kayıtlar değiştirilmedi.');});
$('media-checkpoint').onclick=()=>run(async()=>{const v=scopeVersion,k=key,stored=await readStoredLibrary(k+':checkpoint');if(v!==scopeVersion)return;if(!stored){notify('Henüz otomatik yedek yok.');return;}const snapshot=JSON.parse(stored),verified=readMediaBackup(JSON.parse(snapshot.raw).archive),url=URL.createObjectURL(new Blob([JSON.stringify(verified,null,2)],{type:'application/json'}));const a=el('a');a.href=url;a.download='nask-film-dizi-otomatik-'+snapshot.date+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});
const closeUserMenu=setupUserMenu($('user-control'));
$('reload-page').onclick=()=>location.reload();
$('backup-open').onclick=()=>{closeUserMenu();$('media-backup').showModal();};
$('media-refresh').onclick=()=>{closeUserMenu();void sync();};
const themeButtons=[...document.querySelectorAll('[data-theme-choice]')];
const systemTheme=matchMedia('(prefers-color-scheme: dark)');
function applyTheme(theme){if(theme==='system')delete document.documentElement.dataset.theme;else document.documentElement.dataset.theme=theme;document.querySelector('meta[name="theme-color"]').content=(theme==='dark'||theme==='system'&&systemTheme.matches)?'#303234':'#f0f4ed';for(const b of themeButtons){const active=b.dataset.themeChoice===theme;b.setAttribute('aria-pressed',String(active));b.tabIndex=active?0:-1;}}
let theme;try{theme=localStorage.getItem('okuma-rafi-tema');}catch{}applyTheme(['light','dark'].includes(theme)?theme:'system');systemTheme.addEventListener('change',()=>{if(!document.documentElement.dataset.theme)applyTheme('system');});for(const b of themeButtons)b.onclick=()=>{applyTheme(b.dataset.themeChoice);try{localStorage.setItem('okuma-rafi-tema',b.dataset.themeChoice);}catch{}};
await setupAccount({notice:notify,closeUserMenu,onSession(id,c){void loadScope(id,id?c:undefined);}});
if(!loaded&&!userId&&scopeVersion===0)await loadScope(undefined,undefined);
import('/hesap/portrait.js?v=1').then(({bindPortraits})=>bindPortraits(document.querySelectorAll('[data-dc-portrait]'))).catch(()=>{});
switchPanel('movie');
for(const dialog of document.querySelectorAll('.compact-dialog')){
 dialog.addEventListener('close',()=>{dialog.querySelector('.dialog-body').scrollTop=0;});
}
window.addEventListener('storage',e=>{if(e.key===key+':changed')void sync();});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void sync();});
for(const event of ['pageshow','online','focus'])window.addEventListener(event,sync);
setInterval(()=>{if(!document.hidden)void sync();},30000);

for(const id of ['media-finder','media-detail','media-editor','media-backup'])$(id).addEventListener('close',()=>{if(id==='media-finder')searchRequest++;if(id==='media-detail')seasonRequest++;setTimeout(()=>void sync(),0);});
if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});
