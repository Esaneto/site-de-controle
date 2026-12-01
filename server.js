'use strict';
const express=require('express'),{Pool}=require('pg'),crypto=require('node:crypto'),path=require('node:path'),Core=require('./sync-core.js');
const app=express(),key=process.env.DECARGO_ACCESS_KEY||'',url=process.env.DATABASE_URL||'',configured=key.length>=24&&!!url;
const pool=configured?new Pool({connectionString:url,max:4,connectionTimeoutMillis:10000,idleTimeoutMillis:30000}):null;
app.disable('x-powered-by');app.set('trust proxy',1);
app.use((req,res,next)=>{res.set('X-Content-Type-Options','nosniff');res.set('Referrer-Policy','no-referrer');res.set('X-Frame-Options','DENY');next()});
let ready=null;async function setup(){if(!pool)throw Error('unconfigured');if(!ready)ready=pool.query("CREATE TABLE IF NOT EXISTS decargo_state (id integer PRIMARY KEY CHECK(id=1), revision bigint NOT NULL, state jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())").catch(e=>{ready=null;throw e});await ready}
const digest=x=>crypto.createHash('sha256').update(x).digest(),failed=new Map();
function auth(req,res,next){res.set('Cache-Control','no-store');if(!configured)return res.status(503).json({error:'Sincronização ainda não configurada no servidor.'});const ip=req.ip,old=failed.get(ip),t=Date.now();if(old&&old.until>t&&old.n>=12)return res.status(429).json({error:'Muitas tentativas. Tente mais tarde.'});const token=req.get('authorization')||'';if(token.length>4096||!crypto.timingSafeEqual(digest(token),digest('Bearer '+key))){if(failed.size>3000)for(const [k,v] of failed)if(v.until<t)failed.delete(k);if(failed.size<5000)failed.set(ip,old&&old.until>t?{n:old.n+1,until:old.until}:{n:1,until:t+60000});return res.status(401).json({error:'Código de acesso inválido.'})}failed.delete(ip);next()}
app.get('/health',async(req,res)=>{res.set('Cache-Control','no-store');if(!configured)return res.json({app:'DECARGO',version:'2.0',sync:'unconfigured'});try{await setup();await pool.query('SELECT 1');res.json({app:'DECARGO',version:'2.0',sync:'ready'})}catch{res.status(503).json({app:'DECARGO',version:'2.0',sync:'unavailable'})}});
app.get('/api/sync',auth,async(req,res)=>{try{await setup();const since=Number(req.query.since)||0;const {rows}=await pool.query('SELECT revision,CASE WHEN revision=$1 THEN NULL ELSE state END AS state FROM decargo_state WHERE id=1',[Number.isSafeInteger(since)&&since>0?since:0]);res.json(rows.length?(Number(rows[0].revision)===since?{revision:since,unchanged:true}:{revision:Number(rows[0].revision),state:rows[0].state}):{revision:0,state:null})}catch(e){console.error('sync read failed',e.code||'error');res.status(503).json({error:'Banco indisponível. Dados locais preservados.'})}});
app.put('/api/sync',auth,express.json({limit:'8mb'}),async(req,res)=>{const {revision,state}=req.body||{};if(!Number.isSafeInteger(revision)||revision<0)return res.status(400).json({error:'Revisão inválida.'});try{Core.validate(state)}catch(e){return res.status(422).json({error:e.message})}try{await setup();let q=revision===0?await pool.query('INSERT INTO decargo_state(id,revision,state) VALUES(1,1,$1::jsonb) ON CONFLICT(id) DO NOTHING RETURNING revision',[JSON.stringify(state)]):await pool.query('UPDATE decargo_state SET revision=revision+1,state=$1::jsonb,updated_at=now() WHERE id=1 AND revision=$2 RETURNING revision',[JSON.stringify(state),revision]);if(!q.rowCount)return res.status(409).json({error:'Outra pessoa atualizou a base. Compare novamente.'});res.json({revision:Number(q.rows[0].revision),state})}catch(e){console.error('sync write failed',e.code||'error');res.status(503).json({error:'Banco indisponível. Alterações locais preservadas.'})}});
// The uploaded planning is parsed in memory, never saved or logged.
const {execFile}=require('node:child_process');let pdfActive=0;const pdfRates=new Map();
function limitPdf(req,res,next){const t=Date.now();for(const [k,v] of pdfRates)if(v.until<t)pdfRates.delete(k);const old=pdfRates.get(req.ip)||{n:0,until:t+60000};if(old.n>=8||pdfActive>=2||pdfRates.size>5000)return res.status(429).json({error:'Leitura ocupada. Tente novamente em instantes.'});old.n++;pdfRates.set(req.ip,old);next()}
app.post('/api/parse-plan',limitPdf,express.raw({type:'application/pdf',limit:'10mb'}),(req,res)=>{
 res.set('Cache-Control','no-store');
 if(!Buffer.isBuffer(req.body)||!req.body.subarray(0,1024).includes(Buffer.from('%PDF-')))return res.status(400).json({error:'Arquivo PDF inválido.'});
 if(pdfActive>=2)return res.status(429).json({error:'Leitura ocupada.'});
 pdfActive++;
 const child=execFile('python3',[path.join(__dirname,'parse_pdf.py')],{cwd:__dirname,env:{PATH:process.env.PATH,PYTHONPATH:path.join(__dirname,'.pdfdeps'),PYTHONIOENCODING:'utf-8'},timeout:25000,maxBuffer:2*1024*1024},(err,stdout)=>{
  pdfActive--;if(err)return res.status(422).json({error:'Não foi possível ler este planejamento pelo leitor alternativo.'});
  try{const parsed=JSON.parse(stdout);if(!Array.isArray(parsed.rows)||!parsed.rows.length)return res.status(422).json({error:'Nenhuma rota reconhecida no PDF.'});res.json(parsed)}catch{return res.status(422).json({error:'Falha na leitura do PDF.'})}
 });child.stdin.on('error',()=>{});child.stdin.end(req.body);
});
app.use('/api',(req,res)=>res.status(404).json({error:'Recurso não encontrado.'}));
app.use(express.static(path.join(__dirname,'public'),{index:'index.html',setHeaders(res,p){if(p.endsWith('index.html')||p.endsWith('sw.js')||p.endsWith('.webmanifest'))res.set('Cache-Control','no-cache')}}));
app.use((err,req,res,next)=>{res.status(err.type==='entity.too.large'?413:400).json({error:'Solicitação inválida ou muito grande.'})});
app.listen(Number(process.env.PORT)||10000,'0.0.0.0',()=>console.log('DECARGO 2.0; sincronização '+(configured?'configurada':'aguardando configuração')));
