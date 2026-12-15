import {test} from 'node:test';import assert from 'node:assert/strict';import {normalizeMedia,emptyMedia,saveMedia,toggleEpisode,progress,mergeMedia,mediaStats,readMedia} from './media-model.js';
const item=normalizeMedia({id:'one',title:'Dizi',kind:'tv',status:'planned',sourceIds:{imdb:'tt123'},episodes:[{season:1,number:1,title:'A',runtime:40},{season:1,number:2,title:'B',runtime:40}],episodeCount:2});
test('episode progress and reversible watched record',()=>{const updated=toggleEpisode(item,1,1,true,'2026-12-11');assert.equal(updated.status,'watching');assert.equal(progress(updated).count,1);assert.equal(progress(updated).next.number,2);assert.equal(progress(toggleEpisode(updated,1,1,false)).count,0);assert.equal(mediaStats([updated],'2026').minutes,40);});
test('complete without inventing episode history',()=>{const done=normalizeMedia({...item,status:'finished',completedWithoutEpisodes:true,viewings:[{id:'v1',date:'2026-12-11'}]});assert.equal(done.watched.length,0);assert.equal(mediaStats([done],'2026').series,1);assert.equal(mediaStats([done],'2026').episodes,0);});
test('cross-source matching prevents duplicate IDs',()=>{assert.throws(()=>saveMedia(saveMedia(emptyMedia(),item),{...item,id:'two',sourceIds:{imdb:'tt123',tmdb:22}}),/zaten/);});
test('independent changes merge, conflicts preserve both without write',()=>{const original=saveMedia(emptyMedia(),item),local=saveMedia(original,{...item,rating:8}),remote=saveMedia(original,{...item,rating:9});assert.equal(mergeMedia(original,local,remote).conflicts.length,1);assert.equal(mergeMedia(original,local,original).archive.items[0].rating,8);});
test('invalid backup and unsafe poster are rejected',()=>{assert.throws(()=>readMedia({version:1,books:[]}));assert.equal(normalizeMedia({...item,poster:'javascript:alert(1)'}).poster,'');});

test('yearly runtime differentiates films and episodes, counts rewatches',()=>{const movie=normalizeMedia({id:'movie',kind:'movie',title:'Film',runtime:100,viewings:[{id:'a',date:'2026-01-01'},{id:'b',date:'2026-02-01'},{id:'c',date:'2025-12-31'}]});const tv=toggleEpisode(item,1,1,true,'2026-03-01');const s=mediaStats([movie,tv],'2026');assert.equal(s.films,1);assert.equal(s.filmViewings,2);assert.equal(s.filmMinutes,200);assert.equal(s.seriesMinutes,40);assert.equal(s.minutes,240);});

test('marking an already watched episode preserves its viewing date',()=>{
 const first=toggleEpisode(item,1,1,true,'2025-01-01');
 assert.equal(toggleEpisode(first,1,1,true,'2026-01-01').watched[0].date,'2025-01-01');
});
test('partial catalog refresh preserves manual episodes, known runtime and history',async()=>{
 const {mergeEpisodes}=await import('./media-model.js');
 const first=toggleEpisode(item,1,2,true,'2025-01-01');
 const merged=mergeEpisodes(first,[{season:1,number:1,title:'Updated',runtime:0}],1);
 assert.equal(merged.episodes.length,2);assert.equal(merged.episodes[0].runtime,40);assert.deepEqual(merged.watched,first.watched);
});
test('stale editor never overwrites a concurrently changed record',async()=>{
 const {saveMediaEdit}=await import('./media-model.js');
 const base=saveMedia(emptyMedia(),item),current=saveMedia(base,{...item,rating:8});
 assert.throws(()=>saveMediaEdit(current,{...item,rating:9},base.items[0]),/başka bir cihazda/);
 assert.equal(saveMediaEdit(base,{...item,rating:9},base.items[0]).items[0].rating,9);
 assert.throws(()=>saveMediaEdit(emptyMedia(),item,base.items[0]),/başka bir cihazda/);
});
test('clearing a viewing date does not silently delete the viewing entry',async()=>{
 const {changeViewingDate}=await import('./media-model.js');
 const first=normalizeMedia({...item,viewings:[{id:'v',date:'2025-01-01'}]});
 assert.throws(()=>changeViewingDate(first,'v',''),/Geçerli/);
 assert.equal(changeViewingDate(first,'v','2026-01-01').viewings[0].date,'2026-01-01');
});

test('a missing cloud row is not an explicit delete; real deletions still propagate',()=>{
 const base=saveMedia(emptyMedia(),item);
 assert.deepEqual(mergeMedia(base,base,null),{archive:base,conflicts:[]});
 assert.deepEqual(mergeMedia(base,base,emptyMedia()).archive,emptyMedia());
 const local=saveMedia(base,{...item,rating:9});
 assert.deepEqual(mergeMedia(base,local,null),{archive:local,conflicts:[]});
 assert.deepEqual(mergeMedia(base,local,emptyMedia()).conflicts,[item.title]);
});
test('sync retains the order of new and edited titles on each side',()=>{
 const base=saveMedia(emptyMedia(),item);
 const local=saveMedia(base,{id:'two',kind:'movie',title:'Yeni film'});
 assert.deepEqual(mergeMedia(base,local,base).archive,local);
 assert.deepEqual(mergeMedia(base,base,local).archive,local);
 const reordered=saveMedia(local,{...item,rating:7});
 assert.deepEqual(mergeMedia(local,reordered,local).archive,reordered);
});
test('media import preview deduplicates the file and never replaces existing reviews',async()=>{
 const {planMediaImport,readMediaBackup}=await import('./media-model.js');
 const base=saveMedia(emptyMedia(),{...item,review:'Önceki'});
 const movie={id:'m',title:'Film',kind:'movie',year:2000};
 const other={id:'n',title:'Başka',kind:'tv',sourceIds:{tmdb:123,imdb:'tt999'}};
 const incoming=readMediaBackup({version:1,items:[{...item,id:'new'},movie,{...movie,id:'m2',title:'film'},
   {...movie,id:'m3',year:2001},other,{...other,id:'n2',sourceIds:{imdb:'tt999'}}]});
 const plan=planMediaImport(base,incoming);
 assert.equal(plan.added,3);assert.equal(plan.skipped,3);
 assert.deepEqual(plan.archive.items.map(i=>i.id),['m','m3','n','one']);
 assert.equal(plan.archive.items.at(-1).review,'Önceki');
 assert.equal(base.items.length,1);
 assert.equal(planMediaImport(plan.archive,incoming).added,0);
});
test('the editor refuses invalid dates rather than silently discarding history',async()=>{
 const {saveMediaEdit}=await import('./media-model.js');
 assert.throws(()=>saveMediaEdit(emptyMedia(),{...item,viewings:[{id:'e',date:'10000-12-01'}]}),/Geçerli/);
});
