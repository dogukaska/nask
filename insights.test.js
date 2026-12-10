import test from 'node:test';
import assert from 'node:assert/strict';
import {blankLibrary, saveBook, readLibrary, startReadingSession, finishDates, lastPage, totalReadPages, yearStats} from './model.js';
import {readingTimeline, distribution, collectionDistribution} from './insights.js';
import {parseQuotes, formatQuotes} from './book-details.js';
import {ownedBook} from './inventory-model.js';
test('book details and classification survive backup validation',()=>{
  const details={title:'Kitap', genre:'Roman', language:'Türkçe', tags:' tarih, Tarih, deneme ', notes:'Not', review:'Güzel', rating:5, quotes:parseQuotes('12 | Alıntı\nİkinci')};
  const lib=saveBook(blankLibrary(),{...details,status:'planned'});
  const book=readLibrary(JSON.parse(JSON.stringify(lib))).books[0];
  assert.deepEqual(book.tags,['Tarih','deneme']);
  assert.equal(book.rating,5);
  assert.equal(book.notes,'Not');
  assert.equal(book.review,'Güzel');
  assert.equal(formatQuotes(book.quotes),'12 | Alıntı\nİkinci');
  assert.equal(ownedBook(details).language,'Türkçe');
  assert.throws(()=>saveBook(lib,{...book,current:0,rating:6}));
});
test('rereading archives progress and counts each completion while goal counts unique books',()=>{
  let lib=saveBook(blankLibrary(),{title:'Kitap',pages:100,status:'finished',date:'2025-01-10'},'2026-12-10');
  const id=lib.books[0].id;
  lib=startReadingSession(lib,id);
  assert.equal(lastPage(lib.books[0]),0);
  assert.equal(totalReadPages(lib.books[0]),100);
  assert.equal(yearStats(lib,'2025').finished.length,1);
  lib=saveBook(lib,{...lib.books[0],status:'finished',date:'2026-02-10'},'2026-12-10');
  assert.deepEqual(finishDates(lib.books[0]),['2025-01-10','2026-02-10']);
  assert.equal(totalReadPages(lib.books[0]),200);
  assert.deepEqual(readingTimeline(lib,['2025-01','2026-02']).map(x=>[x.completed,x.pages]),[[1,100],[1,100]]);
  assert.equal(readLibrary(JSON.parse(JSON.stringify(lib))).books[0].sessions.length,1);
});
test('paused sessions and rank distributions remain separate',()=>{
  let lib=saveBook(blankLibrary(),{title:'Kitap',pages:100,status:'paused',current:25,date:'2025-03-02'},'2026-12-10');
  lib=startReadingSession(lib,lib.books[0].id);
  assert.equal(totalReadPages(lib.books[0]),25);
  assert.deepEqual(finishDates(lib.books[0]),[]);
  assert.deepEqual(distribution([{genre:'Roman'},{genre:'roman'},{}],'genre').map(x=>x.value),[2,1]);
});

test('collection shares use all books and count each tag only once per book',()=>{
  const books=[{tags:['Tarih','tarih','Roman']},{tags:[]},{tags:['Roman']},{}];
  const result=collectionDistribution(books,'tags');
  assert.deepEqual(result.map(x=>[x.label,x.value,x.share]),[
    ['Belirtilmemiş',2,.5],['Roman',2,.5],['tarih',1,.25]
  ]);
  assert.deepEqual(collectionDistribution([], 'shelf'),[]);
  assert.deepEqual(collectionDistribution([{shelf:'A'},{shelf:'B'},{shelf:'A'}],'shelf').map(x=>x.share),[2/3,1/3]);
});
