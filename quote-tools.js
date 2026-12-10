import {readLibrary} from './model.js?v=20261217';
import {matchesSearch, workKey} from './library-tools.js?v=20261217';
import {searchKey} from './inventory-model.js?v=20261217';

export function quoteEntries(library, query='') {
  return [...library.books].reverse().flatMap(book => (book.quotes || []).map((quote,index)=>({...quote,index,bookId:book.id,book})).reverse())
    .filter(q=>matchesSearch([q.text,q.book.title,q.book.author,q.page].join(' '),query));
}

function editionKey(book) {
  const work=workKey(book);
  return work && book.publisher ? [work,searchKey(book.publisher),searchKey(book.edition||'')].join('|') : '';
}
export function quoteSelectionForOwned(library,book) {
  const matches=library.books.filter(b=>book.isbn&&b.isbn===book.isbn||!book.isbn&&!b.isbn&&editionKey(book)&&editionKey(b)===editionKey(book));
  return matches.length===1?{source:'reading',book:matches[0]}:{source:'owned',book};
}
export function quoteBookOptions(library,query='',limit=12) {
  if(!query.trim())return [];
  const reading=[...library.books].sort((a,b)=>Number(b.status==='reading')-Number(a.status==='reading'));
  const isbns=new Set(reading.map(b=>b.isbn).filter(Boolean));
  const editions=new Set(reading.filter(b=>!b.isbn).map(editionKey).filter(Boolean));
  const match=b=>matchesSearch([b.title,b.author,b.publisher,b.isbn].join(' '),query);
  const options=reading.filter(match).map(book=>({source:'reading',book}));
  if(options.length>=limit)return options.slice(0,limit);
  for(const book of library.owned) {
    if(options.length>=limit)break;
    if(match(book)&&!(book.isbn&&isbns.has(book.isbn))&&!(!book.isbn&&editions.has(editionKey(book))))options.push({source:'owned',book});
  }
  return options;
}
function locate(library,ref) {
  const book=library.books.find(b=>b.id===ref.bookId);
  const quote=book?.quotes?.[ref.index];
  if(!quote||quote.text!==ref.text||quote.page!==ref.page)throw Error('Alıntı değişmiş veya silinmiş. Tekrar aç.');
  return book;
}
export function writeQuote(library,selection,data,ref=null,id=()=>crypto.randomUUID()) {
  const text=String(data.text||'').trim(), page=data.page===''||data.page==null?null:Number(data.page);
  if(!text||text.length>5000)throw Error('1–5000 karakterlik bir alıntı gir.');
  if(page!==null&&(!Number.isInteger(page)||page<1||page>100000))throw Error('Geçerli bir sayfa numarası gir.');
  const quote={text,page};
  if(ref) {
    const book=locate(library,ref);
    return readLibrary({...library,books:library.books.map(b=>b.id===book.id?{...b,quotes:b.quotes.map((q,i)=>i===ref.index?quote:q)}:b)});
  }
  const book=(selection?.source==='reading'?library.books:library.owned).find(b=>b.id===selection?.book.id);
  if(!book)throw Error('Önce bir kitap seç.');
  if(selection.source==='reading')return readLibrary({...library,books:library.books.map(b=>b.id===book.id?{...b,quotes:[...(b.quotes||[]),quote]}:b)});
  const {title,author,publisher,edition,isbn,cover,customCover,pages,genre,language,tags}=book;
  return readLibrary({...library,books:[...library.books,{id:id(),title,author,publisher,edition,isbn,cover,...(customCover===undefined?{}:{customCover}),pages,genre,language,tags,status:'planned',finishedOn:'',log:[],quotes:[quote]}]});
}
export function removeQuote(library,ref) {
  const book=locate(library,ref);
  return readLibrary({...library,books:library.books.map(b=>b.id===book.id?{...b,quotes:b.quotes.filter((_,i)=>i!==ref.index)}:b)});
}
