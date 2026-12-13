// Query normalization and bounded rendering, without hiding any matching records.
import {searchKey} from './inventory-model.js?v=20261217';
export function cachedSearch(fields, match) {
  const cache = new WeakMap();
  return (record,query) => {
    if(!query)return true;
    let text=cache.get(record);
    if(text===undefined){text=searchKey(fields(record).join(' '));cache.set(record,text);}
    return match(text,query);
  };
}
export function visibleRows(rows, limit=100) {
  return {rows:rows.slice(0,limit),remaining:Math.max(0,rows.length-limit)};
}
export function renderWindow(container,more,rows,makeRow,limit=100) {
  const visible=visibleRows(rows,limit);
  const fragment=document.createDocumentFragment();
  for(const record of visible.rows)fragment.append(makeRow(record));
  container.replaceChildren(fragment);
  more.hidden=!visible.remaining;
  more.textContent='Daha fazla göster · '+visible.remaining.toLocaleString('tr-TR')+' kayıt';
}
export function debounce(fn, delay=120) {
  let timer;
  return (...args)=>{clearTimeout(timer);timer=setTimeout(()=>fn(...args),delay);};
}
