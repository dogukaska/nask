import test from 'node:test';
import assert from 'node:assert/strict';
import {matchesSearch, readingIndex, smartMatch, sortCollection, duplicateGroups, bulkEdit, suggestedMetadata, fillMetadata, quoteArchive, dailyReading} from './library-tools.js';
import {ownedBook} from './inventory-model.js';
import {blankLibrary,saveBook,startReadingSession,yearStats} from './model.js';
test('search ignores accents and tolerates a single typo but not unrelated words',()=>{
  assert.ok(matchesSearch('Suç ve Ceza · Dostoyevski','suc dostoyevksi'));
  assert.ok(matchesSearch('Rostemê Zal','rosteme'));
  assert.equal(matchesSearch('Suç ve Ceza','matematik'),false);
});
test('smart collections and sorting preserve separate physical editions',()=>{
  const b=[ownedBook({title:'A',author:'Yazar',pages:120}),ownedBook({title:'A',author:'Yazar',publisher:'X',pages:220}),ownedBook({title:'B',author:'Yazar'})];
  const index=readingIndex([{title:'A',author:'Yazar',rating:5,status:'finished',log:[]}]);
  assert.equal(b.filter(x=>smartMatch(x,'favorite',index)).length,2);
  assert.equal(b.filter(x=>smartMatch(x,'unread',index)).length,1);
  assert.equal(b.filter(x=>smartMatch(x,'short',index)).length,1);
  assert.equal(duplicateGroups(b).length,1);
  assert.equal(sortCollection(b,'pages',index)[2].title,'B');
});
test('bulk edits only selected ids and appends tags, preserving book records',()=>{
  const a=ownedBook({title:'A',tags:['eski'],pages:120}),b=ownedBook({title:'B',pages:100});
  const lib={owned:[a,b],shelves:[]};
  const result=bulkEdit(lib,[a.id],'tags','yeni');
  assert.deepEqual(result.owned[0].tags,['eski','yeni']);
  assert.deepEqual(result.owned[1],b);
  assert.deepEqual(lib.owned[0].tags,['eski']);
  assert.throws(()=>bulkEdit(lib,[a.id],'pages','4'));
});
test('metadata requires bibliographic match and never replaces populated fields',()=>{
  const book=ownedBook({title:'A',author:'B',publisher:'C',pages:125});
  const candidate={title:'A',author:'B',publisher:'C',pages:200,isbn:'9780140449136'};
  assert.equal(suggestedMetadata(book,[{...candidate,publisher:'Other'}]).length,0);
  assert.equal(suggestedMetadata(book,[{...candidate,author:'Different'}]).length,0);
  const result=fillMetadata(book,candidate);
  assert.equal(result.pages,125);
  assert.equal(result.isbn,candidate.isbn);
  assert.equal(result.id,book.id);
  assert.deepEqual(suggestedMetadata(book,[{...candidate,published:'1980'},{...candidate,published:'2024'}]).map(x=>x.published),['2024','1980']);
});
test('quote archive and calendar include reading history and stay consistent with yearly pages',()=>{
  let lib=saveBook(blankLibrary(),{title:'Kitap',author:'Yazar',pages:100,status:'finished',date:'2025-01-10',quotes:[{text:'Deneme metni',page:2}]},'2026-12-10');
  lib=startReadingSession(lib,lib.books[0].id);
  lib=saveBook(lib,{...lib.books[0],status:'finished',date:'2026-02-10'},'2026-12-10');
  assert.equal(quoteArchive(lib.books,'denme').length,1);
  assert.equal(dailyReading(lib.books,'2025').get('2025-01-10'),100);
  assert.equal([...dailyReading(lib.books,'2026').values()].reduce((a,b)=>a+b,0),yearStats(lib,'2026').pages);
});
