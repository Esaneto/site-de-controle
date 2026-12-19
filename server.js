'use strict';
const express=require('express'),{Pool}=require('pg'),crypto=require('node:crypto'),path=require('node:path'),Core=require('./sync-core.js');
const Roster=require('./roster-reconcile.js');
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
 try{const hash=await hashPassword(p);const r=await transaction(async c=>{const r=await c.query("INSERT INTO decargo_users(username,password_hash,role) VALUES($1,$2,'operator') ON CONFLICT(username) DO NOTHING RETURNING username",[u,hash]);if(r.rowCount)await appendAudit(c,req.account.username,'account',accountChange(u,'Criou operador'));return r});if(!r.rowCount)return res.status(409).json({error:'Usuário já existe.'});res.json({username:u})}catch{return res.status(503).json({error:'Não foi possível criar conta.'})}
});
app.post('/api/operators/update',auth,adminOnly,express.json({limit:'3kb'}),async(req,res)=>{
 const u=String(req.body?.username||'').trim().toLowerCase(),p=req.body?.password,active=req.body?.active;
 if(!validUser(u)||u==='decargo'||(p!==undefined&&!validPassword(p))||(active!==undefined&&typeof active!=='boolean')||(p===undefined&&active===undefined))return res.status(400).json({error:'Alteração inválida.'});
 try{const hash=p===undefined?null:await hashPassword(p);const r=await transaction(async c=>{const r=await c.query("UPDATE decargo_users SET password_hash=COALESCE($2,password_hash),active=COALESCE($3,active),auth_version=auth_version+1 WHERE username=$1 AND role='operator' RETURNING username,active",[u,hash,active??null]);if(r.rowCount)await appendAudit(c,req.account.username,'account',accountChange(u,p!==undefined?'Redefiniu senha':active?'Reativou operador':'Bloqueou operador'));return r});if(!r.rowCount)return res.status(404).json({error:'Operador não encontrado.'});res.json(r.rows[0])}catch{return res.status(503).json({error:'Não foi possível atualizar conta.'})}
});
app.post('/api/password',auth,express.json({limit:'3kb'}),async(req,res)=>{const old=req.body?.currentPassword,p=req.body?.password;if(!validPassword(old)||!validPassword(p))return res.status(400).json({error:'Senha inválida.'});try{const r=await pool.query("SELECT password_hash FROM decargo_users WHERE username=$1",[req.account.username]);if(!await passwordMatches(old,r.rows[0]?.password_hash))return res.status(403).json({error:'Senha atual inválida.'});const hash=await hashPassword(p);await transaction(async c=>{await c.query("UPDATE decargo_users SET password_hash=$2,auth_version=auth_version+1 WHERE username=$1",[req.account.username,hash]);await appendAudit(c,req.account.username,'account',accountChange(req.account.username,'Alterou própria senha'))});res.json({ok:true})}catch{return res.status(503).json({error:'Não foi possível trocar a senha.'})}});
app.get('/health',async(req,res)=>{res.set('Cache-Control','no-store');try{const active=await setupAccounts();res.json({app:'DECARGO',version:'2.2',sync:'ready',login:active?'ready':'awaiting-admin-configuration'})}catch{res.status(503).json({app:'DECARGO',version:'2.2',sync:'unavailable'})}});
let auditReady=null;
async function setupAudit(){await setup();if(!auditReady)auditReady=pool.query("CREATE TABLE IF NOT EXISTS decargo_audit (id bigserial PRIMARY KEY, actor text NOT NULL, recorded_at timestamptz NOT NULL DEFAULT now(), occurred_at timestamptz, source text NOT NULL, batch_id text, revision bigint, changes jsonb NOT NULL, UNIQUE(actor,batch_id))").catch(e=>{auditReady=null;throw e});await auditReady}
async function transaction(fn){await setupAudit();const c=await pool.connect();try{await c.query('BEGIN');const out=await fn(c);await c.query('COMMIT');return out}catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}}
async function appendAudit(c,actor,source,changes,revision=null,batch=null,occurred=null){if(!changes.length)return;await c.query("INSERT INTO decargo_audit(actor,source,changes,revision,batch_id,occurred_at) VALUES($1,$2,$3::jsonb,$4,$5,$6) ON CONFLICT(actor,batch_id) DO NOTHING",[actor,source,JSON.stringify(changes),revision,batch,occurred])}
function accountChange(username,action){return [{entity:'accounts',id:username,label:'Conta · '+username,action,fields:[],before:null,after:null}]}
function validJournal(entries){if(!Array.isArray(entries)||entries.length>500)throw Error('Fila de auditoria inválida.');for(const e of entries){if(!e||typeof e.id!=='string'||!/^[a-zA-Z0-9-]{8,100}$/.test(e.id)||!Number.isFinite(Date.parse(e.at))||!Array.isArray(e.changes)||e.changes.length>2000||!e.changes.every(c=>c&&typeof c.label==='string'&&typeof c.action==='string'&&Array.isArray(c.fields)&&['drivers','modals','helpers','regions','shifts','statuses','routes','folgas','settings','backup'].includes(c.entity)))throw Error('Registro local inválido.')}}
app.get('/api/audit',auth,async(req,res)=>{try{await setupAudit();const before=String(req.query.before||'');const q=await pool.query("SELECT id,actor,recorded_at,occurred_at,source,revision,batch_id,changes FROM decargo_audit WHERE ($1::bigint IS NULL OR id<$1) ORDER BY id DESC LIMIT 100",[/^\d+$/.test(before)?before:null]);res.json({entries:q.rows,next:q.rows.length===100?q.rows[99].id:null})}catch(e){res.status(503).json({error:'Histórico de auditoria indisponível.'})}});
app.get('/api/sync',auth,async(req,res)=>{try{await setup();const since=Number(req.query.since)||0;const {rows}=await pool.query('SELECT revision,CASE WHEN revision=$1 THEN NULL ELSE state END AS state FROM decargo_state WHERE id=1',[Number.isSafeInteger(since)&&since>0?since:0]);res.json({serverNow:Date.now(),...rows.length?(Number(rows[0].revision)===since?{revision:since,unchanged:true}:{revision:Number(rows[0].revision),state:rows[0].state}):{revision:0,state:null}})}catch(e){console.error('sync read failed',e.code||'error');res.status(503).json({error:'Banco indisponível. Dados locais preservados.'})}});
function stampServerWrite(before,state){
 const changes=Core.auditChanges(before,state);
 state._edits=Core.recordEdits(before,changes,Core.version(Date.now(),crypto.randomUUID()));
}
// A stale device clock must not pin a field in the future.
function checkEditTimes(state){
 const metadata=state._edits;
 if(!metadata)return;
 const now=Date.now();
 if(typeof metadata!=='object'||Array.isArray(metadata))throw Error('Versões inválidas.');
 for(const [id,row] of Object.entries(metadata)){
  if(!id.includes(':')||!row||typeof row!=='object'||Array.isArray(row))throw Error('Registro de edição inválido.');
  for(const [k,value] of Object.entries(row)){
   if(k==='__proto__'||typeof value!=='string'||!/^\d{13}:[a-z0-9_-]{1,12}$/i.test(value))throw Error('Hora de edição inválida.');
   if(Number(value.slice(0,13))>now+3000)row[k]=String(now)+value.slice(13);
  }
 }
}
app.put('/api/sync',auth,express.json({limit:'12mb'}),async(req,res)=>{
 let {revision,state,journal=[]}=req.body||{};if(!Number.isSafeInteger(revision)||revision<0)return res.status(400).json({error:'Revisão inválida.'});
 try{Core.validate(state);validJournal(journal);if(req.body.editsV2)checkEditTimes(state)}catch(e){return res.status(422).json({error:e.message})}
 try{const result=await transaction(async c=>{
  const q=await c.query('SELECT revision,state FROM decargo_state WHERE id=1 FOR UPDATE');const current=q.rows[0],actual=Number(current?.revision||0);if(actual!==revision)return null;
  if(current){
   if(!req.body.editsV2)stampServerWrite(current.state,state);
   else{
    // Verify field precedence against the locked row, even with a stale request body.
    state=Core.mergeTimed(current.state,state,current.state).state;
    Core.validate(state);
   }
  }
  const changes=Core.auditChanges(current?.state||{},state);let next=actual;
  if(!current||!Core.equal(Core.clean(current.state),Core.clean(state))){
   next=actual+1;
   if(!current){const ins=await c.query('INSERT INTO decargo_state(id,revision,state) VALUES(1,$1,$2::jsonb) ON CONFLICT(id) DO NOTHING RETURNING revision',[next,JSON.stringify(state)]);if(!ins.rowCount)return null}
   else await c.query('UPDATE decargo_state SET revision=$1,state=$2::jsonb,updated_at=now() WHERE id=1',[next,JSON.stringify(state)]);
   await appendAudit(c,req.account.username,'server',changes,next);
  }
  for(const e of journal)await appendAudit(c,req.account.username,'device',e.changes,next,e.id,new Date(e.at).toISOString());
  return {revision:next,state:current&&next===actual?current.state:state,auditAck:journal.map(e=>e.id)}
 });if(!result)return res.status(409).json({error:'Outra pessoa atualizou a base. Compare novamente.'});res.json({...result,serverNow:Date.now()})
 }catch(e){console.error('sync/audit failed',e.code||'error');res.status(503).json({error:'Banco indisponível. Alterações locais preservadas.'})}
});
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
require('./meli-snapshot-api').install({app,express,pool,auth,adminOnly});
app.use('/api',(req,res)=>res.status(404).json({error:'Recurso não encontrado.'}));
app.use(express.static(path.join(__dirname,'public'),{index:'index.html',setHeaders(res,p){if(p.endsWith('index.html')||p.endsWith('sw.js')||p.endsWith('.webmanifest'))res.set('Cache-Control','no-cache')}}));
app.use((err,req,res,next)=>{res.status(err.type==='entity.too.large'?413:400).json({error:'Solicitação inválida ou muito grande.'})});

