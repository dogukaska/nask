import {matchesSearch} from './library-tools.js?v=20261217';
import {readLibrary,lastPage,readingRuns,finishDates,validDate,today} from './model.js?v=20261217';
import {searchKey} from './inventory-model.js?v=20261217';
export function unifiedSearch(library,query,limit=30) {
  if(!query.trim())return [];
  const categories=[[],[],[]];
  for(const [source,books,bucket] of [['reading',library.books,0],['owned',library.owned,1]])for(const book of books){
    if(categories[bucket].length<limit&&matchesSearch([book.title,book.author,book.publisher,book.isbn].join(' '),query))categories[bucket].push({source,book});
    if(source==='reading'&&categories[2].length<limit)for(const [index,q] of (book.quotes??[]).entries()){
      if(categories[2].length>=limit)break;
      if(matchesSearch([q.text,book.title,book.author].join(' '),query))categories[2].push({source:'quote',book,quote:{...q,index,bookId:book.id}});
    }
    if(source==='owned'&&categories[1].length>=limit)break;
  }
  const result=[], positions=[0,0,0];
  while(result.length<limit){
    let added=false;
    for(let i=0;i<categories.length&&result.length<limit;i++)if(positions[i]<categories[i].length){result.push(categories[i][positions[i]++]);added=true;}
    if(!added)break;
  }
  return result;
}
export function quickProgress(library,id,raw,date=today()) {
  const book=library.books.find(b=>b.id===id), page=Number(raw);
  if(raw===''||raw==null||!book||book.status!=='reading')throw Error('Okumakta olduğun bir kitap seç.');
  const current=lastPage(book);
  if(!Number.isSafeInteger(page)||page<current||page>(book.pages??100000)||!validDate(date)||date>today())throw Error('Geçerli, önceki ilerlemeden düşük olmayan bir sayfa gir.');
  if(page===current)return library;
  const log=book.log.map(e=>({...e}));const entry=log.find(e=>e.date===date);
  if(entry)entry.pages+=page-current;else log.push({date,pages:page-current});
  return readLibrary({...library,books:library.books.map(b=>b.id===id?{...b,log}:b)});
}
export const authorBooks=(library,author)=>[['reading',library.books],['owned',library.owned]].flatMap(([source,books])=>books.filter(b=>b.author&&searchKey(b.author)===searchKey(author)).map(book=>({source,book})));
export const seriesTags=book=>(book.tags??[]).filter(t=>/^seri:/i.test(t));
export const seriesBooks=(library,tag)=>[['reading',library.books],['owned',library.owned]].flatMap(([source,books])=>books.filter(b=>seriesTags(b).some(t=>searchKey(t)===searchKey(tag))).map(book=>({source,book})));
export function timeline(library) {
  const result=[];
  for(const book of library.books){
    for(const [index,run] of readingRuns(book).entries()){
      if(run.log.length)result.push({book,date:run.log[0].date,label:index?'Yeniden okuma kaydı':'İlk ilerleme kaydı'});
      if(run.pausedOn)result.push({book,date:run.pausedOn,label:'Yarıda bıraktı'});
    }
    for(const date of finishDates(book))result.push({book,date,label:'Bitirdi'});
  }
  return result.sort((a,b)=>b.date.localeCompare(a.date));
}
export const quoteKey=q=>JSON.stringify([q.bookId,q.text,q.page]);
export function exportQuotes(quotes,markdown=false){
  return quotes.map(q=>[markdown?'## '+q.book.title:q.book.title,[q.book.author,q.page?'s. '+q.page:''].filter(Boolean).join(' · '),q.text].join('\n')).join('\n\n---\n\n');
}

export function deletedRecords(before,after) {
  return ['books','owned'].flatMap(group=>{
    const ids=new Set(after[group].map(b=>b.id));
    return before[group].filter(b=>!ids.has(b.id)).map(book=>({group,book}));
  });
}
export function restoreRecord(library,record){
  if(record.group==='quote'){
    const book=library.books.find(b=>b.id===record.bookId);
    if(!book)throw Error('Önce alıntının kitabını geri yükle.');
    const quote=record.quote;
    if((book.quotes??[]).some(q=>q.text===quote.text&&q.page===quote.page))throw Error('Bu alıntı zaten mevcut.');
    return readLibrary({...library,books:library.books.map(b=>b.id===book.id?{...b,quotes:[...(b.quotes??[]),quote]}:b)});
  }
  if(!['books','owned'].includes(record.group))throw Error('Geçersiz kurtarma kaydı.');
  if(library[record.group].some(b=>b.id===record.book.id))throw Error('Bu kayıt zaten mevcut; mevcut verinin üzerine yazılmadı.');
  return readLibrary({...library,[record.group]:[...library[record.group],record.book]});
}
export function initialLetter(title){return title.trim().charAt(0).toLocaleUpperCase('tr');}
