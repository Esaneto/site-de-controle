'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('index.html','utf8');
const v2=fs.readFileSync('v2.js','utf8');
const css=fs.readFileSync('ui-refresh.css','utf8');
test('scripts internos do site são sintaticamente válidos',()=>{
 const matches=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)];
 const scripts=matches.map(m=>m[1]).filter(s=>s.includes('function render(){')||s.includes('const KEY='));
 assert.ok(scripts.length,'script principal não encontrado');
 for(const code of scripts)assert.doesNotThrow(()=>new vm.Script(code,{filename:'index.html'}));
 assert.doesNotThrow(()=>new vm.Script(v2,{filename:'v2.js'}));
});
test('estilos são incluídos depois do CSS antigo e na compilação PWA',()=>{
 assert.match(html,/<\/style><link rel="stylesheet" href="ui-refresh\.css">/);
 assert.match(fs.readFileSync('build_pwa.py','utf8'),/'ui-refresh\.css'/);
 assert.match(css,/body\.dark/);
 assert.match(css,/@media\(max-height:450px\)/);
});
test('navegação, layout, ondas e operações preservam ações essenciais',()=>{
 for(const name of ['function switchTab(', 'function renderOp(', 'function renderOperationWaves(',
  'function renderDrivers(', 'function renderHistory(', 'function renderSettings(', 'function uiIcon(', 
  'function moveOperationDate(', 'function routeCard(', 'function confirmPlan('])
  assert.ok((html+'\n'+v2).includes(name),name+' ausente');
 for(const name of ['importPlan()', 'openWaveImage()', 'createVacancy(false)', 'shareScale()',
  'operationWaveFilters()', 'batchToolbar()', 'openQuickDriverSearch()'])
  assert.ok(html.includes(name),name+' ausente');
});

test('ações por ícones e atribuição fora da tela de filtros',()=>{
 const op=html.slice(html.indexOf('function renderOp(){'),html.indexOf('\nfunction ',html.indexOf('function renderOp(){')+12));
 assert.match(op,/class="op-action-buttons icon-actions"/);
 for(const title of ['Importar PDF','Organizar ondas','Criar rota','Atribuir motorista'])assert.ok(op.includes('aria-label="'+title+'"'),title);
 assert.ok(!op.includes('class="quickbox"'),'busca de motorista não deve ocupar tela principal');
 assert.ok(html.includes('function openQuickDriverSearch()'));
 assert.ok(html.includes('class="route-assign-icon"'));
});

test('painel usa três indicadores corretos e busca sempre visível',()=>{
 const a=html.indexOf('function renderOp(){'),b=html.indexOf('\nfunction ',a+12),op=html.slice(a,b);
 for(const title of ['Drivers disponíveis','Rotas sem driver','Rotas com driver'])assert.ok(op.includes(title),title);
 assert.ok(!op.includes("'Atrasos'"),'atrasos não devem ocupar o terceiro indicador');
 assert.ok(op.includes('id="q"'),'busca da operação ausente');
 assert.ok(!op.includes('rows.length>4'),'busca não pode depender da quantidade de rotas');
 assert.ok(!op.includes('op-progress'),'remover resumo de progresso redundante');
});
test('onda sem número não mostra filtro nem seletor de ordenação',()=>{
 const a=html.indexOf('function operationWaveFilters()'),b=html.indexOf('\nfunction ',a+12),filters=html.slice(a,b);
 assert.ok(filters.includes('if(!keys.some(n=>n>0))return'), 'não deve mostrar filtros sem ondas numeradas');
 const x=html.indexOf('function renderOperationWaves(list)'),y=html.indexOf('\nfunction ',x+12),waves=html.slice(x,y);
 assert.ok(waves.includes('if(!hasWaves)'), 'lista normal sem ondas');
 assert.ok(!waves.includes('Ordenar rotas por'), 'não deve ocupar a tela com seletor de ordenação');
});





