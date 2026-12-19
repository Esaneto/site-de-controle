/* DECARGO 2.0: sincronização e planejamento PDF. */
'use strict';
const SyncCore=window.DecargoCore;
const SYNC_KEY=KEY+'.sync2';
let syncConfig={key:'',base:null},syncBusy=false,syncConflict=null,syncState='local',syncTimer=null,syncChoices={},syncMessage='',planRows=[],planContext=null;
try{syncConfig=Object.assign(syncConfig,JSON.parse(localStorage.getItem(SYNC_KEY)||'{}'))}catch{}
const AUDIT_KEY=KEY+'.auditQueue3',AUDIT_CACHE=KEY+'.auditCache3';
let auditQueue=[],auditCache=[],auditNext=null,auditLoading=false,auditError='',auditView=false;
try{auditQueue=JSON.parse(localStorage.getItem(AUDIT_KEY)||'[]');if(!Array.isArray(auditQueue))auditQueue=[]}catch{}
try{auditCache=JSON.parse(localStorage.getItem(AUDIT_CACHE)||'[]');if(!Array.isArray(auditCache))auditCache=[]}catch{}
// Keep the measured offset across offline restarts. While this tab remains
// open, a monotonic timer protects edits from manual wall-clock changes.
let serverAnchor=null,lastWrite=0,rerunSync=false,dirtyAtStart=true;
function sampleClock(ms,start){
 if(!Number.isFinite(ms))return;
 const end=performance.now(),rtt=end-start;
 if(rtt>4000)return;
 const t=ms+rtt/2;
 serverAnchor={t,at:end,wall:Date.now()};
 const offset=Math.round(t-serverAnchor.wall);
 if(!Number.isFinite(syncConfig.clockOffset)||Math.abs(syncConfig.clockOffset-offset)>600){
  syncConfig.clockOffset=offset;saveSyncConfig();
 }
}
function editTime(){
 const wall=Date.now();
 let t=wall+(syncConfig.clockOffset||0);
 if(serverAnchor){
  const elapsed=performance.now()-serverAnchor.at;
  // Some phones stop their monotonic timer while asleep.
  if(wall-serverAnchor.wall-elapsed<60000)t=serverAnchor.t+elapsed;
 }
 lastWrite=Math.max(lastWrite+1,Math.round(t));
 return lastWrite;
}
// Old versions already saved an audit time with each local batch.
for(const e of auditQueue){
 if(!e.timed&&Array.isArray(e.changes)&&Number.isFinite(Date.parse(e.at))){
  const edits=SyncCore.recordEdits({},e.changes,SyncCore.version(Date.parse(e.at),e.id));
  db._edits=SyncCore.combineVersions(edits,db._edits);
 }
}
let auditBaseline=clone(db);
const originalPersist=persist;
const oldPersist=function(){const ok=originalPersist();if(ok)auditBaseline=clone(db);return ok};
const auditActor=()=>syncConfig.account?.username||'sem-conta';
const ownerMismatch=()=>auditQueue.some(e=>e.actor!==auditActor());
function saveAuditQueue(q){try{localStorage.setItem(AUDIT_KEY,JSON.stringify(q));auditQueue=q;return true}catch{return false}}
function pendingJournal(){return auditQueue.filter(e=>e.actor===auditActor()).slice(0,500)}
function ackAudit(ids){if(Array.isArray(ids)&&ids.length){const set=new Set(ids);saveAuditQueue(auditQueue.filter(e=>!set.has(e.id)))}}
persist=function(){
 const changes=SyncCore.auditChanges(auditBaseline,db),previous=auditQueue;
 if(changes.length){
  if(!isAuthorized()||ownerMismatch()){toast('Entre com a conta responsável pelas alterações pendentes.');return false}
  const id=uid(),ms=editTime();
  const next=[...auditQueue,{id,at:new Date(ms).toISOString(),timed:true,actor:auditActor(),changes}];
  if(!saveAuditQueue(next)){toast('Armazenamento da auditoria cheio. Sincronize antes de continuar.');return false}
  db._edits=SyncCore.recordEdits(auditBaseline,changes,SyncCore.version(ms,id));
  syncConflict=null;
 }
 const ok=oldPersist();if(ok)queueSync();else if(changes.length){saveAuditQueue(previous);db._edits=auditBaseline._edits}return ok
};
const priorEvent=event;
event=function(r,kind,detail=''){priorEvent(r,kind,detail);const e=r.events[r.events.length-1];e.actor=auditActor()};
function auditCard(e,pending=false){
 const labels={status:'Status',driverId:'Motorista',plate:'Placa',code:'Rota',regionNames:'Regiões',planModal:'Modal indicado',modal:'Modal',name:'Nome',phone:'Telefone',active:'Ativo',blocked:'Bloqueado',notes:'Observações',date:'Data',shiftId:'Ciclo',vaga:'Vaga'};
 const format=(v,k)=>v==null||v===''?'Vazio':k==='status'?st(v).name:typeof v==='object'?JSON.stringify(v):String(v);
 const change=c=>'<div style="padding:8px 0;border-top:1px solid var(--line)"><b>'+esc(c.action)+' · '+esc(c.label)+'</b>'+((c.fields||[]).filter(k=>!['events','createdAt'].includes(k)).map(k=>{const x=c.entity==='settings'?c.before:c.before?.[k],y=c.entity==='settings'?c.after:c.after?.[k];return '<small style="display:block;overflow-wrap:anywhere">'+esc(labels[k]||k)+': '+esc(format(x,k))+' → '+esc(format(y,k))+'</small>'}).join(''))+'</div>';
 return '<div class="card"><strong>'+esc(e.actor==='legacy'?'Acesso anterior (sem conta individual)':e.actor||'Sem identificação')+'</strong><small style="display:block">'+esc(stamp(e.occurred_at||e.at||e.recorded_at))+' · '+(pending?'Pendente de sincronização':e.source==='device'?'Registrado no aparelho':e.source==='server'?'Alteração confirmada no servidor':'Administração de contas')+'</small>'+e.changes.map(change).join('')+'</div>'
}
function renderAudit(){
 const q=auditQueue.map(e=>({...e,source:'device'})).reverse(),entries=[...q.map(e=>auditCard(e,true)),...auditCache.map(e=>auditCard(e))];
 return '<div class="stack"><div class="row between"><h2>Auditoria</h2><button class="ghost" onclick="showAudit(false)">Voltar</button></div><p class="muted">Conta, horário e alterações. Registros confirmados no servidor não são apagados ao limpar rotas.</p><button class="menuaction" onclick="refreshAudit()">Atualizar histórico</button>'+(auditError?'<p class="notice warning">'+esc(auditError)+'</p>':'')+entries.join('')+(!entries.length?'<p class="empty">Nenhuma alteração registrada ainda.</p>':'')+(auditNext?'<button class="menuaction" onclick="refreshAudit(true)">Carregar mais</button>':'')+'</div>'
}
function showAudit(value=true){auditView=value;render();if(value&&navigator.onLine)refreshAudit()}
async function refreshAudit(more=false){
 if(auditLoading||!isAuthorized()||!navigator.onLine)return;auditLoading=true;
 try{const data=await accountAPI('audit'+(more&&auditNext?'?before='+encodeURIComponent(auditNext):''));auditCache=more?[...auditCache,...data.entries]:data.entries;auditNext=data.next;auditError='';try{localStorage.setItem(AUDIT_CACHE,JSON.stringify(auditCache.slice(0,100)))}catch{}}
 catch(e){auditError=e.message}finally{auditLoading=false;if(tab==='history'&&auditView)render()}
}
const oldRenderHistory=renderHistory;
renderHistory=function(){return auditView?renderAudit():oldRenderHistory().replace('<h2>Histórico</h2>','<h2>Histórico</h2><button class="menuaction" onclick="showAudit()">Auditoria de alterações</button>')};

