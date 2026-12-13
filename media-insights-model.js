// Derived statistics only: never invent dates, durations, metadata or viewing events.
export function viewingEvents(items) {
  return items.flatMap(item => {
    const events = item.viewings.filter(v => v.date).map(v => ({
      item, date:v.date, kind:item.kind === 'movie' ? 'film' : 'completion',
      minutes:item.kind === 'movie' ? item.runtime || 0 : 0
    }));
    if (item.kind === 'tv') {
      const episodes = new Map(item.episodes.map(e => [e.season+':'+e.number,e]));
      for (const w of item.watched.filter(w=>w.date)) {
        const episode=episodes.get(w.season+':'+w.number);
        events.push({item,date:w.date,kind:'episode',minutes:episode?.runtime||0,season:w.season,number:w.number,episodeTitle:episode?.title||''});
      }
    }
    return events;
  }).sort((a,b)=>b.date.localeCompare(a.date)||a.item.title.localeCompare(b.item.title,'tr'));
}
export function summarizeViewings(events) {
  const films=events.filter(e=>e.kind==='film'), episodes=events.filter(e=>e.kind==='episode'), completions=events.filter(e=>e.kind==='completion');
  const sum=rows=>rows.reduce((n,e)=>n+e.minutes,0);
  return {films:new Set(films.map(e=>e.item.id)).size,series:new Set(completions.map(e=>e.item.id)).size,seriesWatched:new Set([...episodes,...completions].map(e=>e.item.id)).size,
    filmViewings:films.length,episodes:episodes.length,completions:completions.length,filmMinutes:sum(films),seriesMinutes:sum(episodes),minutes:sum(events),
    days:new Set(events.map(e=>e.date)).size,missingDuration:[...films,...episodes].filter(e=>!e.minutes).length};
}
export function viewingPeriods(events,prefixes) {
  const groups=new Map(prefixes.map(p=>[p,[]])), lengths=[...new Set(prefixes.map(p=>p.length))];
  for(const e of events)for(const n of lengths)groups.get(e.date.slice(0,n))?.push(e);
  return prefixes.map(label=>({label,...summarizeViewings(groups.get(label))}));
}
export function dailyViewings(events) {
  const days=new Map();
  for(const e of events){const rows=days.get(e.date)||[];rows.push(e);days.set(e.date,rows);}
  return days;
}
export function mediaDistribution(events,key) {
  const items=[...new Map(events.map(e=>[e.item.id,e.item])).values()];
  const groups=new Map();
  for(const item of items){
    const raw=key==='kind'?(item.kind==='movie'?'Film':'Dizi'):key==='decade'?(item.year?Math.floor(item.year/10)*10+'’ler':''):key==='rating'?(item.rating?item.rating.toLocaleString('tr-TR')+'/10':''):item[key]||'';
    const labels=new Map(((['director','genres','country','cast'].includes(key)?String(raw).split(','):[String(raw)]).map(s=>s.trim()).filter(Boolean)).map(s=>[s.toLocaleLowerCase('tr'),s]));
    if(!labels.size) labels.set('belirtilmemiş','Belirtilmemiş');
    for(const [id,label] of labels){const group=groups.get(id)||{label,value:0};group.value++;groups.set(id,group);}
  }
  return [...groups.values()].sort((a,b)=>b.value-a.value||a.label.localeCompare(b.label,'tr')).map(g=>({...g,share:g.value/items.length}));
}
export function topViewed(events,kind) {
  const counts=new Map();
  for(const e of events.filter(e=>e.kind===kind)){const entry=counts.get(e.item.id)||{title:e.item.title,count:0};entry.count++;counts.set(e.item.id,entry);}
  return [...counts.values()].sort((a,b)=>b.count-a.count||a.title.localeCompare(b.title,'tr'))[0];
}