test('o cabeçalho não contém os indicadores empilhados',()=>{
 assert.ok(!html.includes('id="compactStats"'));
 assert.ok(!html.includes('function updateCompactHeader()'));
 assert.ok(!html.includes('critical-header-layout'));
});
test('lista original por padrão e grade alternativa compacta ao lado do chat',()=>{
 assert.ok(html.includes("let operationView='list'"));
 assert.ok(html.includes("function setOperationView(mode)"));
 assert.ok(html.includes('class="op-view-switch"'));
 assert.ok(html.includes('aria-label="Visualizar como lista"'));
 assert.ok(html.includes('aria-label="Visualizar como grade"'));
 assert.ok(html.includes('function compactRouteCard(r)'));
 assert.ok(html.includes('function openCompactRoute(id)'));
 assert.ok(css.includes('.wave-grid.route-list{display:grid;grid-template-columns:minmax(0,1fr)'));
 assert.ok(css.includes('.wave-grid.compact-route-grid'));
});

test('disponibilidade: considera todos os ciclos do dia, conclusão, folga, placa e cópia',()=>{
 const start=html.indexOf('function availableForOperation(day=date){');
 const end=html.indexOf('\nfunction eligible(',start);
 assert.ok(start>=0&&end>start,'availability functions missing');
 const vmContext={
  date:'2026-12-03',
  db:{routes:[
   {date:'2026-12-03',shiftId:'am1',driverId:'a',status:'out',plate:'AAA1111'},
   {date:'2026-12-03',shiftId:'am1',driverId:'b',status:'done',plate:'BBB1111'},
   {date:'2026-12-03',shiftId:'pm1',driverId:'b',status:'loading',plate:'BBB1111'},
   {date:'2026-12-02',shiftId:'am1',driverId:'c',status:'loading',plate:'CCC1111'},
   {date:'2026-12-03',shiftId:'sd1',driverId:'d',status:'done',plate:'DDD1111'},
   {date:'2026-12-03',shiftId:'cpm1',driverId:'e',status:'rts',plate:'EEE1111'}
  ],drivers:[
   {id:'a',name:'A',active:true,plate:'AAA1111',modal:'u'},
   {id:'b',name:'B',active:true,plate:'BBB1111',modal:'v'},
   {id:'c',name:'C',active:true,plate:'CCC1111',modal:'u'},
   {id:'d',name:'D',active:true,plate:'DDD1111',modal:'u'},
   {id:'e',name:'E',active:true,plate:'EEE1111',modal:'u'},
   {id:'f',name:'F',active:true,plate:'AAA1111',modal:'u'},
   {id:'g',name:'G',active:true,blocked:true,plate:'GGG1111',modal:'u'},
   {id:'h',name:'H',active:true,plate:'HHH1111',modal:'u'},
   {id:'i',name:'I',active:false,plate:'III1111',modal:'u'}
  ]},
  terminal:s=>['done','rts','cancelled'].includes(s),
  isOff:(id)=>id==='h',
  plateKey:s=>String(s||'').replace(/[^a-z0-9]/gi,'').toLowerCase(),
  routePlate:r=>String(r.plate||'').replace(/[^a-z0-9]/gi,'').toLowerCase(),
  norm:s=>String(s||'').toLowerCase(),
  mod:id=>id==='v'?'Van Sprinter':'Utilitário',
  availabilityModalGroup:d=>d.modal==='v'?'van':'utilitario',
  shortDate:()=> '03/12/2026',
  esc:s=>s,show:()=>{},window:{}
 };
 vm.createContext(vmContext);
 vm.runInContext(html.slice(start,end),vmContext);
 assert.deepEqual(Array.from(vm.runInContext('availableForOperation().map(d=>d.id)',vmContext)),['c','d','e']);
 const text=vm.runInContext('availabilityText()',vmContext);
 assert.match(text,/• C/);
 assert.match(text,/• D/);
 assert.match(text,/• E/);
 assert.doesNotMatch(text,/• (?:A|B|F|G|H|I)(?:\n|$)/);
 assert.match(html.slice(start,end),/Copiar disponibilidade/);
});

