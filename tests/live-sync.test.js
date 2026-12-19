'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const Core=require('../sync-core.js');
const origin=Date.UTC(2026,11,18,12);
const driver={id:'a',name:'Exemplo',active:true,plate:'ABC1234',modal:'m6'};
const trip={id:'r',code:'C18',shiftId:'pm1',date:'2026-12-18',driverId:'a',driverName:'Exemplo',status:'assigned',plate:'ABC1234',regionIds:['g1'],regionNames:['Campos'],events:[],wave:1};
function initial(){
 const {run}=require('./board-fixture').fixture();
 const d=JSON.parse(run('JSON.stringify(db)'));
 d.drivers=[{...driver},{...driver,id:'b',plate:'DEF1234',name:'Outro'}];
 d.routes=[structuredClone(trip)];return d;
}
function edit(base,time,mutate,id='phone'){
 const state=structuredClone(base);mutate(state);
 state._edits=Core.recordEdits(base,Core.auditChanges(base,state),Core.version(origin+time,id));
 return state;
}
function merge(base,a,b){
 const {state,conflicts}=Core.mergeTimed(base,a,b);
 assert.deepEqual(conflicts,[]);Core.validate(state);return state;
}
test('última verificação por campo, independente da ordem de reconexão',()=>{
 const base=initial();
 let a=edit(base,10,d=>{d.routes[0].status='arrived';d.routes[0].events.push({kind:'status',detail:'arrived',at:'10'})});
 a=edit(a,30,d=>{d.routes[0].wave=3;d.drivers[0].phone='123'});
 const b=edit(base,20,d=>{d.routes[0].status='out';d.routes[0].events.push({kind:'status',detail:'out',at:'20'});d.drivers[0].notes='alterado'});
 for(const [one,two] of [[a,b],[b,a]]){
  const state=merge(base,one,two);
  assert.equal(state.routes[0].wave,3);assert.equal(state.routes[0].status,'out');assert.equal(state.routes[0].events.length,2);
  assert.equal(state.drivers[0].notes,'alterado');assert.equal(state.drivers[0].phone,'123');
  assert.deepEqual(merge(base,one,state),state);
 }
});
test('reverter para o valor original é uma edição, inclusive em configurações',()=>{
 const base=initial();
 const a=edit(base,10,d=>{d.routes[0].wave=2;d.settings.availability='yes'});
 const b=edit(base,20,d=>{d.routes[0].wave=3;d.settings.availability='no'});
 const c=edit(b,30,d=>{d.routes[0].wave=1;delete d.settings.availability});
 const s=merge(base,a,c);
 assert.equal(s.routes[0].wave,1);assert.equal(s.settings.availability,undefined);
});
test('duas alterações no mesmo milissegundo convergem',()=>{
 const base=initial(),a=edit(base,100,d=>d.routes[0].wave=3,'a'),b=edit(base,100,d=>d.routes[0].wave=4,'b');
 assert.equal(merge(base,a,b).routes[0].wave,merge(base,b,a).routes[0].wave);
});
test('substituição não herda saída do motorista anterior',()=>{
 const base=initial(),a=edit(base,10,d=>Object.assign(d.routes[0],{driverId:'b',driverName:'Outro',plate:'DEF1234'}));
 const b=edit(base,20,d=>d.routes[0].status='out');
 for(const [one,two] of [[a,b],[b,a]]){
  const r=merge(base,one,two).routes[0];
  assert.equal(r.driverId,'b');assert.equal(r.status,'assigned');assert.equal(r.plate,'DEF1234');
 }
});
test('desligamento, bloqueio, folga ou exclusão simultânea à atribuição devolvem a rota aos gaps',()=>{
 for(const change of [d=>d.drivers[0].active=false,d=>d.drivers[0].blocked=true,d=>d.drivers.shift(),d=>d.folgas.push({id:'f',date:trip.date,driverId:'a'})]){
  const base=initial();base.routes=[];
  const a=edit(base,10,d=>d.routes.push({...trip})),b=edit(base,20,change);
  const s=merge(base,a,b);
  assert.equal(s.routes[0].status,'vacant');assert.equal(s.routes[0].driverId,'');assert.equal(s.routes[0].events.length,1);
 }
});
test('edição offline de telefone não recria um motorista excluído',()=>{
 const base=initial();base.routes=[];
 const a=edit(base,10,d=>d.drivers[0].phone='123'),b=edit(base,20,d=>d.drivers.shift());
 assert.equal(merge(base,a,b).drivers.length,1);
});
test('não duplica códigos cadastrados em aparelhos diferentes',()=>{
 const base=initial();base.routes=[];
 const a=edit(base,10,d=>d.routes.push({...trip})),b=edit(base,20,d=>d.routes.push({...trip,id:'r2'}));
 const s=merge(base,a,b);
 assert.deepEqual(s.routes.filter(r=>r.status!=='cancelled').map(r=>r.id),['r2']);
});