async function reconcileHelpersOnce(){
 const batch='helpers-2026-12-02-v1';
 return transaction(async c=>{
 const q=await c.query('SELECT revision,state FROM decargo_state WHERE id=1 FOR UPDATE');if(!q.rowCount)return;
 if((await c.query("SELECT 1 FROM decargo_audit WHERE actor='maintenance' AND batch_id=$1",[batch])).rowCount)return;
 const old=q.rows[0].state,state=JSON.parse(JSON.stringify(old)),norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
 const pairs=[["Marcelly Teixeira Serpa","Kaic Avlis Serpa","VAN TKS 2025 H2","UAU8E66"],["Rikelmi de Souza Sant'anna","Thiago Pessanha Sant Anna","VAN TKS 2025 H2","UAU8F69"],["Ketellen Adao Lima Araujo","Marcos Gomes de Souza Paes","VAN TKS 2025 H2","UBH0C98"],["Sara Brenda da Costa Cordeiro Brites","Thiago Cardoso Rabelo Souza","VAN TKS 2026","UCG3D62"],["Marcos Daniel Juventino dos Santos","João Paulo da Silva Magalhães","VAN TKS 2026","UCG3D72"],["Mariana de Oliveira Marques","Yghor Oliveira Nascimento","VAN TKS 2026","UCG3D70"],["Rayane Silva da Cruz","Alex Santos da Silva","VAN TKS 2026","UCG3D67"],["Wesley Leite Fernandes","Gabriel Prata Rodrigues","VAN TKS 2026","UCG3D60"],["Gilson da Silva Santos Pereira","Valdirnei de Oliveira Santos","VAN VAMOS 2026","TZV1E69"],["Robson Batista de Souza Junior","Fabricio Souza Ferreira Ribeiro","VAN VAMOS 2026","TZV1E71"],["Nicolas Ribeiro dos Santos","Ryann Leodoro","VAN VAMOS 2026","UAH5I08"],["Carlos Henrique Nunes Barreto","Daniel Domingos de Freitas Junior","VUC LM 2026","UCJ7D82"],["Kaio de Oliveira virgolino (dia 16)","Daniel Carlos Cerqueira","","","Daniel Carlos Sirqueira"],["Dayana Pereira Cordeiro","Joffre Luiz Fernandes Gandra Mesquita","","","Joffre mesquita gandra"],["Thayna Melo de Oliveira","Marcio Roberto Gomes Bensi"],["Thallys de Souza Camara","Igor da Penha Lopes"],["Livia Ribeiro","Joao Vitor da Silva Machado"]];
 const next=[],used=new Set();
 for(const [name,driverName,modal,plate,alias] of pairs){
 const matches=state.drivers.filter(d=>[driverName,alias].filter(Boolean).some(n=>norm(n)===norm(d.name)));
 if(matches.length!==1)throw Error('helper driver match: '+driverName);
 const d=matches[0];const candidates=state.helpers.filter(h=>h.driver===d.id&&!used.has(h.id)&&(norm(h.name)===norm(name)||norm(h.name)===norm(name)+'a'));
 const h=candidates[0]||{id:crypto.randomUUID()};used.add(h.id);
 next.push({...h,name,driver:d.id,sourceDriver:d.name,modal:modal||h.modal||'',plate:plate||h.plate||'',updatedAt:new Date().toISOString()});
 }
 state.helpers=next;Core.validate(state);
 const rev=Number(q.rows[0].revision)+1;
 stampServerWrite(old,state);await c.query('UPDATE decargo_state SET revision=$1,state=$2::jsonb,updated_at=now() WHERE id=1',[rev,JSON.stringify(state)]);
 await appendAudit(c,'maintenance','server',Core.auditChanges(old,state),rev,batch);
 console.log('Helper reconciliation completed: '+next.length+' links');
 });
}

