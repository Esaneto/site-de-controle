/* Daily board. All mutations use the existing route journal and sync pipeline. */
const Board=(()=>{
 'use strict';
 const fresh=()=>({q:'',scope:'',kind:'',modal:'',group:'',order:'turn'});
 let view=fresh(),last=null,classic=false,dragId='';
 const reset=()=>{view=fresh();last=null};
 const opt=(v,t,s)=>`<option value="${esc(v)}" ${v===s?'selected':''}>${esc(t)}</option>`;
 const arg=v=>`dec('${enc(v||'')}')`;
 const shifts=()=>db.shifts.filter(s=>!s.inactive);
 const turn=id=>(sh(id)?.name||id||'').replace(/^(AM|PM|SD)1$/i,'$1');
 const tint=id=>({am:'am',pm:'pm',cpm:'cpm',sd:'sd'})[norm(turn(id))]||'';
 const family=m=>({car:'Passeio',util:'Utilitário',van:'Van',hr:'VUC',pp:'VUC',lm:'VUC',vuc:'VUC'})[flowVehicleClass(m)]||m||'—';
 const day=()=>db.routes.filter(r=>r.date===date&&r.status!=='cancelled');
 const cluster=r=>r?.regionIds?.map(id=>/^g\d+$/.test(id)?id.slice(1):reg(id)).join('/')||r?.planClusters?.join('/')||r?.planCity||r?.regionNames?.join('/')||'—';
 const city=r=>r.planCity||r.regionNames.join(' / ')||'';
 const waveKey=(id,w)=>'boardTime:'+date+':'+id+':'+w;
 const time=r=>r.wave?db.settings[waveKey(r.shiftId,r.wave)]||'':'';
 const delayed=r=>!!(r&&!terminal(r.status)&&(r.late||r.status==='late'||(r.driverId&&['assigned','to_assign'].includes(r.status)&&!marker(r)&&time(r)&&Date.now()>Date.parse(date+'T'+time(r)+':00-03:00'))));
 const labels={to_assign:'Escalado',assigned:'Atribuído',arrived:'Chegou',loading:'Carreg.',out:'Em rota',late:'Atrasou',done:'Finalizou',rts:'RTS',vacant:'Gap'};
 const marker=r=>r.boardMark?.status===r.status&&r.events.findLast(e=>e.kind==='status'||e.kind==='marcador')?.kind==='marcador'?r.boardMark.label:'';
 const stages=r=>marker(r)||labels[r.status]||st(r.status).name;
 const btn=(text,action,cls='',title=text)=>`<button type="button" class="${cls}" title="${esc(title)}" aria-label="${esc(title)}" onclick="${action}">${esc(text)}</button>`;
 function boardDate(){
  return `<label class="bd-calendar"><span>${esc(shortDate(date))}</span>${dateControl()}</label>`;
 }
 const toolbar=()=>`<div class="bd-bar"><div class="bd-date">${btn('‹','moveOperationDate(-1)','','Dia anterior')}${boardDate()}${btn('›','moveOperationDate(1)','','Dia seguinte')}</div>
 ${btn('+ Rota','Board.edit()','bd-new')}${btn('PDF','importPlan()','','Importar PDF')}${btn('•••','Board.more()','','Ações e cópia')}</div>`;
 function rows(){
  const routes=day(),used=new Set(routes.map(r=>r.driverId));
  const list=routes.map(r=>({r,d:driver(r.driverId)}));
  for(const d of db.drivers)if(d.active&&!d.rosterRetired&&!used.has(d.id))list.push({d});
  return list.map(({r,d})=>{
   const partner=d&&flowPartner(d),name=r?.driverName||d?.name||'Sem motorista',plate=r?.plate||d?.plate||'';
   const gap=!!r&&!r.driverId,late=delayed(r),m=family(r?.modalName||mod(d?.modal)||r?.planModal);
   const availability=r?'':flowState(d,date,view.scope||shift)[0];
   const free=['yes','candidate'].includes(availability);
   const state=r?stages(r):isOff(d.id,date)?'Folga':d.blocked?'Oficina':free?'Livre':availability==='partner'?'Confirmar':availability==='no'?'Indisp.':'Conferir';
   return {r,d,partner,name,plate,gap,late,m,free,state};
  });
 }
 function line(x){
  const {d,r,partner,name,plate,gap,late,m,state}=x,id=arg(r?.id),did=arg(d?.id);
  const edit=`Board.edit(${id},${did})`,status=r&&!gap?`Board.status(${id})`:r?edit:`Board.person(${did})`;
  const detail=[m,view.order==='stops'&&r?.stops!=null?r.stops+' par.':'',view.order==='commercial'&&r?.commercial!=null?r.commercial+' com.':'',r?.wave?'O'+r.wave:'',r?.vaga?'V'+r.vaga:'',r?.planModal&&family(r.planModal)!==m?'↔':''].filter(Boolean).join(' · ');
  const tip=r?[r.code,city(r),r.stops!=null?r.stops+' paradas':'',r.commercial!=null?r.commercial+' comerciais':''].filter(Boolean).join(' · '):'Adicionar rota para '+name;
  return `<div class="bd-line ${r?tint(r.shiftId):x.free?'':'unavailable'} ${gap?'gap':''}" data-driver="${esc(d?.id||'')}" ondragover="event.preventDefault()" ondrop="Board.drop(event,this.dataset.driver)">
   <button class="bd-code" onclick="${edit}" title="${esc(tip)}" aria-label="${esc(tip||'Editar rota')}" draggable="${!!r&&!terminal(r.status)}" ondragstart="Board.drag(event,${id})">${esc(r?.code||'+')}</button>
   ${btn(cluster(r),edit,'bd-cl',r?'Cluster '+cluster(r)+' · '+tip:'Adicionar cluster')}
   <button class="bd-name ${gap?'':partner?'partner':'fleet'}" onclick="${gap?edit:`copyText(${arg(name)})`}" title="${esc(name+' · '+detail)}"><b>${esc(gap?'+ Escalar':name)}</b><small>${esc(detail)}</small></button>
   ${btn(plate||'—',plate?`copyText(${arg(plate)})`:status,'bd-plate',plate?'Copiar '+plate:'Sem placa')}
   ${btn(r?turn(r.shiftId):'+',edit,'bd-turn','Turno · '+(r?turn(r.shiftId):name))}
   <button class="bd-status ${late||gap||state==='Faltou'?'urgent':''}" onclick="${status}" aria-label="${esc((late?'Atraso · ':'')+state+' · '+name)}"><i></i>${esc(state)}${late&&state!=='Atrasou'?'<small>Atraso</small>':''}</button></div>`;
 }
 function renderBoard(){
  const all=rows(),scope=view.scope,active=scope?all.filter(x=>!x.r||x.r.shiftId===scope):all;
  const types={assigned:x=>!!x.r?.driverId,gap:x=>x.gap,free:x=>x.free,late:x=>x.late};
  const stats=[['assigned','Escaladas'],['gap','Gaps'],['free','Livres'],['late','Atrasos']].map(([k,t])=>{const count=active.filter(types[k]).length;return `<button class="${view.kind===k?'active':''}" onclick="Board.set('kind','${view.kind===k?'':k}')"><b>${count}</b> ${count===1?t.slice(0,-1):t}</button>`}).join('');
  const list=active.filter(x=>(!view.kind||types[view.kind](x))&&(!view.modal||view.modal===x.m)&&(!view.group||x.d&&view.group===(x.partner?'partner':'fleet'))&&norm([x.name,x.d?.nick,x.plate,x.r?.code,x.r?city(x.r):'',cluster(x.r),x.m,x.state].join(' ')).includes(norm(view.q)));
  const orders={turn:'Turno',name:'Nome',free:'Livres',fleet:'Frota',partner:'Agregados',modal:'Modal',wave:'Onda',status:'Status',code:'Rota',stops:'Paradas',commercial:'Comerciais'};
  const score=x=>{
   const r=x.r;
   switch(view.order){
    case 'turn':return r?turn(r.shiftId):'zzz';
    case 'free':return x.free?0:1;
    case 'partner':return x.partner?0:1;
    case 'fleet':return x.d&&!x.partner?0:1;
    case 'modal':return x.m;
    case 'wave':return r?.wave||9999;
    case 'status':return x.state;
    case 'code':return r?.code||'zzz';
    case 'name':return '';
    case 'commercial':case 'stops':return -(r?.[view.order]??-1);
    default:return r?.shiftId===view.order?0:r?1:2;
   }
  };
  const cmp=new Intl.Collator('pt-BR',{numeric:true,sensitivity:'base'}).compare;
  list.sort((a,b)=>{const x=score(a),y=score(b);return (typeof x==='number'?x-y:cmp(x,y))||cmp(a.name,b.name)});
  const scopeOptions=shifts().map(s=>opt(s.id,turn(s.id)+' · '+all.filter(x=>x.r?.shiftId===s.id).length,scope)).join('');
  const orderOptions=Object.entries(orders).map(([k,n])=>opt(k,n,view.order)).join('')+shifts().map(s=>opt(s.id,turn(s.id)+' primeiro',view.order)).join('');
  return `<section class="bd">${toolbar()}<div class="bd-counts">${stats}</div>
  <div class="bd-tools"><input type="search" id="bdQ" placeholder="Buscar" aria-label="Buscar motorista, placa, cidade ou rota" value="${esc(view.q)}" oninput="Board.search(this)">
  <select aria-label="Filtrar turno" onchange="Board.set('scope',this.value)"><option value="">Dia todo</option>${scopeOptions}</select>
  <select aria-label="Ordenar por" onchange="Board.set('order',this.value)">${orderOptions}</select>
  ${btn('☷','Board.filters()',view.modal||view.group?'active':'','Filtros por modal e vínculo')}</div>
  <div class="bd-key"><span class="fleet">● Frota</span><span class="partner">● Agregado</span><span>${list.length} linhas</span>${btn('Limpar','Board.clear()')}</div>
  <div class="bd-line bd-head"><span>Rota</span><span>Cluster</span><span>Motorista</span><span>Placa</span><span>Turno</span><span>Status</span></div>
  ${list.map(line).join('')||'<p class="muted" style="padding:1rem">Nenhum resultado. Confira a data e os filtros.</p>'}</section>`;
 }
 function set(k,v){view[k]=v;if(k==='scope'&&v)setShift(v);else render();if(k!=='q')scrollTo(0,0)}
 function search(el){const i=el.selectionStart;set('q',el.value);$('bdQ').focus({preventScroll:true});$('bdQ').setSelectionRange(i,i)}
 function filters(){
  show('Filtrar equipe',`<label>Modal<select id="bdM"><option value="">Todos</option>${[...new Set(rows().map(x=>x.m))].map(m=>opt(m,m,view.modal)).join('')}</select></label><label>Vínculo<select id="bdG"><option value="">Todos</option>${opt('fleet','Frota',view.group)}${opt('partner','Agregado',view.group)}</select></label>`,btn('Aplicar',"Board.set('modal',val('bdM'));Board.set('group',val('bdG'));closeSheet()",'primary'));
 }

 const err='<div id="err" class="error" role="alert"></div>';
 const menu=(t,a)=>btn(t,a,'menuaction');
 const route=id=>get(db.routes,id);
 function commit(prev,next,message,undo=false){
  const i=db.routes.findIndex(r=>r.id===(prev||next).id);
  if(prev&&!SyncCore.equal(prev,db.routes[i]))return toast('A rota mudou. Abra novamente para conferir.');
  const backup=db.routes;
  db.routes=backup.slice();
  if(!prev)db.routes.push(next);
  else if(next)db.routes[i]=next;
  else db.routes.splice(i,1);
  try{SyncCore.validate(db)}catch(e){db.routes=backup;toast(e.message);return}
  if(!persist()){db.routes=backup;return}
  last=undo?null:{prev,next:clone(next),day:date,actor:auditActor()};
  closeSheet();render();toast(message);
 }
 function undo(){
  if(!last||date!==last.day||auditActor()!==last.actor)return;
  const {prev,next}=last;
  if(!confirm('Desfazer a última alteração em '+(next.code||next.driverName)+'?'))return;
  const restored=clone(prev||next);
  if(!prev)restored.status='cancelled';
  restored.events=clone(next.events);event(restored,'desfazer',next.code);
  commit(next,restored,'Alteração desfeita',true);
 }
 const drivers=(id)=>db.drivers.filter(d=>d.id===id||d.active&&!d.rosterRetired).sort((a,b)=>a.name.localeCompare(b.name,'pt-BR')).map(d=>opt(d.id,d.name+' · '+family(mod(d.modal))+' · '+(d.plate||'—'),id)).join('');
 function edit(id='',did='',cycle='',code=''){
  const r=id?route(id):null;
  if(id&&!r)return toast('Rota não encontrada');
  if(r&&terminal(r.status))return routeHistory(id);
  const sid=r?.shiftId||cycle||view.scope||shift;
  did=did||r?.driverId||'';
  const gaps=day().filter(t=>!t.driverId);
  const existing=!id&&did&&gaps.length?`<label>Usar um gap<select onchange="if(this.value)Board.edit(this.value,${arg(did)})"><option value="">Nova rota</option>${gaps.map(g=>opt(g.id,turn(g.shiftId)+' · '+(g.code||'Vaga')+' · '+city(g),'')).join('')}</select></label>`:'';
  const extra=r?menu('Histórico da rota',`routeHistory(${arg(id)})`)+menu('Passar para outra transportadora',`Board.pass(${arg(id)})`)+menu('Cancelar rota',`cancelRoute(${arg(id)})`):'';
  const clusters=r?.regionIds||[];
  show(r?'Editar '+(r.code||'rota'):'Adicionar rota',`<div class="bd-editor">${existing}
   <div class="bd-pair"><label>Turno<select id="bdShift">${shifts().map(s=>opt(s.id,s.name,sid)).join('')}</select></label><div>${field('bdCode','Rota',r?.code||code)}</div></div>
   <label>Motorista<select id="bdDriver"><option value="">Sem motorista · gap</option>${drivers(did)}</select></label>
   <label>Clusters</label><div class="bd-clusters">${db.regions.filter(g=>!g.inactive||clusters.includes(g.id)).map(g=>`<label title="${esc(g.name)}"><input type="checkbox" value="${esc(g.id)}" ${clusters.includes(g.id)?'checked':''} onchange="Board.cities()"><span>${esc(/^g\d+$/.test(g.id)?g.id.slice(1):g.name)}</span></label>`).join('')}</div>
   ${field('bdCity','Cidade / região',r?city(r):'')}
   <div class="bd-pair"><div>${field('bdWave','Onda',r?.wave||'','number')}</div><div>${field('bdSlot','Vaga',r?.vaga||'')}</div></div>
   <div class="bd-pair"><div>${field('bdStops','Paradas',r?.stops??'','number')}</div><div>${field('bdCom','Comerciais',r?.commercial??'','number')}</div></div>
   ${field('bdModal','Modal planejado',r?.planModal||'')}${field('bdFrom','Recebida de',r?.receivedFrom||'')}${field('bdNotes','Observações',r?.notes||'')}
   ${r?.driverId?menu('Adicionar outra viagem para '+r.driverName,`Board.edit('',${arg(r.driverId)})`):''}${extra}</div>`,err+btn('Salvar','Board.submit()','primary'));
  $('bdCode').maxLength=32;
  $('bdCode').style.textTransform='uppercase';
  $('bdCode').closest('.bd-editor').save=()=>submit(r);
 }
 const chosen=()=>Array.from(document.querySelectorAll('.bd-clusters input:checked'),e=>e.value);
 function submit(r){
  const code=val('bdCode').toUpperCase(),sid=val('bdShift'),did=val('bdDriver'),ids=chosen(),d=driver(did);
  if(!code&&!did)return error('Informe a rota ou selecione o motorista.');
  if(code&&day().some(t=>t.id!==r?.id&&t.shiftId===sid&&norm(t.code)===norm(code)))return error('Rota já lançada neste turno. Selecione o gap existente.');
  if(['bdWave','bdStops','bdCom'].some(k=>$(k).validity.badInput||val(k)&&!/^\d{1,4}$/.test(val(k))))return error('Use números inteiros positivos ou zero.');
  const next=r?clone(r):{id:uid(),date,createdAt:now(),events:[],status:'vacant',late:false};
  const num=k=>val(k)===''?null:Number(val(k));
  Object.assign(next,{shiftId:sid,shiftName:sh(sid).name,code,regionIds:ids,regionNames:ids.map(reg),planCity:val('bdCity'),planModal:val('bdModal'),wave:num('bdWave')||0,vaga:val('bdSlot'),notes:val('bdNotes'),receivedFrom:val('bdFrom'),stops:num('bdStops'),commercial:num('bdCom')});
  if(!r||!SyncCore.equal(ids,r.regionIds))next.planClusters=ids.filter(i=>/^g\d+$/.test(i)).map(i=>Number(i.slice(1)));
  const changed=did!==r?.driverId;
  if(r&&(changed||sid!==r.shiftId)&&(departed(r)||r.status==='loading'))return error('Rota em carregamento ou já despachada.');
  if(did&&(changed||sid!==r?.shiftId)){
   const reason=restriction(d,date,r?.id);if(reason)return error(reason);
   const prior=day().filter(t=>t.id!==r?.id&&t.driverId===did);
   const warnings=[];
   if(prior.length)warnings.push('Já escalado em '+prior.map(t=>turn(t.shiftId)+' '+t.code).join(', '));
   if(flowPartner(d)&&db.settings[flowKey(d,date,sid)]!=='yes')warnings.push('Agregado sem confirmação registrada');
   if(db.settings[flowKey(d,date,sid)]==='no')warnings.push('Marcado indisponível');
   if(next.planModal&&!flowVehicleOK(d,next))warnings.push('Conferir modal: '+next.planModal+' → '+mod(d.modal));
   if(r?.driverId&&changed)warnings.push('Substituir '+r.driverName);
   if(warnings.length&&!confirm(warnings.join('\n')+'\nConfirmar '+d.name+' em '+turn(sid)+'?'))return;
  }
  if(changed){
   if(!did&&r?.driverId&&!confirm('Retirar '+r.driverName+' e abrir um gap?'))return;
   Object.assign(next,{driverId:did,driverName:d?.name||'',driverNick:d?.nick||'',plate:d?.plate||'',modalName:d?mod(d.modal):'',status:did?'to_assign':'vacant',late:false,boardMark:null});
   if(r){event(next,'substituição',(r.driverName||'Gap')+' → '+(next.driverName||'Gap'));next.events.at(-1).driverId=r.driverId}
  }
  event(next,r?'edição':'criação',turn(sid)+' '+code+' · '+next.driverName);
  commit(r,next,'Salvo · '+turn(sid)+' '+code);
 }
 function status(id){
  const r=route(id);
  if(!r||terminal(r.status))return routeHistory(id);
  const choices={assigned:'Atribuído',arrived:'Chegou',beep:'Bipou',loading:'Carregando',loaded:'Carregou',out:'Em rota',late:r.late?'Retirar atraso':'Atrasou',absent:'Faltou',done:'Finalizou',rts:'RTS'};
  show((r.code||turn(r.shiftId))+' · '+r.driverName,`<p>${esc(city(r))} · ${esc(stages(r))}</p><div class="bd-pair">${Object.entries(choices).map(([k,t])=>btn(t,`Board.mark(${arg(id)},'${k}')`,k===r.status?'primary':'')).join('')}</div>`+menu('Editar rota ou motorista',`Board.edit(${arg(id)})`)+menu('Cadastro e folgas',`driverMenu(${arg(r.driverId)})`)+menu('Histórico',`routeHistory(${arg(id)})`));
 }
 function mark(id,k){
  const r=route(id);if(!r||terminal(r.status)||!r.driverId)return;
  const next=clone(r),custom={beep:['arrived','Bipou'],loaded:['loading','Carregou'],absent:['assigned','Faltou']}[k];
  if(terminal(k)&&!confirm('Encerrar '+r.code+' · '+r.driverName+' como '+st(k).name+'?'))return;
  if(k==='late'){
   next.late=!r.late;
   if(r.status==='late'&&!next.late)next.status='assigned';
   event(next,'atraso',next.late?'Sim':'Não');
  }else{
   if(delayed(r))next.late=true;
   next.status=custom?.[0]||k;
   next.boardMark=custom?{status:next.status,label:custom[1]}:null;
   event(next,'status',next.status);
   if(custom)event(next,'marcador',custom[1]);
  }
  commit(r,next,k==='late'?'Atraso atualizado':stages(next));
 }
 function pass(id){
  const r=route(id);
  if(!r||terminal(r.status)||departed(r)||r.status==='loading')return toast('Rota indisponível para repasse.');
  const company=prompt('Passar '+r.code+' para qual transportadora?')?.trim();
  if(!company||!confirm('Retirar '+r.code+' da escala e passar para '+company+'?'))return;
  const next=clone(r);next.passedTo=company;next.status='cancelled';event(next,'repasse',company);
  commit(r,next,'Repassada para '+company);
 }
 function toggle(){classic=!classic;selectedRoutes.clear();switchTab('op');scrollTo(0,0)}
 function cycleSelect(){
  return `<label>Turno das ações<select onchange="Board.cycle(this.value)">${shifts().map(s=>opt(s.id,s.name,shift)).join('')}</select></label>`;
 }
 function actions(){
  return '<a href="guia.html" target="_blank" rel="noopener">Guia rápido da planilha</a>'+cycleSelect()+menu('Copiar escala · WhatsApp','closeSheet();flowCopy()')+menu('Imprimir / salvar PDF','Board.print()')+menu('Importar PDF','closeSheet();importPlan()')+menu('Ler imagem das ondas','openWaveImage()')+menu('Horários das ondas','Board.times()')+menu('Confirmar disponibilidade','flowOpen()')+menu('Montar escala','flowScaleMenu()')+menu('Repasses e recebimentos','Board.transfers()')+menu('Painel por ondas e ações em lote','Board.toggle()')+menu('Mais opções','opMenu()');
 }
 function more(){
  show('Operação · '+shortDate(date),(last&&last.day===date&&last.actor===auditActor()?menu('↶ Desfazer última edição da planilha','Board.undo()'):'')+actions());
 }
 function planning(){return `<div class="stack"><div class="page-heading"><h2>Planejamento</h2>${dateControl()}</div><div class="card stack">${actions()}</div></div>`}
 function times(){
  const waves=[...new Set(current().map(r=>r.wave).filter(Boolean))].sort((a,b)=>a-b);
  show('Horários · '+turn(shift),'<p>Horário de Brasília. O atraso automático vale para motoristas aguardando chegada.</p>'+(waves.length?waves.map(w=>field('bdTime'+w,'Onda '+w,db.settings[waveKey(shift,w)]||'','time')).join(''):'Defina as ondas nas rotas ou importe a imagem.'),waves.length?btn('Salvar','Board.saveTimes()','primary'):'');
 }
 function saveTimes(){
  const prev=clone(db.settings);
  for(const e of document.querySelectorAll('#dialog input[type=time]'))db.settings[waveKey(shift,e.id.slice(6))]=e.value;
  if(!persist()){db.settings=prev;return}
  closeSheet();render();toast('Horários atualizados');
 }
 function transfers(){
  const list=db.routes.filter(r=>r.date===date&&r.shiftId===shift&&(r.passedTo||r.receivedFrom));
  show('Transferências · '+turn(shift),list.map(r=>`<p>${esc([r.code,city(r),r.receivedFrom?'De '+r.receivedFrom:'',r.passedTo?'Para '+r.passedTo:''].filter(Boolean).join(' · '))}</p>`).join('')||'Nenhuma transferência neste turno.');
 }
 function print(){
  if(!current().length)return toast('Sem rotas neste turno');
  closeSheet();
  const sheet=document.createElement('pre');sheet.id='bdPrint';sheet.textContent=flowScaleText().replaceAll('*','');
  document.body.append(sheet);window.addEventListener('afterprint',()=>sheet.remove(),{once:true});window.print();
 }
 function drop(e,did){
  e.preventDefault();const id=dragId;dragId='';
  if(id&&did&&route(id)&&route(id).driverId!==did)edit(id,did);
 }
 setInterval(()=>{if(!classic&&document.querySelector('.bd')&&!document.hidden&&!$('dialog').innerHTML&&!document.activeElement.closest('.bd')&&day().some(r=>time(r)))render()},30000);
 return {render:renderBoard,planning,get classic(){return classic},toggle,reset,clear(){view=fresh();render();scrollTo(0,0)},set,search,filters,edit,submit:()=>document.querySelector('.bd-editor').save(),cities:()=>{$('bdCity').value=chosen().map(reg).join(' / ')},person:id=>driverMenu(id),status,mark,pass,more,cycle:v=>{view.scope='';setShift(v)},times,saveTimes,transfers,print,undo,drag(e,id){dragId=id;e.dataTransfer.setData('text/plain',id)},drop};
})();