// Run the actual client against an in-memory optimistic-revision endpoint.
function device(server,user,skew=0,storage=new Map()){
 const elements={},listeners={},ticks=[];
 const el=id=>elements[id]??={value:'',children:[],style:{},innerHTML:'',classList:{toggle(){},add(){},remove(){}},focus(){},querySelector(){return el('form')},closest:()=>null,addEventListener(){}};
 const html=fs.readFileSync('index.html','utf8');
 el('seed').textContent=html.match(/id="seed"[^>]*>(.*?)<\/script>/s)[1];
 const key='decargo.express.v1';
 if(!storage.has(key)){
  storage.set(key,JSON.stringify(server.state));
  storage.set(key+'.sync2',JSON.stringify({base:server.state,revision:server.revision,account:{username:user},key:'usr_'+'1'.repeat(64)}));
 }
 const pending=[];
 const context=vm.createContext({console,AbortController,performance:{now:()=>server.time-origin},Date:class extends Date{static now(){return server.time+skew}},
 setInterval(fn,ms){if(ms===2000)ticks.push(fn)},setTimeout(fn,ms){if(ms<=400)pending.push(fn)},clearTimeout(){},scrollTo(){},addEventListener(k,fn){listeners[k]=fn},
 navigator:{onLine:false},location:{protocol:'https:'},document:{body:el('body'),addEventListener(){},getElementById:el,querySelector:()=>el('editor'),querySelectorAll:()=>[]},localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},
 fetch:async(url,opt)=>{
  const reply=(data,status=200)=>({status,ok:status===200,json:async()=>JSON.parse(JSON.stringify({...data,serverNow:server.time}))});
  if(opt.method==='GET')return reply(url.endsWith('?since='+server.revision)?{unchanged:true,revision:server.revision}:{state:server.state,revision:server.revision});
  const body=JSON.parse(opt.body);
  if(server.race){server.race();server.race=null}
  if(body.revision!==server.revision)return reply({error:'revisão'},409);
  assert.ok(body.editsV2);Core.validate(body.state);
  server.state=body.state;server.revision++;
  if(server.duringPut){server.duringPut();server.duringPut=null}
  return reply({state:body.state,revision:server.revision,auditAck:body.journal.map(e=>e.id)});
 }});
 context.window=context;
 const run=code=>vm.runInContext(code,context);
 for(const p of ['board.js','main','sync-core.js','wave-reader.js','v2.js'])run(p==='main'?html.split('<script>').find(s=>s.includes('const KEY=')).split('</script>')[0]:fs.readFileSync(p,'utf8'));
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 return {run,storage,async online(){context.navigator.onLine=true;listeners.online();await flush()},offline(){context.navigator.onLine=false;listeners.offline()},async tick(){ticks[0]();await flush()},async drain(){for(const fn of pending.splice(0)){fn();await flush()}}};
}
test('dois celulares, relógios divergentes, reinício offline e retorno automático',async()=>{
 const server={state:initial(),time:origin,revision:1};
 let a=device(server,'esquerda',3600000),b=device(server,'direita',-300000);
 await a.online();await b.online();a.offline();
 server.time+=3000;a.run("db.routes[0].status='arrived';db.routes[0].wave=3;save()");
 server.time+=3000;b.run("db.routes[0].status='loading';save()");await b.drain();
 assert.equal(server.state.routes[0].status,'loading');
 a=device(server,'esquerda',3600000,a.storage);
 server.time+=3000;await a.online();await b.tick();
 for(const client of [a,b]){
  assert.equal(client.run('db.routes[0].wave'),3);assert.equal(client.run('db.routes[0].status'),'loading');
  assert.equal(client.run('auditQueue.length'),0);assert.equal(client.run('syncState'),'synced');
 }
 a.offline();server.time+=1000;b.run('db.routes[0].wave=4;save()');await b.drain();
 server.time+=1000;a.run('db.routes[0].wave=5;save()');await a.online();await b.tick();
 assert.equal(b.run('db.routes[0].wave'),5);
});
test('reenvio após 409 e alteração local durante o envio',async()=>{
 const server={state:initial(),time:origin,revision:1},a=device(server,'a');await a.online();
 server.time+=500;a.run('db.routes[0].wave=3;save()');
 server.race=()=>{server.revision++;server.state=edit(server.state,400,d=>d.routes[0].notes='outra edição')};
 await a.drain();assert.equal(a.run('syncState'),'pending');
 server.duringPut=()=>{server.time+=500;a.run('db.routes[0].wave=4;save()')};
 await a.drain();await a.drain();assert.equal(server.state.routes[0].wave,4);assert.equal(server.state.routes[0].notes,'outra edição');
 assert.equal(a.run('auditQueue.length'),0);
});