async function reconcilePreferencesOnce(){const batch='driver-preferences-2026-12-02-v2';return transaction(async c=>{const q=await c.query('SELECT revision,state FROM decargo_state WHERE id=1 FOR UPDATE');if(!q.rowCount)return;if((await c.query("SELECT 1 FROM decargo_audit WHERE actor='maintenance' AND batch_id=$1",[batch])).rowCount)return;const old=q.rows[0].state,state=JSON.parse(JSON.stringify(old));const rows=[["Pedro Luiz Silva de Souza","Carapebus, Conceição de Macabu, Quissamã","Só não faz Campos e Macaé. Mora longe, avisar antes."],["Joao paulo da silva Magalhães","Todas as regiões",""],["Carlos trajano bouças pereira","Aperibé, Itaocara","Mora longe (avisar antes)."],["Valtair dos Santos Ferreira","Campos, Baixada, São João da Barra",""],["Marcelo cordeiro","Campos, Quissamã, Carapebus, Macaé",""],["Sanderson Sampaio Pinheiro","Macaé, Quissamã, Campos",""],["Bruno Nascimento da Conceição ferro","Carapebus",""],["Eduarda França Fanni Couto","Campos centro, Baixada, São João da Barra",""],["Thiago Cardoso Rabelo Souza","Macaé","Mora longe, só AM."],["João Victor Inácia dos Santos Silva","Macaé, Conceição de Macabu, Carapebus",""],["Christian Lamonica de Azeredo Duarte","Cluster 12, Guandu, Ribeiro do Amaro, Conselheiro Josino, Vila Nova, Morro do Coco, Chave do Paraíso, Murundu, Santa Maria, Santo Eduardo","Mora longe, avisar cedo."],["Ozeas Vasques","Carapebus, Quissamã, Conceição de Macabu, Macaé","Mora longe, avisar antes."],["Julio Cesar Souza Viveiros Junior","Campos, São João da Barra",""],["Valdeni","Campos, Baixada Farol, São João da Barra",""],["Guilherme Siqueira Ferreira","Penha, Jóquei, Turf, Imperial, Centro, Pecuária","Toda região central até Imperial Goytacazes."],["Pedro Medeiros","Quissamã, Macaé, Carapebus, Conceição de Macabu","Mora longe, ligar antes."],["João Vitor da Silva","Campos, Baixada, São João da Barra",""],["Marcio Pereira da Silva Gonçalves","Campos, Guarus, Baixada",""],["Daniel Domingos de Freitas Junior","Campos","Se não houver Campos, todas as regiões."],["Cesar Augusto Andrade Siqueira","Conceição de Macabu, Quissamã, Carapebus","Não tendo essas cidades, Macaé."],["Thiago Pessanha Santanna","Cardoso, Italva, Quissamã, Carapebus, Conceição de Macabu, Baixada, São João da Barra, Campos","Só trabalha no AM. Só não faz Macaé."],["Jorge Luiz Pessanha Batista Júnior","Todas as regiões","Não faz Aperibé."],["Ricardo Frazão Fonseca","Carapebus, Conceição de Macabu","Mora longe, ligar antes."],["Leonardo Frazão Fonseca","Conceição de Macabu, Carapebus, Quissamã","Mora longe, ligar antes, só roda no AM."],["Diones Santos da Costa","Campos",""]];let count=0;const missing=[];for(const [name,regions,notes] of rows){const key=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9 ]/g,'').trim();const id=Core.matchScaleDriver(name,state.drivers);let d=state.drivers.find(x=>x.id===id);if(!d){const nt=key(name).split(/\s+/);const candidates=state.drivers.filter(x=>{const t=key(x.name).split(/\s+/);return t.length>=2&&t.every(v=>nt.includes(v))});if(candidates.length===1)d=candidates[0]}if(!d){missing.push(name);continue}if(key(name).split(/\s+/).length>key(d.name).split(/\s+/).length&&key(d.name).split(/\s+/).every(t=>key(name).split(/\s+/).includes(t)))d.name=name;d.regions=regions;if(notes)d.notes=notes;d.updatedAt=new Date().toISOString();count++}if(!count)return;Core.validate(state);const rev=Number(q.rows[0].revision)+1;stampServerWrite(old,state);await c.query('UPDATE decargo_state SET revision=$1,state=$2::jsonb,updated_at=now() WHERE id=1',[rev,JSON.stringify(state)]);await appendAudit(c,'maintenance','server',Core.auditChanges(old,state),rev,batch);console.log('Preferences updated: '+count+'; unmatched: '+missing.join(', '))})}