test('excluir motorista com histórico mantém rotas, ajudantes e folgas, mas protege rota ativa',()=>{
 const start=html.indexOf('function deleteDriver(id){'),end=html.indexOf('\nfunction driverHistory(',start);
 assert.ok(start>=0&&end>start);
 const make=()=>{
  const db={
   drivers:[{id:'d1',name:'Teste Motorista',nick:'Teste',plate:'AAA1234',modal:'m1'}],
   routes:[{driverId:'d1',status:'done',events:[],driverName:'',driverNick:'',modalName:'',plate:''}],
   helpers:[{id:'h1',name:'Ajudante',driver:'d1',sourceDriver:''}],
   folgas:[{driverId:'d1',date:'2026-12-02'}]
  };
  let saved=0;
  const ctx={db,driver:id=>db.drivers.find(x=>x.id===id),activeRoutes:id=>db.routes.filter(r=>r.driverId===id&&r.status==='out'),mod:()=> 'UTILITARIO TKS',confirm:()=>true,error:m=>{throw Error(m)},save:()=>{saved++},closeSheet:()=>{},toast:()=>{}};
  vm.createContext(ctx);vm.runInContext(html.slice(start,end),ctx);return {ctx,db,getSaved:()=>saved};
 };
 const a=make();vm.runInContext("deleteDriver('d1')",a.ctx);
 assert.equal(a.db.drivers.length,0);
 assert.equal(a.db.routes.length,1);
 assert.equal(a.db.routes[0].driverName,'Teste Motorista');
 assert.equal(a.db.routes[0].driverNick,'Teste');
 assert.equal(a.db.helpers.length,1);
 assert.equal(a.db.helpers[0].driver,'d1');
 assert.equal(a.db.helpers[0].sourceDriver,'Teste Motorista');
 assert.equal(a.db.folgas.length,1);
 assert.equal(a.db.folgas[0].driverName,'Teste Motorista');
 assert.equal(a.getSaved(),1);
 const b=make();b.db.routes[0].status='out';assert.throws(()=>vm.runInContext("deleteDriver('d1')",b.ctx),/rota em andamento/);
 assert.equal(b.db.drivers.length,1);
});

