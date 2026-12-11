import {viewingEvents,summarizeViewings,viewingPeriods,dailyViewings,mediaDistribution,topViewed} from './media-insights-model.js?v=1';
const $=id=>document.getElementById(id),fmt=new Intl.NumberFormat('tr-TR'),percent=new Intl.NumberFormat('tr-TR',{style:'percent',maximumFractionDigits:1});
const el=(tag,text='',cls='')=>{const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n;};
const dateLabel=d=>new Intl.DateTimeFormat('tr-TR',{dateStyle:'medium',timeZone:'UTC'}).format(new Date(d+'T00:00:00Z'));
const minute=n=>fmt.format(n)+' dk';
const units={filmViewings:'film izlemesi',episodes:'bölüm',completions:'dizi bitirişi',minutes:'dk'};
const metricText=(n,metric)=>fmt.format(n)+' '+units[metric];
function eventText(e){return e.kind==='film'?'Film izlendi':e.kind==='completion'?'Dizi bitirildi':'S'+e.season+' B'+e.number+(e.episodeTitle?' · '+e.episodeTitle:'');}
function renderChart(events,year,years){
  const metric=$('media-stats-metric').value,monthly=$('media-stats-period').value==='monthly',target=$('media-chart'),detail=$('media-chart-detail');
  const prefixes=monthly?Array.from({length:12},(_,i)=>year+'-'+String(i+1).padStart(2,'0')):years.slice().reverse();
  const rows=viewingPeriods(events,prefixes),max=Math.max(1,...rows.map(r=>r[metric]));
  target.toggleAttribute('data-yearly',!monthly);
  target.replaceChildren(...rows.map((r,i)=>{
    const label=monthly?new Intl.DateTimeFormat('tr-TR',{month:'short',timeZone:'UTC'}).format(new Date(Date.UTC(2000,i,1))):r.label;
    const button=el('button','','stats-bar');button.type='button';const desc=label+' · '+metricText(r[metric],metric);button.title=desc;button.setAttribute('aria-label',desc);
    const track=el('span','','stats-bar-track'),fill=el('span','','stats-bar-fill');fill.style.setProperty('--bar-height',r[metric]/max*100+'%');fill.hidden=!r[metric];track.append(fill);button.append(track,el('span',label,'stats-bar-label'));
    const active=()=>{for(const b of target.children)b.removeAttribute('data-active');button.setAttribute('data-active','');detail.textContent=desc;};button.onclick=button.onfocus=active;return button;
  }));
  detail.textContent='Toplam '+metricText(rows.reduce((n,r)=>n+r[metric],0),metric)+' · Ayrıntı için bir sütuna dokun.';
}
function renderCalendar(events,year){
  const daily=dailyViewings(events),target=$('media-calendar'),detail=$('media-calendar-detail'),start=new Date(year+'-01-01T00:00:00Z'),end=new Date(start);end.setUTCFullYear(start.getUTCFullYear()+1);
  const max=Math.max(1,...[...daily.values()].map(r=>r.length)),fragment=document.createDocumentFragment();
  for(let i=0;i<(start.getUTCDay()+6)%7;i++){const s=el('span');s.setAttribute('aria-hidden','true');fragment.append(s);}
  for(let d=new Date(start);d<end;d.setUTCDate(d.getUTCDate()+1)){
    const date=d.toISOString().slice(0,10),rows=daily.get(date)||[],s=summarizeViewings(rows),b=el('button','','calendar-day');
    b.type='button';b.dataset.level=rows.length?String(Math.ceil(rows.length/max*4)):'0';
    const desc=dateLabel(date)+' · '+s.filmViewings+' film izlemesi · '+s.episodes+' bölüm · '+s.completions+' dizi bitirişi · '+minute(s.minutes);
    b.title=desc;b.setAttribute('aria-label',desc);b.onclick=b.onfocus=()=>{detail.textContent=desc;};fragment.append(b);
  }
  target.replaceChildren(fragment);detail.textContent=fmt.format(daily.size)+' kayıtlı izleme günü · Gün seçerek ayrıntıyı gör.';
}
function renderTimeline(events,year){
  const target=$('media-timeline-results'),fragment=document.createDocumentFragment();
  for(const [date,rows] of dailyViewings(events)){
    const section=el('section','','media-timeline-day');section.append(el('h3',dateLabel(date)));
    for(const e of rows){const row=el('div','','media-timeline-row');row.append(el('strong',e.item.title),el('small',eventText(e)+(e.minutes?' · '+minute(e.minutes):''),'muted'));section.append(row);}fragment.append(section);
  }
  if(!events.length)fragment.append(el('p','Bu yılda kayıtlı izleme yok.','muted'));
  target.replaceChildren(fragment);$('media-timeline-title').textContent=year+' · İzleme zaman çizelgesi';
}
function renderReport(events,year){
  const s=summarizeViewings(events),topFilm=topViewed(events,'film'),topSeries=topViewed(events,'episode'),topDirector=mediaDistribution(events,'director').find(x=>x.label!=='Belirtilmemiş'),topGenre=mediaDistribution(events,'genres').find(x=>x.label!=='Belirtilmemiş');
  const longest=events.filter(e=>e.kind==='film'&&e.minutes).sort((a,b)=>b.minutes-a.minutes)[0];
  const report=[['İzlenen farklı film',fmt.format(s.films)],['Toplam film izlemesi',fmt.format(s.filmViewings)],['İzlenen farklı dizi',fmt.format(s.seriesWatched)],['Bitirilen dizi',fmt.format(s.series)],['İzlenen bölüm',fmt.format(s.episodes)],['Toplam bilinen süre',minute(s.minutes)],['Kayıtlı izleme günü',fmt.format(s.days)],['En çok izlenen film',topFilm?topFilm.title+' · '+fmt.format(topFilm.count)+' kez':'—'],['En çok bölüm izlenen dizi',topSeries?topSeries.title+' · '+fmt.format(topSeries.count)+' bölüm':'—'],['Öne çıkan yönetmen / yaratıcı',topDirector?topDirector.label+' · '+fmt.format(topDirector.value)+' yapım':'—'],['Öne çıkan tür',topGenre?topGenre.label+' · '+fmt.format(topGenre.value)+' yapım':'—'],['En uzun film',longest?longest.item.title+' · '+minute(longest.minutes):'—']];
  $('media-year-report').replaceChildren(...report.map(([label,value])=>{const row=el('div');row.append(el('span',label),el('strong',value));return row;}));
  $('media-download-report').onclick=()=>{const text='NASK · '+year+' izleme özeti\n\n'+report.map(r=>r.join(': ')).join('\n');const url=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));const a=el('a');a.href=url;a.download='nask-'+year+'-izleme-ozeti.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
}
function renderDistribution(events){
  const groups=mediaDistribution(events,$('media-distribution-kind').value),target=$('media-distribution'),count=new Set(events.map(e=>e.item.id)).size;
  target.replaceChildren(...groups.map(g=>{const row=el('div','','collection-distribution-row');row.setAttribute('role','listitem');const bar=el('progress');bar.max=1;bar.value=g.share;bar.setAttribute('aria-hidden','true');row.append(el('span',g.label,'collection-distribution-name'),el('strong',fmt.format(g.value)),el('span',percent.format(g.share),'collection-distribution-share'),bar);return row;}));
  if(!groups.length)target.append(el('p','Henüz kayıt yok.','muted'));
  $('media-distribution-summary').textContent=fmt.format(groups.length)+' grup · '+fmt.format(count)+' farklı yapım · Bir yapım birden fazla grupta olabilir.';
}
export function renderMediaInsights(items,year,years){
  const area=$('media-stats-scope').value,events=viewingEvents(items).filter(e=>!area||e.item.kind===area),selected=events.filter(e=>e.date.startsWith(year+'-'));
  const s=summarizeViewings(selected);
  $('media-insights-note').textContent='Süreler yalnızca kayıtlı film ve bölümlerin bilinen sürelerinden hesaplanır.'+(s.missingDuration?' '+fmt.format(s.missingDuration)+' kaydın süre bilgisi eksik.':'');
  $('media-stats-period').onchange=$('media-stats-metric').onchange=()=>renderChart(events,year,years);
  $('media-distribution-kind').onchange=()=>renderDistribution(selected);
  $('media-timeline-open').onclick=()=>{renderTimeline(selected,year);$('media-timeline-dialog').showModal();};
  if($('media-timeline-dialog').open)renderTimeline(selected,year);
  renderChart(events,year,years);renderCalendar(selected,year);renderReport(selected,year);renderDistribution(selected);
  return s;
}
