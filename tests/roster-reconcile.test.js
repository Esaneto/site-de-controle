'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {reconcile,compatible,fullName}=require('../roster-reconcile');
const base=()=>({
 schema:1,settings:{title:'DECARGO'},backupLog:[],
 drivers:[
  {id:'existing1',name:'Valdeir Moreira dos Santos',modal:'m1',plate:'OLD001',phone:'',active:true,blocked:true},
  {id:'former',name:'Alcilenes',modal:'m1',plate:'OLD002',active:true,blocked:false},
  {id:'onroad',name:'Motorista fora da lista',modal:'m1',plate:'OLD003',active:true,blocked:false},
  {id:'withhelper',name:'Antigo da equipe',modal:'m1',plate:'OLD004',active:true,blocked:false},
  {id:'double',name:'Diones Santos da Costa',modal:'m2',plate:'KWX5H16',active:true,blocked:false}
 ],
 modals:[{id:'m1',name:'UTILITARIO FROTA'},{id:'m2',name:'HR SDD'}],
 helpers:[{id:'h1',name:'Ajudante a manter',driver:'withhelper',paidDates:{'2026-12-03':1},copiedDates:{'2026-12-03':1}}],
 regions:[],shifts:[{id:'am1',name:'AM'},{id:'pm1',name:'PM'}],
 statuses:['assigned','arrived','loading','out','late','done','rts','vacant','free','cancelled','folga','inactive','blocked'].map(id=>({id,color:'#123456'})),
 routes:[
  {id:'r1',code:'A1',date:'2026-12-02',shiftId:'am1',driverId:'former',status:'done',regionIds:[],regionNames:[],events:[],driverName:''},
  {id:'r2',code:'A2',date:'2026-12-03',shiftId:'pm1',driverId:'onroad',status:'out',plate:'OLD003',regionIds:[],regionNames:[],events:[],driverName:'Motorista fora da lista'}
 ],
 folgas:[{id:'f1',driverId:'withhelper',date:'2026-12-02',notes:'',driverName:''}]
});
const roster=()=>({format:'DECARGO_ROSTER',version:1,drivers:[
 {name:'Valdeir dos Santos',plate:'NEW001',modal:'UTILITARIO TKS 2025',phone:'22222',blocked:false},
 {name:'Diones Santos da Costa',plate:'KWX5H16',modal:'HR SDD'},
 {name:'Diones Santos da Costa',plate:'KYM2428',modal:'PASSEIO AGREGADO'},
 {name:'Danilo Ribeiro da Silva',plate:'LQL4A29',modal:'VAN AGREGADO'},
 {name:'Heriklys Eduardo Pereira da Silva',plate:'LQL4A29',modal:'VAN AGREGADO'},
 ...Array.from({length:75},(_,i)=>({name:'Novo Motorista '+i,plate:'Z'+String(i).padStart(6,'0'),modal:'VAN TKS 2026'}))
]});
test('recognize shortened name and keep longer known name, but overwrite vehicle data',()=>{
 assert.equal(compatible('Valdeir dos Santos','Valdeir Moreira dos Santos'),true);
 assert.equal(fullName('Valdeir dos Santos','Valdeir Moreira dos Santos'),'Valdeir Moreira dos Santos');
 const {state,report}=reconcile(base(),roster());
 const val=state.drivers.find(d=>d.id==='existing1');
 assert.equal(val.name,'Valdeir Moreira dos Santos');
 assert.equal(val.plate,'NEW001');
 assert.equal(val.blocked,false);
 assert.equal(state.modals.find(m=>m.id===val.modal).name,'UTILITARIO TKS 2025');
 assert.equal(report.source,80);
 assert.equal(report.excludedAlcilenes,true);
 assert.equal(state.drivers.some(d=>d.name==='Alcilenes'),false);
 assert.equal(state.routes[0].driverName,'Alcilenes');
 assert.equal(state.folgas[0].driverName,'Antigo da equipe');
 assert.equal(state.drivers.some(d=>d.name==='Antigo da equipe'),false);
 assert.deepEqual(state.helpers,base().helpers);
});
test('keep an open-route driver but mark retired, preserve same plate on distinct people',()=>{
 const {state,report}=reconcile(base(),roster());
 const pending=state.drivers.find(d=>d.id==='onroad');
 assert.equal(pending.rosterRetired,true);
 assert.equal(report.retired,1);
 const dup=state.drivers.filter(d=>d.plate==='LQL4A29');
 assert.equal(dup.length,2);
 assert.notEqual(dup[0].id,dup[1].id);
 assert.ok(report.plateDuplicates.includes('LQL4A29'));
 const diones=state.drivers.filter(d=>d.name==='Diones Santos da Costa');
 assert.equal(diones.length,2);
 assert.equal(state.drivers.find(d=>d.id==='double').plate,'KWX5H16');
});
test('do not turn placeholders or short lists into destructive deletion',()=>{
 const r=roster();r.drivers=r.drivers.slice(0,2);
 assert.throws(()=>reconcile(base(),r),/incomplete/i);
});
