import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blankLibrary,readLibrary} from './model.js?v=20261217';
import {quoteEntries,quoteBookOptions,quoteSelectionForOwned,writeQuote,removeQuote} from './quote-tools.js?v=20261219';
const fixture=()=>readLibrary({...blankLibrary(),books:[
  {id:'a',title:'Deneme',author:'Yazar',status:'planned',log:[]},
  {id:'b',title:'İstanbul',author:'Yılmaz',status:'reading',pages:300,log:[{date:'2025-01-01',pages:12}],quotes:[{text:'Merhaba',page:12},{text:'Merhaba',page:12}]}
],owned:[{id:'c',title:'Başka Kitap',author:'Ayşe',pages:200}]});
test('reading books first, owned books searchable, quotes searchable by source and text',()=>{
  const f=fixture();assert.deepEqual(quoteBookOptions(f),[]);assert.deepEqual(quoteBookOptions(f,'   '),[]);assert.equal(quoteBookOptions(f,'a')[0].book.id,'b');
  assert.equal(quoteBookOptions(f,'başka')[0].source,'owned');
  assert.equal(quoteEntries(f,'istanbul').length,2);
  assert.equal(quoteEntries(f,'merhaba').length,2);
});
test('quote editing and deleting preserve reading history and target the selected occurrence',()=>{
  const f=fixture(),ref=quoteEntries(f)[0];
  const next=writeQuote(f,null,{text:'Birinci\nİkinci',page:'25'},ref);
  assert.deepEqual(next.books[1].log,f.books[1].log);
  assert.equal(next.books[1].quotes[0].text,'Merhaba');
  assert.equal(next.books[1].quotes[1].text,'Birinci\nİkinci');
  assert.throws(()=>removeQuote(next,ref),/değişmiş/);
  assert.equal(removeQuote(next,quoteEntries(next)[0]).books[1].quotes.length,1);
});
test('owned-only quote creates a planned record without changing inventory',()=>{
  const f=fixture(),sel=quoteSelectionForOwned(f,f.owned[0]);
  const next=writeQuote(f,sel,{text:'Alıntı',page:''},null,()=> 'new');
  assert.deepEqual(next.owned,f.owned);
  assert.equal(next.books.at(-1).status,'planned');
  assert.deepEqual(next.books.at(-1).log,[]);
  assert.deepEqual(next.books.at(-1).quotes,[{text:'Alıntı',page:null}]);
  assert.throws(()=>writeQuote(f,sel,{text:'x',page:0}),/sayfa/);
});
