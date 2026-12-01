'use strict';
const express=require('express'),{Pool}=require('pg'),crypto=require('node:crypto'),path=require('node:path'),Core=require('./sync-core.js');
const app=express(),bootstrapPassword=process.env.DECARGO_ADMIN_PASSWORD||'',legacyKey=process.env.DECARGO_ACCESS_KEY||'',url=process.env.DATABASE_URL||'',configured=!!url;
const pool=configured?new Pool({connectionString:url,max:4,connectionTimeoutMillis:10000,idleTimeoutMillis:30000}):null;
app.disable('x-powered-by');app.set('trust proxy',1);
app.use((req,res,next)=>{res.set('X-Content-Type-Options','nosniff');res.set('Referrer-Policy','no-referrer');res.set('X-Frame-Options','DENY');next()});
let ready=null;async function setup(){if(!pool)throw Error('unconfigured');if(!ready)ready=pool.query("CREATE TABLE IF NOT EXISTS decargo_state (id integer PRIMARY KEY CHECK(id=1), revision bigint NOT NULL, state jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())").catch(e=>{ready=null;throw e});await ready}
const digest=x=>crypto.createHash('sha256').update(x).digest('hex');
const scrypt=(password,salt)=>new Promise((resolve,reject)=>crypto.scrypt(password,salt,64,(err,key)=>err?reject(err):resolve(key)));
async function hashPassword(password){const salt=crypto.randomBytes(16).toString('hex');return salt+':'+(await scrypt(password,salt)).toString('hex')}
async function passwordMatches(password,hash){const [salt,expected]=String(hash||'').split(':');if(!/^[a-f0-9]{32}$/.test(salt||'')||!/^[a-f0-9]{128}$/.test(expected||''))return false;const actual=await scrypt(password,salt);return crypto.timingSafeEqual(actual,Buffer.from(expected,'hex'))}
const validUser=u=>/^[a-z0-9_.-]{3,40}$/.test(u),validPassword=p=>typeof p==='string'&&p.length>=8&&p.length<=128;
let accountsReady=null;
async function setupAccounts(){await setup();if(!accountsReady)accountsReady=(async()=>{
 await pool.query("CREATE TABLE IF NOT EXISTS decargo_users (username text PRIMARY KEY, password_hash text NOT NULL, role text NOT NULL CHECK(role IN ('admin','operator')), active boolean NOT NULL DEFAULT true, auth_version integer NOT NULL DEFAULT 1, created_at timestamptz NOT NULL DEFAULT now())");
 await pool.query("CREATE TABLE IF NOT EXISTS decargo_sessions (token_hash text PRIMARY KEY, username text NOT NULL REFERENCES decargo_users(username), auth_version integer NOT NULL, expires_at timestamptz NOT NULL, revoked boolean NOT NULL DEFAULT false)");
 const r=await pool.query("SELECT username FROM decargo_users WHERE username='decargo'");
 if(!r.rowCount){if(!validPassword(bootstrapPassword))return false;await pool.query("INSERT INTO decargo_users(username,password_hash,role) VALUES('decargo',$1,'admin') ON CONFLICT(username) DO NOTHING",[await hashPassword(bootstrapPassword)])}
 return true;
 })().catch(e=>{accountsReady=null;throw e});return await accountsReady}
