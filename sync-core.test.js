'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),C=require('./sync-core');
const base=()=>({schema:1,settings:{},backupLog:[],drivers:[{id:'d',name:'Teste',active:true,plate:'ABC1234'},{id:'e',name:'Teste 2',active:true,plate:'ABC1234'}],modals:[],helpers:[],regions:Array.from({length:18},(_,i)=>({id:'g'+(i+1)})),shifts:[{id:'am1'},{id:'pm1'}],statuses:['assigned','arrived','loading','out','late','done','rts','vacant','free','cancelled','folga','inactive','blocked'].map(id=>({id,color:'#123456'})),routes:[],folgas:[]});
const r=(id,driverId='d',shiftId='am1')=>({id,code:id,date:'2026-12-01',shiftId,driverId,status:'assigned',plate:'ABC1234',regionIds:[],regionNames:[],events:[]});
test('mudanças independentes são combinadas',()=>{const b=base(),l=base(),n=base();l.settings.theme='light';n.settings.title='DECARGO';const m=C.merge(b,l,n);assert.equal(m.conflicts.length,0);assert.equal(m.state.settings.theme,'light');assert.equal(m.state.settings.title,'DECARGO')});
test('mesmo registro divergente exige escolha',()=>{const b=base(),l=base(),n=base();l.drivers[0].name='A';n.drivers[0].name='B';assert.equal(C.merge(b,l,n).conflicts.length,1);assert.equal(C.merge(b,l,n,{'drivers:d':'local'}).state.drivers[0].name,'A')});
test('permite o mesmo motorista em vários ciclos e rotas',()=>{const b=base(),l=base(),n=base();l.routes=[r('H1')];n.routes=[r('H2','d','pm1')];const m=C.merge(b,l,n);m.state.routes.push(r('H3'));assert.equal(C.validate(m.state),true);m.state.routes[0].status='rts';assert.equal(C.validate(m.state),true)});
test('placa compartilhada e folga não podem ser duplicadas',()=>{const d=base();d.routes=[r('H1'),r('H2','e')];assert.throws(()=>C.validate(d),/Placa/);d.routes.pop();d.folgas=[{id:'f',driverId:'d',date:'2026-12-01'}];assert.throws(()=>C.validate(d),/folga/)});
test('planejamento sintético: cluster, cidades, modal',()=>{const a=C.parsePlan(['H10 Cluster 15/18 VAN Bairro Centro','H25 Campos dos Goytacazes / Quissamã UTILITÁRIO','H3 Cluster 18 VUC'],base().regions);assert.equal(a.length,3);assert.deepEqual(a[0].regionIds,['g15','g18']);assert.deepEqual(a[1].regionIds,['g1','g16']);assert.equal(a[0].modal,'VAN')});

test('PDF real sintético: extração da tabela pelo PDF.js',async()=>{
 const lib=await import('pdfjs-dist/legacy/build/pdf.mjs');
 const cells=[['ROTA','CLUSTER','CIDADE','BAIRROS','MODAL'],['H10','15/18','Macae','Campos','VAN'],['H25','1/16','Campos','Centro','VUC PP']];
 const xs=[35,110,220,335,445];
 const stream=cells.map((row,i)=>row.map((v,j)=>'BT /F1 10 Tf 1 0 0 1 '+xs[j]+' '+(740-i*25)+' Tm ('+v+') Tj ET').join('\n')).join('\n')+'\n';
 const objs=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length '+Buffer.byteLength(stream)+' >>\nstream\n'+stream+'endstream'];
 let data='%PDF-1.4\n',offsets=[0];for(let i=0;i<objs.length;i++){offsets.push(Buffer.byteLength(data));data+=(i+1)+' 0 obj\n'+objs[i]+'\nendobj\n'}const xref=Buffer.byteLength(data);data+='xref\n0 '+(objs.length+1)+'\n0000000000 65535 f \n'+offsets.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+(objs.length+1)+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
 const doc=await lib.getDocument({data:new Uint8Array(Buffer.from(data)),isEvalSupported:false,disableFontFace:true,useSystemFonts:true}).promise;
 try{const page=await doc.getPage(1),lines=C.rowsFromTextItems((await page.getTextContent()).items),routes=C.parsePlan(lines,base().regions);assert.equal(routes.length,2,JSON.stringify(lines));assert.deepEqual(routes[0].regionIds,['g15','g18']);assert.equal(routes[0].modal,'VAN');assert.deepEqual(routes[1].regionIds,['g1','g16']);assert.equal(routes[1].modal,'VUC PP')}finally{await doc.destroy()}
});
test('rejeita veículo bloqueado e placa alterada durante atribuição',()=>{const d=base();d.routes=[r('H1')];d.drivers[0].blocked=true;assert.throws(()=>C.validate(d),/bloqueado/);d.drivers[0].blocked=false;d.drivers[0].plate='DEF4567';assert.throws(()=>C.validate(d),/alterado/)});

test('localidades de Campos no PDF, inclusive Santo Amaro, são reconhecidas',()=>{
 const regions=base().regions;
 for(const name of ['Santo Amaro','Santo Amaro de Campos','Mussurepe','Conselheiro Josino','Santo Eduardo','Santa Maria','Travessão','Dores de Macabu','Tocos']){
  const v=C.scaleRegions(name,regions);assert.deepEqual(v.regionIds,['g1'],name);assert.deepEqual(v.unknown,[],name);
 }
});
test('normaliza contagens, bairros e municípios misturados sem descartar destinos',()=>{
 const v=C.scaleRegions('Santo Amaro de Campos(30) / Mussurepe(8) / Quissamã(25) / Macaé(5) / Lagomar(2)',base().regions);
 assert.deepEqual(v.regionIds,['g1','g16','g18']);assert.deepEqual(v.unknown,[]);
});
test('localidade desconhecida continua sinalizada, sem classificação inventada',()=>{
 const v=C.scaleRegions('Santo Amaro / Localidade Inexistente',base().regions);
 assert.deepEqual(v.regionIds,['g1']);assert.deepEqual(v.unknown,['Localidade Inexistente']);
});

