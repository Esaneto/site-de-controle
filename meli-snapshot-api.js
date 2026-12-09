'use strict';
const crypto=require('node:crypto');
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(v);
const n=v=>Number.isSafeInteger(v)&&v>=0&&v<=100000?v:null;
const label=(v,max=100)=>typeof v==='string'?v.slice(0,max).replace(/[\u0000-\u001f\u007f]/g,''):null;
// Display only plausible epoch timestamps; do not infer departure or completed time.
const observedMovement=v=>Number.isSafeInteger(v)&&v>=1577836800?((v<100000000000?v*1000:v)<=Date.now()+86400000?new Date(v<100000000000?v*1000:v).toISOString():null):null;
function normalize(r,scope){
 if(!r||r.facilityId!==scope.facility_id||r.carrierId!==scope.carrier_id||!id(r.id)||!id(r.driverId))return null;
 return {id:r.id,driverId:r.driverId,driverName:label(r.driverName),cluster:label(r.cluster,50),cycle:label(r.cycle,50),status:label(r.status,80),substatus:label(r.substatus,80),total:n(r.total),delivered:n(r.delivered),notDelivered:n(r.notDelivered),pending:n(r.pending),delayed:r.delayed===true,inactive:r.inactive===true,firstBeepDelayed:r.firstBeepDelayed===true,firstMovementAt:observedMovement(r.dateFirstMovement)};
}
function install({app,express,pool,auth,adminOnly}){
 let ready;
 async function setup(){if(!pool)throw Error('db');if(!ready)ready=(async()=>{
 await pool.query("CREATE TABLE IF NOT EXISTS decargo_meli_pair (id integer PRIMARY KEY CHECK(id=1), key_hash text NOT NULL, facility_id text NOT NULL, carrier_id text NOT NULL, last_seen timestamptz)");
 await pool.query("CREATE TABLE IF NOT EXISTS decargo_meli_routes (id text PRIMARY KEY, data jsonb NOT NULL, observed_at timestamptz NOT NULL DEFAULT now())");
 })().catch(e=>{ready=null;throw e});await ready}
 const hash=v=>crypto.createHash('sha256').update(v).digest('hex');
 async function tx(fn){await setup();const c=await pool.connect();try{await c.query('BEGIN');const result=await fn(c);await c.query('COMMIT');return result}catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}}
 app.post('/api/meli/pair',auth,adminOnly,express.json({limit:'2kb'}),async(req,res)=>{
  const facility=req.body?.facilityId,carrier=req.body?.carrierId;
  if(!id(facility)||!id(carrier))return res.status(400).json({error:'Identificadores MELI inválidos.'});
  const key='meli_'+crypto.randomBytes(32).toString('hex');
  try{await tx(async c=>{await c.query("INSERT INTO decargo_meli_pair(id,key_hash,facility_id,carrier_id) VALUES(1,$1,$2,$3) ON CONFLICT(id) DO UPDATE SET key_hash=EXCLUDED.key_hash,facility_id=EXCLUDED.facility_id,carrier_id=EXCLUDED.carrier_id,last_seen=NULL",[hash(key),facility,carrier]);await c.query('DELETE FROM decargo_meli_routes')});res.json({key})}catch{res.status(503).json({error:'Monitoramento indisponível.'})}
 });
 app.post('/api/meli/revoke',auth,adminOnly,async(req,res)=>{try{await tx(async c=>{await c.query('DELETE FROM decargo_meli_pair');await c.query('DELETE FROM decargo_meli_routes')});res.json({ok:true})}catch{res.status(503).json({error:'Monitoramento indisponível.'})}});
 app.post('/api/meli/observe',express.json({limit:'140kb'}),async(req,res)=>{
  res.set('Cache-Control','no-store');
  const m=(req.get('authorization')||'').match(/^Bearer (meli_[a-f0-9]{64})$/);
  if(!m)return res.status(401).json({error:'Pareamento necessário.'});
  const rows=req.body?.routes;if(!Array.isArray(rows)||rows.length>250)return res.status(400).json({error:'Lote inválido.'});
  try{const result=await tx(async c=>{
   const q=await c.query('SELECT facility_id,carrier_id,last_seen FROM decargo_meli_pair WHERE id=1 AND key_hash=$1 FOR UPDATE',[hash(m[1])]);if(!q.rowCount)return {code:401,error:'Pareamento revogado ou inválido.'};
   const scope=q.rows[0];if(scope.last_seen&&Date.now()-new Date(scope.last_seen).getTime()<4000)return {code:429,error:'Aguarde nova observação.'};
   const valid=rows.map(r=>normalize(r,scope)).filter(Boolean);if(!valid.length)return {code:422,error:'Nenhuma rota do escopo autorizado.'};
   await c.query("INSERT INTO decargo_meli_routes(id,data,observed_at) SELECT r->>'id',r,now() FROM jsonb_array_elements($1::jsonb) r ON CONFLICT(id) DO UPDATE SET data=EXCLUDED.data,observed_at=EXCLUDED.observed_at",[JSON.stringify([...new Map(valid.map(r=>[r.id,r])).values()])]);
   await c.query("DELETE FROM decargo_meli_routes WHERE observed_at<now()-interval '24 hours'");
   await c.query("UPDATE decargo_meli_pair SET last_seen=now() WHERE id=1");
   return {code:200,accepted:valid.length};
  });res.status(result.code).json(result)}catch{res.status(503).json({error:'Monitoramento indisponível.'})}
 });
 app.get('/api/meli/monitor',auth,async(req,res)=>{try{await setup();const pair=await pool.query('SELECT facility_id,carrier_id,last_seen FROM decargo_meli_pair WHERE id=1');const routes=await pool.query("SELECT data,observed_at FROM decargo_meli_routes WHERE observed_at>now()-interval '24 hours' ORDER BY observed_at DESC LIMIT 1000");res.json({pair:pair.rows[0]||null,routes:routes.rows.map(r=>({...r.data,observedAt:r.observed_at})),serverTime:new Date().toISOString()})}catch{res.status(503).json({error:'Monitoramento indisponível.'})}});
}
module.exports={install,normalize};
