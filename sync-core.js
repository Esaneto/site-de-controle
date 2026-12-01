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
  const ids=k=>new Set(d[k].map(x=>x.id)),drivers=ids('drivers'),shifts=ids('shifts'),statuses=ids('statuses'),off=new Set(),active=new Set(),plates=new Set(),codes=new Set();
  for(const s of ['assigned','arrived','loading','out','late','done','rts','vacant','free','cancelled','folga','inactive','blocked'])if(!statuses.has(s))throw Error('Status obrigatório ausente: '+s);
  for(const f of d.folgas){const key=f.driverId+'|'+f.date;if(!drivers.has(f.driverId)||!/^\d{4}-\d{2}-\d{2}$/.test(f.date)||off.has(key))throw Error('Folga inválida ou duplicada.');off.add(key)}
  for(const r of d.routes){
   if(!Array.isArray(r.regionIds)||!Array.isArray(r.regionNames)||!Array.isArray(r.events)||!shifts.has(r.shiftId)||!statuses.has(r.status)||!/^\d{4}-\d{2}-\d{2}$/.test(r.date)||r.driverId&&!drivers.has(r.driverId))throw Error('Rota inválida: '+(r.code||r.id));
   if(r.code&&r.status!=='cancelled'){const k=r.date+'|'+r.shiftId+'|'+norm(r.code);if(codes.has(k))throw Error('Rota duplicada: '+r.code);codes.add(k)}
   if(r.driverId&&!terminal(r.status)){const dr=d.drivers.find(x=>x.id===r.driverId),p=plate(r.plate??dr.plate);if(active.has(r.driverId))throw Error('Motorista em duas rotas ativas: '+dr.name);if(off.has(r.driverId+'|'+r.date))throw Error('Motorista de folga: '+dr.name);if(!dr.active)throw Error('Motorista inativo: '+dr.name);if(dr.blocked)throw Error('Veículo bloqueado de '+dr.name);if(p!==plate(dr.plate))throw Error('Veículo alterado durante atribuição: '+dr.name);if(p&&plates.has(p))throw Error('Placa em duas rotas ativas: '+p.toUpperCase());active.add(r.driverId);if(p)plates.add(p)}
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
 const known=new Set(regions.map(r=>r.id)),result=[],warnings=[];let detectedDate='',layout='';
 const shifts='CPM|AM1|PM1|SD1|AM|PM|SD';
 const originalRx=new RegExp('^('+shifts+')[_-]([A-Z]{1,4}\\d{1,4}[A-Z]?)$','i');
 const newRx=new RegExp('^([A-Z]{1,4}\\d{1,4}[A-Z]?)[_-]('+shifts+')$','i');
 const cycle=s=>({AM:'AM1',PM:'PM1',SD:'SD1'}[s.toUpperCase()]||s.toUpperCase());
 const compact=s=>String(s||'').replace(/\u0000/g,'').replace(/\s+/g,'').toUpperCase();
 const normalize=s=>String(s||'').replace(/\u0000/g,'').replace(/\s+/g,' ').trim().normalize('NFC');
 for(let pageIndex=0;pageIndex<pages.length;pageIndex++){
  const p=pages[pageIndex],w=Number(p.width),h=Number(p.height);if(!(w>0&&h>0))continue;
  const items=p.items.filter(i=>i.str&&i.transform&&normalize(i.str)).map(i=>({str:normalize(i.str),x:i.transform[4]/w,y:i.transform[5],width:(Number(i.width)||0)/w}));
  const plain=items.map(i=>i.str).join(' '),dateMatch=plain.match(/\bData\s*:\s*(20\d{2}-\d{2}-\d{2})\b/i);if(dateMatch)detectedDate=dateMatch[1];
  const old=items.map(i=>({...i,m:compact(i.str).match(originalRx)})).filter(i=>i.m&&i.x<.13);
  const newer=items.map(i=>({...i,m:compact(i.str).match(newRx)})).filter(i=>i.m&&i.x<.24);
  if(!old.length||!newer.length)continue;
  const official=newer.filter(i=>i.x>.13).length>newer.length/2;
  const kind=official?'oficial':'planejamento';if(layout&&layout!==kind)layout='misto';else if(!layout)layout=kind;
  const cb=official?[.215,.284]:[.533,.568],mb=official?[.285,.391]:[.359,.440];
  const rows=old.map(o=>{const n=newer.filter(n=>cycle(n.m[2])===cycle(o.m[1])&&Math.abs(n.y-o.y)<=Math.max(4,h*.012)).sort((a,b)=>Math.abs(a.y-o.y)-Math.abs(b.y-o.y))[0];return {o,n,y:o.y}}).filter(r=>r.n).sort((a,b)=>b.y-a.y);
  if(rows.length!==old.length)warnings.push('Página '+(pageIndex+1)+': '+(old.length-rows.length)+' códigos sem correspondência na coluna de rota.');
  for(let i=0;i<rows.length;i++){
   const a=rows[i],above=i?(rows[i-1].y+a.y)/2:a.y+(rows.length>1?Math.min(18,(a.y-rows[i+1].y)/2):12),below=i+1<rows.length?(a.y+rows[i+1].y)/2:a.y-(i?Math.min(18,(rows[i-1].y-a.y)/2):12);
   const inBand=x=>x.y<=above&&x.y>below;
   const clusterItems=items.filter(x=>x.x>=cb[0]&&x.x<cb[1]&&inBand(x)&&Math.abs(x.y-a.y)<=Math.max(4,h*.012)&&/^[\d\s;,/+]+$/.test(x.str)).sort((a,b)=>b.y-a.y||a.x-b.x);
   const clusterText=clusterItems.map(x=>x.str).join('').replace(/\s+/g,'');
   const numbers=/^\d{1,2}(?:[;,/+]\d{1,2})*$/.test(clusterText)?clusterText.match(/\d+/g).map(Number):[];
   const regionIds=[...new Set(numbers.map(n=>'g'+n).filter(id=>known.has(id)))];
   const modalItems=items.filter(x=>x.x>=mb[0]&&x.x<mb[1]&&inBand(x)&&Math.abs(x.y-a.y)<=Math.max(10,h*.025)&&!/^(?:modal|ve[ií]culo)$/i.test(x.str)).sort((a,b)=>Math.abs(b.y-a.y)<.8?a.x-b.x:b.y-a.y);
   const modal=normalize(modalItems.map(x=>x.str).join(' '));
   const code=a.n.m[1].toUpperCase(),originalCode=a.o.m[2].toUpperCase(),sourceCycle=cycle(a.o.m[1]);
   if(!regionIds.length||numbers.some(n=>!known.has('g'+n)))warnings.push(code+': confira o cluster/região.');
   if(!modal)warnings.push(code+': confira o veículo indicado.');
   result.push({code,originalCode,sourceCycle,regionIds,modal,source:normalize(a.o.str+' | '+a.n.str+' | '+clusterText+' | '+modal),clusters:numbers,page:pageIndex+1});
  }
 }
 return {rows:result,layout,date:detectedDate,warnings};
}
 return {validate,merge,clean,equal,parsePlan,parseDecargoPages,rowsFromTextItems,terminal,collections};
});