test('permite excluir cadastro mantendo histórico, folga e ajudante por ID antigo',()=>{
 const s=base();
 s.routes=[{...r('H1'),status:'done',driverName:'Teste 1'}];
 s.folgas=[{id:'f1',driverId:'d',date:'2026-12-02',driverName:'Teste 1'}];
 s.helpers=[{id:'h1',name:'Ajudante',driver:'d'}];
 s.drivers=s.drivers.filter(x=>x.id!=='d');
 assert.doesNotThrow(()=>C.validate(s));
 assert.equal(s.helpers[0].driver,'d');
 s.routes[0].status='out';
 assert.throws(()=>C.validate(s),/Rota inválida/);
});

test('Nova rota prevalece sobre rota antiga em correspondências',()=>{
 const routes=[
  {id:'antiga',code:'G1',planOriginalCode:'G1',planNewCode:'A1',date:'2026-12-03',shiftId:'pm1',status:'vacant',regionIds:['g18'],planModal:'Vuc LM 2026'},
  {id:'correta',code:'F2',planOriginalCode:'G7',planNewCode:'F2',date:'2026-12-03',shiftId:'pm1',status:'vacant',regionIds:['g18'],planModal:'Vuc LM 2026'}
 ];
 const p=C.matchScaleRoute({code:'F2',newCode:'F2',originalCode:'G1',regionIds:['g18'],modal:'Vuc LM 2026'},routes,{date:'2026-12-03',shiftId:'pm1'});
 assert.equal(p.kind,'code');
 assert.equal(p.id,'correta');
 const onlyOld=C.matchScaleRoute({code:'F2',newCode:'F2',originalCode:'G1',regionIds:[],modal:''},routes.slice(0,1),{date:'2026-12-03',shiftId:'pm1'});
 assert.equal(onlyOld.kind,'new');
});

test('leitores gratuitos escolhem as 36 rotas completas e preservam placas quando disponíveis',()=>{
 const local={layout:'planejamento',rows:[
  {code:'F2',sourceCycle:'PM1',modal:'VUC',cityText:'Macaé',plate:'',regionIds:['g18']},
  {code:'F3',sourceCycle:'PM1',modal:'VAN',cityText:'Campos',plate:'ABC1D23',regionIds:['g1']}
 ],expectedCount:3,pageCount:1,pageCounts:[2],warnings:[]};
 const server={layout:'planejamento',rows:[
  {code:'F2',sourceCycle:'PM1',modal:'VUC',cityText:'Macaé',plate:'XPT2F65',regionIds:['g18']},
  {code:'F3',sourceCycle:'PM1',modal:'VAN',cityText:'Campos',plate:'ABC1D23',regionIds:['g1']},
  {code:'F4',sourceCycle:'PM1',modal:'VAN',cityText:'Quissamã',plate:'ABC4D56',regionIds:['g6']}
 ],expectedCount:3,pageCount:1,pageCounts:[3],warnings:[]};
 const result=C.comparePlanReaders(local,server);
 assert.equal(result.rows.length,3);
 assert.equal(result.reader,'comparacao-gratuita');
 assert.ok(result.warnings.some(x=>x.includes('código(s) de rota')));
});
test('leitores gratuitos combinam campos faltantes e avisam divergências sem criar rotas extras',()=>{
 const first={layout:'planejamento',rows:[{code:'F2',sourceCycle:'PM1',modal:'VUC',cityText:'Macaé',plate:'',regionIds:['g18']}],expectedCount:1,pageCount:1,pageCounts:[1],warnings:[]};
 const second={layout:'planejamento',rows:[{code:'F2',sourceCycle:'PM1',modal:'VUC',cityText:'Macaé',plate:'ABC1D23',regionIds:['g18']}],expectedCount:1,pageCount:1,pageCounts:[1],warnings:[]};
 const result=C.comparePlanReaders(first,second);
 assert.equal(result.rows.length,1);
 assert.equal(result.rows[0].plate,'ABC1D23');
});

test('espaços entre glifos e traços de vazio não geram conflitos no planejamento',()=>{
 const row={code:'A1',sourceCycle:'PM1',modal:'Van',regionIds:['g18'],plate:'ABC1D23'};
 const local={layout:'planejamento',rows:[{...row,cityText:'M a c a e ( 7 9 )',neighborhoodText:'-'}]};
 const server={layout:'planejamento',rows:[{...row,cityText:'Macaé(79)',neighborhoodText:'—'}]};
 const merged=C.comparePlanReaders(local,server);
 assert.equal(merged.rows[0].cityText,'Macaé(79)');
 assert.equal(merged.rows[0].neighborhoodText,'');
 assert.deepEqual(merged.warnings,[]);
 for(const cityText of ['Macaé(78)','Macaé(79), Quissamã(1)','Maca(79)']){
  const different=C.comparePlanReaders(local,{...server,rows:[{...server.rows[0],cityText}]});
  assert.ok(different.warnings.some(x=>x.includes('A1: conferir cidade')),cityText);
 }
 const f=C.comparePlanReaders(local,{...server,rows:[{...server.rows[0],plate:'XYZ1A23'}]});
 assert.ok(f.warnings.some(x=>x.includes('A1: conferir placa')));
});
