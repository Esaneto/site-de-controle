(function(root,factory){const x=factory();if(typeof module!=='undefined'&&module.exports)module.exports=x;else root.DecargoCore=x})(typeof globalThis!=='undefined'?globalThis:this,function factory(){
 const collections=['drivers','modals','helpers','regions','shifts','statuses','routes','folgas'];
 const clone=x=>x===undefined?undefined:JSON.parse(JSON.stringify(x)), norm=x=>String(x??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
 const terminal=s=>['done','rts','cancelled'].includes(s);
 const plate=x=>{const p=norm(x).replace(/[^a-z0-9]/g,'');return p==='folguista'?'':p};
 function canonical(v){if(v===undefined)return undefined;if(v===null||typeof v!=='object')return JSON.stringify(v);if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}'}
 const equal=(a,b)=>canonical(a)===canonical(b);
 function validate(d){
  if(!d||d.schema!==1||!d.settings||typeof d.settings!=='object'||!Array.isArray(d.backupLog))throw Error('Estrutura inválida.');
  for(const k of collections){if(!Array.isArray(d[k])||d[k].some(x=>!x||typeof x.id!=='string'||!x.id)||new Set(d[k].map(x=>x.id)).size!==d[k].length)throw Error('IDs inválidos: '+k)}
  if(!d.shifts.some(s=>!s.inactive))throw Error('Sem ciclos ativos.');
  if(!d.statuses.some(s=>s.id==='to_assign'))d.statuses.push({id:'to_assign',name:'Atribuir',emoji:'🟡',color:'#a16207'});
  const ids=k=>new Set(d[k].map(x=>x.id)),drivers=ids('drivers'),shifts=ids('shifts'),statuses=ids('statuses'),off=new Set(),plates=new Map(),codes=new Set();
  for(const s of ['assigned','arrived','loading','out','late','done','rts','vacant','free','cancelled','folga','inactive','blocked'])if(!statuses.has(s))throw Error('Status obrigatório ausente: '+s);
  for(const f of d.folgas){const key=f.driverId+'|'+f.date;if((!drivers.has(f.driverId)&&!String(f.driverName||'').trim())||!/^\d{4}-\d{2}-\d{2}$/.test(f.date)||off.has(key))throw Error('Folga inválida ou duplicada.');off.add(key)}
  for(const r of d.routes){
   if(!Array.isArray(r.regionIds)||!Array.isArray(r.regionNames)||!Array.isArray(r.events)||!shifts.has(r.shiftId)||!statuses.has(r.status)||!/^\d{4}-\d{2}-\d{2}$/.test(r.date)||(r.driverId&&!drivers.has(r.driverId)&&(!terminal(r.status)||!String(r.driverName||'').trim())))throw Error('Rota inválida: '+(r.code||r.id));
   if(r.code&&r.status!=='cancelled'){const k=r.date+'|'+r.shiftId+'|'+norm(r.code);if(codes.has(k))throw Error('Rota duplicada: '+r.code);codes.add(k)}
   if(r.driverId&&!terminal(r.status)){const dr=d.drivers.find(x=>x.id===r.driverId),p=plate(r.plate??dr.plate);if(off.has(r.driverId+'|'+r.date))throw Error('Motorista de folga: '+dr.name);if(!dr.active)throw Error('Motorista inativo: '+dr.name);if(dr.blocked)throw Error('Veículo bloqueado de '+dr.name);if(p!==plate(dr.plate))throw Error('Veículo alterado durante atribuição: '+dr.name);if(p&&plates.has(p)&&plates.get(p)!==r.driverId)throw Error('Placa em duas rotas ativas: '+p.toUpperCase());if(p)plates.set(p,r.driverId)}
  }
  for(const s of d.statuses)if(!/^#[a-f0-9]{6}$/i.test(s.color))throw Error('Cor inválida.');
  return true;
 }
 function clean(d){const c=clone(d);delete c.updatedAt;delete c.backupLog;return c}
 function merge(base,local,remote,choices={}){
  const result=clone(remote),conflicts=[];
  function choose(key,b,l,r,label){if(equal(l,b))return clone(r);if(equal(r,b)||equal(l,r))return clone(l);if(choices[key]==='local')return clone(l);if(choices[key]==='remote')return clone(r);conflicts.push({key,label});return clone(r)}
  for(const k of collections){const bm=new Map((base[k]||[]).map(x=>[x.id,x])),lm=new Map(local[k].map(x=>[x.id,x])),rm=new Map(remote[k].map(x=>[x.id,x]));result[k]=[];for(const id of new Set([...rm.keys(),...lm.keys(),...bm.keys()])){const b=bm.get(id),l=lm.get(id),r=rm.get(id);const x=choose(k+':'+id,b,l,r,k+' · '+(l?.name||r?.name||l?.code||r?.code||id));if(x!==undefined)result[k].push(x)}}
  const settings={};for(const k of new Set([...Object.keys(base.settings||{}),...Object.keys(local.settings||{}),...Object.keys(remote.settings||{})])){const x=choose('settings:'+k,base.settings?.[k],local.settings?.[k],remote.settings?.[k],'Configuração · '+k);if(x!==undefined)settings[k]=x}result.settings=settings;
  result.backupLog=local.backupLog||[];result.updatedAt=new Date().toISOString();return {state:result,conflicts};
 }

 // Versions compare by corrected edit time and then by a stable operation id.
 // A new record needs just one default version. Removed records keep a tombstone.
 const later=(a='',b='')=>a>b?a:b;
 const version=(ms,id)=>String(Math.trunc(ms)).padStart(13,'0')+':'+String(id).slice(-12);
 const assignment=['driverId','driverName','driverNick','plate','modalName'];
 const progress=['status','boardMark','late','completedAt'];
 const fieldsOf=(...objects)=>new Set(objects.flatMap(o=>Object.keys(o||{})));
 const keyOf=(type,id)=>type+':'+id;
 function recordEdits(before,changes,stamp){
  const clocks=clone(before?._edits||{});
  for(const c of changes){
   if(c.entity==='backup')continue;
   const key=keyOf(c.entity,c.id);
   if(c.entity==='settings'){clocks[key]={value:stamp};continue}
   if(!c.after){clocks[key]={'-':stamp};continue}
   if(!c.before){clocks[key]={'+':stamp};continue}
   const row=clocks[key]??={};
   const fields=new Set(c.fields);
   if(c.entity==='routes'){
    if(fields.has('driverId'))for(const f of [...assignment,...progress])fields.add(f);
    if(fields.has('regionIds'))for(const f of ['regionNames','planClusters'])fields.add(f);
    if(fields.has('shiftId'))fields.add('shiftName');
    // Explicitly marking an existing status again is a fresh verification.
    const newEvents=c.after.events?.slice(c.before.events?.length||0)||[];
    if(newEvents.some(e=>e.kind==='status'))fields.add('status');
    if(fields.has('status')||fields.has('boardMark')){fields.add('status');fields.add('boardMark')}
   }
   for(const f of fields)if(!['id','events','updatedAt','__proto__'].includes(f))row[f]=stamp;
   if(!Object.keys(row).length)delete clocks[key];
  }
  return clocks;
 }
 function joinEvents(a=[],b=[]){
  if(equal(a,b))return a;
  const byEvent=new Map();
  for(const e of [...a,...b])byEvent.set(canonical(e),e);
  return [...byEvent.values()].sort((x,y)=>String(x.at||'').localeCompare(String(y.at||'')));
 }
 function combineVersions(left={},right={}){
  const out=clone(right);
  for(const [key,row] of Object.entries(left)){
   if(!key.includes(':'))continue;
   const dest=out[key]??={};
   for(const [f,t] of Object.entries(row))if(f!=='__proto__'&&typeof t==='string')dest[f]=later(t,dest[f]);
  }
  return out;
 }
 function mergeTimed(base,local,remote){
  if(equal(clean(base),clean(local))){
   const state=clone(remote);state.backupLog=local.backupLog||[];
   return {state,conflicts:[]};
  }
  const result=clone(remote),lc=local._edits||{},rc=remote._edits||{};
  result._edits=combineVersions(lc,rc);
  const clocks=result._edits;
  function row(key,b,l,r,type){
   const left=lc[key]||{},right=rc[key]||{},combined=clocks[key]||{};
   if(combined['-']&&combined['-']>=(combined['+']||''))return;
   if(!l||!r){
    if(b&&!combined['+'])return;
    return clone(l||r);
   }
   if(equal(l,r))return clone(r);
   const out={};
   const newer=f=>{
    const a=later(left[f],left['+']),z=later(right[f],right['+']);
    if(a!==z)return a>z;
    if(equal(l[f],b?.[f]))return false;
    if(equal(r[f],b?.[f]))return true;
    // Untimed data can only predate the upgrade.
    return (l.updatedAt||'')>(r.updatedAt||'');
   };
   const reassigned=type==='routes'&&l.driverId!==r.driverId;
   for(const f of fieldsOf(l,r)){
    if(f==='__proto__')continue;
    if(f==='events'&&type==='routes'){out.events=joinEvents(l.events,r.events);continue}
    if(f==='updatedAt'){out[f]=later(l[f],r[f]);continue}
    // Never carry the old driver's departure over to a replacement.
    const linked=reassigned&&(assignment.includes(f)||progress.includes(f));
    const source=newer(linked?'driverId':f)?l:r;
    if(source[f]!==undefined)out[f]=clone(source[f]);
   }
   return out;
  }
  for(const k of collections){
   const index=data=>new Map((data[k]||[]).map(x=>[x.id,x]));
   const bm=index(base),lm=index(local),rm=index(remote);
   result[k]=[];
   for(const id of new Set([...rm.keys(),...lm.keys()])){
    const x=row(keyOf(k,id),bm.get(id),lm.get(id),rm.get(id),k);
    if(x)result[k].push(x);
   }
  }
  result.settings={};
  for(const id of fieldsOf(local.settings,remote.settings)){
   if(id==='__proto__')continue;
   const key=keyOf('settings',id),a=lc[key]?.value||'',b=rc[key]?.value||'';
   const useLocal=a!==b?a>b:!equal(base.settings?.[id],local.settings[id])&&equal(base.settings?.[id],remote.settings[id]);
   const value=(useLocal?local:remote).settings[id];
   if(value!==undefined)result.settings[id]=clone(value);
  }
  reconcileLinks(result,base);
  result.backupLog=local.backupLog||[];
  result.updatedAt=later(local.updatedAt,remote.updatedAt);
  return {state:result,conflicts:[]};
 }
 function reconcileLinks(result,base){
  const clocks=result._edits;
  const when=(type,id,f)=>{const c=clocks[keyOf(type,id)]||{};return c[f]||c['+']||c['-']||''};
  const previousRoutes=new Map(base.routes.map(r=>[r.id,r]));
  const retired=new Set(base.drivers.filter(d=>d.rosterRetired).map(d=>d.id));
  const drivers=new Map(result.drivers.map(d=>[d.id,d])),off=new Map(),codes=new Map(),used=new Map();
  const latest=(type,x)=>Object.values(clocks[keyOf(type,x.id)]||{}).reduce((a,b)=>later(a,b),'');
  const rank=(a,b)=>a===b?0:a>b?-1:1;
  // Two devices may independently enter the same shift/route under different ids.
  // Keep the other entry in history, without counting it as another trip.
  const ranked=result.routes.filter(r=>r.status!=='cancelled').sort((a,b)=>
   rank(when('routes',a.id,'driverId'),when('routes',b.id,'driverId'))||rank(latest('routes',a),latest('routes',b))||rank(a.id,b.id));
  const ordered=result.folgas.slice().sort((a,b)=>rank(latest('folgas',a),latest('folgas',b))||rank(a.id,b.id));
  const keep=new Set(ordered.filter(f=>{
   const key=f.driverId+'|'+f.date,win=off.get(key);
   if(!win){off.set(key,f);return true}
   clocks['folgas:'+f.id]={'-':latest('folgas',win)||version(Date.now(),'duplicate')};return false;
  }).map(f=>f.id));
  result.folgas=result.folgas.filter(f=>keep.has(f.id));
  function adjust(r,patch,detail,stamp){
   const c=clocks['routes:'+r.id]??={};
   const cause=later(stamp,latest('routes',r));
   const t=cause?version(Number(cause.slice(0,13))+1,'sync'):version(Date.now(),'sync');
   for(const k of Object.keys(patch))c[k]=t;
   const at=new Date(Number(t.slice(0,13))).toISOString();
   r.events.push({at,kind:'sincronização',detail,driverId:r.driverId});
   Object.assign(r,patch,{updatedAt:at});
  }
  for(const r of ranked){
   const code=r.date+'|'+r.shiftId+'|'+norm(r.code);
   if(r.code&&codes.has(code)){
    const win=codes.get(code);
    adjust(r,{status:'cancelled'},'Entrada duplicada · prevaleceu '+(win.driverName||'gap'),latest('routes',win));
    continue;
   }
   if(r.code)codes.set(code,r);
   if(!r.driverId||terminal(r.status))continue;
   const d=drivers.get(r.driverId),leave=off.get(r.driverId+'|'+r.date),p=plate(d?.plate),other=p&&used.get(p);
   const newlyRetired=d?.rosterRetired&&(!retired.has(d.id)||previousRoutes.get(r.id)?.driverId!==d.id);
   if(!d||!d.active||newlyRetired||d.blocked||leave||other&&other.driverId!==r.driverId){
    const why=leave?'folga':!d||!d.active||d.rosterRetired?'desligado':d.blocked?'veículo bloqueado':'placa em uso';
    const t=leave?latest('folgas',leave):other?latest('routes',other):latest('drivers',{id:r.driverId});
    adjust(r,{driverId:'',driverName:'',driverNick:'',plate:'',modalName:'',status:'vacant',boardMark:null,late:false},
     (r.driverName||r.driverId)+' · '+why+' · rota aberta para nova atribuição',t);
    continue;
   }
   if(p)used.set(p,r);
   if(plate(r.plate??d.plate)!==p)adjust(r,{plate:d.plate||''},'Placa atualizada conforme cadastro',when('drivers',d.id,'plate'));
  }
 }

 const aliases=[['g1','campos dos goytacazes','campos'],['g2','guarus'],['g3','sao joao da barra','sjb'],['g4','sao francisco do itabapoana','sao francisco','sfi'],['g5','sao fidelis'],['g6','cardoso moreira'],['g7','italva'],['g8','cambuci'],['g9','itaocara'],['g10','baixada'],['g11','ururai'],['g12','morro do coco'],['g13','santo antonio de padua'],['g14','volta grande'],['g15','carapebus'],['g16','quissama'],['g17','conceicao de macabu'],['g18','macae']];
 function parsePlan(lines,regions){
 const known=new Set(regions.map(r=>r.id)),result=[],byCode=new Map();let row=null,columns=null;
 const codeRx=/^(?:rota\s*[:#-]?\s*)?([a-z]{1,4}\s*-?\s*\d{1,4}[a-z]?)(?=\s|[;|:]|$)/i;
 const modalRx=/\b(?:UTILIT[ÁA]RIO(?:\s+(?:TKS|FROTA|AGREGADO))?|VAN(?:\s+(?:TKS|VAMOS|FROTA|AGREGADO))?|VUC(?:\s+(?:HR|PP|LM|SPOT))?|PASSEIO|MOTO|FIORINO|HR|CARRO)\b/i;
 const clusterIds=text=>{const n=String(text||'').trim();if(!/^(?:0?[1-9]|1[0-8])(?:\s*[/,;+]\s*(?:0?[1-9]|1[0-8]))*$/.test(n))return [];return (n.match(/\d+/g)||[]).map(k=>'g'+Number(k)).filter(id=>known.has(id))};
 for(const raw of lines){const text=String(raw||'').replace(/\s+/g,' ').trim();if(!text)continue;const cells=text.split(/\s*[|;]\s*/),labels=cells.map(norm);
  if(cells.length>1&&labels.some(x=>/^(?:codigo(?: da rota)?|rota|id da rota)$/.test(x))&&labels.some(x=>/cluster|cidade|municipio|modal/.test(x))){columns={code:labels.findIndex(x=>/^(?:codigo(?: da rota)?|rota|id da rota)$/.test(x)),cluster:labels.findIndex(x=>/cluster/.test(x)),city:labels.findIndex(x=>/cidade|municipio|regiao/.test(x)),modal:labels.findIndex(x=>/modal|veiculo/.test(x)),count:cells.length};continue}
  const tab=columns&&cells.length>=columns.count-1&&columns.code>=0;
  const tableCode=tab?String(cells[columns.code]||'').trim():'';
  const code=tab&&/^[A-Z0-9-]{1,24}$/i.test(tableCode)&&/\d/.test(tableCode)?[tableCode,tableCode]:text.match(codeRx);
  if(code&&!/^(?:am|pm|sd|cpm)\s*\d/i.test(code[1])){const c=code[1].replace(/\s+/g,'').toUpperCase();row=byCode.get(c);if(!row){row={code:c,regionIds:[],clusters:[],cityIds:[],modal:'',source:[]};byCode.set(c,row);result.push(row)}}else if(tab&&tableCode){continue}
  if(!row)continue;
  const body=tab?cells.slice(0,columns.count).join(' '):code?text.slice(code[0].length):text;row.source.push(text);
  let exact=tab&&columns.cluster>=0?clusterIds(cells[columns.cluster]):[];
  for(const m of norm(body).matchAll(/\bclusters?\s*[:#-]?\s*((?:0?[1-9]|1[0-8])(?:\s*[/,;+]\s*(?:0?[1-9]|1[0-8]))*)\b/g))exact.push(...clusterIds(m[1]));
  for(const id of exact)if(!row.clusters.includes(id))row.clusters.push(id);
  const cityText=tab&&columns.city>=0?norm(cells[columns.city]):norm(body);
  for(const [id,...a] of aliases){if(!known.has(id))continue;if(a.some(v=>new RegExp('\\b'+v+'\\b').test(cityText))&&!row.cityIds.includes(id))row.cityIds.push(id)}
  const modalText=tab&&columns.modal>=0?String(cells[columns.modal]||'').trim():body;const modal=modalText.match(modalRx);if(!row.modal&&(modal||tab&&columns.modal>=0&&modalText))row.modal=tab&&columns.modal>=0?modalText:modal[0].toUpperCase();
 }
 return result.map(x=>({code:x.code,regionIds:x.clusters.length?x.clusters:x.cityIds,modal:x.modal,source:x.source.join(' ').slice(0,350)}));
}
 function rowsFromTextItems(items){const ordered=items.filter(x=>x.str&&x.transform).sort((a,b)=>b.transform[5]-a.transform[5]||a.transform[4]-b.transform[4]),rows=[];for(const x of ordered){let r=rows.find(r=>Math.abs(r.y-x.transform[5])<2.6);if(!r){r={y:x.transform[5],items:[]};rows.push(r)}r.items.push(x)}return rows.map(r=>{r.items.sort((a,b)=>a.transform[4]-b.transform[4]);let last=null,txt='';for(const x of r.items){if(!String(x.str).trim())continue;txt+=(last&&x.transform[4]-(last.transform[4]+last.width)>12?' | ':last?' ':'')+x.str;last=x}return txt}).filter(x=>x.trim())}
function parseDecargoPages(pages,regions){
 const known=new Set(regions.map(r=>r.id)),result=[],warnings=[],layouts=new Set(),plateLayouts=new Set();let detectedDate='',expected=0;const pageCounts=[];
 const shifts='CPM|AM1|PM1|SD1|AM|PM|SD';
 const oldRx=new RegExp('^('+shifts+')[_-]([A-Z]{1,4}\\d{1,4}[A-Z]?)$','i'),newRx=new RegExp('^([A-Z]{1,4}\\d{1,4}[A-Z]?)[_-]('+shifts+')$','i');
 const cycle=s=>({AM:'AM1',PM:'PM1',SD:'SD1'}[s.toUpperCase()]||s.toUpperCase());
 const clean=s=>String(s||'').replace(/[\u0000\u200b-\u200f\u202a-\u202e\ufeff]/g,'').replace(/[‐‑‒–—−]/g,'-').replace(/\s+/g,' ').trim().normalize('NFC'),compact=s=>clean(s).replace(/\s+/g,'').toUpperCase();
 for(let pi=0;pi<pages.length;pi++){
  const p=pages[pi],w=Number(p.width),h=Number(p.height);if(!(w>0&&h>0))continue;
  const items=p.items.filter(i=>i.str&&i.transform&&clean(i.str)).map(i=>({str:clean(i.str),x:i.transform[4]/w,y:i.transform[5],width:Math.abs(Number(i.width)||0)/w}));
  const plain=items.map(i=>i.str).join(' '),dm=plain.match(/\bData\s*:\s*(20\d{2}-\d{2}-\d{2})\b/i),ct=plain.match(/\bData\s*:\s*20\d{2}-\d{2}-\d{2}\s*[·•-]?\s*(\d+)\s+rotas\b/i);if(dm)detectedDate=dm[1];if(ct)expected=Number(ct[1]);
  const lines=[];for(const i of items.slice().sort((a,b)=>b.y-a.y||a.x-b.x)){let l=lines.find(l=>Math.abs(l.y-i.y)<1.6);if(!l){l={y:i.y,items:[]};lines.push(l)}l.items.push(i)}
  const cell=(l,lo,hi)=>l.items.filter(i=>i.x>=lo&&i.x<hi).sort((a,b)=>a.x-b.x).map(i=>i.str).join(' ');
  function anchors(official){
   const oc=official?[.045,.114]:[.008,.065],nc=official?[.135,.205]:[.065,.12],out=[];
   for(const l of lines){
    let om=compact(cell(l,...oc)).match(oldRx),nm=compact(cell(l,...nc)).match(newRx);
    if(!om||!nm){
     const left=cell(l,oc[0],nc[1]).replace(/\s*_\s*/g,'_').replace(/([A-Z])\s+(?=\d)/gi,'$1');
     const pair=left.match(new RegExp('^('+shifts+')[_-]([A-Z]{1,4}\\d{1,4}[A-Z]?)\\s+(?:('+shifts+')\\s+)?([A-Z]{1,4}\\d{1,4}[A-Z]?)[_-]('+shifts+')(?:\\s|$)','i'));
     if(pair){om=[pair[0],pair[1],pair[2]];nm=[pair[0],pair[4],pair[5]]}
    }
    if(om&&nm&&cycle(om[1])===cycle(nm[2]))out.push({y:l.y,originalCode:compact(om[2]),code:compact(nm[1]),sourceCycle:cycle(om[1])});
   }
   return out.sort((a,b)=>b.y-a.y);
  }
  const oa=anchors(true),ob=anchors(false),official=oa.length>ob.length||(oa.length===ob.length&&/roteiriza/i.test(plain)),rows=official?oa:ob;
  if(!rows.length){pageCounts.push(0);warnings.push('Página '+(pi+1)+': não foram reconhecidas as colunas de rota.');continue}
  pageCounts.push(rows.length);
  // PDF.js sometimes places the last spaced glyphs of a city over the
  // neighborhood column. Keep them with their original text run.
  if(!official)for(let j=1;j<items.length;j++){
   const prev=items[j-1],x=items[j];
   if(x.x>=.215&&x.x<.255&&prev.x>=.12&&prev.x<.215&&Math.abs(prev.y-x.y)<.7&&
      /^(?:\p{L}\s*){1,3}$/u.test(x.str)&&/\b\w \w\b/.test(prev.str)&&
      items.some(y=>y!==x&&y.x>=.215&&y.x<.359&&y.str.length>4&&Math.abs(y.y-x.y)<5)){
    x.x=.2149;
   }
  }
  // A printed PDF can continue the final route of page N on page N+1.
  // Preserve its remaining city, neighborhood and modal text above the next route.
  if(pi>0&&result.length&&result[result.length-1].page===pi&&rows.length&&!official){
   const firstY=rows[0].y;
   const continuation=items.filter(x=>x.y>firstY+14&&x.y<firstY+33);
   for(const [field,lo,hi] of [['cityText',.12,.215],['neighborhoodText',.215,.359],['modal',.359,.440]]){
    const more=clean(continuation.filter(x=>x.x>=lo&&x.x<hi).sort((a,b)=>b.y-a.y||a.x-b.x).map(x=>x.str).join(' '));
    const headings={cityText:/^(?:cidade|cidade\s*\/\s*regi[aã]o)$/i,neighborhoodText:/^bairros?$/i,modal:/^(?:modal|ve[ií]culo)$/i};
    if(more&&!headings[field].test(more))result[result.length-1][field]=clean((result[result.length-1][field]||'')+' '+more);
   }
  }
  const layout=official?'oficial':'planejamento',plateBand=x=>x.x>=.699&&x.x<.758;
  const plateHeader=x=>/^PLACA(?:D[OE]VE[IÍ]CULO)?$/.test(compact(x.str));
  // Official dashboards put stops/occupancy in the legacy plate band.
  // Only a real plate heading establishes that column; a valid legacy plan
  // plate can still be recovered from older exports without a text heading.
  if(items.some(x=>x.y>rows[0].y&&plateBand(x)&&plateHeader(x)))plateLayouts.add(layout);
  const explicitPlate=plateLayouts.has(layout);
  layouts.add(layout);
  // Wrapped neighborhood and bulky descriptions can cross the midpoint
  // between consecutive route codes. Associate the paragraph as a whole.
  function paragraphs(lo,hi){
   const out=rows.map(()=>[]),groups=[];
   if(official||!rows.length)return out;
   const spans=items.filter(x=>x.x>=lo&&x.x<hi&&x.y<=rows[0].y+14&&x.y>=rows.at(-1).y-42)
    .sort((a,b)=>Math.abs(a.y-b.y)<.8?a.x-b.x:b.y-a.y);
   for(const x of spans){
    if(!groups.length||groups.at(-1).at(-1).y-x.y>11)groups.push([]);
    groups.at(-1).push(x);
   }
   for(const g of groups){
    const mid=(g[0].y+g.at(-1).y)/2;
    const i=rows.reduce((best,r,i)=>Math.abs(r.y-mid)<Math.abs(rows[best].y-mid)?i:best,0);
    if(Math.abs(rows[i].y-mid)<=Math.max(14,(g[0].y-g.at(-1).y)/2+16))out[i].push(...g.map(x=>x.str));
   }
   return out;
  }
  const neighborhoods=paragraphs(.215,.359),bulk=paragraphs(.85,1);
  const cb=official?[.215,.284]:[.533,.568],mb=official?[.285,.391]:[.359,.440];
  for(let i=0;i<rows.length;i++){
   const r=rows[i],above=i?(rows[i-1].y+r.y)/2:r.y+14,below=i+1<rows.length?(r.y+rows[i+1].y)/2:r.y-14;
   const inBand=x=>x.y<=above&&x.y>below;
   const sorted=(a,b)=>Math.abs(b.y-a.y)<.8?a.x-b.x:b.y-a.y;
   const cl=items.filter(x=>x.x>=cb[0]&&x.x<cb[1]&&inBand(x)&&Math.abs(x.y-r.y)<=5&&/^[\d\s;,/+]+$/.test(x.str)).sort(sorted).map(x=>x.str).join('').replace(/\s+/g,'');
   const numbers=/^\d{1,2}(?:[;,/+]\d{1,2})*$/.test(cl)?cl.match(/\d+/g).map(Number):[];
   const regionIds=[...new Set(numbers.map(n=>'g'+n).filter(id=>known.has(id)))];
   const modal=clean(items.filter(x=>x.x>=mb[0]&&x.x<mb[1]&&inBand(x)&&Math.abs(x.y-r.y)<=13&&!/^(?:modal|ve[ií]culo)$/i.test(x.str)).sort(sorted).map(x=>x.str).join(' '));
   if(!regionIds.length||numbers.some(n=>!known.has('g'+n)))warnings.push(r.code+': cluster não reconhecido.');
   if(!modal)warnings.push(r.code+': veículo indicado não reconhecido.');
   const cityText=official?'':clean(items.filter(x=>x.x>=.12&&x.x<.215&&inBand(x)).sort(sorted).map(x=>x.str).join(' ')).replace(/[\u0000-\u001f]/g,'');
   const neighborhoodText=clean(neighborhoods[i].join(' '));
   // Plate occupies a separate column. Wrapped SDD plates must be joined before matching driver records.
   const plateRaw=official&&!explicitPlate?'':items.filter(x=>plateBand(x)&&!plateHeader(x)&&inBand(x)&&Math.abs(x.y-r.y)<=14).sort((a,b)=>b.y-a.y||a.x-b.x).map(x=>x.str).join('').replace(/\s+/g,'').toUpperCase().replace(/^SDD[-\s]*/,'');
   const plate=/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(plateRaw)?plateRaw:'';
   if(explicitPlate&&plateRaw&&plateRaw!=='-'&&plateRaw!=='—'&&!plate)warnings.push(r.code+': placa ilegível ('+plateRaw.slice(0,20)+').');
   const externalId=clean(items.filter(x=>x.x>=.755&&x.x<.85&&inBand(x)).sort((a,b)=>b.y-a.y||a.x-b.x).map(x=>x.str).join(' ')).match(/\bID\s*(\d+)\b/i)?.[1]||'';
   const driverName=official?'':clean(items.filter(x=>x.x>=.755&&x.x<.85&&inBand(x)).sort(sorted).map(x=>x.str).join(' ')).replace(/\bID\s*\d+\b/gi,'').replace(/^(?:[-—]+|não informado|sem motorista)$/i,'').trim();
   // Only use the numbered columns under the planning headers.
   const count=(lo,hi,label)=>{
    if(official||!items.some(x=>x.y>rows[0].y&&x.x>=lo&&x.x<hi&&label.test(compact(x.str))))return;
    const cells=items.filter(x=>x.x>=lo&&x.x<hi&&inBand(x)&&Math.abs(x.y-r.y)<=5);
    if(cells.length===1&&/^\d{1,4}$/.test(cells[0].str))return Number(cells[0].str);
   };
   const stops=count(.628,.668,/^PARAD/),commercial=count(.568,.6,/^COM$/);
   const header=(lo,hi,label)=>!official&&items.some(x=>x.y>rows[0].y&&x.x>=lo&&x.x<hi&&label.test(compact(x.str)));
   const textCell=(lo,hi,label)=>header(lo,hi,label)?clean(items.filter(x=>x.x>=lo&&x.x<hi&&inBand(x)).sort(sorted).map(x=>x.str).join(' ')):'';
   const routeType=textCell(.44,.50,/^TIPO/),volumeM3=textCell(.5,.533,/^M[³3]/);
   const bulkyText=header(.85,1,/^BULK/)?clean(bulk[i].join(' ')):'';
   const residential=count(.6,.628,/^RES$/),packages=count(.668,.699,/^PKGS$/);
   result.push({...r,routeType,volumeM3,bulkyText,residential,packages,stops,commercial,regionIds,modal,driverName,plate,externalDriverId:externalId,cityText,neighborhoodText,source:r.sourceCycle+'_'+r.originalCode+' | '+r.code+'_'+r.sourceCycle+' | '+cl+' | '+modal,clusters:numbers,page:pi+1});
  }
  const originalCount=lines.filter(l=>oldRx.test(compact(cell(l,official?.045:.008,official?.114:.065)))).length;if(originalCount>rows.length)warnings.push('Página '+(pi+1)+': '+(originalCount-rows.length)+' rotas sem correspondência.');
 }
 if(expected&&expected!==result.length)warnings.push('O documento informa '+expected+' rotas; foram reconhecidas '+result.length+'.');
 return {rows:result,layout:layouts.size===1?[...layouts][0]:layouts.size?'misto':'',date:detectedDate,warnings,expectedCount:expected||result.length,pageCount:pages.length,pageCounts};
}

function comparePlanReaders(primary,secondary){
 if(!primary?.rows?.length)return secondary||primary;
 if(!secondary?.rows?.length)return primary;
 const clean=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/\s+/g,' ').trim();
 const identity=r=>clean(r.sourceCycle)+'|'+clean(r.code);
 const quality=p=>{
  const rows=p.rows||[],expected=Number(p.expectedCount)||0;
  const ids=rows.map(identity);
  let score=rows.length*5+(expected&&rows.length===expected?250:expected?-300:0)
   +rows.filter(r=>r.modal).length*2+rows.filter(r=>(r.regionIds||[]).length).length*2
   +rows.filter(r=>r.plate).length+rows.filter(r=>r.cityText).length
   -((p.warnings||[]).length*3);
  score-=(ids.length-new Set(ids).size)*75;
  if(p.pageCount&&p.pageCounts?.length===p.pageCount&&p.pageCounts.some(n=>!n))score-=100;
  return score;
 };
 const a=quality(primary),b=quality(secondary),winner=a>=b?primary:secondary,other=a>=b?secondary:primary;
 // A single generic-scale reader cannot overrule the dedicated planning reader.
 if(winner.layout!=='planejamento'&&other.layout==='planejamento')return comparePlanReaders(other,{rows:[]});
 const out={...winner,rows:winner.rows.map(r=>({...r})),warnings:[...(winner.warnings||[])]};
 const warn=s=>{if(!out.warnings.includes(s))out.warnings.push(s)};
 const one=new Set(primary.rows.map(identity)),two=new Set(secondary.rows.map(identity));
 const difference=[...one].filter(x=>!two.has(x)).concat([...two].filter(x=>!one.has(x)));
 if(difference.length)warn('Os dois leitores discordaram em '+difference.length+' código(s) de rota. Confira os códigos na prévia antes de salvar.');
 const index=new Map(other.rows.map(r=>[identity(r),r]));
 let mismatched=0,individualWarnings=0;
 const fieldNames={cityText:'cidade',neighborhoodText:'bairros',modal:'modal',plate:'placa',driverName:'motorista'};
 for(const row of out.rows){
  const same=index.get(identity(row));if(!same)continue;
  for(const field of ['cityText','neighborhoodText','modal','plate','driverName']){
   const locality=field==='cityText'||field==='neighborhoodText';
   const localityKey=s=>/^[-–—]+$/.test(s)?'':s;
   const fieldKey=s=>locality?localityKey(clean(s)):clean(s);
   const lhs=fieldKey(row[field]),rhs=fieldKey(same[field]);
   if(!lhs&&rhs){row[field]=same[field];continue}
   if(locality&&!lhs&&!rhs){row[field]='';continue}
   if(locality&&lhs&&rhs&&lhs!==rhs&&lhs.replace(/\s/g,'')===rhs.replace(/\s/g,'')){
    // PDF.js may emit words as separate glyphs. Keep the readable spelling
    // only when all non-space characters match, never hide a different locality.
    const fragments=s=>(s.match(/(?:^|[^A-Z0-9])(?:[A-Z0-9] +){2,}[A-Z0-9](?=$|[^A-Z0-9])/g)||[]).length;
    if(fragments(lhs)>fragments(rhs))row[field]=same[field];
    if(fragments(lhs)||fragments(rhs))continue;
   }
   if(lhs&&rhs&&lhs!==rhs){
    mismatched++;
    if(individualWarnings<12){warn('Rota '+row.code+': conferir '+fieldNames[field]+' (leituras diferentes).');individualWarnings++}
   }
  }
  if((!row.regionIds||!row.regionIds.length)&&same.regionIds?.length)row.regionIds=[...same.regionIds];
  for(const k of ['routeType','volumeM3','bulkyText'])if(!row[k]&&same[k])row[k]=same[k];
  for(const k of ['stops','commercial','residential','packages']){
   if(row[k]==null)row[k]=same[k];
   else if(same[k]!=null&&same[k]!==row[k]){delete row[k];warn('Rota '+row.code+': confira as quantidades do PDF.')}
  }
  if((!row.clusters||!row.clusters.length)&&same.clusters?.length)row.clusters=[...same.clusters];
 }
 if(mismatched)warn('Os leitores discordaram em '+mismatched+' campo(s), incluindo destinos, veículos ou placas. Revise os campos sinalizados antes de importar.');
 out.reader='comparacao-gratuita';
 return out;
}
function scaleRegions(text,regions){
 const key=x=>norm(x).replace(/[‐‑‒–—−]/g,'-').replace(/\s*\(\s*\d+\s*\)/g,'').replace(/\b(?:cluster|regiao|municipio|cidade|bairro|localidade|distrito)\s*:\s*/g,'').replace(/[.!?]+$/g,'').replace(/\s+/g,' ').trim();
 const map=new Map(),active=new Set(regions.map(r=>r.id));
 const add=(name,id)=>{const k=key(name);if(k&&active.has(id)&&!map.has(k))map.set(k,id)};
 for(const r of regions){add(r.name,r.id);if(r.whatsapp)add(r.whatsapp,r.id)}
 for(const [id,...labels] of aliases)for(const l of labels)add(l,id);
 const localities={
  g1:['travessao','travessão','dores de macabu','tres vendas','três vendas','santo amaro de campos','santo amaro','santo amaro dos campos','conselheiro josino','santa maria de campos','santa maria','santo eduardo','tocos','guarus de campos','parque aeroporto de campos','ibitioca','ibitioca de campos','mussurepe','mussurepe de campos','baixada campista','sao sebastiao de campos','são sebastião de campos','campo novo de campos','saturnino braga','sao martinho','são martinho','sao benedito de campos','são benedito de campos','campo limpo','caxeta','morro do coco de campos'],
  g2:['guarus','jardim carioca','parque guarus','parque santa rosa','parque alvorada','parque calabouco','parque eldorado','custodopolis','custodópolis','parque sao silvestre','parque são silvestre'],
  g3:['atafona','grussai','grussaí','sao joao da barra','são joão da barra','sao joaquim de sao joao da barra'],
  g4:['sao francisco de itabapoana','são francisco de itabapoana','sao francisco do itabapoana','barra do itabapoana','gargaú','gargau','travessao de barra'],
  g6:['sao joaquim','são joaquim'],
  g10:['baixada','baixada dos goytacazes'],
  g12:['morro do coco'],
  g16:['quissama','quissamã','barra do furado','barra do furado quissama'],
  g17:['conceicao de macabu','conceição de macabu'],
  g18:['macae','macaé','lagomar','parque aeroporto','cavaleiros','ajuda de macae','ajuda de macaé']
 };
 for(const [id,names] of Object.entries(localities))for(const n of names)add(n,id);
 const ids=[],unknown=[];
 for(const raw of String(text||'').split(/\s*[/;,+\n]\s*/).filter(Boolean)){
  const k=key(raw).replace(/\s+\+\d+$/,'').trim();
  if(!k||/^\d+$/.test(k))continue;
  let id=map.get(k);
  if(!id){
   // Allow a known locality followed by a count, not an arbitrary fuzzy match.
   const withoutCount=k.replace(/\s+\d+$/,'');
   id=map.get(withoutCount);
  }
  if(id){if(!ids.includes(id))ids.push(id)}
  else unknown.push(raw.trim());
 }
 return {regionIds:ids,unknown};
}
function matchScaleDriver(name,drivers,context={}){
 const tokens=x=>norm(x).replace(/\s+[-–—]\s+(?:vuc|hr|pp|van|utilitario)\b.*$/,'').replace(/[^a-z0-9 ]/g,' ').split(/\s+/).filter(t=>t&&!['de','da','do','das','dos','e'].includes(t));
 const n=tokens(name).map(t=>({valdeni:'valdirnei',valdenir:'valdirnei'})[t]||t);if(!n.length)return null;
 const exact=drivers.filter(d=>[d.name,d.nick].some(x=>x&&tokens(x).join(' ')===n.join(' ')));
 if(exact.length===1)return exact[0].id;
 if(exact.length>1)return exact.find(d=>d.id===context.driverId)?.id||null;
 if(n.length<2){const matches=drivers.filter(d=>!d.inactive&&[d.name,d.nick].some(x=>tokens(x).includes(n[0])));if(matches.length===1)return matches[0].id;if(matches.length)return null;const near=drivers.filter(d=>[d.name,d.nick].some(x=>tokens(x).some(t=>n[0].length>=5&&t.startsWith(n[0])&&t.length-n[0].length<=2)));return near.length===1?near[0].id:null;}
 const candidates=drivers.filter(d=>[d.name,d.nick].some(x=>{const t=tokens(x);return t.length>=n.length&&n.every((v,i)=>n.indexOf(v)<i||t.filter(w=>w===v).length>=n.filter(w=>w===v).length)}));
 if(candidates.length)return candidates.length===1?candidates[0].id:candidates.find(d=>d.id===context.driverId)?.id||null;
 const aliases={'valdeni':'valdirnei','valdenir':'valdirnei'};const mapped=n.map(t=>aliases[t]||t);const near=drivers.filter(d=>[d.name,d.nick].some(x=>mapped.every(t=>tokens(x).includes(t))));return near.length===1?near[0].id:null;
}
function matchScaleRoute(row,routes,context={}){
 const code=x=>norm(x).replace(/^(?:cpm|am1?|pm1?|sd1?)[_-]/,'').replace(/[_-](?:cpm|am1?|pm1?|sd1?)$/,'').replace(/\s/g,'');
 // Only the effective ("Nova rota") code identifies an operational route.
 // "Rota" / originalCode is provenance and must never match a different route.
 const effective=code(row.newCode||row.code||'');
 const pool=routes.filter(r=>r.date===context.date&&r.shiftId===context.shiftId&&r.status!=='cancelled');
 const exact=effective?pool.filter(r=>[r.code,r.planNewCode].filter(Boolean).some(x=>code(x)===effective)):[];
 if(exact.length===1)return {id:exact[0].id,kind:'code'};
 if(exact.length>1)return {id:'',kind:'ambiguous',ids:exact.map(r=>r.id)};
 const regions=[...new Set(row.regionIds||[])].sort().join('|');
 const family=x=>{const n=norm(x);return /utilit|fiorino/.test(n)?'util':/\bvan/.test(n)?'van':/\bvuc|\bhr\b/.test(n)?'vuc':/passeio|carro/.test(n)?'car':/\bmoto/.test(n)?'moto':''};
 const m=family(row.modal);
 if(!regions||!m)return {id:'',kind:'new'};
 const compatible=pool.filter(r=>!terminal(r.status)&&(!r.driverId||r.driverId===row.driverId)&&[...new Set(r.regionIds||[])].sort().join('|')===regions&&family(r.planModal||r.modalName)===m);
 return compatible.length===1?{id:compatible[0].id,kind:'suggested'}:compatible.length>1?{id:'',kind:'ambiguous',ids:compatible.map(r=>r.id)}:{id:'',kind:'new'};
}
function parseScalePages(pages,regions){
 const rows=[],warnings=[];let date='',sourceCycle='',modal='',header=null,pending=null;
 const clean=x=>String(x||'').replace(/[\u0000\u200b-\u200f]/g,'').replace(/\s+/g,' ').trim(),k=x=>norm(x).replace(/\s+/g,' ');
 const dateRx=/\b(\d{2})[\/.-](\d{2})[\/.-](20\d{2})\b/,isoRx=/\b(20\d{2})[-/](\d{2})[-/](\d{2})\b/;
 const cycleRx=/\b(?:escala|ciclo|expedicao)\s*[:\-–—]?\s*(CPM|AM1|PM1|SD1|AM|PM|SD)\b/i;
 const codeRx=/^(?:(CPM|AM1|PM1|SD1|AM|PM|SD)[_-])?([A-Z]{1,4}\d{1,4}[A-Z]?)(?:[_-](CPM|AM1|PM1|SD1|AM|PM|SD))?$/i;
 const cycle=x=>({AM:'AM1',PM:'PM1',SD:'SD1'}[String(x).toUpperCase()]||String(x).toUpperCase());
 const types=[
 ['driver',/^(?:motoristas?|drivers?|condutores?|nome(?: completo)?(?: do| da| de)? motorista|nome do condutor)$/],
 ['code',/^(?:codigo(?: da| de)? rota|cod(?:igo)?|id da rota|rota nova|nova rota|rota original|identificador|numero da rota|n rota|rota)$/],
 ['region',/^(?:cidade(?:s)?|regiao(?:es)?|destino(?:s)?|municipio(?:s)?|localidade(?:s)?|area|bairro(?:s)?|rota destino)$/],
 ['modal',/^(?:modal|tipo(?: de veiculo)?|veiculo|categoria do veiculo)$/],
 ['status',/^(?:status|situacao)$/],
 ['cycle',/^(?:ciclo|turno|escala)$/],
 ['wave',/^(?:onda|wave|numero da onda)$/],
 ['vaga',/^(?:vaga|doca|posicao|numero da vaga|box)$/],
 ['plate',/^(?:placa|placa do veiculo)$/],
 ['neighborhood',/^(?:bairro(?:s)?|localidades|distritos)$/],
 ['notes',/^(?:observacao|observacoes|obs|comentario|comentarios)$/]
 ];
 const classify=s=>{const label=k(s).trim();if(/^(?:cidade(?:s)?|regiao(?:es)?|destino(?:s)?|municipio(?:s)?|localidade(?:s)?)(?:\s*[/|–—-]\s*|\s+e\s+|\s+)(?:cidade(?:s)?|regiao(?:es)?|destino(?:s)?|municipio(?:s)?|localidade(?:s)?)$/.test(label))return 'region';return types.find(([,rx])=>rx.test(label))?.[0]||'';};
 for(let pi=0;pi<pages.length;pi++){
  const p=pages[pi],lines=[],width=Number(p.width)||1;
  for(const i of (p.items||[]).filter(i=>i.transform&&clean(i.str)).map(i=>({str:clean(i.str),x:i.transform[4]/width,y:i.transform[5]})).sort((a,b)=>b.y-a.y||a.x-b.x)){let l=lines.find(l=>Math.abs(l.y-i.y)<2);if(!l){l={y:i.y,items:[]};lines.push(l)}l.items.push(i)}
  for(const l of lines){
   const cells=l.items.sort((a,b)=>a.x-b.x),line=cells.map(c=>c.str).join(' '),n=k(line),dm=line.match(dateRx),im=line.match(isoRx),cm=n.match(cycleRx);
   if(cm)sourceCycle=cycle(cm[1]);if(dm&&!date)date=dm[3]+'-'+dm[2]+'-'+dm[1];if(im&&!date)date=im[1]+'-'+im[2]+'-'+im[3];
   if(/^(?:utilitarios?|vans?|vuc(?:s)?|passeio|veiculos? de passeio|motos?|utilitario tks|van tks|van frota|vuc hr|vuc pp)$/.test(n)){modal=line;pending=null;continue}
   // Discover headers by meaning, not absolute position. Repeated headers may appear anywhere.
   const identified=cells.map(c=>({type:classify(c.str),x:c.x})).filter(c=>c.type);
   const unique=new Map();for(const item of identified)if(!unique.has(item.type))unique.set(item.type,item);
   // The three-column dispatch sheet labels its code as VEÍCULO and its destination as ROTA.
   if(sourceCycle&&modal&&cells.length===3&&cells.map(c=>k(c.str)).join('|')==='veiculo|rota|motorista'){
    header=cells.map((c,i)=>({type:['code','region','driver'][i],x:c.x}));
    pending=null;
    continue;
   }
   if(unique.has('driver')&&unique.has('code')&&unique.has('region')&&unique.size>=3){
    header=[...unique.values()].sort((a,b)=>a.x-b.x);
    continue;
   }
   // Headerless scales: one route per line or route/name followed by destination.
   // Preserve the dedicated tabular reader when a real header is present.
   if(!header){
    const plain=line.replace(/^[^\p{L}\p{N}]+/u,'').replace(/\*+/g,'').trim();
    const heading=k(plain).replace(/\s*[-–—·:]\s*\d+.*$/,'').replace(/\s*\(\d+\)\s*$/,'').trim();
    if(/^(?:utilitarios?(?: frota| tks)?|vans?|vuc(?:s)?|passeio|veiculos? de passeio|motos?)$/.test(heading)){modal=plain;pending=null;continue}
    const m=plain.match(/^((?:(?:CPM|AM1?|PM1?|SD1?)[_-])?[A-Z]{1,4}\d{1,4}[A-Z]?(?:[_-](?:CPM|AM1?|PM1?|SD1?))?)\s*(?:[-–—:]\s*|\s+)(.+)$/i);
    if(m){
     const codeMatch=m[1].match(codeRx);
     if(!codeMatch)continue;
     const parts=m[2].split(/\s+[-–—]\s+|\s*[|]\s*/).map(x=>x.trim()).filter(Boolean);
     const c=codeMatch[2].toUpperCase(),cy=cycle(codeMatch[1]||codeMatch[3]||sourceCycle||'');
     const row={code:c,originalCode:'',sourceCycle:cy,regionIds:[],regionText:'',unknownRegions:[],modal,driverName:'',wave:'',vaga:'',plate:'',neighborhoodText:'',notes:'',documentStatus:'',source:line,page:pi+1};
     if(parts.length>=2){
      const first=scaleRegions(parts[0],regions),last=scaleRegions(parts.slice(1).join(' - '),regions);
      if(!first.regionIds.length&&last.regionIds.length){row.driverName=parts[0];row.regionText=parts.slice(1).join(' - ')}
      else{row.regionText=parts[0];row.driverName=parts.slice(1).join(' - ')}
     }else row.driverName=parts[0]||'';
     rows.push(row);pending=row;continue;
    }
    if(pending&&!pending.regionText&&plain&&/\p{L}/u.test(plain)&&!dm&&!im&&!cm&&!/^(?:pagina|escala|expedicao|decargo|total|rota|motorista)\b/i.test(k(plain))){
     pending.regionText=plain;pending.source+=' / '+line;pending=null;
    }
    continue;
   }
   // Associate text with the closest header start; boundaries are halfway between columns.
   const val={};for(const c of cells){
    let best=0,distance=Infinity;
    for(let j=0;j<header.length;j++){
     const left=j? (header[j-1].x+header[j].x)/2:-Infinity;
     const right=j+1<header.length?(header[j].x+header[j+1].x)/2:Infinity;
     if(c.x>=left&&c.x<right){best=j;break}
     const d=Math.abs(c.x-header[j].x);if(d<distance){distance=d;best=j}
    }
    const type=header[best].type;val[type]=(val[type]?val[type]+' ':'')+c.str;
   }
   const match=String(val.code||'').replace(/\s+/g,'').match(codeRx);
   if(!match){if(val.driver&&val.region&&/\p{L}/u.test(val.driver))warnings.push('Página '+(pi+1)+': linha com motorista sem código de rota reconhecido: '+line.slice(0,100));continue}
   const c=match[2].toUpperCase(),cy=cycle(match[1]||match[3]||val.cycle||sourceCycle||'');
   if(!val.driver||!/\p{L}/u.test(val.driver))warnings.push('Página '+(pi+1)+', rota '+c+': motorista não identificado.');
   if(!val.region)warnings.push('Página '+(pi+1)+', rota '+c+': destino não identificado.');
   const mapped=scaleRegions(val.region||'',regions);
   if(mapped.unknown.length)warnings.push(c+': região não reconhecida: '+mapped.unknown.join(', '));
   const statusText=k(val.status),documentStatus=/^(?:finalizou(?: rota)?|finalizada|concluida|concluido)$/.test(statusText)?'done':statusText==='rts'?'rts':'';
   rows.push({code:c,originalCode:'',sourceCycle:cy,regionIds:mapped.regionIds,regionText:val.region||'',unknownRegions:mapped.unknown,modal:val.modal||modal,driverName:val.driver||'',wave:val.wave||'',vaga:val.vaga||'',plate:val.plate||'',neighborhoodText:val.neighborhood||'',notes:val.notes||'',documentStatus,source:line,page:pi+1});
  }
 }
 for(const row of rows){if(!row.regionIds.length&&row.regionText){const mapped=scaleRegions(row.regionText,regions);row.regionIds=mapped.regionIds;row.unknownRegions=mapped.unknown;if(mapped.unknown.length&&!warnings.some(w=>w.startsWith(row.code+': região')))warnings.push(row.code+': região não reconhecida: '+mapped.unknown.join(', '));}if(!row.regionText&&!warnings.some(w=>w.includes('rota '+row.code+': destino')))warnings.push('Rota '+row.code+': destino não identificado.');}
 return {rows,layout:'escala',date,warnings};
}
function auditChanges(before,after){
 const list=[],types={drivers:'Motorista',modals:'Modal',helpers:'Ajudante',regions:'Região',shifts:'Ciclo',statuses:'Status',routes:'Rota',folgas:'Folga',settings:'Configuração'};
 const sanitize=x=>{if(x===undefined)return null;return clone(x)};
 const fields=(a,b)=>[...new Set([...Object.keys(a||{}),...Object.keys(b||{})])].filter(k=>!['updatedAt','events'].includes(k)&&!equal(a?.[k],b?.[k]));
 const name=(k,x,id)=>k==='routes'?(x?.code||'Vaga')+' · '+(x?.shiftName||x?.shiftId||'')+' · '+(x?.date||''):k==='folgas'?(after?.drivers?.find(d=>d.id===x?.driverId)?.name||before?.drivers?.find(d=>d.id===x?.driverId)?.name||x?.driverId||'Driver')+' · '+(x?.date||''):x?.name||id;
 for(const k of collections){const a=new Map((before?.[k]||[]).map(x=>[x.id,x])),b=new Map((after?.[k]||[]).map(x=>[x.id,x]));for(const id of new Set([...a.keys(),...b.keys()])){const x=a.get(id),y=b.get(id),changed=fields(x,y);const eventChanged=!equal(x?.events,y?.events);if(!x||!y||changed.length||eventChanged)list.push({entity:k,id,label:types[k]+' · '+name(k,y||x,id),action:!x?'Criação':!y?'Exclusão':'Alteração',fields:changed.length?changed:eventChanged?['events']:[],before:sanitize(x),after:sanitize(y)})}}
 for(const k of new Set([...Object.keys(before?.settings||{}),...Object.keys(after?.settings||{})]))if(!equal(before?.settings?.[k],after?.settings?.[k]))list.push({entity:'settings',id:k,label:'Configuração · '+k,action:'Alteração',fields:[k],before:sanitize(before?.settings?.[k]),after:sanitize(after?.settings?.[k])});
 if(!equal(before?.backupLog,after?.backupLog)&&after?.backupLog?.length>(before?.backupLog?.length||0))list.push({entity:'backup',id:'backup',label:'Importação de backup',action:'Importação',fields:[],before:null,after:sanitize(after.backupLog.slice(before?.backupLog?.length||0))});
 return list;
}
 return {auditChanges,recordEdits,version,combineVersions,mergeTimed,validate,merge,clean,equal,parsePlan,parseDecargoPages,parseScalePages,comparePlanReaders,scaleRegions,matchScaleDriver,matchScaleRoute,rowsFromTextItems,terminal,collections};
});
