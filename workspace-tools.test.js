import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blankLibrary,readLibrary,today,lastPage} from './model.js?v=20261217';
import {unifiedSearch,quickProgress,authorBooks,seriesBooks,timeline,quoteKey,exportQuotes,deletedRecords,restoreRecord,initialLetter} from './workspace-tools.js?v=20261220';
const fixture=()=>readLibrary({...blankLibrary(),books:[{id:'r',title:'İstanbul',author:'Yazar',pages:100,status:'reading',log:[{date:'2025-01-01',pages:12}],tags:['Seri: Öyküler'],quotes:[{text:'Önemli söz',page:12}]}],owned:[{id:'o',title:'Öykü 2',author:'Yazar',tags:['Seri: Öyküler'],shelf:'Raf',pages:200}]});
test('unified search covers title, author, quote and inventory',()=>{
 const f=fixture();assert.deepEqual(unifiedSearch(f,' '),[]);
 assert.equal(unifiedSearch(f,'önemli')[0].source,'quote');
 assert.equal(unifiedSearch(f,'öykü 2')[0].source,'owned');
 assert.equal(unifiedSearch(f,'yazar').length,3);
 assert.equal(initialLetter('istanbul'),'İ');
});
test('quick progress only adds new pages, preserves quotes and other records',()=>{
 const f=fixture(),next=quickProgress(f,'r',20);
 assert.equal(lastPage(next.books[0]),20);
 assert.deepEqual(next.books[0].quotes,f.books[0].quotes);
 assert.deepEqual(next.owned,f.owned);
 assert.deepEqual(f.books[0].log,[{date:'2025-01-01',pages:12}]);
 assert.throws(()=>quickProgress(f,'r',11));assert.throws(()=>quickProgress(f,'r',101));
 assert.throws(()=>quickProgress(f,'o',20));assert.throws(()=>quickProgress(f,'r',20,'2999-01-01'));
 assert.equal(quickProgress(f,'r',12),f);
});
test('author/series and timeline are derived from existing stored data',()=>{
 const f=fixture();assert.equal(authorBooks(f,'YAZAR').length,2);
 assert.equal(seriesBooks(f,'Seri: Öyküler').length,2);
 assert.deepEqual(timeline(f).map(e=>[e.date,e.label]),[['2025-01-01','İlk ilerleme kaydı']]);
 const q=unifiedSearch(f,'önemli')[0];assert.match(exportQuotes([{...q.quote,book:q.book}],true),/## İstanbul/);
 assert.equal(quoteKey(q.quote),JSON.stringify(['r','Önemli söz',12]));
});
test('deletion archive and restoration preserve data and reject overwrites',()=>{
 const f=fixture(),next={...f,owned:[]};
 const [record]=deletedRecords(f,next);assert.equal(record.group,'owned');
 assert.deepEqual(restoreRecord(next,record),f);
 assert.throws(()=>restoreRecord(f,record),/zaten mevcut/);
 const q={group:'quote',bookId:'r',quote:{text:'Yeni söz',page:null}};
 assert.equal(restoreRecord(f,q).books[0].quotes.length,2);
 assert.throws(()=>restoreRecord(f,{...q,bookId:'missing'}),/Önce/);
 assert.deepEqual(f.books[0].quotes,[{text:'Önemli söz',page:12}]);
});