function saveSyncConfig(){try{localStorage.setItem(SYNC_KEY,JSON.stringify(syncConfig));return true}catch{syncState='error';syncMessage='Não foi possível salvar a referência de sincronização. Exporte o backup.';syncIndicator();return false}}
function syncIndicator(){const el=$('syncIndicator');if(!el)return;const offline=!navigator.onLine;const labels={local:'● Somente local',pending:'● Alterações pendentes',bootstrap:'● Base não iniciada',syncing:'↻ Sincronizando',synced:'● Sincronizado',conflict:'⚠ Conflito',error:'⚠ Não sincronizado'};el.textContent=offline?'● Offline · salvo localmente':!isAuthorized()?'● Entrar':labels[syncState]||labels.local;el.style.color=offline?'#fde68a':syncState==='synced'?'#86efac':syncState==='conflict'||syncState==='error'?'#fca5a5':'#dbeafe';el.title=syncMessage||el.textContent}
function queueSync(){if(!isAuthorized())return;if(syncState!=='conflict'&&syncState!=='bootstrap'){syncState='pending';syncIndicator()}clearTimeout(syncTimer);syncTimer=setTimeout(()=>syncTick(),220)}
let loginBusy=false,legacyMode=!!syncConfig.key&&!/^usr_[a-f0-9]{64}$|^dev_/.test(syncConfig.key),modeBusy=false;
function isAuthorized(){return (/^usr_[a-f0-9]{64}$/.test(syncConfig.key||'')&&!!syncConfig.account?.username)||(legacyMode&&!!syncConfig.key&&!/^usr_|^dev_/.test(syncConfig.key))}
function isAdmin(){return isAuthorized()&&syncConfig.account?.username==='decargo'&&syncConfig.account.role==='admin'}
async function accountAPI(path,method='GET',body,token=syncConfig.key){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),30000);
 try{const response=await fetch('/api/'+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,cache:'no-store',signal:controller.signal});const data=await response.json();if(!response.ok){const e=Error(data.error||'Servidor indisponível.');e.status=response.status;throw e}return data}finally{clearTimeout(timer)}
}
function loginScreen(message=''){
 let el=document.getElementById('loginScreen');
 if(!el){el=document.createElement('section');el.id='loginScreen';el.style.cssText='position:fixed;inset:0;z-index:2147483647;background:#eef7fd;color:#142337;display:flex;align-items:center;justify-content:center;padding:18px;overflow:auto';document.body.appendChild(el)}
 for(const child of document.body.children){if(child!==el&&child.tagName!=='SCRIPT'&&child.tagName!=='STYLE')child.inert=true}
 el.innerHTML='<div style="background:white;border-radius:18px;padding:24px;max-width:380px;width:100%;box-shadow:0 6px 30px #14233715"><h2 style="margin:0 0 6px">DECARGO EXPRESS</h2><p style="color:#64748b;margin:0 0 20px">Acesso da operação</p><form id="decargoLoginForm"><label for="loginUser">Usuário</label><input id="loginUser" name="username" autocomplete="username" required maxlength="40" placeholder="Seu usuário"><label for="loginPass">Senha</label><input id="loginPass" name="password" type="password" autocomplete="current-password" required maxlength="128" placeholder="Sua senha"><button type="submit" class="primary" style="width:100%;margin-top:14px">Entrar</button><p id="loginError" style="color:#b91c1c;overflow-wrap:anywhere" role="alert">'+esc(message)+'</p></form><small style="color:#64748b">Primeiro acesso com internet. As contas são criadas pelo administrador da DECARGO.</small></div>';
 if(legacyMode){el.querySelector('form').innerHTML='<p>As contas individuais aguardam configuração pelo administrador. Por enquanto, utilize o acesso anterior.</p><label for="legacyAccess">Acesso anterior</label><input id="legacyAccess" type="password" autocomplete="current-password" required><button type="submit" class="primary" style="width:100%;margin-top:14px">Conectar</button><p id="loginError" style="color:#b91c1c" role="alert">'+esc(message)+'</p>';}el.querySelector('form').addEventListener('submit',e=>{e.preventDefault();if(legacyMode)loginLegacy();else loginAccount()});
}
function unlockScreen(){document.getElementById('loginScreen')?.remove();for(const child of document.body.children)child.inert=false}
function invalidateLogin(message){syncConfig.key='';delete syncConfig.account;saveSyncConfig();syncState='local';syncConflict=null;closeSheet();syncIndicator();loginScreen(message)}
async function loginAccount(){if(loginBusy)return;const u=val('loginUser').trim(),p=val('loginPass'),err=$('loginError');if(!navigator.onLine){err.textContent='Conecte-se à internet para entrar pela primeira vez.';return}loginBusy=true;const btn=$('decargoLoginForm').querySelector('button');btn.disabled=true;btn.textContent='Entrando…';
 try{const data=await accountAPI('login','POST',{username:u,password:p},'');if(auditQueue.some(e=>e.actor!==data.username))throw Error('Há alterações pendentes de outra conta neste aparelho. Entre com a conta original para sincronizá-las.');syncConfig.key=data.token;syncConfig.account={username:data.username,role:data.role};if(!saveSyncConfig()){syncConfig.key='';delete syncConfig.account;throw Error('Não foi possível guardar a sessão no aparelho.')}unlockScreen();syncMessage='';syncState='pending';syncIndicator();syncTick(true)}catch(e){err.textContent=e.message;btn.disabled=false;btn.textContent='Entrar'}finally{loginBusy=false}
}
function openSync(){if(!isAuthorized())return loginScreen();let html='<p><strong>'+esc(syncConfig.account?.username||'Acesso anterior')+'</strong> · '+(isAdmin()?'Administrador':'Operador')+'</p><p class="muted">'+esc(syncMessage||'Sincronização automática. Vale a última edição de cada campo, mesmo se feita offline. Com o site aberto, as novidades são verificadas a cada 2 segundos.')+'</p>'+(syncState==='bootstrap'&&(db.drivers.length||db.routes.length)?'<button class="menuaction" onclick="closeSheet();syncTick(true,true)">Publicar base inicial</button>':'<button class="menuaction" onclick="closeSheet();syncTick(true)">Sincronizar agora</button>')+(syncConflict?'<button class="menuaction" onclick="openConflict()">Resolver conflito</button>':'')+(isAdmin()?'<button class="primary" onclick="manageOperators()">Gerenciar operadores</button>':'')+'<button class="menuaction" onclick="openMeliMonitor()">📊 Monitoramento MELI</button>'+(legacyMode?'':'<button class="menuaction" onclick="passwordSheet()">Alterar minha senha</button>')+'<button class="menuaction" onclick="exportBackup()">Exportar backup local</button><button class="menuaction danger" onclick="logoutAccount()">Sair da conta</button><div id="err" class="error"></div>';show('Minha conta',html)}
async function logoutAccount(){if(!navigator.onLine)return error('Conecte-se à internet para sair da conta com segurança.');if(syncBusy)return error('Aguarde a sincronização atual.');if(auditQueue.length){await syncTick(true);if(auditQueue.length)return error('Sincronize as alterações pendentes antes de sair.')}if(!confirm('Sair desta conta? As alterações locais serão mantidas neste aparelho.'))return;try{await accountAPI('logout','POST');invalidateLogin('Sessão encerrada.')}catch(e){if(e.status===401)invalidateLogin('Sessão encerrada.');else error(e.message)}}
async function manageOperators(){if(!isAdmin())return;try{const data=await accountAPI('operators');show('Operadores','<p class="muted">Somente a conta decargo pode criar e gerenciar operadores.</p>'+field('newOperator','Novo usuário','','text')+field('newOperatorPass','Senha inicial (mín. 8 caracteres)','','password')+'<button class="primary" onclick="createOperator()">Criar operador</button>'+data.users.map(u=>'<div class="card" style="padding:10px;margin:8px 0"><strong>'+esc(u.username)+'</strong><p class="muted">'+(u.role==='admin'?'Administrador':u.active?'Operador ativo':'Operador bloqueado')+'</p>'+(u.role==='operator'?'<button class="menuaction" onclick="resetOperator(\''+esc(u.username)+'\')">Redefinir senha</button><button class="menuaction" onclick="toggleOperator(\''+esc(u.username)+'\','+(!u.active)+')">'+(u.active?'Bloquear':'Reativar')+'</button>':'')+'</div>').join('')+'<button class="menuaction" onclick="openSync()">Voltar</button><div id="err" class="error"></div>')}catch(e){error(e.message)}}
async function createOperator(){try{await accountAPI('operators','POST',{username:val('newOperator'),password:val('newOperatorPass')});toast('Operador criado');await manageOperators()}catch(e){error(e.message)}}
function resetOperator(u){show('Redefinir senha','<p>'+esc(u)+'</p>'+field('resetPass','Nova senha (mín. 8 caracteres)','','password')+'<button class="primary" onclick="saveOperatorPassword(\''+esc(u)+'\')">Salvar senha</button><button class="menuaction" onclick="manageOperators()">Voltar</button><div id="err" class="error"></div>')}
async function saveOperatorPassword(u){try{await accountAPI('operators/update','POST',{username:u,password:val('resetPass')});toast('Senha redefinida');await manageOperators()}catch(e){error(e.message)}}
async function toggleOperator(u,active){if(!confirm((active?'Reativar ':'Bloquear ')+u+'?'))return;try{await accountAPI('operators/update','POST',{username:u,active});await manageOperators()}catch(e){error(e.message)}}
function passwordSheet(){show('Alterar senha',field('currentPassword','Senha atual','','password')+field('nextPassword','Nova senha (mín. 8 caracteres)','','password')+'<button class="primary" onclick="saveMyPassword()">Alterar senha</button><div id="err" class="error"></div>')}
async function saveMyPassword(){try{if(auditQueue.length){await syncTick(true);if(auditQueue.length)return error('Sincronize as alterações antes de trocar a senha.');}await accountAPI('password','POST',{currentPassword:val('currentPassword'),password:val('nextPassword')});invalidateLogin('Senha alterada. Entre novamente.')}catch(e){error(e.message)}}
async function loginLegacy(){const token=val('legacyAccess');if(!navigator.onLine)return error('Conecte-se à internet.');try{await accountAPI('account','GET',null,token);syncConfig.key=token;syncConfig.account={username:'legacy',role:'operator'};saveSyncConfig();unlockScreen();syncTick(true)}catch(e){$('loginError').textContent=e.message}}
async function checkLoginMode(){if(modeBusy||!navigator.onLine)return;modeBusy=true;try{const data=await accountAPI('login-mode','GET',null,'');const before=legacyMode;legacyMode=data.mode==='legacy';if(before&&!legacyMode&&syncConfig.key&&!/^usr_/.test(syncConfig.key)){invalidateLogin('Contas individuais ativadas. Entre com seu usuário.')}else if(!isAuthorized()&&(before!==legacyMode||!$('loginScreen')))loginScreen();if(isAuthorized())syncTick()}catch{}finally{modeBusy=false}}
function accessTick(){if(!isAuthorized()||legacyMode)checkLoginMode();if(isAuthorized())syncTick()}
function canApply(force){return force||(!$('dialog').innerHTML&&(document.activeElement?.id==='bdQ'||!!document.activeElement?.closest?.('.bd')||!['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName)))}
async function apiSync(method,body,key,since=0){const start=performance.now();if(method==='PUT'){if(ownerMismatch())throw Error('Alterações pendentes pertencem a outra conta.');body={...body,editsV2:true,journal:pendingJournal().map(({id,at,changes})=>({id,at,changes}))}}const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),30000);try{const response=await fetch('/api/sync'+(method==='GET'&&since?'?since='+encodeURIComponent(since):''),{method,headers:{Authorization:'Bearer '+key,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,cache:'no-store',signal:controller.signal});let data;try{data=await response.json()}catch{throw Error('Servidor de sincronização indisponível.')}if(!response.ok){let e=Error(data.error||'Falha de sincronização.');e.status=response.status;throw e}if(key===syncConfig.key)sampleClock(data.serverNow,start);if(method==='PUT'&&key===syncConfig.key)ackAudit(data.auditAck);return data}finally{clearTimeout(timer)}}
function setConflict(remote,base,snapshot,conflicts,message){syncConflict={remote,base,snapshot,conflicts,message};syncChoices={};syncState='conflict';syncMessage=message||'Alterações concorrentes aguardam conferência.';syncIndicator();if(canApply(false))toast('Conflito de sincronização. Toque no indicador para conferir.')}
function setBase(base,revision){syncConfig.base=base;syncConfig.revision=revision;return saveSyncConfig()}
function applySynced(remote,localSnapshot,key){
 if(syncConfig.key!==key)return false;
 const newer=SyncCore.mergeTimed(localSnapshot,db,remote.state);
 try{SyncCore.validate(newer.state)}catch(e){setConflict(remote,localSnapshot,clone(db),[],e.message);return false}
 const changed=!SyncCore.equal(SyncCore.clean(newer.state),SyncCore.clean(db));
 if(changed){
  // Do not replace an editor or use its unfinished fields as saved data.
  if(!canApply(false)){syncState='pending';syncIndicator();return false}
  const old=db,focused=document.activeElement?.id==='bdQ',cursor=focused?$('bdQ').selectionStart:0;
  db=newer.state;
  if(!oldPersist()){db=old;syncState='error';return false}
  if(!db.shifts.some(s=>s.id===shift&&!s.inactive))shift=db.shifts.find(s=>!s.inactive).id;
  render();
  if(focused&&$('bdQ')){$('bdQ').focus({preventScroll:true});$('bdQ').setSelectionRange(cursor,cursor)}
 }
 if(!setBase(remote.state,remote.revision))return false;
 dirtyAtStart=false;
 syncConflict=null;
 syncState=SyncCore.equal(SyncCore.clean(db),SyncCore.clean(remote.state))&&!auditQueue.length?'synced':'pending';
 if(syncState==='pending')rerunSync=true;
 syncMessage='';syncIndicator();return true
}
async function syncTick(force=false,publishInitial=false){
 if(syncBusy){if(auditQueue.length)rerunSync=true;return}
 if(!isAuthorized()||!navigator.onLine||location.protocol==='file:'){syncIndicator();return}
 if(ownerMismatch()){syncState='error';syncMessage='Alterações pendentes pertencem a outra conta.';syncIndicator();return}if(syncConflict&&!force&&syncConflict.remote?.state==null)return;
 if(!canApply(force)&&!auditQueue.length)return;
 syncBusy=true;const key=syncConfig.key;if(!['bootstrap','synced','conflict'].includes(syncState))syncState='syncing';syncIndicator();
 try{
  const waiting=syncConflict&&!force;
  let remote=await apiSync('GET',null,key,waiting?syncConflict.remote.revision:syncConfig.base?syncConfig.revision:0);
  if(syncConfig.key!==key)return;
  if(waiting&&remote.unchanged){syncState='conflict';return}
  if(remote.unchanged){if(!dirtyAtStart&&!auditQueue.length&&syncConfig.base&&syncState==='synced')return;if(!syncConfig.base)remote=await apiSync('GET',null,key);else remote={revision:remote.revision,state:syncConfig.base}}
  const snapshot=clone(db),base=syncConfig.base||initial();
  if(!remote.state){
   if(syncConfig.base){setConflict(remote,base,snapshot,[],'O banco compartilhado está vazio. Não será sobrescrito automaticamente.');return}
   syncState='bootstrap';
   if(!snapshot.drivers.length&&!snapshot.routes.length){syncMessage='Importe os cadastros neste aparelho para iniciar a base compartilhada.';return}
   syncMessage='A base compartilhada está vazia. Use “Publicar base inicial” se quiser compartilhar os dados deste aparelho.';
   if(!publishInitial||!confirm('Iniciar o banco compartilhado com os dados deste aparelho? Os operadores autorizados terão acesso.'))return;
   syncState='syncing';syncIndicator();
   SyncCore.validate(snapshot);const ack=await apiSync('PUT',{revision:0,state:snapshot},key);applySynced(ack,snapshot,key);return
  }
  SyncCore.validate(remote.state);
  let m=SyncCore.mergeTimed(base,snapshot,remote.state);
  if(m.conflicts.length){setConflict(remote,base,snapshot,m.conflicts);return}
  try{SyncCore.validate(m.state)}catch(e){setConflict(remote,base,snapshot,[],e.message);return}
  if(SyncCore.equal(SyncCore.clean(m.state),SyncCore.clean(remote.state))&&!pendingJournal().length){applySynced(remote,snapshot,key);return}
  const ack=await apiSync('PUT',{revision:remote.revision,state:m.state},key);applySynced(ack,snapshot,key)
 }catch(e){if(e.status===409){rerunSync=true;syncState='pending';syncMessage='Outra alteração foi recebida. Nova tentativa automática.'}else{if(e.status===401){legacyMode=false;invalidateLogin(e.message);checkLoginMode();return}syncState='error';syncMessage=e.message||'Não foi possível sincronizar.'}}finally{
  syncBusy=false;syncIndicator();
  if(rerunSync){rerunSync=false;clearTimeout(syncTimer);syncTimer=setTimeout(()=>syncTick(),160+Math.random()*240)}
 }
}
function openConflict(){if(!syncConflict)return openSync();const c=syncConflict;show('Conferir alterações', '<p class="notice warning">'+esc(c.message)+'</p><p class="muted">Nada foi apagado. Confira os registros abaixo ou ajuste as rotas locais e tente novamente.</p>'+c.conflicts.map(x=>'<label>'+esc(x.label)+'</label><select data-sync-key="'+esc(x.key)+'" onchange="syncChoices[this.dataset.syncKey]=this.value"><option value="">Escolher versão</option><option value="local">Manter deste aparelho</option><option value="remote">Usar compartilhada</option></select>').join('')+(c.conflicts.length?'<button class="primary" onclick="resolveConflict()">Confirmar escolhas</button>':'')+'<button class="menuaction" onclick="syncConflict=null;closeSheet();syncTick(true)">↻ Tentar novamente após corrigir</button><button class="menuaction" onclick="exportBackup()">💾 Exportar alterações locais</button>'+(c.remote.state?'<button class="menuaction danger" onclick="acceptShared()">Guardar cópia local e usar base compartilhada</button>':'')+'<div id="err" class="error"></div>')}
async function resolveConflict(){const c=syncConflict;if(!c||syncBusy)return;if(!c.remote.state)return error('Base compartilhada vazia.');if(c.conflicts.some(x=>!syncChoices[x.key]))return error('Escolha a versão de todos os registros.');const snap=clone(db);if(!SyncCore.equal(SyncCore.clean(snap),SyncCore.clean(c.snapshot)))return error('Dados locais mudaram. Tente novamente.');const m=SyncCore.merge(c.base,snap,c.remote.state,syncChoices);if(m.conflicts.length)return error('Ainda existem conflitos.');try{SyncCore.validate(m.state)}catch(e){return error(e.message)}if(!storePrevious(snap))return error('Não foi possível guardar a cópia local.');syncBusy=true;const key=syncConfig.key;try{const ack=await apiSync('PUT',{revision:c.remote.revision,state:m.state},key);closeSheet();applySynced(ack,snap,key)}catch(e){error(e.message)}finally{syncBusy=false;syncIndicator()}}
async function acceptShared(){if(!syncConflict||!syncConflict.remote.state||syncBusy)return;if(auditQueue.length)return error('Há alterações ainda não sincronizadas. Exporte um backup e resolva os conflitos antes de substituir a base.');if(!confirm('Guardar uma cópia de segurança e substituir os dados locais pela versão compartilhada?'))return;const key=syncConfig.key;syncBusy=true;try{const latest=await apiSync('GET',null,key);if(key!==syncConfig.key||!latest.state)throw Error('Base compartilhada indisponível.');SyncCore.validate(latest.state);const old=clone(db);if(!storePrevious(old))throw Error('Falha ao guardar cópia local.');db=clone(latest.state);if(!oldPersist()){db=old;throw Error('Falha ao salvar.')}setBase(latest.state,latest.revision);syncConflict=null;syncState='synced';shift=db.shifts.find(s=>!s.inactive).id;closeSheet();render();toast('Dados compartilhados carregados')}catch(e){error(e.message)}finally{syncBusy=false;syncIndicator()}}
window.addEventListener('online',()=>{syncIndicator();accessTick()});window.addEventListener('offline',syncIndicator);document.addEventListener('visibilitychange',()=>{if(!document.hidden)accessTick()});window.addEventListener('pageshow',()=>{if(isAuthorized())syncTick()});
window.addEventListener('focus',()=>{if(isAuthorized())syncTick()});
setInterval(()=>{if(!document.hidden&&isAuthorized())syncTick()},2000);
setInterval(()=>{if(!document.hidden&&(!isAuthorized()||legacyMode))checkLoginMode()},10000);syncIndicator();if(!isAuthorized())loginScreen();accessTick()
function importPlan(){
 planContext={date,shift};planRows=[];
 $('pdfFile').click();
}
function planDateFromFilename(name,selected){
 const full=String(name||'').match(/\b(20\d{2})[-_.](\d{2})[-_.](\d{2})\b/);
 const short=String(name||'').match(/(?:^|[\s_-])(\d{2})[.\/-](\d{2})(?:[.\/-](20\d{2}))?(?=$|[\s_.-])/);
 let y,m,d;if(full){[,y,m,d]=full}else if(short){[,d,m,y]=short;y=y||selected.slice(0,4)}else return '';
 const iso=y+'-'+m+'-'+d,dt=new Date(iso+'T12:00:00Z');return Number.isFinite(dt.getTime())&&dt.toISOString().slice(0,10)===iso?iso:'';
}

function planPlateKey(p){return String(p||'').toUpperCase().replace(/^SDD[\s-]*/,'').replace(/[^A-Z0-9]/g,'')}
function planVehicleFamily(name){
 const s=norm(name).replace(/[^a-z0-9]+/g,' ');
 if(/\b(vuc|hr|caminhao|truck|toco)\b/.test(s))return 'vuc';
 if(/\b(van|sprinter|ducato|master|boxer)\b/.test(s))return 'van';
 if(/\b(utilitario|fiorino|passeio|carro)\b/.test(s))return 'utilitario';
 return '';
}
function planPlateMatches(plate){
 const key=planPlateKey(plate);
 return key?db.drivers.filter(d=>d.active&&!d.rosterRetired&&planPlateKey(d.plate)===key):[];
}
function planPdfAssessment(parsed){
 const p=parsed||{},rows=p.rows||[],expected=Number(p.expectedCount)||0,pageCount=Number(p.pageCount)||0,pageCounts=p.pageCounts||[];
 const discrepancies=[];
 if(expected&&rows.length!==expected)discrepancies.push('O documento informa '+expected+' rotas, mas foram reconhecidas '+rows.length+'. Importação bloqueada para evitar perda de rotas.');
 if(pageCount&&pageCounts.length===pageCount&&pageCounts.reduce((sum,x)=>sum+x,0)!==rows.length)discrepancies.push('A soma das rotas por página não corresponde ao total identificado.');
 if(pageCount>1&&pageCounts.length===pageCount&&pageCounts.some(n=>!n))discrepancies.push('Uma ou mais páginas do planejamento não tiveram rotas reconhecidas. Confira o PDF completo.');
 const codes=new Set();
 for(const r of rows){
  const key=(r.sourceCycle||'')+'|'+(r.code||'');
  if(codes.has(key))discrepancies.push('Rota repetida no PDF: '+r.code);
  codes.add(key);
 }
 return {expected,pageCount,pageCounts,discrepancies,complete:!!rows.length&&!discrepancies.length};
}
async function readPlanPDF(f){
 if(!f)return;if(f.size>30*1024*1024){show('Arquivo muito grande','<p>O limite é de 30 MB.</p>');return}
 const ctx=planContext||{date,shift};planContext=ctx;
 show('Lendo planejamento','<p>Identificando as rotas, regiões e veículos automaticamente…</p><div id="err" class="error"></div>');
 let pdf,parsed=null,localError='',pageTotal=0;
 try{
  const lib=await import('./pdfjs/pdf.min.mjs');
  lib.GlobalWorkerOptions.workerSrc=new URL('./pdfjs/pdf.worker.min.mjs',location.href).href;
  pdf=await lib.getDocument({data:new Uint8Array(await f.arrayBuffer()),isEvalSupported:false,useSystemFonts:true,disableFontFace:true,cMapUrl:new URL('./pdfjs/cmaps/',location.href).href,cMapPacked:true,standardFontDataUrl:new URL('./pdfjs/standard_fonts/',location.href).href}).promise;
  if(pdf.numPages>120)throw Error('PDF acima de 120 páginas.');
  pageTotal=pdf.numPages;
  let pages=[];
  for(let p=1;p<=pdf.numPages;p++){
   const page=await pdf.getPage(p),content=await page.getTextContent(),vp=page.getViewport({scale:1});
   pages.push({width:vp.width,height:vp.height,items:content.items});page.cleanup();
  }
  // The DECARGO planning layout has dedicated original/new route columns.
  // Never replace it with the generic "escala" parser: that parser can mistake
  // F2_PM1 for a city and PM1_G1 for the final route, even with 36 rows.
  const fixed=SyncCore.parseDecargoPages(pages,db.regions);
  const scale=SyncCore.parseScalePages(pages,db.regions);
  const recognizedPlanning=fixed.rows?.length&&['planejamento','oficial','misto'].includes(fixed.layout);
  parsed=recognizedPlanning?fixed:scale.rows?.length?scale:fixed;
  if(recognizedPlanning)parsed.reader='decargo';
 }catch(e){localError=e.message||'Leitura local indisponível.'}finally{if(pdf)await pdf.destroy().catch(()=>{})}
 if(planContext!==ctx)return;
 const incomplete=p=>!p||!p.rows?.length||!planPdfAssessment(p).complete||p.warnings?.length||p.rows.some(r=>!r.regionIds?.length||(!r.modal&&!r.driverName)||(!r.plate&&!r.driverName));
 // Use the independent, tested extractor when the device reader cannot recover the table.
 if(navigator.onLine&&f.size<=10*1024*1024&&location.protocol!=='file:'&&(incomplete(parsed)||parsed?.reader==='decargo')){
  try{
   show('Lendo planejamento','<p>Conferindo a tabela com o leitor alternativo da DECARGO…</p>');
   const response=await fetch('/api/parse-plan',{method:'POST',headers:{'Content-Type':'application/pdf',Authorization:'Bearer '+syncConfig.key},body:f,cache:'no-store',signal:AbortSignal.timeout(45000)});
   let result=await response.json();if(!response.ok)throw Error(result.error||'Leitura alternativa indisponível.');
   if(result.pages?.length&&!result.rows?.length)result=SyncCore.parseScalePages(result.pages,db.regions);if(result.rows?.length){
    if(!parsed?.rows?.length)parsed=result;
    else if(parsed.reader==='decargo'&&result.layout==='planejamento'){
     parsed=SyncCore.comparePlanReaders(parsed,result);
    }else{
     const score=p=>(planPdfAssessment(p).complete?10000:0)+(p.rows?.length||0)*10-(p.warnings?.length||0)*3;
     if(score(result)>score(parsed))parsed=result;
    }
   }
  }catch(e){localError=e.message||localError}
 }
 if(planContext!==ctx)return;
 if(!parsed?.rows?.length){show('PDF não reconhecido','<p class="notice warning">'+esc(localError||'Não encontrei rotas neste documento.')+'</p><p>'+(!navigator.onLine?'Conecte-se à internet para usar o leitor alternativo.':'Use um PDF com rotas, regiões ou cidades e, quando disponíveis, nomes de motoristas. Documentos sem texto selecionável podem não ser reconhecidos.')+'</p><button class="primary" onclick="importPlan()">Selecionar outro PDF</button>');return}
 parsed.pageCount ||= pageTotal||1;parsed.pageCounts ||= [];
 planContext.parsed=parsed;planContext.reviewDone=new Set();planContext.updateExisting=false;planContext.codeMode='new';planContext.importStatus='to_assign';planContext.completionTime='';for(const row of parsed.rows)if(!row.sourceCycle)row.sourceCycle=String(sh(ctx.shift)?.name||ctx.shift).toUpperCase().replace(/^(AM|PM|SD)$/,(m)=>m+'1');
 planContext.date=parsed.date||planDateFromFilename(f.name,ctx.date)||ctx.date;
 const cycles=[...new Set(parsed.rows.map(r=>r.sourceCycle))],match=db.shifts.find(s=>!s.inactive&&cycles.includes(String(s.name||s.id).toUpperCase().replace(/^(AM|PM|SD)$/,(m)=>m+'1')));
 if(cycles.length===1&&match)planContext.shift=match.id;
 else if(!cycles.includes(String(sh(planContext.shift)?.name||planContext.shift).toUpperCase())&&match)planContext.shift=match.id;
 loadParsedPlan();
}
function loadParsedPlan(preserveOpen=true){
 const p=planContext.parsed,cycle=String(sh(planContext.shift)?.name||planContext.shift).toUpperCase().replace(/^(AM|PM|SD)$/,(m)=>m+'1');
 planRows=p.rows.filter(x=>x.sourceCycle===cycle).map(x=>({code:x.code||x.originalCode,originalCode:x.originalCode||'',newCode:x.code||x.originalCode,regions:x.unknownRegions?.length?x.regionText:x.regionIds.map(reg).filter(Boolean).join(' / '),modal:x.modal,source:x.source,driverName:x.driverName||'',driverId:x.driverName?SyncCore.matchScaleDriver(x.driverName,db.drivers)||'':'',documentStatus:x.documentStatus||'',cityText:x.cityText||'',neighborhoodText:x.neighborhoodText||'',wave:x.wave||'',vaga:x.vaga||'',plate:x.plate||'',externalDriverId:x.externalDriverId||'',page:x.page||0,notes:x.notes||'',...pdfDetails(x),stops:x.stops,commercial:x.commercial,clusters:x.clusters||[],regionText:x.regionText||'',unknownRegions:x.unknownRegions||[],include:true}));
 if(hasScaleDrivers())prepareScaleMatches();
 renderPlan(preserveOpen);
}
function prepareScaleMatches(){
 const ctx={date:planContext.date,shiftId:planContext.shift},claims=new Map();
 for(const r of planRows){
  const mapped=SyncCore.scaleRegions(r.regions,db.regions);r.regionIds=mapped.regionIds;
  const m=SyncCore.matchScaleRoute({...r,modal:''},db.routes,ctx),existing= m.kind==='code'?get(db.routes,m.id):null;
  if(r.driverName&&!r.manualDriver)r.driverId=SyncCore.matchScaleDriver(r.driverName,db.drivers,{driverId:existing?.driverId})||'';
  const target=SyncCore.matchScaleRoute(r,db.routes,ctx);r.targetId=target.id;r.targetKind=target.kind;r.targetOptions=target.ids||[];
  if(target.id){if(!claims.has(target.id))claims.set(target.id,[]);claims.get(target.id).push(r)}
 }
 for(const [id,rows] of claims){if(rows.length<2)continue;const exact=rows.filter(r=>r.targetKind==='code');for(const r of rows)if(exact.length!==1||r!==exact[0]){r.targetId='';r.targetKind='ambiguous';r.targetOptions=[id]}}
}
function chooseScaleDriver(i,id){pullPlan();planRows[i].driverId=id;planRows[i].manualDriver=true;prepareScaleMatches();renderPlan();focusPlanReview(i)}
function chooseScaleTarget(i,id){planRows[i].targetId=id==='new'?'':id;planRows[i].targetKind=id==='new'?'new':id?'manual':'ambiguous'}
function planDriverResults(i,q){
 const terms=norm(q).split(/\s+/).filter(Boolean);
 if(!terms.length)return '<small class="muted">Digite parte do nome para pesquisar.</small>';
 const matches=db.drivers.filter(d=>!d.inactive&&terms.every(t=>norm((d.name||'')+' '+(d.nick||'')).includes(t)));
 return matches.slice(0,12).map(d=>'<button type="button" style="display:block;width:100%;text-align:left;margin:4px 0" data-driver="'+esc(d.id)+'" onclick="chooseScaleDriver('+i+',this.dataset.driver)">'+esc(d.name)+(d.nick?' · '+esc(d.nick):'')+'</button>').join('')+(matches.length>12?'<small>Refine a pesquisa para ver mais resultados.</small>':!matches.length?'<small>Nenhum motorista encontrado. Tente outro nome.</small>':'');
}
function filterPlanDrivers(i,q){const el=document.getElementById('driverResults'+i);if(el)el.innerHTML=planDriverResults(i,q)}
function scaleMatchInfo(r,i){
 const d=driver(r.driverId),target=get(db.routes,r.targetId);
 const candidates=(r.targetOptions||[]).map(id=>get(db.routes,id)).filter(Boolean);
 return (d&&norm(d.name)!==norm(r.driverName)?'<p class="muted">No PDF: '+esc(r.driverName)+'</p>':'')+
 (planContext.importStatus!=='vacant'?'<label for="driverSearch'+i+'">'+(d?'Trocar motorista':'Buscar motorista')+'</label><input type="search" autocomplete="off" id="driverSearch'+i+'" value="'+esc(d?'':r.driverName||'')+'" oninput="filterPlanDrivers('+i+',this.value)" placeholder="Nome ou apelido"><div id="driverResults'+i+'">'+(d?'':planDriverResults(i,r.driverName||''))+'</div>':'')+
 (target?'<p class="muted">Vincular à rota '+esc(target.code||'sem código')+(r.targetKind==='suggested'?' · regiões e modal compatíveis':'')+'</p>':'')+
 (r.targetKind==='ambiguous'?'<label for="planTarget'+i+'">Escolha a rota correspondente</label><select id="planTarget'+i+'" onchange="chooseScaleTarget('+i+',this.value)"><option value="">Conferir rota</option>'+candidates.map(t=>'<option value="'+esc(t.id)+'">'+esc(t.code+' · '+t.regionNames.join(' / '))+'</option>').join('')+'<option value="new">Criar rota nova</option></select>':'')+
 (r.regionText&&norm(r.regionText)!==norm(r.regions)?'<p class="muted">Destino no PDF: '+esc(r.regionText)+'</p>':'');
}
// The old route code is retained only in planOriginalCode for audit/history.
function switchPlanCycle(id){planContext.shift=id;planContext.reviewDone=new Set();planContext.reviewOpen=false;loadParsedPlan(false)}
function changePlanDate(v){if(v){pullPlan();planContext.date=v;if(hasScaleDrivers())prepareScaleMatches();renderPlan()}}
function hasScaleDrivers(){return (planContext?.parsed?.layout==='escala'||planContext?.parsed?.rows?.some(r=>r.driverName))}
function changeImportStatus(v){planContext.importStatus=v;pullPlan();renderPlan()}
function planCount(count,singular,plural){return count+' '+(count===1?singular:plural)}
function planHeader(assessment,overlaps){
 const p=planContext.parsed;if(!p)return '';
 const cycles=[...new Set(p.rows.map(r=>r.sourceCycle))];
 const options=db.shifts.filter(s=>!s.inactive&&cycles.includes(String(s.name||s.id).toUpperCase().replace(/^(AM|PM|SD)$/,(m)=>m+'1'))).map(s=>'<option value="'+esc(s.id)+'" '+(s.id===planContext.shift?'selected':'')+'>'+esc(s.name)+'</option>').join('');
 const changeCycle=cycles.length>1||!planRows.length;
 const scale=hasScaleDrivers();
 const terminalStatus=['done','rts'].includes(planContext.importStatus);
 const pageDetails=assessment.pageCount?'<p class="muted">'+planCount(assessment.pageCount,'página','páginas')+' · '+planCount(p.rows.length,'rota lida','rotas lidas')+(assessment.expected?' / '+assessment.expected+' esperadas':'')+'</p>'+(assessment.pageCounts.length>1?'<p class="muted">Por página: '+assessment.pageCounts.map((n,i)=>(i+1)+': '+n).join(' · ')+'</p>':''):'';
 const updateControl=overlaps?'<label class="choice plan-option"><input type="checkbox" '+(planContext.updateExisting?'checked':'')+' onchange="planContext.updateExisting=this.checked"> Atualizar dados de rotas existentes não encerradas</label><p class="muted">Atualiza bairros, quantidades, tipo, ondas, vagas, placa planejada e destinos do PDF. Mantém os motoristas e status.</p>':'';
 return '<div class="plan-context"><div><label for="planDate">Data</label><input id="planDate" type="date" value="'+esc(planContext.date)+'" onchange="changePlanDate(this.value)"></div>'+(changeCycle?'<div><label for="planCycle">Ciclo</label><select id="planCycle" onchange="switchPlanCycle(this.value)">'+options+'</select></div>':'<div class="plan-cycle"><span>Ciclo</span><strong>'+esc(sh(planContext.shift)?.name||'—')+'</strong></div>')+'</div>'+
 (scale?'<label for="planImportStatus">Status da escala</label><select id="planImportStatus" onchange="changeImportStatus(this.value)">'+[['to_assign','Atribuir (reservar motoristas)'],['assigned','Atribuído'],['done','Finalizou rota'],['rts','RTS'],['vacant','Importar sem motoristas']].map(([v,n])=>'<option value="'+v+'" '+(planContext.importStatus===v?'selected':'')+'>'+n+'</option>').join('')+'</select>':'')+
 (terminalStatus?'<p class="notice warning">Use este status só para viagens encerradas. Sem horário, será registrada apenas a data.</p><label for="planCompletionTime">Horário de encerramento (opcional)</label><input id="planCompletionTime" type="time" value="'+esc(planContext.completionTime||'')+'" onchange="planContext.completionTime=this.value">':'')+
 (overlaps?'<p class="plan-preserve muted">Por padrão, as rotas já cadastradas são preservadas.</p>':'')+
 (pageDetails||updateControl?'<details class="plan-panel"><summary>Detalhes e opções do PDF</summary><div class="plan-panel-body">'+pageDetails+updateControl+'</div></details>':'');
}

// A persistent review queue for the current PDF; index-based keys are stable even
// when cards are sorted or operational route codes are corrected.
function planReviewIssues(){
 const result=[],warnings=planContext?.parsed?.warnings||[],assigned=new Set();
 const review=planContext?.reviewDone||(planContext.reviewDone=new Set());
 for(let i=0;i<planRows.length;i++){
  const r=planRows[i],issues=[];
  const add=(kind,message,priority=2)=>issues.push({id:'row:'+i+':'+kind,index:i,label:'Rota '+(r.code||'#'+(i+1))+' · '+message,priority});
  if(!r.code?.trim())add('code','Código da rota ausente',0);
  if(!r.regions?.trim())add('regions','Destino/região não reconhecido',0);
  if(!r.modal?.trim())add('modal','Modal não reconhecido',1);
  if(r.plate){
   const matches=planPlateMatches(r.plate);
   if(matches.length>1)add('plate-shared','Placa '+r.plate+' vinculada a '+matches.length+' motoristas',1);
   else if(!matches.length)add('plate-unknown','Placa '+r.plate+' não encontrada no cadastro',1);
   else if(planVehicleFamily(r.modal)&&planVehicleFamily(mod(matches[0].modal))&&planVehicleFamily(r.modal)!==planVehicleFamily(mod(matches[0].modal)))add('plate-modal','Modal do PDF difere do cadastro da placa '+r.plate,1);
  }
  if(hasScaleDrivers()&&r.driverName&&!r.driverId&&planContext.importStatus!=='vacant')add('driver','Motorista não vinculado ao cadastro',1);
  if(hasScaleDrivers()&&r.targetKind==='ambiguous')add('target','Correspondência ambígua: escolha uma rota existente ou nova',0);
  const target=hasScaleDrivers()&&get(db.routes,r.targetId);
  if(target?.driverId&&target.driverId!==r.driverId)add('assigned','Já tem outro motorista, que será preservado',1);
  // A comparison warning names the route and its disputed field.
  for(let k=0;k<warnings.length;k++){
   const w=String(warnings[k]),m=w.match(/^Rota\s+([^:]+):\s*(.+)/i);
   if(m&&norm(m[1])===norm(r.code)){
    issues.push({id:'reader:'+k,index:i,label:'Rota '+r.code+' · '+m[2],priority:1});
    assigned.add(k);
   }
  }
  result.push(...issues);
 }
 for(let k=0;k<warnings.length;k++)if(!assigned.has(k))result.push({id:'warning:'+k,index:-1,label:warnings[k],priority:1});
 // Structural mismatches remain blocking, even if a user acknowledges them.
 const assessment=planPdfAssessment(planContext?.parsed);
 for(let k=0;k<assessment.discrepancies.length;k++)result.push({id:'struct:'+k,index:-1,label:assessment.discrepancies[k],priority:0,blocking:true});
 return result.sort((a,b)=>Number(review.has(a.id))-Number(review.has(b.id))||a.priority-b.priority||a.index-b.index);
}
function togglePlanReview(id){
 if(!planContext)return;
 pullPlan();
 const done=planContext.reviewDone||(planContext.reviewDone=new Set());
 if(done.has(id))done.delete(id);else done.add(id);
 planContext.reviewOpen=true;
 renderPlan();
 document.querySelector('#planReviewQueue > summary')?.focus();
}
function focusPlanReview(i){
 const card=document.getElementById('planRow'+i);
 if(!card)return;
 card.open=true;
 card.scrollIntoView({block:'start'});
 card.querySelector('summary')?.focus({preventScroll:true});
}
function setPlanIncluded(i,checkbox){
 planRows[i].include=checkbox.checked;
 checkbox.closest('.plan-route')?.classList.toggle('plan-excluded',!checkbox.checked);
}
function renderPlan(preserveOpen=true){
 const scale=hasScaleDrivers(),existing=r=>existingPlanningRoute(r);
 const allIssues=planReviewIssues(),done=planContext.reviewDone||(planContext.reviewDone=new Set());
 const issues=allIssues.filter(x=>!x.blocking),pending=issues.filter(x=>!done.has(x.id)),reviewed=issues.filter(x=>done.has(x.id));
 const assessed=planPdfAssessment(planContext.parsed),canImport=!!planRows.length&&assessed.complete;
 const blocking=assessed.discrepancies.length?'<div class="notice warning" role="alert"><strong>Importação bloqueada</strong><ul>'+assessed.discrepancies.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul></div>':!planRows.length?'<p class="notice warning">Nenhuma rota corresponde a este ciclo.</p>':'';
 const routeLabel=planCount(planRows.length,'rota','rotas');
 const issueItem=x=>'<li><span>'+esc(x.label)+'</span><div class="plan-issue-actions">'+(x.index>=0?'<button type="button" class="ghost" onclick="focusPlanReview('+x.index+')">Ver rota</button>':'')+'<button type="button" onclick="togglePlanReview('+esc(JSON.stringify(x.id))+')">'+(done.has(x.id)?'Reabrir':'Marcar conferido')+'</button></div></li>';
 const queue=issues.length?'<details class="plan-panel plan-review" id="planReviewQueue" '+(planContext.reviewOpen?'open':'')+' ontoggle="if(this.isConnected)planContext.reviewOpen=this.open"><summary>'+(pending.length?planCount(pending.length,'ponto a conferir','pontos a conferir'):'Conferência concluída')+'</summary><div class="plan-panel-body">'+(pending.length?'<ul class="plan-issues">'+pending.map(issueItem).join('')+'</ul>':'')+(reviewed.length?'<details><summary>Já conferidos ('+reviewed.length+')</summary><ul class="plan-issues">'+reviewed.map(issueItem).join('')+'</ul></details>':'')+'</div></details>':'';
 const issuesByRow=new Map();
 for(const x of pending)if(x.index>=0)issuesByRow.set(x.index,(issuesByRow.get(x.index)||0)+1);
 const openRows=new Set(preserveOpen?[...document.querySelectorAll('.plan-route[open]')].map(el=>el.dataset.planIndex):[]);
 const order=planRows.map((r,i)=>({r,i,n:issuesByRow.get(i)||0}));
 order.sort((a,b)=>Number(!!b.n)-Number(!!a.n)||a.i-b.i);
 const rows=order.map(({r,i,n})=>{
  const d=scale&&planContext.importStatus!=='vacant'?driver(r.driverId):null;
  const driverName=scale&&planContext.importStatus!=='vacant'?d?.name||r.driverName:'';
  const matches=r.plate?planPlateMatches(r.plate):[];
  const meta=[r.modal,r.routeType,r.stops!=null?r.stops+' paradas':'',r.plate,r.page?'p. '+r.page:''].filter(Boolean);
  const extra=[r.originalCode&&norm(r.originalCode)!==norm(r.code)?'Rota antiga: '+r.originalCode:'',
   matches.length?'Placa no cadastro: '+matches.map(d=>[d.name,mod(d.modal)].filter(Boolean).join(' · ')).join(' / '):''].filter(Boolean);
  return '<details class="plan-route'+(r.include?'':' plan-excluded')+'" id="planRow'+i+'" data-plan-index="'+i+'" '+(openRows.has(String(i))?'open':'')+'><summary><div class="plan-route-title"><b>'+esc(r.code||'Sem código')+'</b><span>'+esc(r.regions||'Sem destino')+'</span>'+(n?'<small class="plan-route-alert" aria-label="'+planCount(n,'ponto a conferir','pontos a conferir')+'" title="'+planCount(n,'ponto a conferir','pontos a conferir')+'">! '+n+'</small>':'')+'</div>'+(driverName?'<small class="plan-route-driver">'+esc(driverName)+'</small>':'')+'</summary><div class="plan-route-body">'+
   (meta.length?'<p class="muted">'+esc(meta.join(' · '))+'</p>':'')+
   ((!scale&&existing(r))||extra.length?'<p class="muted">'+esc([!scale&&existing(r)?'Já cadastrada':'',...extra].filter(Boolean).join(' · '))+'</p>':'')+
   (scale?scaleMatchInfo(r,i):'')+
   '<label class="choice plan-option"><input type="checkbox" '+(r.include?'checked':'')+' onchange="setPlanIncluded('+i+',this)"> Incluir esta rota</label>'+
   '<div class="two"><div>'+field('pc'+i,'Rota',r.code)+'</div><div>'+field('pm'+i,'Modal indicado',r.modal)+'</div></div>'+field('pr'+i,'Cidades / regiões',r.regions)+'<div class="two"><div>'+field('pt'+i,'Cidade no PDF',r.cityText)+'</div><div>'+field('pp'+i,'Placa do PDF',r.plate)+'</div></div>'+field('pb'+i,'Bairros / localidades',r.neighborhoodText)+'</div></details>';
 }).join('');
 const overlaps=!scale&&planRows.some(existing);
 const footer=canImport?'<div class="plan-footer"><div id="err" class="error" role="alert"></div><button type="button" class="primary" onclick="confirmPlan()">Revisar importação</button></div>':'';
 show('Prévia do PDF','<div class="plan-preview">'+planHeader(assessed,overlaps)+blocking+queue+(planRows.length?'<section aria-label="Rotas do PDF"><h3>'+routeLabel+'</h3><div class="plan-routes">'+rows+'</div></section>':'')+(!canImport?'<div id="err" class="error" role="alert"></div>':'')+'</div>',footer);
}
function pullPlan(){planRows.forEach((r,i)=>{r.code=val('pc'+i);r.modal=val('pm'+i);r.regions=val('pr'+i);r.cityText=val('pt'+i);r.plate=val('pp'+i);r.neighborhoodText=val('pb'+i)})}
function existingPlanningRoute(route,ctx=planContext){
 const code=norm(route.code||''),newCode=norm(route.newCode||'');
 return db.routes.find(x=>x.date===ctx.date&&x.shiftId===ctx.shift&&x.status!=='cancelled'&&(code&&norm(x.code)===code||newCode&&norm(x.planNewCode)===newCode));
}
function pdfDetails(row){
 const details={};
 for(const k of ['routeType','volumeM3','bulkyText','residential','packages']){
  if(row[k]!=null&&row[k]!=='')details[k]=row[k];
 }
 return details;
}
function refreshPlanningFields(existing,row){
 const changes=pdfDetails(row);
 if(row.stops!=null)changes.stops=row.stops;
 if(row.commercial!=null)changes.commercial=row.commercial;
 if(row.cityText)changes.planCity=row.cityText;
 if(row.neighborhoodText)changes.planNeighborhoods=row.neighborhoodText;
 if(row.clusters?.length)changes.planClusters=row.clusters;
 if(row.wave&&/^\d+$/.test(String(row.wave)))changes.wave=Number(row.wave);
 if(row.vaga)changes.vaga=row.vaga;
 if(row.plate)changes.planPlate=row.plate;
 if(row.notes)changes.planNotes=row.notes;
 if(!Object.entries(changes).some(([k,v])=>!SyncCore.equal(existing[k],v)))return false;
 Object.assign(existing,changes);
 event(existing,'importação planejamento','Dados do planejamento atualizados');
 return true;
}
function confirmPlan(){
 const validation=planPdfAssessment(planContext?.parsed);
 if(!validation.complete)return error(validation.discrepancies.join(' | ')||'PDF sem rotas válidas.');
 if(hasScaleDrivers())return confirmScaleImport();
 const ctx=planContext;
 if(!ctx||!/^\d{4}-\d{2}-\d{2}$/.test(ctx.date)||!db.shifts.some(s=>s.id===ctx.shift&&!s.inactive))return error('Data ou ciclo inválido.');
 pullPlan();
 const chosen=planRows.filter(r=>r.include),seen=new Set(),targets=new Set(),created=[];
 if(!chosen.length)return error('Selecione pelo menos uma rota.');
 let updated=0,preserved=0;
 const old=db;
 db=clone(old);
 try{
  for(const r of chosen){
   const code=r.code.trim().toUpperCase(),key=norm(code);
   if(!code)throw Error('Informe todas as rotas.');
   if(seen.has(key))throw Error('Rota duplicada na conferência: '+code);
   seen.add(key);
   const existing=existingPlanningRoute(r,ctx);
   if(existing){
    if(targets.has(existing.id))throw Error(code+': duas linhas apontam para a mesma rota existente.');
    targets.add(existing.id);
    if(ctx.updateExisting&&!terminal(existing.status)&&refreshPlanningFields(existing,r))updated++;else preserved++;
    continue;
   }
   const names=r.regions.split('/').map(x=>x.trim()).filter(Boolean),regionIds=[];
   for(const name of names){
    const g=db.regions.find(x=>norm(x.name)===norm(name)||norm(x.whatsapp)===norm(name));
    if(!g)throw Error(code+': região não cadastrada: '+name);
    if(!regionIds.includes(g.id))regionIds.push(g.id);
   }
   if(!regionIds.length&&!/^(h[ií]brida|sac)$/i.test(r.routeType||''))throw Error(code+': informe as cidades/regiões.');
   const route={id:uid(),date:ctx.date,shiftId:ctx.shift,shiftName:sh(ctx.shift).name,code,vaga:r.vaga||'',wave:/^\d+$/.test(String(r.wave))?Number(r.wave):0,planPlate:r.plate||'',planNotes:r.notes||'',regionIds,regionNames:regionIds.map(reg),planCity:r.cityText||'',planNeighborhoods:r.neighborhoodText||'',...pdfDetails(r),stops:r.stops??null,commercial:r.commercial??null,planClusters:r.clusters||[],planModal:r.modal.trim(),planOriginalCode:r.originalCode||'',planNewCode:r.newCode||'',notes:'',driverId:'',driverName:'',driverNick:'',plate:'',modalName:'',status:'vacant',late:false,createdAt:now(),events:[]};
   event(route,'importação planejamento','vacant');
   created.push(route);
  }
  if(!created.length&&!updated){db=old;return error('Nenhuma alteração para salvar. '+preserved+' rota(s) existente(s) preservada(s).');}
  db.routes.push(...created);
  SyncCore.validate(db);
  const next=db;db=old;
  const summary=created.length+' nova(s) · '+updated+' atualizada(s) · '+preserved+' preservada(s)';
  if(!confirm('Importar planejamento em '+sh(ctx.shift).name+' · '+shortDate(ctx.date)+'?\n'+summary+'\n\nNovas rotas ficam sem motorista.'))return;
  if(!storePrevious(old))throw Error('Não foi possível guardar a cópia de segurança.');
  db=next;
  if(!persist())throw Error('Falha ao salvar as rotas.');
  closeSheet();date=ctx.date;shift=ctx.shift;filter='all';search='';Board.imported(shift,created.length);render();toast('Planejamento importado: '+summary);
 }catch(e){db=old;error(e.message);}
}
function confirmScaleImport(){
 const validation=planPdfAssessment(planContext?.parsed);if(!validation.complete)return error(validation.discrepancies.join(' | ')||'PDF sem rotas válidas.');
 pullPlan();const ctx=planContext,chosen=planRows.filter(r=>r.include),status=ctx.importStatus||'to_assign';
 if(!chosen.length)return error('Selecione pelo menos uma rota.');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(ctx.date)||!db.shifts.some(s=>s.id===ctx.shift&&!s.inactive))return error('Data ou ciclo inválido.');
 const historical=['done','rts'].includes(status);
 if(historical&&ctx.date>today())return error('Não é possível registrar viagem concluída em data futura.');
 const completedAt=historical&&ctx.completionTime?new Date(ctx.date+'T'+ctx.completionTime+':00-03:00').toISOString():'';
 if(completedAt&&Date.parse(completedAt)>Date.now())return error('Horário de encerramento no futuro.');
 const old=clone(db),seen=new Set(),used=new Set(),targets=new Set();let imported=0,skipped=0;const issues=[];
 try{
  for(const r of chosen){
   const snapshot=clone(db),usedBefore=new Set(used),targetsBefore=new Set(targets);try{
   const code=r.code.trim().toUpperCase();if(!code||seen.has(norm(code)))throw Error('Rota vazia ou repetida: '+code);seen.add(norm(code));
   const mapped=SyncCore.scaleRegions(r.regions,db.regions);if(!mapped.regionIds.length||mapped.unknown.length)issues.push(code+': região pendente — confira depois.');
   
   let rowStatus=status;let d=status==='vacant'?null:driver(r.driverId);if(!d){rowStatus='vacant';if(r.driverName)issues.push(code+': motorista '+r.driverName+' pendente.');}

   if(r.targetKind==='ambiguous')throw Error(code+': escolha a rota correspondente ou criar nova.');
   const exact=SyncCore.matchScaleRoute({...r,code,modal:''},db.routes,{date:ctx.date,shiftId:ctx.shift});
   let existing=r.targetId?get(db.routes,r.targetId):exact.kind==='code'?get(db.routes,exact.id):null;
   if(r.targetId&&(!existing||existing.date!==ctx.date||existing.shiftId!==ctx.shift||existing.status==='cancelled'))throw Error(code+': rota correspondente mudou; reabra o PDF.');
   if(exact.kind==='code'&&existing&&exact.id!==existing.id)throw Error(code+': código já corresponde a outra rota.');
   if(existing&&targets.has(existing.id))throw Error(code+': duas linhas apontam para a mesma rota.');
   if(existing)targets.add(existing.id);
   if(existing){
    if(terminal(existing.status)||existing.driverId&&existing.driverId!==d?.id||existing.driverId&&status==='vacant'){skipped++;continue}
    if(existing.driverId&&existing.status!=='to_assign'&&existing.status!=='assigned'&&!historical){skipped++;continue}
    if(existing.driverId&&existing.status===status&&!historical){skipped++;continue}if(existing.driverId&&existing.status==='assigned'&&status==='to_assign'){skipped++;continue}
   }
   if(d&&!historical&&!eligible(d,ctx.date,existing?.id)){issues.push(code+': '+(restriction(d,ctx.date,existing?.id)||'Motorista indisponível')+'; sem atribuição.');d=null;rowStatus='vacant';}if(existing?.driverId&&!d){skipped++;continue}if(d)used.add(d.id);
   const route=existing||{id:uid(),date:ctx.date,shiftId:ctx.shift,shiftName:sh(ctx.shift).name,code,vaga:'',notes:'',late:false,createdAt:now(),events:[]};
   if(!existing||!route.regionIds?.length){route.regionIds=mapped.regionIds;route.regionNames=mapped.regionIds.map(reg)}if(!route.planModal)route.planModal=r.modal.trim();if(!route.planRegionText)route.planRegionText=r.regionText||r.regions;if(r.cityText)route.planCity=r.cityText;if(r.neighborhoodText)route.planNeighborhoods=r.neighborhoodText;Object.assign(route,pdfDetails(r));if(r.stops!=null)route.stops=r.stops;if(r.commercial!=null)route.commercial=r.commercial;if(r.clusters?.length)route.planClusters=r.clusters;if(r.wave&&/^\d+$/.test(String(r.wave)))route.wave=Number(r.wave);if(r.vaga)route.vaga=r.vaga;if(r.plate)route.planPlate=r.plate;if(r.notes)route.planNotes=r.notes;
   Object.assign(route,{driverId:d?.id||'',driverName:d?.name||'',driverNick:d?.nick||'',plate:d?.plate||'',modalName:d?mod(d.modal):'',status:rowStatus});
   if(historical&&d){route.completedDate=ctx.date;route.completedAt=completedAt;route.completionTimeUnknown=!completedAt}
   event(route,'importação escala',r.driverName||'Sem motorista');event(route,'status',rowStatus);
   if(historical&&d&&completedAt)route.events[route.events.length-1].at=completedAt;
   if(!d&&r.driverName)route.notes=[route.notes,'Motorista informado no PDF: '+r.driverName].filter(Boolean).join(' | ');
   if(!existing)db.routes.push(route);SyncCore.validate(db);imported++;
   }catch(e){db=snapshot;used.clear();for(const id of usedBefore)used.add(id);targets.clear();for(const id of targetsBefore)targets.add(id);skipped++;issues.push((r.code||'Rota sem código')+': '+e.message);}
  }
  if(!imported){db=old;return error('Nenhuma rota nova ou atualizável. '+skipped+' preservadas ou pendentes. '+issues.join(' | '))}
  SyncCore.validate(db);if(!confirm('Importar '+imported+' rota(s) em '+sh(ctx.shift).name+' · '+shortDate(ctx.date)+' como '+st(status).name+'? '+skipped+' registro(s) preservado(s) ou não importado(s).'+(issues.length?'\n\nPendências:\n'+issues.join('\n'):''))){db=old;return}
  if(!storePrevious(old))throw Error('Não foi possível guardar a cópia de segurança.');
  if(!persist())throw Error('Não foi possível salvar a escala.');
  closeSheet();date=ctx.date;shift=ctx.shift;filter='all';search='';render();toast(imported+' rotas importadas · '+skipped+' preservadas ou pendentes');if(issues.length)alert('Importação concluída. Pendências:\n'+issues.join('\n'));
 }catch(e){db=old;error(e.message)}
}
$('pdfFile').addEventListener('change',e=>{const f=e.target.files[0];e.target.value='';readPlanPDF(f)});

/* Wave screenshot import: image stays on the device. */
let waveDraft=[],waveSort='vaga',waveContext=null,waveBusy=false;
function openWaveImage(){
 if(!waveContext||waveContext.date!==date||waveContext.shift!==shift){waveContext={date,shift};waveDraft=db.routes.filter(r=>r.date===date&&r.shiftId===shift&&r.status!=='cancelled'&&Number(r.wave)>0).map(r=>({wave:String(r.wave),slot:String(r.vaga||''),code:r.code}));}
 // Open the phone photo picker immediately; keep PDFs available as an alternative.
 const picker=document.createElement('input');picker.type='file';picker.accept='image/*';picker.multiple=true;
 picker.style.position='fixed';picker.style.opacity='0';picker.style.pointerEvents='none';document.body.appendChild(picker);
 picker.addEventListener('change',()=>{const files=Array.from(picker.files||[]);picker.remove();if(files.length)readWaveImages(files);else if(waveDraft.length)renderWaveDraft();},{once:true});
 picker.addEventListener('cancel',()=>picker.remove(),{once:true});picker.click();
}
function waveCrop(canvas,x,y,w,h,scale=3){
 const c=document.createElement('canvas');c.width=Math.ceil(w*scale)+20;c.height=Math.ceil(h*scale)+20;const g=c.getContext('2d');g.fillStyle='white';g.fillRect(0,0,c.width,c.height);g.drawImage(canvas,x,y,w,h,10,10,w*scale,h*scale);return c;
}
async function readWaveImages(files){
 if(waveBusy||!files?.length)return;waveBusy=true;if(!waveContext||waveContext.date!==date||waveContext.shift!==shift){waveContext={date,shift};waveDraft=db.routes.filter(r=>r.date===date&&r.shiftId===shift&&r.status!=='cancelled'&&Number(r.wave)>0).map(r=>({wave:String(r.wave),slot:String(r.vaga||''),code:r.code}));}let worker;const failures=[];
 try{
 show('Analisando imagem','<p id="waveProgress">Preparando leitor de imagem…</p>');
 const imageFiles=[];
 for(const original of Array.from(files)){
  if(original.type==='application/pdf'||/\.pdf$/i.test(original.name)){
   let pdf;
   try{
    const lib=await import('./pdfjs/pdf.min.mjs');
    lib.GlobalWorkerOptions.workerSrc=new URL('./pdfjs/pdf.worker.min.mjs',location.href).href;
    pdf=await lib.getDocument({data:new Uint8Array(await original.arrayBuffer()),isEvalSupported:false,useSystemFonts:true,disableFontFace:true}).promise;
    if(pdf.numPages>25)throw Error('PDF com mais de 25 páginas; divida o arquivo para analisar as ondas.');
    for(let pageNum=1;pageNum<=pdf.numPages;pageNum++){
     const page=await pdf.getPage(pageNum),viewport=page.getViewport({scale:2});
     const factor=Math.min(1,3600/Math.max(viewport.width,viewport.height));
     const vp=page.getViewport({scale:2*factor});
     const pdfCanvas=document.createElement('canvas');pdfCanvas.width=Math.ceil(vp.width);pdfCanvas.height=Math.ceil(vp.height);
     await page.render({canvasContext:pdfCanvas.getContext('2d'),viewport:vp}).promise;
     const blob=await new Promise(resolve=>pdfCanvas.toBlob(resolve,'image/png'));
     if(blob)imageFiles.push(new File([blob],original.name+' · página '+pageNum+'.png',{type:'image/png'}));
     page.cleanup();
    }
   }catch(e){failures.push(original.name+': '+e.message)}
   finally{if(pdf)await pdf.destroy().catch(()=>{})}
  }else imageFiles.push(original);
 }
 for(const file of imageFiles){try{
 const bitmap=await createImageBitmap(file),canvas=document.createElement('canvas'),scale=Math.min(1,3000/Math.max(bitmap.width,bitmap.height));canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
 if(!window.Tesseract)await new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='./ocr/tesseract.min.js';s.onload=resolve;s.onerror=()=>reject(Error('Leitor de imagem indisponível.'));document.head.appendChild(s)});
 if(!worker)worker=await window.Tesseract.createWorker('eng',1,{workerPath:new URL('./ocr/worker.min.js',location.href).href,corePath:new URL('./ocr/',location.href).href});
 await worker.setParameters({tessedit_pageseg_mode:'11',tessedit_char_whitelist:''});
 const known=[...new Set(db.routes.filter(r=>r.date===waveContext.date&&r.shiftId===waveContext.shift&&r.status!=='cancelled').map(r=>String(r.code||'').toUpperCase().replace(/\s+/g,'')).filter(Boolean))];
 if(!known.length)throw Error('Não há rotas cadastradas nesta data e ciclo. Importe a escala primeiro.');
 const passes=[],allWords=[],found=new Map(),warnings=[];
 async function scan(x,y,w,h,mode,gray=false){
  const crop=waveCrop(canvas,x,y,w,h,2.5);
  if(gray){const g=crop.getContext('2d'),im=g.getImageData(0,0,crop.width,crop.height);for(let i=0;i<im.data.length;i+=4){const v=Math.min(255,Math.max(0,(Math.min(im.data[i],im.data[i+1],im.data[i+2])-95)*2+112));im.data[i]=im.data[i+1]=im.data[i+2]=v}g.putImageData(im,0,0)}
  await worker.setParameters({tessedit_pageseg_mode:String(mode),tessedit_char_whitelist:''});
  const result=await worker.recognize(crop,{}, {text:true,blocks:true});
  const words=[];
  for(const b of result.data.blocks||[])for(const p of b.paragraphs||[])for(const l of p.lines||[])for(const w of l.words||[]){
   if(!w.bbox)continue;
   words.push({text:w.text,x:x+((w.bbox.x0+w.bbox.x1)/2-10)/2.5,y:y+((w.bbox.y0+w.bbox.y1)/2-10)/2.5,h:(w.bbox.y1-w.bbox.y0)/2.5,width:(w.bbox.x1-w.bbox.x0)/2.5,confidence:w.confidence});
  }
  if(words.length){allWords.push(...words);passes.push(WaveReader.detect(words,known,{width:canvas.width}));}
 }
 // Multiple segmentation modes and crops recover both spreadsheet-like rows
 // and card-style images without assuming a particular column order.
 await scan(0,0,canvas.width,canvas.height,11);
 await scan(0,0,canvas.width,canvas.height,6,true);
 const band=Math.ceil(canvas.height/3);
 for(let y=0;y<canvas.height;y+=band){
  const top=Math.max(0,y-30),bottom=Math.min(canvas.height,y+band+30);
  await scan(0,top,canvas.width,bottom-top,11,true);
 }
 // Dense dock boards have tiny text in 23 adjacent cells. OCR on narrower
 // overlapping strips, retaining original page coordinates for reconciliation.
 const strip=Math.ceil(canvas.width/3);
 for(let x=0;x<canvas.width;x+=strip){
  const left=Math.max(0,x-45),right=Math.min(canvas.width,x+strip+45);
  await scan(left,0,right-left,canvas.height,6,true);
 }
 // Merge recognized words from overlapping crops into a single spatial page.
 // This lets an "Onda 3" label from one crop govern dock cells read in another.
 const merged=[];
 for(const w of allWords.sort((a,b)=>(b.confidence||0)-(a.confidence||0))){
  if(!merged.some(m=>norm(m.text)===norm(w.text)&&Math.abs(m.x-w.x)<Math.max(5,Math.min(m.width,w.width)*.38)&&Math.abs(m.y-w.y)<Math.max(5,Math.min(m.h,w.h)*.6)))merged.push(w);
 }
 const combined=WaveReader.detect(merged,known,{width:canvas.width});
 passes.unshift(combined);
 // Prefer complete dock-grid assignments from the merged page over isolated
 // OCR crops, which lack the wave heading or neighboring slot numbers.
 const completeCombined=new Map(combined.rows.filter(r=>r.wave&&r.slot).map(r=>[r.code,r]));
 // Consolidate OCR passes by agreement. Conflicting complete readings are not applied.
 const observations=new Map();
 for(const pass of passes)for(const row of pass.rows){
  const list=observations.get(row.code)||[];list.push(row);observations.set(row.code,list);
 }
 for(const [code,readings] of observations){
  if(completeCombined.has(code)){found.set(code,completeCombined.get(code));continue}
  const waves=[...new Set(readings.map(r=>r.wave).filter(Boolean))];
  const slots=[...new Set(readings.map(r=>r.slot).filter(Boolean))];
  const wave=waves.length===1?waves[0]:'';
  const slot=slots.length===1?slots[0]:'';
  if(waves.length>1||slots.length>1)warnings.push('Rota '+code+': imagens apresentaram leituras conflitantes; corrija manualmente.');
  if(!wave||!slot)warnings.push('Rota '+code+': confira '+(!wave&&!slot?'onda e vaga':!wave?'onda':'vaga')+'.');
  found.set(code,{code,wave,slot});
 }
 for(const row of found.values()){
  const previous=waveDraft.findIndex(r=>norm(r.code)===norm(row.code));
  const next={wave:String(row.wave||''),slot:String(row.slot||''),code:row.code};
  if(previous<0)waveDraft.push(next);
  else if(next.wave&&next.slot)waveDraft[previous]=next;
 }
 if(!found.size)throw Error('Nenhuma rota cadastrada foi reconhecida. Verifique data, ciclo e imagem.');
 if(warnings.length)failures.push(file.name+': '+[...new Set(warnings)].slice(0,8).join(' | '));

 }catch(e){failures.push(file.name+': '+e.message)}}
 renderWaveDraft();if(failures.length)error(failures.join(' | '));
 }catch(e){show('Não foi possível ler a imagem','<p class="notice warning">'+esc(e.message)+'</p><button onclick="openWaveImage()">Tentar novamente</button>')}finally{if(worker)await worker.terminate().catch(()=>{});waveBusy=false}
}
function waveRoute(code){const matches=db.routes.filter(r=>r.date===waveContext.date&&r.shiftId===waveContext.shift&&r.status!=='cancelled'&&norm(r.code)===norm(code));return matches.length===1?matches[0]:null}
function waveDriver(r){return r?(driver(r.driverId)?.name||r.driverName||'Sem motorista'):'Rota não encontrada'}
function waveOrdered(){return waveDraft.map((r,i)=>({...r,i})).sort((a,b)=>Number(a.wave)-Number(b.wave)||(waveSort==='vaga'?Number(a.slot)-Number(b.slot):a.code.localeCompare(b.code,'pt-BR',{numeric:true})))}
function editWave(i,k,v){waveDraft[i][k]=v.trim().toUpperCase();const e=$('waveDriver'+i);if(e)e.textContent=waveDriver(waveRoute(waveDraft[i].code))}
function renderWaveDraft(){
 let last=null;const rows=waveOrdered().map(r=>{const heading=r.wave!==last?'<h3>Onda '+esc(r.wave||'a conferir')+'</h3>':'';last=r.wave;return heading+'<div class="card" style="margin:6px 0"><div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px"><label>Onda<input inputmode="numeric" value="'+esc(r.wave)+'" oninput="editWave('+r.i+',\'wave\',this.value)"></label><label>Vaga<input inputmode="numeric" value="'+esc(r.slot)+'" oninput="editWave('+r.i+',\'slot\',this.value)"></label><label>Rota<input value="'+esc(r.code)+'" oninput="editWave('+r.i+',\'code\',this.value)"></label></div><strong id="waveDriver'+r.i+'">'+esc(waveDriver(waveRoute(r.code)))+'</strong><button class="ghost" onclick="waveDraft.splice('+r.i+',1);renderWaveDraft()">Remover</button></div>'}).join('');
 const complete=waveDraft.filter(r=>/^\d+$/.test(r.wave)&&waveRoute(r.code)).length;const missingSlots=waveDraft.filter(r=>/^\d+$/.test(r.wave)&&waveRoute(r.code)&&!/^\d+$/.test(r.slot)).length;
 show('Ondas','<p><b>'+complete+' de '+waveDraft.length+' rotas prontas</b> · '+esc(shortDate(waveContext.date))+'</p>'+(complete<waveDraft.length||missingSlots?'<p class="notice warning">'+(waveDraft.length-complete)+' rota(s) sem onda ou código válido · '+missingSlots+' vaga(s) em branco. Você pode importar agora e editar depois.</p>':'')+'<label>Adicionar imagens</label><input type="file" accept="image/*" multiple onchange="readWaveImages(this.files)"><details><summary>Importar PDF em vez de imagem</summary><input type="file" accept="application/pdf,.pdf" multiple onchange="readWaveImages(this.files)"></details><p class="muted">Rotas sem onda continuam aguardando.</p><div class="two"><button onclick="waveSort=\'vaga\';renderWaveDraft()">Por vaga</button><button onclick="waveSort=\'rota\';renderWaveDraft()">Por rota</button></div>'+rows+'<button onclick="waveDraft.push({wave:\'\',slot:\'\',code:\'\'});renderWaveDraft()">+ Adicionar vaga</button><button class="primary" onclick="saveWaveDraft()">Salvar vagas e ondas</button><button onclick="copyWaveDraft()">Copiar texto das ondas</button><div id="err" class="error"></div>');
}
function waveText(){let last=null;return waveOrdered().map(r=>{const head=r.wave!==last?'🌊 ONDA '+(r.wave||'a conferir')+'\n':'';last=r.wave;return head+'Vaga '+r.slot+' · '+r.code+' — '+waveDriver(waveRoute(r.code))}).join('\n')}
async function copyWaveDraft(){try{await navigator.clipboard.writeText(waveText());toast('Ondas copiadas')}catch{show('Texto das ondas','<textarea readonly style="width:100%;min-height:300px">'+esc(waveText())+'</textarea><button onclick="renderWaveDraft()">Voltar</button>')}}
function saveWaveDraft(){
 const old=clone(db),seen=new Set(),slots=new Set(),pending=[];let saved=0;
 try{
  for(const r of waveDraft){
   const target=waveRoute(r.code),wave=String(r.wave||'').trim(),slot=String(r.slot||'').trim();
   if(!target||!/^\d+$/.test(wave)||Number(wave)<1||seen.has(target.id)){
    pending.push((r.code||'Rota ilegível')+': confira rota ou onda');continue;
   }
   const validSlot=/^\d+$/.test(slot)&&Number(slot)>0;
   const key=wave+'|'+slot;
   // Missing or duplicated docks are review warnings, not reasons to lose the wave.
   const safeSlot=validSlot&&!slots.has(key);
   if(safeSlot)slots.add(key);
   else if(slot)pending.push(r.code+': vaga '+slot+' precisa de conferência');
   else pending.push(r.code+': vaga não informada');
   seen.add(target.id);
   target.wave=Number(wave);
   target.vaga=safeSlot?slot:'';
   event(target,'importação onda','Onda '+wave+' · Vaga '+(safeSlot?slot:'pendente'));
   saved++;
  }
  if(!saved){db=old;return error('Nenhuma rota com onda válida foi encontrada. Revise os códigos das rotas e as ondas.')}
  SyncCore.validate(db);
  if(!persist())throw Error('Não foi possível salvar.');
  render();
  toast(saved+' ondas importadas'+(pending.length?' · '+pending.length+' pendência(s) para editar':''));
  if(pending.length)show('Importação concluída com pendências','<p><b>'+saved+' rotas tiveram suas ondas salvas.</b> As vagas ausentes ou duplicadas ficaram em branco para você corrigir depois.</p><div class="notice warning">'+pending.map(esc).join('<br>')+'</div><button class="primary" onclick="renderWaveDraft()">Editar ondas e vagas</button><button onclick="closeSheet()">Concluir</button>');
 }catch(e){db=old;error(e.message)}
}

