import {test} from 'node:test';
import assert from 'node:assert/strict';
import {normalizeMedia} from './media-model.js';
import {viewingEvents,summarizeViewings,viewingPeriods,dailyViewings,mediaDistribution,topViewed} from './media-insights-model.js';
const film=normalizeMedia({id:'film',kind:'movie',title:'Film',runtime:100,rating:9.5,director:'A',genres:'Drama, Drama, Komedi',country:'Türkiye',year:2024,viewings:[{id:'a',date:'2026-01-01'},{id:'b',date:'2026-01-01'},{id:'c',date:'2025-12-31'}]});
const tv=normalizeMedia({id:'tv',kind:'tv',title:'Dizi',director:'a',genres:'Drama',episodes:[{season:1,number:1,runtime:40}],watched:[{season:1,number:1,date:'2026-02-01'},{season:1,number:2,date:'2026-02-01'},{season:1,number:3,date:''}],viewings:[{id:'d',date:'2026-02-02'}]});
const events=viewingEvents([film,tv]),year=events.filter(e=>e.date.startsWith('2026'));
test('dated viewings count rewatches and episodes separately, no fabricated minutes',()=>{
 const s=summarizeViewings(year);assert.equal(s.films,1);assert.equal(s.filmViewings,2);assert.equal(s.seriesWatched,1);assert.equal(s.series,1);assert.equal(s.episodes,2);assert.equal(s.minutes,240);assert.equal(s.missingDuration,1);assert.equal(s.days,3);
 assert.equal(events.length,6);assert.equal(viewingPeriods(events,['2026-01','2026-02','2025'])[1].minutes,40);assert.equal(dailyViewings(year).get('2026-01-01').length,2);
});
test('distribution deduplicates titles and tags, respects decimal ratings',()=>{
 assert.deepEqual(mediaDistribution(year,'director'),[{label:'a',value:2,share:1}]);
 assert.equal(mediaDistribution(year,'genres').find(g=>g.label==='Drama').value,2);
 assert.equal(mediaDistribution(year,'rating').find(g=>g.label==='9,5/10').value,1);
 assert.equal(topViewed(year,'film').count,2);
});
test('empty archive and completion without episodes have no invented time',()=>{
 assert.equal(summarizeViewings([]).minutes,0);assert.deepEqual(mediaDistribution([],'cast'),[]);
 const done=normalizeMedia({id:'done',kind:'tv',title:'Done',viewings:[{id:'x',date:'2026-01-01'}]});
 const s=summarizeViewings(viewingEvents([done]));assert.equal(s.series,1);assert.equal(s.episodes,0);assert.equal(s.minutes,0);
});
