/* DECARGO 2.0: sincronização e planejamento PDF. */
'use strict';
const SyncCore=window.DecargoCore;
const SYNC_KEY=KEY+'.sync2';
let syncConfig={key:'',base:null},syncBusy=false,syncConflict=null,syncState='local',syncTimer=null,syncChoices={},syncMessage='',planRows=[],planContext=null;
try{syncConfig=Object.assign(syncConfig,JSON.parse(localStorage.getItem(SYNC_KEY)||'{}'))}catch{}
const oldPersist=persist;
persist=function(){const ok=oldPersist();if(ok)queueSync();return ok};
function saveSyncConfig(){try{localStorage.setItem(SYNC_KEY,JSON.stringify(syncConfig));return true}catch{syncState='error';syncMessage='Não foi possível salvar a referência de sincronização. Exporte o backup.';syncIndicator();return false}}
function syncIndicator(){const el=$('syncIndicator');if(!el)return;const offline=!navigator.onLine;const labels={local:'● Somente local',pending:'● Alterações pendentes',syncing:'↻ Sincronizando',synced:'● Sincronizado',conflict:'⚠ Conflito',error:'⚠ Não sincronizado'};el.textContent=offline?'● Offline · salvo localmente':!isAuthorized()?(syncConfig.deviceStatus==='pending'?'● Aguardando autorização':syncConfig.deviceStatus==='revoked'?'● Acesso revogado':'● Solicitar acesso'):labels[syncState]||labels.local;el.style.color=offline?'#fde68a':syncState==='synced'?'#86efac':syncState==='conflict'||syncState==='error'?'#fca5a5':'#dbeafe';el.title=syncMessage||el.textContent}
function queueSync(){if(!isAuthorized())return;if(syncState!=='conflict'){syncState=navigator.onLine?'pending':'pending';syncIndicator()}clearTimeout(syncTimer);syncTimer=setTimeout(()=>syncTick(),700)}
let accessBusy=false,adminSession='',deviceInfo={};
const isDeviceKey=k=>/^dev_[a-f0-9]{64}$/.test(k||'');
function isAuthorized(){return !!syncConfig.key&&(!isDeviceKey(syncConfig.key)||syncConfig.deviceStatus==='approved')}
function adminKey(){return adminSession||(!isDeviceKey(syncConfig.key)?syncConfig.key:'')}
async function deviceAPI(path,method='GET',body,key=syncConfig.key){const response=await fetch('/api/devices'+path,{method,headers:{Authorization:'Bearer '+key,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,cache:'no-store'});const data=await response.json();if(!response.ok)throw Error(data.error||'Não foi possível acessar o servidor.');return data}
function openSync(){
 const pending=syncConfig.deviceStatus==='pending',revoked=syncConfig.deviceStatus==='revoked';
 let html='<p class="muted">'+esc(syncMessage||(isAuthorized()?'Aparelho conectado. Os dados continuam disponíveis offline.':pending?'Solicitação enviada. Aguarde a autorização do responsável pela operação.':revoked?'O acesso deste aparelho foi revogado.':'Solicite acesso uma única vez. Não precisa digitar código de equipe.'))+'</p>';
 if(pending)html+='<p>Identificação: <strong>'+esc(syncConfig.deviceId||'Aguardando servidor')+'</strong></p><button class="primary" onclick="checkDevice(true)">Verificar autorização</button>';
 else if(!isAuthorized()&&!revoked)html+=field('deviceLabel','Nome do aparelho (opcional)',syncConfig.deviceLabel||'')+'<button class="primary" onclick="requestDevice()">Solicitar acesso</button>';
 if(isAuthorized())html+='<button class="menuaction" onclick="closeSheet();syncTick(true)">↻ Sincronizar agora</button>';
 if(syncConflict)html+='<button class="menuaction" onclick="openConflict()">⚠ Resolver conflito</button>';
 html+='<details><summary>Administração de acessos</summary>'+(adminKey()?'<button class="menuaction" onclick="manageDevices()">Autorizar aparelhos</button>':field('adminAccess','Credencial do administrador','','password')+'<button class="menuaction" onclick="adminLogin()">Gerenciar acessos</button>')+'</details><button class="menuaction" onclick="exportBackup()">💾 Exportar backup local</button><div id="err" class="error"></div>';
 show('Sincronização',html);
}
async function requestDevice(){
 if(accessBusy)return;if(!navigator.onLine||location.protocol==='file:')return error('Conecte-se à internet para solicitar acesso.');
 if(!isDeviceKey(syncConfig.key)){const bytes=new Uint8Array(32);crypto.getRandomValues(bytes);syncConfig.key='dev_'+Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');syncConfig.deviceStatus='unknown'}
 syncConfig.deviceLabel=val('deviceLabel').trim()||'Aparelho DECARGO';
 if(!saveSyncConfig())return;accessBusy=true;
 try{const data=await deviceAPI('/request','POST',{label:syncConfig.deviceLabel});syncConfig.deviceStatus=data.status;syncConfig.deviceId=data.id;saveSyncConfig();syncMessage='';openSync();if(data.status==='approved'){closeSheet();syncTick(true)}}catch(e){error(e.message)}finally{accessBusy=false;syncIndicator()}
}
async function checkDevice(manual=false){
 if(accessBusy||!isDeviceKey(syncConfig.key)||!navigator.onLine)return;
 accessBusy=true;try{const was=syncConfig.deviceStatus,data=await deviceAPI('/status');syncConfig.deviceStatus=data.status;syncConfig.deviceId=data.id||syncConfig.deviceId;saveSyncConfig();if(data.status==='approved'&&was!=='approved'){syncMessage='';syncState='pending';if(manual)closeSheet();toast('Aparelho autorizado');syncTick(true)}else if(manual)openSync()}catch(e){if(manual)error(e.message)}finally{accessBusy=false;syncIndicator()}
}
async function adminLogin(){const k=val('adminAccess');if(k.length<24)return error('Credencial administrativa inválida.');try{const data=await deviceAPI('/status','GET',null,k);if(!data.admin)throw Error('Acesso exclusivo do administrador.');adminSession=k;await manageDevices()}catch(e){error(e.message)}}
async function manageDevices(){try{const data=await deviceAPI('','GET',null,adminKey());show('Autorizar aparelhos','<p class="muted">Confira a identificação com o operador antes de autorizar. Não compartilhe a credencial administrativa.</p>'+data.devices.map(d=>'<div class="card" style="padding:10px;margin:6px 0"><strong>'+esc(d.label)+'</strong><p class="muted">'+esc(d.id.slice(0,12))+' · '+esc(({pending:'Pendente',approved:'Autorizado',revoked:'Revogado'})[d.status]||d.status)+'</p>'+(d.status==='pending'?'<button class="primary" onclick="decideDevice(\''+esc(d.id)+'\',\'approved\')">Autorizar</button>':'')+(d.status!=='revoked'?'<button class="menuaction danger" onclick="decideDevice(\''+esc(d.id)+'\',\'revoked\')">Revogar acesso</button>':'')+'</div>').join('')+(!data.devices.length?'<p>Nenhuma solicitação recebida.</p>':'')+'<button class="menuaction" onclick="manageDevices()">Atualizar lista</button><button class="menuaction" onclick="openSync()">Voltar</button><div id="err" class="error"></div>')}catch(e){error(e.message)}}
async function decideDevice(id,status){if(status==='revoked'&&!confirm('Revogar o acesso deste aparelho?'))return;try{await deviceAPI('/decision','POST',{id,status},adminKey());await manageDevices()}catch(e){error(e.message)}}
function accessTick(){if(isAuthorized())syncTick();else if(isDeviceKey(syncConfig.key)&&syncConfig.deviceStatus==='pending')checkDevice()}
function canApply(force){return force||(!$('dialog').innerHTML&&!['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName))}
async function apiSync(method,body,key,since=0){const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),30000);try{const response=await fetch('/api/sync'+(method==='GET'&&since?'?since='+encodeURIComponent(since):''),{method,headers:{Authorization:'Bearer '+key,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,cache:'no-store',signal:controller.signal});let data;try{data=await response.json()}catch{throw Error('Servidor de sincronização indisponível.')}if(!response.ok){let e=Error(data.error||'Falha de sincronização.');e.status=response.status;throw e}return data}finally{clearTimeout(timer)}}
function setConflict(remote,base,snapshot,conflicts,message){syncConflict={remote,base,snapshot,conflicts,message};syncChoices={};syncState='conflict';syncMessage=message||'Alterações concorrentes aguardam conferência.';syncIndicator();if(canApply(false))toast('Conflito de sincronização. Toque no indicador para conferir.')}
function setBase(base,revision){syncConfig.base=base;syncConfig.revision=revision;return saveSyncConfig()}
function applySynced(remote,localSnapshot,key){if(syncConfig.key!==key)return false;const newer=SyncCore.merge(localSnapshot,db,remote.state);if(newer.conflicts.length){setConflict(remote,localSnapshot,clone(db),newer.conflicts,'Novas alterações durante a sincronização.');return false}try{SyncCore.validate(newer.state)}catch(e){setConflict(remote,localSnapshot,clone(db),[],e.message);return false}const changed=!SyncCore.equal(SyncCore.clean(newer.state),SyncCore.clean(db));if(changed){if(!canApply(false)){syncState='pending';syncIndicator();return false}const old=db;db=newer.state;if(!oldPersist()){db=old;syncState='error';return false}if(!db.shifts.some(s=>s.id===shift&&!s.inactive))shift=db.shifts.find(s=>!s.inactive).id;render()}if(!setBase(remote.state,remote.revision))return false;syncConflict=null;syncState=SyncCore.equal(SyncCore.clean(db),SyncCore.clean(remote.state))?'synced':'pending';syncMessage='';syncIndicator();return true}
async function syncTick(force=false){
 if(syncBusy||!isAuthorized()||!navigator.onLine||location.protocol==='file:'){syncIndicator();return}
 if(syncConflict&&!force)return;
 if(!canApply(force))return;
 syncBusy=true;const key=syncConfig.key;syncState='syncing';syncIndicator();
 try{
  let remote=await apiSync('GET',null,key,syncConfig.base?syncConfig.revision:0);if(syncConfig.key!==key)return;if(remote.unchanged){if(!syncConfig.base)remote=await apiSync('GET',null,key);else remote={revision:remote.revision,state:syncConfig.base}}
  const snapshot=clone(db),base=syncConfig.base||initial();
  if(!remote.state){
   if(syncConfig.base){setConflict(remote,base,snapshot,[],'O banco compartilhado está vazio. Não será sobrescrito automaticamente.');return}
   if(!snapshot.drivers.length&&!snapshot.routes.length){syncState='pending';syncMessage='Importe os cadastros neste aparelho para iniciar a base compartilhada.';return}
   if(!force){syncState='pending';syncMessage='Confirme a primeira publicação da base em Sincronização.';return}
   if(!confirm('Iniciar o banco compartilhado com os dados deste aparelho? Os operadores autorizados terão acesso.')){syncState='pending';return}
   SyncCore.validate(snapshot);const ack=await apiSync('PUT',{revision:0,state:snapshot},key);applySynced(ack,snapshot,key);return
  }
  SyncCore.validate(remote.state);
  let m=SyncCore.merge(base,snapshot,remote.state);
  if(m.conflicts.length){setConflict(remote,base,snapshot,m.conflicts);return}
  try{SyncCore.validate(m.state)}catch(e){setConflict(remote,base,snapshot,[],e.message);return}
  if(SyncCore.equal(SyncCore.clean(m.state),SyncCore.clean(remote.state))){applySynced(remote,snapshot,key);return}
  const ack=await apiSync('PUT',{revision:remote.revision,state:m.state},key);applySynced(ack,snapshot,key)
 }catch(e){if(e.status===409){syncState='pending';syncMessage='Outra alteração foi recebida. Nova tentativa automática.'}else{if(e.status===403&&isDeviceKey(syncConfig.key)){syncConfig.deviceStatus='pending';saveSyncConfig();checkDevice()}syncState='error';syncMessage=e.message||'Não foi possível sincronizar.'}}finally{syncBusy=false;syncIndicator()}
}
function openConflict(){if(!syncConflict)return openSync();const c=syncConflict;show('Conferir alterações', '<p class="notice warning">'+esc(c.message)+'</p><p class="muted">Nada foi apagado. Confira os registros abaixo ou ajuste as rotas locais e tente novamente.</p>'+c.conflicts.map(x=>'<label>'+esc(x.label)+'</label><select data-sync-key="'+esc(x.key)+'" onchange="syncChoices[this.dataset.syncKey]=this.value"><option value="">Escolher versão</option><option value="local">Manter deste aparelho</option><option value="remote">Usar compartilhada</option></select>').join('')+(c.conflicts.length?'<button class="primary" onclick="resolveConflict()">Confirmar escolhas</button>':'')+'<button class="menuaction" onclick="syncConflict=null;closeSheet();syncTick(true)">↻ Tentar novamente após corrigir</button><button class="menuaction" onclick="exportBackup()">💾 Exportar alterações locais</button>'+(c.remote.state?'<button class="menuaction danger" onclick="acceptShared()">Guardar cópia local e usar base compartilhada</button>':'')+'<div id="err" class="error"></div>')}
async function resolveConflict(){const c=syncConflict;if(!c||syncBusy)return;if(!c.remote.state)return error('Base compartilhada vazia.');if(c.conflicts.some(x=>!syncChoices[x.key]))return error('Escolha a versão de todos os registros.');const snap=clone(db);if(!SyncCore.equal(SyncCore.clean(snap),SyncCore.clean(c.snapshot)))return error('Dados locais mudaram. Tente novamente.');const m=SyncCore.merge(c.base,snap,c.remote.state,syncChoices);if(m.conflicts.length)return error('Ainda existem conflitos.');try{SyncCore.validate(m.state)}catch(e){return error(e.message)}if(!storePrevious(snap))return error('Não foi possível guardar a cópia local.');syncBusy=true;const key=syncConfig.key;try{const ack=await apiSync('PUT',{revision:c.remote.revision,state:m.state},key);closeSheet();applySynced(ack,snap,key)}catch(e){error(e.message)}finally{syncBusy=false;syncIndicator()}}
async function acceptShared(){if(!syncConflict||!syncConflict.remote.state||syncBusy)return;if(!confirm('Guardar uma cópia de segurança e substituir os dados locais pela versão compartilhada?'))return;const key=syncConfig.key;syncBusy=true;try{const latest=await apiSync('GET',null,key);if(key!==syncConfig.key||!latest.state)throw Error('Base compartilhada indisponível.');SyncCore.validate(latest.state);const old=clone(db);if(!storePrevious(old))throw Error('Falha ao guardar cópia local.');db=clone(latest.state);if(!oldPersist()){db=old;throw Error('Falha ao salvar.')}setBase(latest.state,latest.revision);syncConflict=null;syncState='synced';shift=db.shifts.find(s=>!s.inactive).id;closeSheet();render();toast('Dados compartilhados carregados')}catch(e){error(e.message)}finally{syncBusy=false;syncIndicator()}}
window.addEventListener('online',()=>{syncIndicator();accessTick()});window.addEventListener('offline',syncIndicator);document.addEventListener('visibilitychange',()=>{if(!document.hidden)accessTick()});setInterval(()=>{if(!document.hidden)accessTick()},5000);syncIndicator();accessTick();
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
async function readPlanPDF(f){
 if(!f)return;if(f.size>30*1024*1024){show('Arquivo muito grande','<p>O limite é de 30 MB.</p>');return}
 const ctx=planContext||{date,shift};planContext=ctx;
 show('Lendo planejamento','<p>Identificando as rotas, regiões e veículos automaticamente…</p><div id="err" class="error"></div>');
 let pdf,parsed=null,localError='';
 try{
  const lib=await import('./pdfjs/pdf.min.mjs');
  lib.GlobalWorkerOptions.workerSrc=new URL('./pdfjs/pdf.worker.min.mjs',location.href).href;
  pdf=await lib.getDocument({data:new Uint8Array(await f.arrayBuffer()),isEvalSupported:false,useSystemFonts:true,disableFontFace:true,cMapUrl:new URL('./pdfjs/cmaps/',location.href).href,cMapPacked:true,standardFontDataUrl:new URL('./pdfjs/standard_fonts/',location.href).href}).promise;
  if(pdf.numPages>120)throw Error('PDF acima de 120 páginas.');
  let pages=[];
  for(let p=1;p<=pdf.numPages;p++){
   const page=await pdf.getPage(p),content=await page.getTextContent(),vp=page.getViewport({scale:1});
   pages.push({width:vp.width,height:vp.height,items:content.items});page.cleanup();
  }
  parsed=SyncCore.parseDecargoPages(pages,db.regions);
 }catch(e){localError=e.message||'Leitura local indisponível.'}finally{if(pdf)await pdf.destroy().catch(()=>{})}
 if(planContext!==ctx)return;
 const incomplete=p=>!p||!p.rows?.length||p.warnings?.length||p.rows.some(r=>!r.regionIds?.length||!r.modal);
 // Use the independent, tested extractor when the device reader cannot recover the table.
 if(incomplete(parsed)&&navigator.onLine&&f.size<=10*1024*1024&&location.protocol!=='file:'){
  try{
   show('Lendo planejamento','<p>Conferindo a tabela com o leitor alternativo da DECARGO…</p>');
   const response=await fetch('/api/parse-plan',{method:'POST',headers:{'Content-Type':'application/pdf'},body:f,cache:'no-store',signal:AbortSignal.timeout(45000)});
   const result=await response.json();if(!response.ok)throw Error(result.error||'Leitura alternativa indisponível.');
   if(result.rows?.length&&(!parsed?.rows?.length||result.rows.length>=parsed.rows.length||!incomplete(result)))parsed=result;
  }catch(e){localError=e.message||localError}
 }
 if(planContext!==ctx)return;
 if(!parsed?.rows?.length){show('PDF não reconhecido','<p class="notice warning">'+esc(localError||'Não encontrei rotas neste documento.')+'</p><p>'+(!navigator.onLine?'Conecte-se à internet para usar o leitor alternativo.':'Confira se o arquivo é um dos dois modelos de planejamento da DECARGO.')+'</p><button class="primary" onclick="importPlan()">Selecionar outro PDF</button>');return}
 planContext.parsed=parsed;planContext.codeMode='new';
 planContext.date=parsed.date||planDateFromFilename(f.name,ctx.date)||ctx.date;
 const cycles=[...new Set(parsed.rows.map(r=>r.sourceCycle))],match=db.shifts.find(s=>!s.inactive&&cycles.includes(String(s.name||s.id).toUpperCase().replace(/^(AM|PM|SD)$/,(m)=>m+'1')));
 if(cycles.length===1&&match)planContext.shift=match.id;
 else if(!cycles.includes(String(sh(planContext.shift)?.name||planContext.shift).toUpperCase())&&match)planContext.shift=match.id;
 loadParsedPlan();
}
function loadParsedPlan(){
 const p=planContext.parsed,cycle=String(sh(planContext.shift)?.name||planContext.shift).toUpperCase().replace(/^(AM|PM|SD)$/,(m)=>m+'1');
 planRows=p.rows.filter(x=>x.sourceCycle===cycle).map(x=>({code:planContext.codeMode==='original'?x.originalCode:x.code,originalCode:x.originalCode,newCode:x.code,regions:x.regionIds.map(reg).filter(Boolean).join(' / '),modal:x.modal,source:x.source,include:true}));
 renderPlan();
}
function switchPlanCodeMode(mode){pullPlan();planContext.codeMode=mode;for(const r of planRows)if(r.newCode&&r.originalCode)r.code=mode==='original'?r.originalCode:r.newCode;renderPlan()}
function switchPlanCycle(id){planContext.shift=id;loadParsedPlan()}
function changePlanDate(v){if(v)planContext.date=v}
function planHeader(){
 const p=planContext.parsed;if(!p)return '';
 const cycles=[...new Set(p.rows.map(r=>r.sourceCycle))];
 const options=db.shifts.filter(s=>!s.inactive&&cycles.includes(String(s.name||s.id).toUpperCase().replace(/^(AM|PM|SD)$/,(m)=>m+'1'))).map(s=>'<option value="'+esc(s.id)+'" '+(s.id===planContext.shift?'selected':'')+'>'+esc(s.name)+'</option>').join('');
 return '<div class="row" style="align-items:center;justify-content:space-between;flex-wrap:wrap"><strong>'+esc(sh(planContext.shift)?.name||'Ciclo')+' · '+planRows.length+' rotas</strong><input type="date" aria-label="Data do planejamento" style="width:auto;max-width:155px" value="'+esc(planContext.date)+'" onchange="changePlanDate(this.value)"></div>'+(cycles.length>1||!planRows.length?'<label>Ciclo</label><select onchange="switchPlanCycle(this.value)">'+options+'</select>':'')+'<small class="muted">Regiões e modais preenchidos automaticamente. Nenhum driver será atribuído.</small><details><summary>Opções do planejamento</summary><label>Rota usada</label><select onchange="switchPlanCodeMode(this.value)"><option value="new" '+(planContext.codeMode==='new'?'selected':'')+'>Rota / Nova rota</option><option value="original" '+(planContext.codeMode==='original'?'selected':'')+'>Roteirização / Rota original</option></select></details>'+(p.warnings?.length?'<p class="notice warning">'+esc(p.warnings.join(' · '))+'</p>':'');
}
function renderPlan(){
 const existing=r=>db.routes.some(x=>x.date===planContext.date&&x.shiftId===planContext.shift&&x.status!=='cancelled'&&(norm(x.code)===norm(r.code)||(r.originalCode&&r.newCode&&x.planOriginalCode===r.originalCode&&x.planNewCode===r.newCode)));
 show('Importar planejamento',planHeader()+(planRows.length?'<button class="primary" onclick="confirmPlan()">Importar '+planRows.length+' rotas sem driver</button>':'<p class="notice warning">Nenhuma rota corresponde a este ciclo.</p>')+planRows.map((r,i)=>'<div class="card" style="margin:6px 0;padding:9px"><div class="row" style="align-items:center;justify-content:space-between"><strong>'+esc(r.code)+'</strong><small class="muted">'+(existing(r)?'Já cadastrada':'Sem driver')+'</small></div><div>'+esc(r.regions||'Região não identificada')+'</div><small>'+esc(r.modal||'Modal não identificado')+'</small><details '+(!r.regions?'open':'')+'><summary style="font-size:12px;color:var(--muted)">Editar, se necessário</summary><label class="choice"><input type="checkbox" '+(r.include?'checked':'')+' onchange="planRows['+i+'].include=this.checked"> Incluir esta rota</label><div class="two"><div>'+field('pc'+i,'Rota',r.code)+'</div><div>'+field('pm'+i,'Modal indicado',r.modal)+'</div></div>'+field('pr'+i,'Cidades / regiões',r.regions)+'</details></div>').join('')+'<div id="err" class="error"></div>'+(planRows.length?'<button class="primary" onclick="confirmPlan()">Confirmar importação</button>':''));
}
function pullPlan(){planRows.forEach((r,i)=>{r.code=val('pc'+i);r.modal=val('pm'+i);r.regions=val('pr'+i)})}
function confirmPlan(){if(!planContext||!db.shifts.some(s=>s.id===planContext.shift&&!s.inactive))return error('Ciclo não disponível.');pullPlan();const chosen=planRows.filter(r=>r.include),seen=new Set(),created=[];if(!chosen.length)return error('Selecione pelo menos uma rota.');const old=clone(db);try{for(const r of chosen){const code=r.code.trim().toUpperCase();if(!code)throw Error('Informe todas as rotas.');const key=norm(code);if(seen.has(key))throw Error('Rota duplicada na conferência: '+code);seen.add(key);const existing=db.routes.find(x=>x.date===planContext.date&&x.shiftId===planContext.shift&&x.status!=='cancelled'&&(norm(x.code)===key||(r.originalCode&&r.newCode&&x.planOriginalCode===r.originalCode&&x.planNewCode===r.newCode)));if(existing)continue;const names=r.regions.split('/').map(x=>x.trim()).filter(Boolean),regionIds=[];for(const name of names){const g=db.regions.find(x=>norm(x.name)===norm(name)||norm(x.whatsapp)===norm(name));if(!g)throw Error(code+': região não cadastrada: '+name);if(!regionIds.includes(g.id))regionIds.push(g.id)}if(!regionIds.length)throw Error(code+': informe as cidades/regiões.');let route={id:uid(),date:planContext.date,shiftId:planContext.shift,shiftName:sh(planContext.shift).name,code,vaga:'',regionIds,regionNames:regionIds.map(reg),planModal:r.modal.trim(),planOriginalCode:r.originalCode||'',planNewCode:r.newCode||'',notes:'',driverId:'',driverName:'',driverNick:'',plate:'',modalName:'',status:'vacant',late:false,createdAt:now(),events:[]};event(route,'importação planejamento','vacant');created.push(route)}if(!created.length)return error('Todas as rotas selecionadas já existem.');db.routes.push(...created);SyncCore.validate(db);if(!persist())throw Error('Falha ao salvar as rotas.');closeSheet();date=planContext.date;shift=planContext.shift;filter='all';search='';render();toast(created.length+' rotas importadas · '+(chosen.length-created.length)+' já existentes')}catch(e){db=old;error(e.message)}}
$('pdfFile').addEventListener('change',e=>{const f=e.target.files[0];e.target.value='';readPlanPDF(f)});
