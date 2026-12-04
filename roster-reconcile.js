'use strict';
const crypto=require('node:crypto');
const Core=require('./sync-core.js');
const clone=x=>JSON.parse(JSON.stringify(x));
const normalize=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const words=s=>normalize(s).split(' ').filter(x=>x&&!['de','da','do','dos','das','e'].includes(x));
const plate=s=>{const p=normalize(s).replace(/[^a-z0-9]/g,'');return p==='folguista'?'':p};
const phone=s=>String(s||'').replace(/\D/g,'');
const terminal=s=>['done','rts','cancelled'].includes(s);
function compatible(a,b){
 const x=words(a),y=words(b);
 if(!x.length||!y.length)return false;
 if(x.join(' ')===y.join(' '))return true;
 if(x.length<2||y.length<2||x[0]!==y[0]||x[x.length-1]!==y[y.length-1])return false;
 const short=x.length<=y.length?x:y,long=x.length<=y.length?y:x;
 let j=0;for(const token of long)if(token===short[j])j++;
 return j===short.length;
}
function fullName(sheet,registered){
 if(!registered||!compatible(sheet,registered))return sheet;
 const a=words(sheet).length,b=words(registered).length;
 if(b>a)return registered;
 if(a>b)return sheet;
 return normalize(registered).split(' ').length>normalize(sheet).split(' ').length?registered:sheet;
}
function selectExisting(entry,existing,claimed,db){
 const available=existing.filter(d=>!claimed.has(d.id));
 const ex=available.filter(d=>normalize(d.name)===normalize(entry.name)||normalize(d.nick)===normalize(entry.name));
 const co=ex.length?ex:available.filter(d=>compatible(d.name,entry.name));
 if(!co.length)return null;
 if(co.length===1)return co[0];
 const samePlate=co.filter(d=>plate(entry.plate)&&plate(d.plate)===plate(entry.plate));
 if(samePlate.length===1)return samePlate[0];
 const samePhone=co.filter(d=>phone(entry.phone)&&phone(d.phone)===phone(entry.phone));
 if(samePhone.length===1)return samePhone[0];
 const sameModal=co.filter(d=>normalize(db.modals.find(m=>m.id===d.modal)?.name)===normalize(entry.modal));
 if(sameModal.length===1)return sameModal[0];
 const linked=co.map(d=>({d,refs:db.routes.filter(r=>r.driverId===d.id).length+db.helpers.filter(h=>h.driver===d.id).length+db.folgas.filter(f=>f.driverId===d.id).length})).sort((a,b)=>b.refs-a.refs);
 return linked[0].refs>linked[1].refs?linked[0].d:null;
}
function reconcile(current,roster){
 if(!roster||roster.format!=='DECARGO_ROSTER'||roster.version!==1||!Array.isArray(roster.drivers)||roster.drivers.length<80||roster.drivers.length>500)throw Error('Invalid or incomplete authoritative driver roster');
 const state=clone(current);
 const inputs=roster.drivers.map(d=>({...d}));
 const keys=new Set();
 for(const d of inputs){
  if(!String(d.name||'').trim()||!String(d.modal||'').trim())throw Error('Invalid roster entry');
  const k=normalize(d.name)+'|'+plate(d.plate);
  if(keys.has(k))throw Error('Duplicate person-vehicle entry in roster');
  keys.add(k);
 }
 // When the same name occurs for both an aggregate vehicle and a regular vehicle,
 // retain the historical driver ID on the regular fleet.
 inputs.sort((a,b)=>Number(/\bagregado\b/i.test(a.modal))-Number(/\bagregado\b/i.test(b.modal)));
 const original=[...state.drivers],claimed=new Set(),keep=new Set();
 const report={source:inputs.length,updated:0,created:0,deleted:0,retired:0,helpers:state.helpers.length,heldVehicle:0,plateDuplicates:[],excludedAlcilenes:false};
 const getModal=name=>{
  const found=state.modals.find(m=>normalize(m.name)===normalize(name));
  if(found){found.inactive=false;return found.id}
  const id=crypto.randomUUID();state.modals.push({id,name});return id;
 };
 const today=new Date().toISOString();
 for(const entry of inputs){
  const name=String(entry.name).trim(),modal=getModal(String(entry.modal).trim()),newPlate=String(entry.plate||'').trim().toUpperCase();
  const old=selectExisting(entry,original,claimed,state);
  if(!old){
   const id=crypto.randomUUID();state.drivers.push({id,name,nick:'',modal,plate:newPlate,phone:String(entry.phone||'').trim(),regions:String(entry.regions||'').trim(),notes:String(entry.notes||'').trim(),cycle:String(entry.cycle||'').trim(),active:true,blocked:!!entry.blocked,review:!!entry.review,rosterRetired:false,rosterSource:'LISTA DE CARROS',updatedAt:today});
   keep.add(id);report.created++;continue;
  }
  claimed.add(old.id);keep.add(old.id);
  const active=state.routes.some(r=>r.driverId===old.id&&!terminal(r.status));
  old.name=fullName(name,old.name);
  old.phone=String(entry.phone||'').trim();
  // A contact/vehicle roster without preference columns must never erase
  // previously confirmed delivery-region preferences.
  const suppliedRegions=String(entry.regions||'').trim();
  if(suppliedRegions)old.regions=suppliedRegions;
  old.cycle=String(entry.cycle||'').trim();
  old.rosterNotes=String(entry.notes||'').trim();
  old.review=!!entry.review;
  old.active=true;
  old.rosterRetired=false;
  old.rosterSource='LISTA DE CARROS';
  old.updatedAt=today;
  if(active){
   if(plate(old.plate)!==plate(newPlate)||old.modal!==modal||!!old.blocked!==!!entry.blocked){
    old.pendingRosterVehicle={plate:newPlate,modal,blocked:!!entry.blocked};
    report.heldVehicle++;
   }
  }else{
   old.plate=newPlate;old.modal=modal;old.blocked=!!entry.blocked;
   delete old.pendingRosterVehicle;
  }
  report.updated++;
 }
 for(const d of original){
  if(keep.has(d.id))continue;
  for(const r of state.routes.filter(x=>x.driverId===d.id)){
   r.driverName ||= d.name;
   r.driverNick ||= d.nick||d.name;
   r.plate ||= d.plate||'';
   r.modalName ||= state.modals.find(m=>m.id===d.modal)?.name||'';
  }
  for(const f of state.folgas.filter(f=>f.driverId===d.id))f.driverName ||= d.name;
  // Helpers and their payment/copy records remain unchanged.
  if(state.routes.some(r=>r.driverId===d.id&&!terminal(r.status))){
   d.rosterRetired=true;d.rosterSource='not-on-current-list';keep.add(d.id);report.retired++;
  }else report.deleted++;
 }
 state.drivers=state.drivers.filter(d=>keep.has(d.id));
 const plateGroups=new Map();
 for(const d of inputs){const p=plate(d.plate);if(!p)continue;if(!plateGroups.has(p))plateGroups.set(p,[]);plateGroups.get(p).push(d.name)}
 report.plateDuplicates=[...plateGroups.entries()].filter(([p,names])=>names.length>1).map(([p,names])=>p.toUpperCase());
 report.excludedAlcilenes=!state.drivers.some(d=>normalize(d.name).includes('alcilenes')&&!d.rosterRetired);
 state.settings={...state.settings,authoritativeRoster:'LISTA DE CARROS 2026-12-03',authoritativeRosterCount:inputs.length};
 if(JSON.stringify(state.helpers)!==JSON.stringify(current.helpers))throw Error('Helpers must be unchanged');
 Core.validate(state);
 return {state,report};
}
module.exports={reconcile,compatible,fullName};
