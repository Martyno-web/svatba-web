// Shared wedding-game leaderboard. Server-side credentials only.
// Production Redis integration connected; rebuild to load the project's runtime environment.
const BOARD='jm:{leaderboard}:scores', NAMES='jm:{leaderboard}:names';
const listScript="local rows=redis.call('ZREVRANGE',KEYS[1],0,99,'WITHSCORES'); local out={}; for i=1,#rows,2 do local n=redis.call('HGET',KEYS[2],rows[i]); if n then table.insert(out,n);table.insert(out,rows[i+1]);end end;return out";
const writeScript="local old=redis.call('ZSCORE',KEYS[1],ARGV[1]); if not old or tonumber(ARGV[3])>tonumber(old) then redis.call('ZADD',KEYS[1],ARGV[3],ARGV[1]);redis.call('HSET',KEYS[2],ARGV[1],ARGV[2]);end; "+listScript;
function validName(s){return typeof s==='string'&&s.length>=2&&s.length<=24&&/^[\p{L}\p{N}][\p{L}\p{N} ._'-]*$/u.test(s)}
module.exports=async function handler(req,res){
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
 if(!['GET','POST'].includes(req.method)){res.setHeader('Allow','GET, POST');return res.status(405).json({error:'method'})}
 const url=process.env.UPSTASH_REDIS_REST_URL||process.env.KV_REST_API_URL,token=process.env.UPSTASH_REDIS_REST_TOKEN||process.env.KV_REST_API_TOKEN;
 if(!url||!token)return res.status(503).json({shared:false,rows:[],error:'storage_not_configured'});
 let command=['EVAL',listScript,2,BOARD,NAMES];
 if(req.method==='POST'){
  let p=req.body;try{if(typeof p==='string'){if(p.length>1024)throw Error();p=JSON.parse(p)}}catch{return res.status(400).json({error:'invalid_body'})}
  if(!p||typeof p.name!=='string'||typeof p.id!=='string'||!Number.isSafeInteger(p.score)||p.score<0||p.score>10000000||! /^[a-f0-9]{32}$/.test(p.id))return res.status(400).json({error:'invalid_player'});
  let name=p.name.normalize('NFC').trim().replace(/\s+/g,' ');if(!validName(name))return res.status(400).json({error:'invalid_name'});
  if(req.headers.origin){try{if(new URL(req.headers.origin).host!==req.headers.host)return res.status(403).json({error:'origin'})}catch{return res.status(403).json({error:'origin'})}}
  command=['EVAL',writeScript,2,BOARD,NAMES,name.toLocaleLowerCase('cs'),name,String(p.score)];
 }
 try{
  const result=await fetch(url,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(command),signal:AbortSignal.timeout(6000)});
  if(!result.ok)throw Error('Storage unavailable');const data=await result.json();if(data.error||!Array.isArray(data.result)||data.result.length%2)throw Error('Invalid storage result');
  const rows=[];for(let i=0;i<data.result.length;i+=2){const name=data.result[i],score=Number(data.result[i+1]);if(validName(name)&&Number.isSafeInteger(score)&&score>=0&&score<=10000000)rows.push({name,score})}
  return res.status(200).json({shared:true,rows});
 }catch{return res.status(503).json({shared:false,rows:[],error:'storage_unavailable'})}
};