function editRouteWave(id){const r=get(db.routes,id);if(!r)return;show('Onda e vaga · '+r.code,field('manualWave','Onda',r.wave||'','number')+field('manualSlot','Vaga',r.vaga||'','number')+'<div id="err" class="error"></div><button class="primary" onclick="saveRouteWave(dec(\''+enc(id)+'\'))">Salvar</button>')}
function saveRouteWave(id){const r=get(db.routes,id);if(!r)return;const w=val('manualWave'),s=val('manualSlot');if(w&&(!/^\d+$/.test(w)||Number(w)<1)||s&&(!/^\d+$/.test(s)||Number(s)<1))return error('Informe números positivos ou deixe em branco.');const old=clone(db);try{r.wave=w?Number(w):null;r.vaga=s;event(r,'edição onda','Onda '+(w||'—')+' · Vaga '+(s||'—'));SyncCore.validate(db);if(!persist())throw Error('Não foi possível salvar.');waveContext=null;waveDraft=[];closeSheet();render();toast('Onda e vaga atualizadas')}catch(e){db=old;error(e.message)}}


/* MELI read-only monitor: provider statuses displayed verbatim until validated. */
let meliMonitorBusy=false;
function openMeliMonitor(){
 if(!isAuthorized())return loginScreen();
 show('Monitoramento MELI','<div id="meliMonitorBody" aria-live="polite"><p class="muted">Carregando…</p></div>');
 void refreshMeliMonitor();
}
async function refreshMeliMonitor(){
 const target=$('meliMonitorBody');if(!target||meliMonitorBusy||!isAuthorized())return;
 meliMonitorBusy=true;
 try{
  const data=await accountAPI('meli/monitor');
  if($('meliMonitorBody')!==target)return;
  const fmt=v=>v==null?'—':String(v);
  const age=t=>Math.max(0,Math.round((Date.now()-Date.parse(t))/1000));
  const pair=data.pair,rows=data.routes||[];
  const stamp=t=>t?new Date(t).toLocaleString('pt-BR'):'Nenhuma observação';
  const stale=!pair?.last_seen||age(pair.last_seen)>180;
  const progress=r=>r.total>0&&r.delivered!=null&&r.notDelivered!=null&&r.delivered+r.notDelivered<=r.total?Math.round(100*(r.delivered+r.notDelivered)/r.total):null;
  target.innerHTML='<p class="muted">'+(pair?esc(pair.facility_id+' · '+pair.carrier_id)+' · '+(stale?'⚠ Dados desatualizados':'● Dados recebidos'):'Conector não pareado')+'<br>Última observação: '+esc(stamp(pair?.last_seen))+'</p><p class="muted">Somente leitura. Status oficiais sem conversão automática. Rotas não observadas recentemente podem estar desatualizadas.</p>'+ (isAdmin()?'<button class="menuaction" onclick="meliPairScreen()">⚙ Parear extensão</button>':'')+
   '<div class="stack">'+rows.map(r=>{const p=progress(r),old=age(r.observedAt)>180;return '<article class="card" style="padding:9px"><div style="display:flex;justify-content:space-between;gap:8px;align-items:center"><b>'+esc(r.driverName||r.driverId)+'</b><small>'+esc(r.status||'Sem status')+'</small></div><small class="muted">'+esc([r.cluster,r.cycle,r.substatus].filter(Boolean).join(' · '))+' · '+esc(r.id)+'</small><div style="display:flex;gap:8px;flex-wrap:wrap;margin:6px 0"><span>✅ '+esc(fmt(r.delivered))+'</span><span>❌ '+esc(fmt(r.notDelivered))+'</span><span>⏳ '+esc(fmt(r.pending))+'</span><span>📦 '+esc(fmt(r.total))+'</span></div>'+(p===null?'':'<progress value="'+p+'" max="100" style="width:100%"></progress><small>'+p+'% processados</small>')+'<small class="muted" style="display:block">'+(old?'⚠ Desatualizado · ':'')+esc(stamp(r.observedAt))+(r.firstMovementAt?' · 1ª movimentação: '+esc(stamp(r.firstMovementAt)):'')+(r.delayed?' · Atraso':'')+(r.inactive?' · Inatividade':'')+(r.firstBeepDelayed?' · Primeira bipagem atrasada':'')+'</small></article>'}).join('')+'</div>'+(!rows.length?'<p>Nenhuma rota recebida.</p>':'');
 }catch(e){if($('meliMonitorBody')===target)target.textContent=e.message}finally{meliMonitorBusy=false}
}
function meliPairScreen(){
 if(!isAdmin())return;
 show('Parear Decargo Sync','<p>Use somente os identificadores da unidade e da transportadora autorizadas, exibidos localmente pela extensão. Gerar uma nova chave revoga a anterior e apaga as observações.</p>'+field('meliFacility','ID da unidade','SRJ4','text')+field('meliCarrier','Carrier ID','','text')+'<button class="primary" onclick="meliGeneratePair()">Gerar chave exclusiva</button><button class="menuaction danger" onclick="meliRevokePair()">Revogar conector</button><button class="menuaction" onclick="openMeliMonitor()">Voltar</button><div id="err" class="error"></div>');
}
async function meliGeneratePair(){if(!isAdmin())return;try{const data=await accountAPI('meli/pair','POST',{facilityId:val('meliFacility').trim(),carrierId:val('meliCarrier').trim()});show('Chave Decargo Sync','<p>Copie esta chave para a extensão. Não compartilhe pelo chat. Ela autoriza apenas a gravação de observações no escopo selecionado.</p><input id="meliPairKey" readonly type="text" value="'+esc(data.key)+'"><button class="primary" onclick="navigator.clipboard.writeText($(\'meliPairKey\').value).then(()=>toast(\'Chave copiada\')).catch(()=>toast(\'Selecione a chave para copiar\'))">Copiar chave</button><button class="menuaction" onclick="openMeliMonitor()">Voltar</button>')}catch(e){error(e.message)}}
async function meliRevokePair(){if(!isAdmin()||!confirm('Revogar a chave e apagar as observações?'))return;try{await accountAPI('meli/revoke','POST');openMeliMonitor()}catch(e){error(e.message)}}
setInterval(()=>{if(!document.hidden&&$('meliMonitorBody'))void refreshMeliMonitor()},15000);