test('importação autoritativa da planilha conserva ajudantes e histórico e retém rotas ativas',()=>{
 const start=html.indexOf('let pendingRoster=null;'),end=html.indexOf('function previewRosterImport(',start);
 assert.ok(start>=0&&end>start,'reconciliador não encontrado');
 let counter=0;const source=[
  {name:'Motorista Mantido',modal:'UTILITARIO TKS 2025',plate:'AAA1234'},
  ...Array.from({length:29},(_,i)=>({name:'Novo '+i,modal:'VAN TKS 2026',plate:'ZZ'+String(i).padStart(5,'0')}))
 ];
 const db={drivers:[
  {id:'keep',name:'Motorista Mantido',modal:'m1',plate:'AAA1234',active:true},
  {id:'gone',name:'Motorista Antigo',modal:'m1',plate:'BBB1234',active:true},
  {id:'busy',name:'Motorista em Rota',modal:'m1',plate:'CCC1234',active:true}
 ],modals:[{id:'m1',name:'UTILITARIO TKS 2025'}],
 routes:[{id:'r1',driverId:'gone',status:'done',driverName:'',events:[]},{id:'r2',driverId:'busy',status:'out',driverName:'',events:[]}],
 folgas:[{id:'f1',driverId:'gone',date:'2026-12-02'}],
 helpers:[{id:'h1',name:'Ajudante Protegido',driver:'gone',paidDates:{'2026-12-02':1}}],
 shifts:[],statuses:[],regions:[],backupLog:[],settings:{},schema:1};
 const ctx={db,
  clone:x=>JSON.parse(JSON.stringify(x)),uid:()=>String(++counter),now:()=>new Date().toISOString(),
  norm:x=>String(x??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim(),
  plateKey:x=>String(x||'').replace(/[^a-z0-9]/gi,'').toLowerCase(),
  terminal:s=>['done','rts','cancelled'].includes(s),
  SyncCore:{validate:()=>true}};
 vm.createContext(ctx);vm.runInContext(html.slice(start,end),ctx);
 const r=vm.runInContext('planRosterImport({format:"DECARGO_ROSTER",version:1,drivers:'+JSON.stringify(source)+'})',ctx);
 assert.equal(r.summary.total,30);
 assert.deepEqual(Array.from(r.summary.removed),['Motorista Antigo']);
 assert.deepEqual(Array.from(r.summary.held),['Motorista em Rota']);
 assert.equal(r.next.drivers.length,31);
 assert.equal(r.next.routes[0].driverName,'Motorista Antigo');
 assert.equal(r.next.folgas[0].driverName,'Motorista Antigo');
 assert.equal(r.next.helpers[0].driver,'gone');
 assert.equal(r.next.helpers[0].paidDates['2026-12-02'],1);
 assert.equal(r.next.drivers.some(x=>x.id==='gone'),false);
 assert.equal(r.next.drivers.some(x=>x.id==='busy'),true);
});

test('planilha define placa/modal mesmo duplicados e preserva nome mais completo',()=>{
 const a=html.indexOf('let pendingRoster=null;'),b=html.indexOf('function previewRosterImport(',a);
 assert.ok(a>=0&&b>a);
 const source=[
  {name:'Valdeir dos Santos',modal:'UTILITARIO TKS 2025',plate:'ABC1D23',blocked:false},
  {name:'Luiz Fellipe Nunes',modal:'VAN TKS 2026',plate:'BCE2F22'},
  {name:'Danilo Ribeiro da Silva',modal:'VAN AGREGADO',plate:'LQL4A29'},
  {name:'Heriklys Eduardo Pereira da Silva',modal:'VAN AGREGADO',plate:'LQL4A29'},
  ...Array.from({length:26},(_,i)=>({name:'Motorista Teste '+i,modal:'UTILITARIO TKS 2025',plate:'C'+String(i).padStart(6,'0')}))
 ];
 const db={schema:1,settings:{},drivers:[
  {id:'val',name:'Valdeir Moreira dos Santos',modal:'old',plate:'ABC1D24',phone:'123',active:true,blocked:true},
  {id:'luiz',name:'Luiz Nunes',modal:'old',plate:'BCE2F21',active:true,blocked:false},
  {id:'other',name:'Nome Ausente',modal:'old',plate:'ZZZ9999',active:true}],
  modals:[{id:'old',name:'UTILITARIO FROTA'}],helpers:[{id:'helper',name:'Ajudante',driver:'val'}],routes:[],folgas:[],shifts:[],statuses:[],regions:[],backupLog:[]};
 let uidN=0;
 const ctx={db,clone:x=>JSON.parse(JSON.stringify(x)),uid:()=>String(++uidN),now:()=>new Date().toISOString(),
  norm:x=>String(x??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim(),
  plateKey:x=>{const s=String(x||'').replace(/[^a-z0-9]/gi,'').toLowerCase();return s==='folguista'?'':s},
  terminal:s=>['done','rts','cancelled'].includes(s),SyncCore:{validate:()=>true}};
 vm.createContext(ctx);vm.runInContext(html.slice(a,b),ctx);
 const r=vm.runInContext('planRosterImport('+JSON.stringify({format:'DECARGO_ROSTER',version:1,drivers:source})+')',ctx);
 assert.equal(r.summary.total,30);
 assert.equal(r.next.drivers.length,30);
 const val=r.next.drivers.find(d=>d.id==='val');
 assert.equal(val.name,'Valdeir Moreira dos Santos');
 assert.equal(val.plate,'ABC1D23');
 assert.equal(val.blocked,false);
 assert.equal(r.next.modals.find(m=>m.id===val.modal).name,'UTILITARIO TKS 2025');
 assert.equal(r.next.drivers.find(d=>d.id==='luiz').name,'Luiz Fellipe Nunes');
 const dup=r.summary.duplicatePlates.find(p=>p.plate==='LQL4A29');
 assert.ok(dup);
 assert.deepEqual(Array.from(dup.names),['Danilo Ribeiro da Silva','Heriklys Eduardo Pereira da Silva']);
 const shared=r.next.drivers.filter(d=>d.plate==='LQL4A29');
 assert.equal(shared.length,2);
 assert.notEqual(shared[0].id,shared[1].id);
 assert.equal(r.next.helpers[0].driver,'val');
 assert.ok(r.summary.removed.includes('Nome Ausente'));
});

test('PDF de planejamento nunca vira escala genérica que mistura código e destino',()=>{
 assert.match(v2,/const recognizedPlanning=fixed\.rows\?\.length/);
 assert.match(v2,/parsed=recognizedPlanning\?fixed:scale/);
 assert.match(v2,/if\(recognizedPlanning\)parsed\.reader='decargo'/);
 assert.match(v2,/parsed\.reader==='decargo'&&result\.layout==='planejamento'/);
 assert.match(v2,/planPdfAssessment\(planContext\?\.parsed\)/);
});

test('ondas podem ser salvas mesmo com vaga faltante ou duplicada',()=>{
 assert.match(v2,/const safeSlot=validSlot&&!slots\.has\(key\)/);
 assert.match(v2,/target\.wave=Number\(wave\)/);
 assert.match(v2,/target\.vaga=safeSlot\?slot:''/);
 assert.match(v2,/vaga não informada/);
 assert.match(v2,/Você pode importar agora e editar depois/);
 assert.doesNotMatch(v2,/if\(!target\|\|!\/\^\\d\+\$\/\.test\(r\.wave\).*slots\.has\(key\)/);
});

test('importação de PDF não gera custo com API paga de IA',()=>{
 const server=fs.readFileSync('server.js','utf8');
 assert.ok(!v2.includes("fetch('/api/parse-plan-ai'"));
 assert.ok(!server.includes("app.post('/api/parse-plan-ai'"));
 assert.ok(v2.includes("SyncCore.comparePlanReaders(parsed,result)"));
 assert.ok(server.includes("app.post('/api/parse-plan'"));
});

test('conferência de PDF mantém fila prioritária, permite resolver e reabrir pendências por rota',()=>{
 assert.match(v2,/function planReviewIssues\(\)/);
 assert.match(v2,/function togglePlanReview\(id\)/);
 assert.match(v2,/function focusPlanReview\(i\)/);
 assert.match(v2,/Number\(review\.has\(a\.id\)\)-Number\(review\.has\(b\.id\)\)/);
 assert.match(v2,/order\.sort\(\(a,b\)=>Number\(!!b\.n\)-Number\(!!a\.n\)\|\|a\.i-b\.i\)/);
 assert.match(v2,/Reabrir/);
 assert.match(v2,/Marca[r]? conferido/);
 assert.match(v2,/planContext\.reviewDone=new Set\(\)/);
 assert.match(v2,/field\('pp'\+i,'Placa do PDF',r\.plate\)/);
 assert.match(v2,/field\('pt'\+i,'Cidade no PDF',r\.cityText\)/);
 assert.match(v2,/r\.plate=val\('pp'\+i\)/);
});

test('lista histórica de preferências pode ser consultada e corrigida no aplicativo',()=>{
 assert.match(html,/const PREF_REFERENCE=\[/);
 assert.match(html,/function renderDriverPreferences\(\)/);
 assert.match(html,/Preferências dos motoristas/);
 assert.match(html,/function editDriverPreference\(id\)/);
 assert.match(html,/function saveDriverPreference\(id\)/);
 assert.match(html,/const p=parts\(preferenceRegions\(d\)\)/);
 assert.match(html,/const n=norm\(preferenceNotes\(d\)\)/);
 assert.match(html,/if\(!d\|\|d\.preferenceConfirmed\)return null/);
 assert.match(html,/d\.preferenceConfirmed=true/);
 const matches=html.match(/const PREF_REFERENCE=(\[[^\n]+\]);/);
 assert.ok(matches,'Referência histórica de preferências não encontrada');
 const rows=JSON.parse(matches[1]);
 assert.equal(rows.length,25);
 assert.ok(rows.some(r=>r[0].includes('Carlos trajano')&&r[1].includes('Aperibé')));
 assert.match(fs.readFileSync('roster-reconcile.js','utf8'),/if\(suppliedRegions\)old\.regions=suppliedRegions/);
});

test('filtro de distância prioriza rotas mais distantes de Campos sem serviços pagos',()=>{
 assert.match(html,/Distância · mais longe primeiro/);
 assert.match(html,/visible\.slice\(\)\.sort\(operationDistanceCompare\)/);
 assert.match(html,/Distância não identificada/);
 const begin=html.indexOf('const OP_DISTANCE_BASE='),end=html.indexOf("let operationView='list';",begin);
 assert.ok(begin>0&&end>begin,'Cálculo de distâncias não localizado');
 const sandbox={norm:s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim(),KEY:'test',localStorage:{getItem:()=>null},esc:s=>s};
 vm.createContext(sandbox);
 vm.runInContext(html.slice(begin,end)+'\nthis.distance=operationRouteDistance;this.compare=operationDistanceCompare;',sandbox);
 const route=(name)=>({code:name,planCity:name,regionNames:[]});
 const far=sandbox.distance(route('Aperibé')),near=sandbox.distance(route('São João da Barra'));
 assert.ok(far.km>near.km);
 assert.equal(sandbox.distance(route('Campos')).km,0);
 assert.equal(sandbox.distance(route('Destino desconhecido')),null);
 assert.ok(sandbox.compare(route('Aperibé'),route('Campos'))<0);
 assert.ok(sandbox.compare(route('Destino desconhecido'),route('Campos'))>0);
 const combined={code:'I3',planCity:'Carapebus / Macaé',regionNames:[]};
 assert.equal(sandbox.distance(combined).name,'Macaé');
});

function planningImportHarness({update=false,approve=true,backup=true,persisted=true,rows,status='vacant'}={}){
 const base={id:'existing',date:'2026-12-21',shiftId:'pm',code:'A1',status,driverId:'driver-test',plate:'AAA0A00',planPlate:'AAA0A00',wave:1,vaga:'H1',regionIds:['c'],regionNames:['Campos'],events:[]};
 const next=(code='A2',regions='Campos')=>({include:true,code,newCode:code,originalCode:'',regions,modal:'Van',plate:'BBB0B00',wave:'2',vaga:'H5',cityText:'Campos',neighborhoodText:'Centro',clusters:[],notes:'Conferir na saída'});
 const rowSet=(rows||[next('A1'),next()]);
 const trace={confirms:[],backup:[],persist:0,errors:[],toast:[]};
 const ctx={structuredClone,Board:{imported(){}},db:{shifts:[{id:'pm'}],regions:[{id:'c',name:'Campos'}],routes:[structuredClone(base)]},planContext:{date:'2026-12-21',shift:'pm',parsed:{},updateExisting:update},planRows:rowSet,
  SyncCore:{equal:(a,b)=>JSON.stringify(a)===JSON.stringify(b),validate:()=>{}},norm:x=>String(x||'').toLowerCase(),clone:structuredClone,planPdfAssessment:()=>({complete:true}),hasScaleDrivers:()=>false,pullPlan:()=>{},terminal:s=>['done','rts','cancelled'].includes(s),uid:()=> 'new',sh:()=>({name:'PM'}),reg:()=> 'Campos',now:()=> 'now',event:(r,kind,detail)=>r.events.push({kind,detail}),shortDate:()=> '21/12/2026',confirm:s=>{trace.confirms.push(s);return approve},storePrevious:o=>{trace.backup.push(structuredClone(o));return backup},persist:()=>{trace.persist++;return persisted},closeSheet:()=>{},render:()=>{},error:s=>trace.errors.push(s),toast:s=>trace.toast.push(s)};
 vm.createContext(ctx);
 vm.runInContext(v2.slice(v2.indexOf('function existingPlanningRoute('),v2.indexOf('function confirmScaleImport(')),ctx);
 vm.runInContext('confirmPlan()',ctx);
 return {ctx,trace,base};
}
test('planejamento preserva rota existente por padrão e conta apenas rotas novas no resumo',()=>{
 const {ctx,trace,base}=planningImportHarness();
 assert.deepEqual(ctx.db.routes[0],base);
 assert.equal(ctx.db.routes.length,2);assert.equal(ctx.db.routes[1].code,'A2');assert.equal(ctx.db.routes[1].driverId,'');
 assert.match(trace.confirms[0],/1 nova\(s\) · 0 atualizada\(s\) · 1 preservada\(s\)/);
 assert.equal(trace.persist,1);assert.deepEqual(trace.backup[0].routes[0],base);
});
test('planejamento só atualiza metadados de rota em aberto por escolha e mantém a atribuição',()=>{
 const {ctx,trace}=planningImportHarness({update:true});
 const r=ctx.db.routes[0];
 assert.equal(r.wave,2);assert.equal(r.vaga,'H5');assert.equal(r.planPlate,'BBB0B00');
 assert.equal(r.driverId,'driver-test');assert.equal(r.plate,'AAA0A00');
 assert.match(trace.confirms[0],/1 nova\(s\) · 1 atualizada\(s\) · 0 preservada\(s\)/);
 const done=planningImportHarness({update:true,status:'done'});
 assert.deepEqual(done.ctx.db.routes[0],done.base);
});
test('cancelar, falhar backup ou falhar persistência não altera rotas em memória',()=>{
 for(const opts of [{approve:false},{backup:false},{persisted:false}]){
  const {ctx,trace,base}=planningImportHarness({...opts,update:true});
  assert.deepEqual(ctx.db.routes,[base]);
  if(!opts.approve&&opts.approve===false){assert.equal(trace.persist,0);assert.equal(trace.backup.length,0);}
  if(opts.backup===false){assert.equal(trace.persist,0);assert.match(trace.errors[0],/cópia de segurança/);}
  if(opts.persisted===false)assert.match(trace.errors[0],/Falha ao salvar/);
 }
});
test('planejamento com todas rotas já existentes não grava nada',()=>{
 const {ctx,trace,base}=planningImportHarness({rows:[{include:true,code:'A1',newCode:'A1',regions:'Campos',modal:'Van'}]});
 assert.deepEqual(ctx.db.routes,[base]);assert.equal(trace.persist,0);assert.equal(trace.confirms.length,0);
 assert.match(trace.errors[0],/1 rota\(s\) existente\(s\) preservada\(s\)/);
});

test('prévia compacta mantém revisão única, edições por rota e bloqueio estrutural visível',()=>{
 const start=v2.indexOf('function planCount('),end=v2.indexOf('function pullPlan()',start);
 const row=(code,regions)=>({code,regions,originalCode:code,modal:'Van',plate:'',include:true});
 const rows=[row('A1','Campos'),row('B2',''),row('C3','Macaé')];
 const ctx={db:{routes:[],shifts:[{id:'pm',name:'PM1'}]},sh:()=>({name:'PM1'}),
  planContext:{parsed:{rows:rows.map(r=>({...r,sourceCycle:'PM1'})),warnings:['Rota B2: destino indefinido']},shift:'pm',date:'2026-12-15'},
  planRows:rows,document:{querySelectorAll:()=>[]},existingPlanningRoute:r=>r.code==='A1',
  hasScaleDrivers:()=>false,planPlateMatches:()=>[],norm:s=>String(s||'').toLowerCase(),
  esc:s=>String(s??'').replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;'),
  planPdfAssessment:()=>ctx.assessed,field:(id,label,value)=>'<input id="'+id+'" value="'+ctx.esc(value)+'">',
  show:(title,body,footer)=>ctx.output={title,body,footer},
  assessed:{expected:3,pageCount:2,pageCounts:[2,1],complete:true,discrepancies:[]}
 };
 vm.createContext(ctx);
 vm.runInContext(v2.slice(start,end),ctx);
 vm.runInContext('renderPlan()',ctx);
 const a=ctx.output;
 assert.equal(a.title,'Prévia do PDF');
 assert.match(a.body,/<h3>3 rotas<\/h3>/);
 assert.match(a.body,/<summary>2 pontos a conferir<\/summary>/);
 assert.match(a.body,/<summary>Detalhes e opções do PDF<\/summary>/);
 assert.match(a.body,/Por padrão, as rotas já cadastradas são preservadas/);
 assert.match(a.body,/id="planRow1" data-plan-index="1" ><summary>/);
 assert.ok(a.body.indexOf('id="planRow1"')<a.body.indexOf('id="planRow0"'));
 assert.match(a.body,/id="pc1"/);
 assert.doesNotMatch(a.body,/onclick="confirmPlan\(\)"/);
 assert.equal((a.footer.match(/onclick="confirmPlan\(\)"/g)||[]).length,1);
 ctx.assessed={...ctx.assessed,complete:false,discrepancies:['Quantidade esperada: 4']};
 vm.runInContext('renderPlan()',ctx);
 const b=ctx.output;
 assert.equal(b.footer,'');
 assert.match(b.body,/role="alert"><strong>Importação bloqueada/);
 assert.equal((b.body.match(/Quantidade esperada: 4/g)||[]).length,1);
});