function tokenHash(req){const m=(req.get('authorization')||'').match(/^Bearer (usr_[a-f0-9]{64})$/);return m?digest(m[1]):''}
function noStore(req,res,next){res.set('Cache-Control','no-store');if(!configured)return res.status(503).json({error:'Servidor indisponível.'});next()}
async function auth(req,res,next){res.set('Cache-Control','no-store');if(!configured)return res.status(503).json({error:'Servidor indisponível.'});try{const active=await setupAccounts();if(!active){const header=req.get('authorization')||'';if(legacyKey.length>=24&&header.length<4096&&digest(header)===digest('Bearer '+legacyKey)){req.account={username:'legacy',role:'operator'};return next()}return res.status(401).json({error:'Acesso anterior necessário até a ativação das contas.'})}const hash=tokenHash(req);if(!hash)return res.status(401).json({error:'Entre com sua conta DECARGO.'});const r=await pool.query("SELECT u.username,u.role FROM decargo_sessions s JOIN decargo_users u ON u.username=s.username WHERE s.token_hash=$1 AND NOT s.revoked AND s.expires_at>now() AND u.active AND s.auth_version=u.auth_version",[hash]);if(!r.rowCount)return res.status(401).json({error:'Sessão encerrada. Entre novamente.'});req.account=r.rows[0];next()}catch{return res.status(503).json({error:'Banco indisponível.'})}}
app.get('/api/login-mode',noStore,async(req,res)=>{try{res.json({mode:await setupAccounts()?'accounts':'legacy'})}catch{return res.status(503).json({error:'Banco indisponível.'})}});
function adminOnly(req,res,next){if(req.account?.role!=='admin'||req.account.username!=='decargo')return res.status(403).json({error:'Apenas o administrador cria e gerencia contas.'});next()}
const loginRates=new Map();let loginActive=0;
function loginLimit(req,res,next){const now=Date.now();for(const [k,v] of loginRates)if(v.until<now)loginRates.delete(k);const r=loginRates.get(req.ip)||{n:0,until:now+60000};if(r.n>=10||loginRates.size>5000||loginActive>=4)return res.status(429).json({error:'Muitas tentativas. Tente novamente em um minuto.'});r.n++;loginRates.set(req.ip,r);next()}
app.post('/api/login',noStore,loginLimit,express.json({limit:'3kb'}),async(req,res)=>{
 const u=String(req.body?.username||'').trim().toLowerCase(),p=req.body?.password;
 if(!validUser(u)||!validPassword(p))return res.status(401).json({error:'Usuário ou senha inválidos.'});
 loginActive++;try{if(!await setupAccounts())return res.status(503).json({error:'O administrador ainda precisa ativar as contas.'});const r=await pool.query("SELECT username,password_hash,role,active,auth_version FROM decargo_users WHERE username=$1",[u]);const account=r.rows[0];const ok=await passwordMatches(p,account?.password_hash||'00000000000000000000000000000000:'+ '0'.repeat(128));if(!account?.active||!ok)return res.status(401).json({error:'Usuário ou senha inválidos.'});
 const token='usr_'+crypto.randomBytes(32).toString('hex');await pool.query("INSERT INTO decargo_sessions(token_hash,username,auth_version,expires_at) VALUES($1,$2,$3,now()+interval '90 days')",[digest(token),u,account.auth_version]);res.json({token,username:u,role:account.role})
 }catch(e){console.error('login failed',e.code||'error');res.status(503).json({error:'Não foi possível acessar o banco.'})}finally{loginActive--}
});
app.get('/api/account',auth,(req,res)=>res.json(req.account));
app.post('/api/logout',auth,async(req,res)=>{try{await pool.query("UPDATE decargo_sessions SET revoked=true WHERE token_hash=$1",[tokenHash(req)]);res.json({ok:true})}catch{return res.status(503).json({error:'Não foi possível encerrar sessão no servidor.'})}});
app.get('/api/operators',auth,adminOnly,async(req,res)=>{try{const r=await pool.query("SELECT username,role,active,created_at FROM decargo_users ORDER BY username");res.json({users:r.rows})}catch{return res.status(503).json({error:'Banco indisponível.'})}});
app.post('/api/operators',auth,adminOnly,express.json({limit:'3kb'}),async(req,res)=>{
 const u=String(req.body?.username||'').trim().toLowerCase(),p=req.body?.password;if(!validUser(u)||u==='decargo'||!validPassword(p))return res.status(400).json({error:'Usuário de 3 a 40 caracteres e senha de 8 a 128 caracteres.'});
 try{const r=await pool.query("INSERT INTO decargo_users(username,password_hash,role) VALUES($1,$2,'operator') ON CONFLICT(username) DO NOTHING RETURNING username",[u,await hashPassword(p)]);if(!r.rowCount)return res.status(409).json({error:'Usuário já existe.'});res.json({username:u})}catch{return res.status(503).json({error:'Não foi possível criar conta.'})}
});
app.post('/api/operators/update',auth,adminOnly,express.json({limit:'3kb'}),async(req,res)=>{
 const u=String(req.body?.username||'').trim().toLowerCase(),p=req.body?.password,active=req.body?.active;
 if(!validUser(u)||u==='decargo'||(p!==undefined&&!validPassword(p))||(active!==undefined&&typeof active!=='boolean')||(p===undefined&&active===undefined))return res.status(400).json({error:'Alteração inválida.'});
 try{const r=await pool.query("UPDATE decargo_users SET password_hash=COALESCE($2,password_hash),active=COALESCE($3,active),auth_version=auth_version+1 WHERE username=$1 AND role='operator' RETURNING username,active",[u,p===undefined?null:await hashPassword(p),active??null]);if(!r.rowCount)return res.status(404).json({error:'Operador não encontrado.'});res.json(r.rows[0])}catch{return res.status(503).json({error:'Não foi possível atualizar conta.'})}
});
app.post('/api/password',auth,express.json({limit:'3kb'}),async(req,res)=>{const old=req.body?.currentPassword,p=req.body?.password;if(!validPassword(old)||!validPassword(p))return res.status(400).json({error:'Senha inválida.'});try{const r=await pool.query("SELECT password_hash FROM decargo_users WHERE username=$1",[req.account.username]);if(!await passwordMatches(old,r.rows[0]?.password_hash))return res.status(403).json({error:'Senha atual inválida.'});await pool.query("UPDATE decargo_users SET password_hash=$2,auth_version=auth_version+1 WHERE username=$1",[req.account.username,await hashPassword(p)]);res.json({ok:true})}catch{return res.status(503).json({error:'Não foi possível trocar a senha.'})}});
app.get('/health',async(req,res)=>{res.set('Cache-Control','no-store');try{const active=await setupAccounts();res.json({app:'DECARGO',version:'2.2',sync:'ready',login:active?'ready':'awaiting-admin-configuration'})}catch{res.status(503).json({app:'DECARGO',version:'2.2',sync:'unavailable'})}});
app.get('/api/sync',auth,async(req,res)=>{try{await setup();const since=Number(req.query.since)||0;const {rows}=await pool.query('SELECT revision,CASE WHEN revision=$1 THEN NULL ELSE state END AS state FROM decargo_state WHERE id=1',[Number.isSafeInteger(since)&&since>0?since:0]);res.json(rows.length?(Number(rows[0].revision)===since?{revision:since,unchanged:true}:{revision:Number(rows[0].revision),state:rows[0].state}):{revision:0,state:null})}catch(e){console.error('sync read failed',e.code||'error');res.status(503).json({error:'Banco indisponível. Dados locais preservados.'})}});
app.put('/api/sync',auth,express.json({limit:'8mb'}),async(req,res)=>{const {revision,state}=req.body||{};if(!Number.isSafeInteger(revision)||revision<0)return res.status(400).json({error:'Revisão inválida.'});try{Core.validate(state)}catch(e){return res.status(422).json({error:e.message})}try{await setup();let q=revision===0?await pool.query('INSERT INTO decargo_state(id,revision,state) VALUES(1,1,$1::jsonb) ON CONFLICT(id) DO NOTHING RETURNING revision',[JSON.stringify(state)]):await pool.query('UPDATE decargo_state SET revision=revision+1,state=$1::jsonb,updated_at=now() WHERE id=1 AND revision=$2 RETURNING revision',[JSON.stringify(state),revision]);if(!q.rowCount)return res.status(409).json({error:'Outra pessoa atualizou a base. Compare novamente.'});res.json({revision:Number(q.rows[0].revision),state})}catch(e){console.error('sync write failed',e.code||'error');res.status(503).json({error:'Banco indisponível. Alterações locais preservadas.'})}});
// The uploaded planning is parsed in memory, never saved or logged.
const {execFile}=require('node:child_process');let pdfActive=0;const pdfRates=new Map();
function limitPdf(req,res,next){const t=Date.now();for(const [k,v] of pdfRates)if(v.until<t)pdfRates.delete(k);const old=pdfRates.get(req.ip)||{n:0,until:t+60000};if(old.n>=8||pdfActive>=2||pdfRates.size>5000)return res.status(429).json({error:'Leitura ocupada. Tente novamente em instantes.'});old.n++;pdfRates.set(req.ip,old);next()}
app.post('/api/parse-plan',auth,limitPdf,express.raw({type:'application/pdf',limit:'10mb'}),(req,res)=>{
 res.set('Cache-Control','no-store');
 if(!Buffer.isBuffer(req.body)||!req.body.subarray(0,1024).includes(Buffer.from('%PDF-')))return res.status(400).json({error:'Arquivo PDF inválido.'});
 if(pdfActive>=2)return res.status(429).json({error:'Leitura ocupada.'});
 pdfActive++;
 const child=execFile('python3',[path.join(__dirname,'parse_pdf.py')],{cwd:__dirname,env:{PATH:process.env.PATH,PYTHONPATH:path.join(__dirname,'.pdfdeps'),PYTHONIOENCODING:'utf-8'},timeout:25000,maxBuffer:2*1024*1024},(err,stdout)=>{
  pdfActive--;if(err)return res.status(422).json({error:'Não foi possível ler este planejamento pelo leitor alternativo.'});
  try{const parsed=JSON.parse(stdout);if((!Array.isArray(parsed.rows)||!parsed.rows.length)&&!parsed.pages?.length)return res.status(422).json({error:'Nenhuma rota reconhecida no PDF.'});res.json(parsed)}catch{return res.status(422).json({error:'Falha na leitura do PDF.'})}
 });child.stdin.on('error',()=>{});child.stdin.end(req.body);
});
app.use('/api',(req,res)=>res.status(404).json({error:'Recurso não encontrado.'}));
app.use(express.static(path.join(__dirname,'public'),{index:'index.html',setHeaders(res,p){if(p.endsWith('index.html')||p.endsWith('sw.js')||p.endsWith('.webmanifest'))res.set('Cache-Control','no-cache')}}));
app.use((err,req,res,next)=>{res.status(err.type==='entity.too.large'?413:400).json({error:'Solicitação inválida ou muito grande.'})});
app.listen(Number(process.env.PORT)||10000,'0.0.0.0',()=>{console.log('DECARGO 2.2');setupAccounts().then(active=>console.log(active?'Contas DECARGO prontas':'Aguardando configuração administrativa; acesso anterior mantido')).catch(e=>console.error('Contas indisponíveis',e.code||'configuração'))});
