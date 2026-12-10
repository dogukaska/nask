import {searchKey, ownedBook, readInventory, canonicalIsbn} from './inventory-model.js?v=20261217';
import {finishDates, readingRuns, runPages} from './model.js?v=20261217';

export const workKey = book => book.title && book.author ? [searchKey(book.title),searchKey(book.author)].join('|') : '';
const words = text => searchKey(text).split(' ').filter(Boolean);
function near(a,b) {
  if (a===b) return true;
  if (a.length<4 || Math.abs(a.length-b.length)>1) return false;
  let i=0,j=0,edits=0;
  while(i<a.length&&j<b.length) {
    if(a[i]===b[j]) {i++;j++;continue;}
    if(++edits>1) return false;
    if(a.length>b.length) i++;
    else if(b.length>a.length) j++;
    else if(a[i]===b[j+1]&&a[i+1]===b[j]) {i+=2;j+=2;}
    else {i++;j++;}
  }
  return edits+(i<a.length||j<b.length?1:0)<=1;
}
export function matchesSearch(text, query) {
  const normalized=searchKey(text);
  const tokens=words(query);
  const candidates=normalized.split(' ');
  return tokens.every(t=>normalized.includes(t)||candidates.some(w=>near(t,w)));
}
export function readingIndex(books) {
  const index=new Map();
  for(const book of books) {
    const key=workKey(book);
    if(!key) continue;
    const current=index.get(key);
    index.set(key,{finished:Boolean(current?.finished||book.status==='finished'||finishDates(book).length), rating:Math.max(current?.rating||0,book.rating||0)});
  }
  return index;
}
export function smartMatch(book, mode, index) {
  const reading=index.get(workKey(book));
  switch(mode) {
    case 'unread': return !reading?.finished;
    case 'favorite': return (reading?.rating||0)>=4;
    case 'short': return Boolean(book.pages&&book.pages<=200);
    case 'missing': return !book.pages||!book.author||!book.publisher;
    default: return true;
  }
}
export function sortCollection(books, mode, index) {
  const compare=(a,b)=>a.localeCompare(b,'tr');
  const title=(a,b)=>compare(a.title,b.title);
  if(mode==='recent') return [...books].reverse();
  return [...books].sort((a,b)=>{
    if(mode==='author') return compare(a.author||'',b.author||'')||title(a,b);
    if(mode==='pages') return (a.pages??Infinity)-(b.pages??Infinity)||title(a,b);
    if(mode==='rating') return (index.get(workKey(b))?.rating||0)-(index.get(workKey(a))?.rating||0)||title(a,b);
    return title(a,b);
  });
}
export function duplicateGroups(books) {
  const candidates=new Map(), parent=books.map((_,i)=>i);
  const reviewed=books.map(b=>new Set(b.duplicateReviewedWith||[]));
  function root(i){while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i];}return i;}
  function join(a,b){parent[root(a)]=root(b);}
  for(const [i,book] of books.entries()) {
    for(const key of [workKey(book),book.isbn?'isbn:'+book.isbn:''].filter(Boolean)) {
      if(!candidates.has(key))candidates.set(key,[]);
      candidates.get(key).push(i);
    }
  }
  for(const group of candidates.values()) {
    if(!group.some(i=>reviewed[i].size)) {
      for(let j=1;j<group.length;j++)join(group[0],group[j]);
      continue;
    }
    for(let j=0;j<group.length;j++)for(let k=j+1;k<group.length;k++){
      const a=group[j], b=group[k];
      if(!(reviewed[a].has(books[b].id)&&reviewed[b].has(books[a].id)))join(a,b);
    }
  }
  const result=new Map();
  for(const [i,book] of books.entries()) {
    const key=root(i);if(!result.has(key))result.set(key,[]);result.get(key).push(book);
  }
  return [...result.values()].filter(g=>g.length>1);
}
function reviewGroup(library,ids) {
  const wanted=new Set(ids);
  if(wanted.size<2||wanted.size!==ids.length)throw Error('En az iki farklı kayıt seç.');
  const group=duplicateGroups(library.owned).find(g=>g.length===wanted.size&&g.every(b=>wanted.has(b.id)));
  if(!group)throw Error('Kitaplar değişti. Mükerrer listesini yeniden aç.');
  return group;
}
// A bibliographic merge never overwrites the chosen record. Edition-specific fields
// can only come from a compatible edition; conflicting values are left blank.
export function duplicateMergePreview(keeper, others) {
  const next={...keeper}, changes=[];
  const fill=(key,rows)=>{
    if(next[key] && (!Array.isArray(next[key]) || next[key].length)) return;
    const values=new Map();
    for(const book of rows)if(book[key]&&(!Array.isArray(book[key])||book[key].length))values.set(JSON.stringify(book[key]),book[key]);
    if(values.size===1){next[key]=values.values().next().value;changes.push(key);}
  };
  fill('author',others);
  const compatible=others.filter(b=>!(keeper.isbn&&b.isbn&&keeper.isbn!==b.isbn)
    && !(keeper.publisher&&b.publisher&&searchKey(keeper.publisher)!==searchKey(b.publisher)));
  fill('publisher',compatible);
  // If the retained and donor editions have different publishers or ISBN, never copy edition-specific fields.
  const sameEdition=compatible.filter(b=>(next.isbn&&b.isbn===next.isbn)
    || (next.publisher&&b.publisher&&searchKey(next.publisher)===searchKey(b.publisher)
      && !(next.isbn&&b.isbn&&next.isbn!==b.isbn)));
  fill('isbn',sameEdition);fill('pages',sameEdition);fill('cover',sameEdition);
  if(!next.cover&&!Object.hasOwn(next,'customCover'))fill('customCover',sameEdition);
  fill('shelf',others);fill('genre',others);fill('language',others);fill('tags',others);
  return {book:ownedBook(next),changes};
}
export function resolveDuplicateGroup(library, ids, mode, keeperId) {
  const group=reviewGroup(library,ids);
  const groupIds=new Set(group.map(b=>b.id));
  if(mode==='keep-all') {
    const owned=library.owned.map(b=>groupIds.has(b.id)?ownedBook({...b,duplicateReviewedWith:[...(b.duplicateReviewedWith||[]),...ids.filter(id=>id!==b.id)]}):b);
    return {...library,owned};
  }
  if(!['keep-one','merge'].includes(mode))throw Error('Geçerli bir işlem seç.');
  const keeper=group.find(b=>b.id===keeperId);
  if(!keeper)throw Error('Korunacak baskıyı seç.');
  const others=group.filter(b=>b.id!==keeperId);
  const next=mode==='merge'?duplicateMergePreview(keeper,others).book:keeper;
  if(next.isbn&&library.owned.some(b=>!groupIds.has(b.id)&&b.isbn===next.isbn))throw Error('Bu ISBN başka bir kayıtta kullanılıyor.');
  const owned=library.owned.filter(b=>!groupIds.has(b.id)||b.id===keeperId)
    .map(b=>b.id===keeperId?next:b);
  return {...library,owned};
}
export function bulkEdit(library, ids, key, value) {
  if(!['shelf','publisher','tags'].includes(key)||!String(value).trim()) throw Error('Bir alan ve değer seç.');
  const selected=new Set(ids);
  return {...library,...readInventory({...library,owned:library.owned.map(b=>selected.has(b.id)?ownedBook({...b,[key]:key==='tags'?[...(b.tags||[]),...value.split(',')]:value}):b)})};
}
export function suggestedMetadata(book, candidates) {
  // Only a title+author or exact ISBN match; never silently overwrite existing fields.
  const normalizeIsbn=value=>{try{return canonicalIsbn(value);}catch{return '';}};
  const isbn=normalizeIsbn(book.isbn);
  const matches=candidates.filter(c=>isbn ? normalizeIsbn(c.isbn)===isbn : Boolean(workKey(book)&&workKey(c)===workKey(book)
    && (!book.publisher || !c.publisher || searchKey(book.publisher)===searchKey(c.publisher))));
  const year=c=>Number(String(c.published||'').match(/\b(?:1[0-9]{3}|20[0-9]{2})\b/)?.[0]||0);
  return matches.filter(c=>['author','publisher','isbn','pages','cover'].some(k=>!book[k]&&c[k])).sort((a,b)=>year(b)-year(a));
}
export function fillMetadata(book,candidate) {
  if(!suggestedMetadata(book,[candidate]).length) return book;
  const result={...book};
  for(const key of ['author','publisher','isbn','pages','cover']) if(!result[key]&&candidate[key]) {
    if(key==='isbn') {try {result[key]=canonicalIsbn(candidate[key]);} catch {}}
    else result[key]=candidate[key];
  }
  return ownedBook(result);
}
export function quoteArchive(books,query='') {
  return books.flatMap(b=>(b.quotes||[]).filter(q=>matchesSearch([b.title,b.author,q.text].join(' '),query)).map(q=>({...q,title:b.title,author:b.author,id:b.id})));
}
export function dailyReading(books,year) {
  const days=new Map();
  for(const book of books) for(const run of readingRuns(book)) {
    const dates=new Set([...(run.log||[]).map(x=>x.date),...finishDates({...run,sessions:[]})]);
    for(const date of dates) if(date.startsWith(year+'-')) {
      const pages=runPages(run,date);
      if(pages>0)days.set(date,(days.get(date)||0)+pages);
    }
  }
  return days;
}
