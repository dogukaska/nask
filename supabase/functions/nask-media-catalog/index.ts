const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, apikey, x-client-info, content-type','Access-Control-Allow-Methods':'POST, OPTIONS','Content-Type':'application/json'};
const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers});
const tmdbToken=(Deno.env.get('TMDB_TOKEN')??Deno.env.get('TMDB_API_KEY')??'').trim().replace(/^Bearer\s+/i,''), omdbKey=(Deno.env.get('OMDB_API_KEY')??'').trim();
async function json(url:string,opts:RequestInit={}){const r=await fetch(url,{...opts,signal:AbortSignal.timeout(7000)});if(!r.ok)throw Error('provider unavailable');return await r.json();}
const tmdb=(path:string,params:Record<string,string>={})=>{if(!tmdbToken)throw Error('TMDB not configured');const key=/^[a-f0-9]{32}$/i.test(tmdbToken);return json('https://api.themoviedb.org/3/'+path+'?'+new URLSearchParams({language:'tr-TR',...params,...(key?{api_key:tmdbToken}:{})}),key?{}:{headers:{Authorization:'Bearer '+tmdbToken}});};
const omdb=(params:Record<string,string>)=>{if(!omdbKey)throw Error('OMDb not configured');return json('https://www.omdbapi.com/?'+new URLSearchParams({apikey:omdbKey,...params}));};
const maze=(path:string)=>json('https://api.tvmaze.com/'+path);
const year=(d:unknown)=>Number(String(d??'').slice(0,4))||0;
const text=(s:unknown)=>typeof s==='string'?s.replace(/<[^>]*>/g,'').trim():'';
const poster=(p:unknown)=>typeof p==='string'&&p.startsWith('/')?'https://image.tmdb.org/t/p/w500'+p:'';
const mitem=(v:any,kind:string)=>({kind,title:v.title??v.name,originalTitle:v.original_title??v.original_name,year:year(v.release_date??v.first_air_date),poster:poster(v.poster_path),overview:v.overview,sourceIds:{tmdb:v.id},tmdbRating:v.vote_average});
const oitem=(v:any)=>({kind:v.Type==='series'?'tv':'movie',title:v.Title,year:year(v.Year),poster:v.Poster,sourceIds:{imdb:v.imdbID}});
const vitem=(v:any)=>({kind:'tv',title:v.name,year:year(v.premiered),poster:v.image?.medium,overview:text(v.summary),sourceIds:{tvmaze:v.id,imdb:v.externals?.imdb}});
const optional=async(fn:()=>Promise<any>)=>{try{return await fn();}catch{return null;}};
const episode=(e:any)=>({season:e.season_number??e.season,number:e.episode_number??e.number,title:e.name,runtime:e.runtime??0,airDate:e.air_date??e.airdate});
Deno.serve(async(req)=>{
 if(req.method==='OPTIONS')return reply({});
 if(req.method!=='POST')return reply({error:'Method not allowed'},405);
 // Gateway JWT plus verification against Auth prevents unauthenticated use of upstream keys.
 const auth=req.headers.get('Authorization');
 if(!auth)return reply({error:'Oturum gerekli.'},401);
 try{const r=await fetch(Deno.env.get('SUPABASE_URL')+'/auth/v1/user',{headers:{Authorization:auth,apikey:Deno.env.get('SUPABASE_ANON_KEY')??''},signal:AbortSignal.timeout(5000)});if(!r.ok)return reply({error:'Oturum gerekli.'},401);}catch{return reply({error:'Oturum doğrulanamadı.'},503);}
 try{
 const body=await req.json();
 if(body.action==='search'){
  const q=typeof body.query==='string'?body.query.trim().slice(0,160):'';if(q.length<2)return reply({items:[]});
  const [m,o,v]=await Promise.all([optional(()=>tmdb('search/multi',{query:q,include_adult:'false'})),optional(()=>omdb({s:q})),optional(()=>maze('search/shows?q='+encodeURIComponent(q)))]);
  const items=[...(m?.results??[]).filter((x:any)=>['movie','tv'].includes(x.media_type)).map((x:any)=>mitem(x,x.media_type)),...(o?.Search??[]).filter((x:any)=>['movie','series'].includes(x.Type)).map(oitem),...(v??[]).map((x:any)=>vitem(x.show))];
  const seen=new Set<string>();return reply({items:items.filter(x=>{const k=x.kind+'|'+String(x.title).toLowerCase()+'|'+x.year;if(seen.has(k))return false;seen.add(k);return true;}).slice(0,40),sources:{tmdb:!!m,omdb:!!o&&o.Error!=='Invalid API key!',tvmaze:!!v}});
 }
 const type=body.kind==='tv'?'tv':body.kind==='movie'?'movie':null;if(!type)return reply({error:'Geçersiz tür.'},400);
 const id=Number(body.ids?.tmdb), mid=/^tt\d+$/.test(body.ids?.imdb??'')?body.ids.imdb:'', vid=Number(body.ids?.tvmaze);
 let tm=Number.isSafeInteger(id)&&id>0?id:0;
 if(!tm&&mid){const result=await optional(()=>tmdb('find/'+mid,{external_source:'imdb_id'}));tm=(type==='tv'?result?.tv_results:result?.movie_results)?.[0]?.id??0;}
 if(body.action==='season'){
  const season=Number(body.season);if(type!=='tv'||!Number.isInteger(season)||season<0||season>1000)return reply({error:'Geçersiz sezon.'},400);
  const result=tm?await optional(()=>tmdb('tv/'+tm+'/season/'+season)):null;
  if(result)return reply({episodes:(result.episodes??[]).map(episode)});
  let show=vid>0&&Number.isSafeInteger(vid)?vid:0;if(!show&&mid){const m=await optional(()=>maze('lookup/shows?imdb='+mid));show=m?.id??0;}
  const eps=show?await optional(()=>maze('shows/'+show+'/episodes?specials=1')):null;
  if(eps)return reply({episodes:eps.filter((e:any)=>e.season===season).map(episode)});
  return reply({error:'Bölümler bulunamadı.'},503);
 }
 if(body.action!=='details')return reply({error:'Geçersiz istek.'},400);
 const d=tm?await optional(()=>tmdb(type+'/'+tm,{append_to_response:'credits,external_ids'})):null;
 const imdb=d?.imdb_id??d?.external_ids?.imdb_id??mid;
 const [o,v]=await Promise.all([imdb?optional(()=>omdb({i:imdb,plot:'short'})):null,type==='tv'?(vid>0&&Number.isSafeInteger(vid)?optional(()=>maze('shows/'+vid)):imdb?optional(()=>maze('lookup/shows?imdb='+imdb)):null):null]);
 if(!d&&o?.Response!=='True'&&!v)return reply({error:'Yapım ayrıntıları bulunamadı.'},503);
 const item=d?mitem(d,type):o?.Response==='True'?oitem(o):vitem(v);
 return reply({item:{...item,sourceIds:{tmdb:tm||undefined,imdb:imdb||v?.externals?.imdb||undefined,tvmaze:v?.id||undefined},director:d?.credits?.crew?.filter((x:any)=>x.job==='Director').map((x:any)=>x.name).join(', ')||d?.created_by?.map((x:any)=>x.name).join(', ')||text(o?.Director),cast:d?.credits?.cast?.slice(0,8).map((x:any)=>x.name).join(', ')||text(o?.Actors),genres:d?.genres?.map((x:any)=>x.name).join(', ')||text(o?.Genre)||v?.genres?.join(', '),country:d?.production_countries?.map((x:any)=>x.name).join(', ')||text(o?.Country),overview:item.overview||text(o?.Plot)||text(v?.summary),poster:item.poster||o?.Poster||v?.image?.medium,runtime:d?.runtime||d?.episode_run_time?.[0]||parseInt(o?.Runtime)||v?.runtime||0,seasonCount:d?.number_of_seasons||Number(o?.totalSeasons)||0,episodeCount:d?.number_of_episodes||0,imdbRating:Number(o?.imdbRating)||null}});
 }catch{return reply({error:'Katalog isteği tamamlanamadı.'},502);}
});