test('API verifica a versão dentro da transação e não sobrescreve por ordem de chegada',async()=>{
 const code=fs.readFileSync('server.js','utf8');
 const part=code.slice(code.indexOf('function validJournal('),code.indexOf('// The uploaded planning'));
 const base=initial(),right=edit(base,200,d=>{d.routes[0].wave=4;d.routes[0].status='out'});
 const left=edit(base,100,d=>{d.routes[0].wave=2;d.routes[0].notes='offline'});
 let stored={state:right,revision:2};
 const db={query:async(sql,values)=>{
  if(sql.startsWith('UPDATE')){stored={state:JSON.parse(values[1]),revision:values[0]};return {}}
  return {rows:[stored]};
 }};
 const handlers={},ctx={console,Core,crypto:require('node:crypto'),auth(){},express:{json(){}},app:{
  get:(url,_,fn)=>{handlers[url]=fn},put:(url,_,parser,fn)=>{handlers.put=fn}},
  setup:async()=>{},pool:db,transaction:fn=>fn(db),appendAudit:async()=>{}};
 vm.runInNewContext(part,ctx);
 const response={status(code){this.code=code;return this},json(body){this.body=body}};
 const request={body:{state:left,revision:1,editsV2:true},account:{username:'test'}};
 await handlers.put(request,response);assert.equal(response.code,409);
 request.body.revision=2;await handlers.put(request,response);
 assert.equal(stored.revision,3);assert.equal(stored.state.routes[0].wave,4);assert.equal(stored.state.routes[0].status,'out');assert.equal(stored.state.routes[0].notes,'offline');
 await handlers['/api/sync']({query:{since:3}},response);
 assert.equal(response.body.unchanged,true);assert.ok(response.body.serverNow>0);
});
test('uma janela de edição não bloqueia envio nem perde o rascunho',async()=>{
 const server={state:initial(),time:origin,revision:1},a=device(server,'a'),b=device(server,'b');
 await a.online();await b.online();a.offline();
 server.time+=1000;a.run("db.routes[0].wave=4;save();$('dialog').innerHTML='rascunho'");
 b.run("db.routes[0].notes='nova';save()");await b.drain();
 await a.online();assert.equal(server.state.routes[0].wave,4);
 assert.equal(a.run("$('dialog').innerHTML"),'rascunho');
 a.run("closeSheet()");await a.tick();assert.equal(a.run('db.routes[0].notes'),'nova');
});
test('reconfirmar um status antigo prevalece sobre a alteração anterior',()=>{
 const base=initial(),a=edit(base,10,d=>d.routes[0].status='arrived');
 const b=edit(base,20,d=>d.routes[0].events.push({kind:'status',detail:'assigned',at:'20'}));
 assert.equal(merge(base,a,b).routes[0].status,'assigned');
});
