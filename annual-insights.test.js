import test from 'node:test';
import assert from 'node:assert/strict';
import {readingAnnual,mediaAnnual,ratingGroups,cultureSummary} from './annual-insights.js';
import {blankLibrary,saveBook,yearStats} from './model.js';
import {normalizeMedia,mediaStats} from './media-model.js';
import {readingTimeline} from './insights.js';
import {cachedSearch,visibleRows} from './performance.js';

test('annual reading totals match existing statistics, including repeated reading',()=>{
 const lib=saveBook(blankLibrary(),{title:'Kitap',rating:4,genre:'Roman',status:'finished',pages:200,date:'2026-06-02',readTwice:true,firstFinishedOn:'2025-01-02'},'2026-12-01');
 const annual=readingAnnual(lib.books);
 for(const r of annual){assert.equal(r.pages,yearStats(lib,r.year).pages);assert.equal(r.books.size,1);}
 assert.deepEqual(readingTimeline(lib,['2025','2026']).map(r=>r.pages),[200,200]);
 assert.deepEqual(readingTimeline(lib,['2025-01','2026-06']).map(r=>r.completed),[1,1]);
});
test('media annual totals match known runtime without inventing missing values',()=>{
 const items=[normalizeMedia({id:'a',kind:'movie',title:'Film',rating:8,runtime:100,viewings:[{id:'v',date:'2026-01-01'},{id:'w',date:'2026-02-01'}]}),normalizeMedia({id:'b',kind:'tv',title:'Dizi',episodes:[{season:1,number:1,runtime:20}],watched:[{season:1,number:1,date:'2026-01-01'},{season:1,number:2,date:'2026-01-01'}]})];
 const [r]=mediaAnnual(items);assert.equal(r.minutes,mediaStats(items,'2026').minutes);assert.equal(r.minutes,220);assert.equal(r.missingDuration,1);assert.equal(r.items.length,2);
 assert.match(cultureSummary(null,{items},'2026')[0][1],/açılmamış/);
});
test('ratings do not double count repeated genres or unrated items',()=>{
 const [r]=ratingGroups([{rating:4,genre:'Roman, roman'},{rating:2,genre:'Roman'},{rating:null,genre:'Roman'}],i=>i.genre.split(','),5);
 assert.equal(r.count,2);assert.equal(r.average,3);assert.deepEqual(r.ratings,{2:1,4:1});
});
test('large list windows retain every record and indexed search reuses normalized text',()=>{
 const rows=Array.from({length:10000},(_,i)=>({id:i,title:'Kitap '+i}));let reads=0;
 const search=cachedSearch(r=>{reads++;return [r.title];},(s,q)=>s.includes(q));
 assert.equal(rows.filter(r=>search(r,'kitap')).length,10000);
 assert.equal(rows.filter(r=>search(r,'9999')).length,1);assert.equal(reads,10000);
 assert.equal(visibleRows(rows).rows.length,100);assert.equal(visibleRows(rows).remaining,9900);
 assert.equal(visibleRows(rows,10000).remaining,0);
});
test('strict media import rejects invalid and duplicate viewing histories',async()=>{
 const {readMediaBackup}=await import('./media-model.js');
 const item={id:'a',kind:'movie',title:'Film',viewings:[{id:'v',date:'2026-02-01'}]};
 assert.equal(readMediaBackup({version:1,items:[item]}).items.length,1);
 assert.throws(()=>readMediaBackup({version:1,items:[{...item,viewings:[{id:'v',date:'invalid'}]}]}));
 assert.throws(()=>readMediaBackup({version:1,items:[{...item,viewings:[...item.viewings,...item.viewings]}]}));
});

test('annual totals include pauses without pages and multiple dated finishes on the same day',()=>{
 let lib=saveBook(blankLibrary(),{title:'Yarım',status:'paused',pages:300,date:'2025-02-01'},'2026-06-10');
 lib=saveBook(lib,{title:'Öykü',status:'finished',pages:25,readTwice:true,firstFinishedOn:'2026-01-01',date:'2026-01-01'},'2026-06-10');
 const [latest,previous]=readingAnnual(lib.books);
 assert.equal(latest.completions,2);
 assert.equal(latest.months[0].pages,50);
 assert.equal(previous.year,'2025');
 assert.equal(previous.paused,1);
 assert.equal(previous.pages,0);
});