async function mergeConfirmedDrivers(){return transaction(async c=>{const q=await c.query('SELECT revision,state FROM decargo_state WHERE id=1 FOR UPDATE');if(!q.rowCount)return;const old=q.rows[0].state,state=JSON.parse(JSON.stringify(old)),key=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim().replace(/\s+/g,' ');let merged=0;for(const [short,full] of [['Miguel Ferreira','Miguel Ferreira Medeiros'],['Valtair dos Santos','Valtair dos Santos Ferreira'],['João Paulo da Silva','João Paulo da Silva Magalhães'],['João Vitor da Silva Machado','João Vitor da Silva Machado']]){const group=state.drivers.filter(d=>[key(short),key(full)].includes(key(d.name)));if(!group.length)continue;const keep=group.find(d=>key(d.name)===key(full))||group[0];if(short===full&&group.length>1&&!group.every(d=>d.phone&&d.phone===keep.phone))continue;keep.name=full;for(const d of group.filter(d=>d.id!==keep.id)){for(const k of ['phone','plate','modal','nick','cycle'])if(!keep[k]&&d[k])keep[k]=d[k];for(const k of ['regions','notes'])if(d[k]&&d[k]!==keep[k])keep[k]=[keep[k],d[k]].filter(Boolean).join('; ');keep.blocked=!!(keep.blocked||d.blocked);keep.review=!!(keep.review||d.review);for(const k of ['routes','helpers','folgas'])for(const item of state[k]||[])for(const f of ['driverId','driver','sourceDriver'])if(item[f]===d.id)item[f]=keep.id;state.drivers=state.drivers.filter(x=>x.id!==d.id);merged++} }const changes=Core.auditChanges(old,state);if(!changes.length)return;Core.validate(state);const rev=Number(q.rows[0].revision)+1;stampServerWrite(old,state);await c.query('UPDATE decargo_state SET revision=$1,state=$2::jsonb,updated_at=now() WHERE id=1',[rev,JSON.stringify(state)]);await appendAudit(c,'maintenance','server',changes,rev,'confirmed-driver-merge-2026-12-03');console.log('Confirmed drivers merged: '+merged)})}

async function applyAuthoritativeRoster(){
 const raw=process.env.DECARGO_ROSTER_SNAPSHOT_20261203;
 if(!raw)return;
 let payload;
 try{payload=JSON.parse(raw)}catch(e){throw Error('Official roster environment payload is not valid JSON')}
 const batch='authoritative-lista-de-carros-2026-12-03-v1';
 return transaction(async c=>{
  const q=await c.query('SELECT revision,state FROM decargo_state WHERE id=1 FOR UPDATE');
  if(!q.rowCount)throw Error('No production state to reconcile');
  const before=q.rows[0].state;
  if(before.settings?.authoritativeRoster==='LISTA DE CARROS 2026-12-03'){
   console.log('Official roster already applied. No changes needed.');
   return;
  }
  const {state,report}=Roster.reconcile(before,payload);
  const revision=Number(q.rows[0].revision)+1;
  stampServerWrite(before,state);await c.query('UPDATE decargo_state SET revision=$1,state=$2::jsonb,updated_at=now() WHERE id=1',[revision,JSON.stringify(state)]);
  await appendAudit(c,'maintenance','server',Core.auditChanges(before,state),revision,batch);
  console.log('OFFICIAL_ROSTER_APPLIED '+JSON.stringify(report));
 });
}


async function applyIncrementalRoster20261217(){
 const raw=process.env.DECARGO_ROSTER_INCREMENTAL_20261217;
 if(!raw)return;
 const roster=JSON.parse(raw);
 if(roster.format!=='DECARGO_ROSTER_INCREMENTAL'||roster.version!==1||!Array.isArray(roster.drivers)||roster.drivers.length!==79||!Array.isArray(roster.inactive)||roster.inactive.length!==13)throw Error('Incremental roster snapshot incomplete');
 const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
 const tokens=s=>norm(s).split(' ').filter(w=>w&&!['de','da','do','dos','das','e'].includes(w));
 const plate=s=>String(s||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
 const samePerson=(a,b)=>{const x=tokens(a),y=tokens(b);if(x.join(' ')===y.join(' '))return true;if(x.length<2||y.length<2||x[0]!==y[0])return false;const short=x.length<=y.length?x:y,long=x.length<=y.length?y:x;return short.length>=2&&short.every(t=>long.includes(t))};
 const tag='CADASTRO 2026-12-17';
 return transaction(async c=>{
  const q=await c.query('SELECT revision,state FROM decargo_state WHERE id=1 FOR UPDATE');
  if(!q.rowCount)throw Error('Production state missing');
  const old=q.rows[0].state;
  if(old.settings?.incrementalRoster20261217===tag){console.log('INCREMENTAL_ROSTER_ALREADY_APPLIED');return}
  const state=JSON.parse(JSON.stringify(old)),claimed=new Set();
  const counts={source:roster.drivers.length,created:0,updated:0,unchanged:0,inactivated:0,activeHeld:0,ambiguous:0};
  const duplicateNames=new Set(roster.drivers.map(d=>norm(d.name)).filter((name,i,all)=>all.indexOf(name)!==i));
  const getModal=name=>{let m=state.modals.find(x=>norm(x.name)===norm(name));if(!m){m={id:crypto.randomUUID(),name};state.modals.push(m)}return m.id};
  for(const entry of roster.drivers){
   if(!entry.name||!entry.modal||!/^[A-Z0-9]{7}$/.test(plate(entry.plate)))throw Error('Invalid current roster record');
   let p=plate(entry.plate),name=String(entry.name).trim();
   const exact=state.drivers.filter(d=>!claimed.has(d.id)&&norm(d.name)===norm(name));
   let target=exact.find(d=>plate(d.plate)===p);
   if(!target&&exact.length===1&&!duplicateNames.has(norm(name)))target=exact[0];
   if(!target&&!exact.length){
    const compatible=state.drivers.filter(d=>!claimed.has(d.id)&&samePerson(d.name,name)&&!duplicateNames.has(norm(name)));
    if(compatible.length===1)target=compatible[0];
   }
   if(!target&&exact.length&&duplicateNames.has(norm(name))){const sameModal=exact.filter(d=>norm(state.modals.find(m=>m.id===d.modal)?.name)===norm(entry.modal));if(sameModal.length===1)target=sameModal[0]}
   const modal=getModal(entry.modal);
   if(!target){
    if(exact.length>1){counts.ambiguous++;continue}
    const id=crypto.randomUUID();
    state.drivers.push({id,name,nick:'',modal,plate:p,phone:entry.phone,regions:entry.regions,notes:[entry.notes,entry.extra?"Outra placa: "+entry.extra:""].filter(Boolean).join("\n"),cycle:'',active:true,blocked:false,review:false,rosterSource:tag,updatedAt:new Date().toISOString()});
    claimed.add(id);counts.created++;continue;
   }
   claimed.add(target.id);
   const activeRoute=state.routes.some(r=>r.driverId===target.id&&!['done','rts','cancelled'].includes(r.status));
   let changed=false;
   for(const key of ['phone','regions'])if(entry[key]&&target[key]!==entry[key]){target[key]=entry[key];changed=true}
   if(entry.notes&&!String(target.notes||'').includes(entry.notes)){target.notes=[target.notes,entry.notes].filter(Boolean).join('\n');changed=true}
   if(entry.extra&&plate(target.plate)===entry.extra) {entry.extra=p;entry.plate=target.plate;p=plate(target.plate)}
   if(entry.extra&&!String(target.notes||'').includes(entry.extra)){target.notes=[target.notes,'Outra placa: '+entry.extra].filter(Boolean).join('\n');changed=true}
   // A current assignment must keep its vehicle until the route is completed.
   if(!activeRoute&&(plate(target.plate)!==p||target.modal!==modal)){
    target.plate=p;target.modal=modal;delete target.pendingRosterVehicle;changed=true;
   }else if(activeRoute&&(plate(target.plate)!==p||target.modal!==modal)){
    target.pendingRosterVehicle={plate:p,modal,blocked:!!target.blocked};counts.activeHeld++;changed=true;
   }
   if(norm(target.name)!==norm(name)&&tokens(name).length>=tokens(target.name).length){target.name=name;changed=true}
   if(!target.active){target.active=true;changed=true}
   if(target.rosterRetired){target.rosterRetired=false;changed=true}
   if(changed){target.updatedAt=new Date().toISOString();counts.updated++}else counts.unchanged++;
  }
  for(const name of roster.inactive){
   const candidates=state.drivers.filter(d=>norm(d.name)===norm(name));
   const matches=candidates.length?candidates:state.drivers.filter(d=>samePerson(d.name,name));
   if(matches.length!==1){if(matches.length>1)counts.ambiguous++;continue}
   const target=matches[0];
   if(state.routes.some(r=>r.driverId===target.id&&!['done','rts','cancelled'].includes(r.status))){counts.activeHeld++;continue}
   if(claimed.has(target.id)){counts.ambiguous++;continue}
   if(norm(name)==='italo silva mangueira de sousa'){target.plate='';delete target.pendingRosterVehicle}
   if(target.active){target.active=false;target.updatedAt=new Date().toISOString();counts.inactivated++}
  }
  state.settings={...state.settings,incrementalRoster20261217:tag};
  Core.validate(state);
  const changes=Core.auditChanges(old,state);
  if(!changes.length)return;
  const revision=Number(q.rows[0].revision)+1;
  stampServerWrite(old,state);await c.query('UPDATE decargo_state SET revision=$1,state=$2::jsonb,updated_at=now() WHERE id=1',[revision,JSON.stringify(state)]);
  await appendAudit(c,'maintenance','server',changes,revision,'incremental-roster-2026-12-17');
  console.log('INCREMENTAL_ROSTER_APPLIED '+JSON.stringify({...counts,total:state.drivers.length,revision}));
 });
}


async function applyPmAssignments20261216(){
 const batch='pm-2026-12-16-late-assignments';
 const normal=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
 const targets=[{code:'C16',name:'Lucas Fernandes dos Santos',plate:'TYF2J06'},{code:'F19',name:'Ricardo Frazão Fonseca',plate:'RFO4A57'}];
 return transaction(async c=>{
  const q=await c.query('SELECT revision,state FROM decargo_state WHERE id=1 FOR UPDATE');
  if(!q.rowCount)throw Error('PM 16/12: state absent');
  const old=q.rows[0].state,state=JSON.parse(JSON.stringify(old)),reports=[];
  if(state.settings?.pmAssignments20261216===batch){console.log('PM_1612_ALREADY_APPLIED');return}
  const shifts=state.shifts.filter(x=>/^(pm|pm1)$/i.test(String(x.id||''))||/^(pm|pm1)$/i.test(String(x.name||'')));
  if(shifts.length!==1)throw Error('PM 16/12: unable to identify a unique PM shift: '+JSON.stringify(shifts.map(x=>({id:x.id,name:x.name}))));
  const shiftId=shifts[0].id;
  for(const target of targets){
   const existing=state.routes.filter(r=>r.date==='2026-12-16'&&r.shiftId===shiftId&&normal(r.code).replace(/\s/g,'')===normal(target.code).replace(/\s/g,'')&&r.status!=='cancelled');
   if(existing.length>1)throw Error('PM 16/12: '+target.code+' duplicated');
   const drivers=state.drivers.filter(d=>normal(d.name)===normal(target.name)&&String(d.plate||'').toUpperCase().replace(/[^A-Z0-9]/g,'')===target.plate);
   if(drivers.length!==1)throw Error('PM 16/12: '+target.code+' driver/plate match count '+drivers.length);
   const driver=drivers[0];
   if(!driver.active||driver.blocked)throw Error('PM 16/12: '+target.name+' inactive or blocked');
   const city=target.code==='C16'?'Macaé':'Conceição de Macabu';
   const matchedRegions=state.regions.filter(x=>normal(x.name)===normal(city));
   if(matchedRegions.length!==1)throw Error('PM 16/12: no unique region '+city+' ('+matchedRegions.length+')');
   const region=matchedRegions[0];
   const modal=state.modals.find(m=>m.id===driver.modal)?.name||'';
   let route=existing[0];
   if(route){
    if(route.driverId&&route.driverId!==driver.id)throw Error('PM 16/12: '+target.code+' already belongs to another driver');
    if(['done','rts'].includes(route.status)&&route.driverId!==driver.id)throw Error('PM 16/12: '+target.code+' already finalized');
    if(route.driverId!==driver.id||['vacant','free'].includes(route.status)){
     Object.assign(route,{driverId:driver.id,driverName:driver.name,driverNick:driver.nick||'',plate:driver.plate,modalName:modal,status:'to_assign',late:false,updatedAt:new Date().toISOString()});
     reports.push({code:target.code,driver:driver.name,result:'assigned'});
    }else reports.push({code:target.code,driver:driver.name,result:'already_assigned'});
   }else{
    // The latest PM PDF and chat contain extra routes not imported in the site.
    route={id:crypto.randomUUID(),date:'2026-12-16',shiftId,shiftName:shifts[0].name||'PM1',code:target.code,vaga:'',regionIds:[region.id],regionNames:[region.name],notes:'',driverId:driver.id,driverName:driver.name,driverNick:driver.nick||'',plate:driver.plate,modalName:modal,status:'to_assign',late:false,createdAt:new Date().toISOString(),events:[]};
    state.routes.push(route);reports.push({code:target.code,driver:driver.name,result:'created_and_assigned'});
   }
  }
  state.settings={...state.settings,pmAssignments20261216:batch};
  Core.validate(state);
  const rev=Number(q.rows[0].revision)+1;
  stampServerWrite(old,state);await c.query('UPDATE decargo_state SET revision=$1,state=$2::jsonb,updated_at=now() WHERE id=1',[rev,JSON.stringify(state)]);
  await appendAudit(c,'maintenance','server',Core.auditChanges(old,state),rev,batch);
  console.log('PM_1612_ASSIGNMENTS_APPLIED '+JSON.stringify({revision:rev,assignments:reports}));
 });
}

async function inspectDriverDuplicates(){const q=await pool.query('SELECT state FROM decargo_state WHERE id=1');if(!q.rowCount)return;const ds=q.rows[0].state.drivers||[];const tokens=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z ]/g,' ').split(/\s+/).filter(t=>t&&!['de','da','do','dos','das','e'].includes(t));const pairs=[];for(let i=0;i<ds.length;i++)for(let j=i+1;j<ds.length;j++){const a=ds[i],b=ds[j],x=tokens(a.name),y=tokens(b.name),short=x.length<=y.length?x:y,long=x.length<=y.length?y:x;if(short.length<2||short[0]!==long[0]||!short.every(t=>long.includes(t)))continue;pairs.push({a:a.name,b:b.name,samePlate:!!a.plate&&a.plate===b.plate,samePhone:!!a.phone&&a.phone===b.phone})}console.log('Driver duplicate review: '+JSON.stringify({total:ds.length,pairs}));}

app.listen(Number(process.env.PORT)||10000,'0.0.0.0',()=>{console.log('DECARGO 2.2');setupAccounts().then(async active=>{console.log(active?'Contas DECARGO prontas':'Aguardando configuração administrativa; acesso anterior mantido');try{await mergeConfirmedDrivers()}catch(e){console.error('Confirmed driver merge failed:',e.message)}try{await reconcileHelpersOnce()}catch(e){console.error('Helper reconciliation skipped:',e.message)}try{await reconcilePreferencesOnce()}catch(e){console.error('Preferences reconciliation skipped:',e.message)}try{await applyAuthoritativeRoster()}catch(e){console.error('OFFICIAL_ROSTER_FAILED:',e.message)}try{await applyIncrementalRoster20261217()}catch(e){console.error('INCREMENTAL_ROSTER_FAILED:',e.message)}try{await applyPmAssignments20261216()}catch(e){console.error('PM_1612_ASSIGNMENTS_FAILED:',e.message)}try{await inspectDriverDuplicates()}catch(e){console.error('Driver duplicate review failed:',e.message)}}).catch(e=>console.error('Contas indisponíveis',e.code||'configuração'))});
