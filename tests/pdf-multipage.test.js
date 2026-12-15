'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const Core=require('../sync-core');
const regions=Array.from({length:18},(_,i)=>({id:'g'+(i+1),name:'Região '+(i+1)}));
const pages=[[],[],[]],w=841.89,h=595.28;
function txt(pg,str,x,y){pages[pg].push({str,transform:[1,0,0,1,w*x,h-y]})}
function route(pg,index,orig,code,y){
 txt(pg,'PM1_'+orig,.032,y);
 txt(pg,code+'_PM1',.079,y);
 txt(pg,'18',.537,y);
 txt(pg,'Vuc LM 2026',.368,y);
 txt(pg,'Macae',.126,y);
 txt(pg,'Centro',.22,y);
 txt(pg,'ID '+(1000000+index),.759,y);
 if(index===2){
  txt(pg,'SDD-TZR8H',.705,y-4);
  txt(pg,'80',.705,y+4);
 }else txt(pg,'ABC'+index.toString().padStart(4,'0'),.705,y);
}
test('three-page planning PDF recognises exactly 36 routes, including wrapped plates and page continuation',()=>{
 txt(0,'Data: 2026-12-03 · 36 rotas · 2.852 pkgs',.027,51);
 const per=[16,14,6],places=[
 ['G1','G10','G13','G15','G17','G18','G19','G2','G5','G6','G9','H3','H4','I1','I4','I8'],
 ['J2','J3','J4','J5','K1','M1','M2','M3','M4','M6','M8','N2','N4','N5'],
 ['N7','N9','P1','Q1','Q2','R3']
 ];
 let index=0;
 for(let pg=0;pg<3;pg++){
  places[pg].forEach((code,i)=>{
   const y=pg===0?120+i*27:pg===1?100+i*32:86+i*33;
   route(pg,++index,code,'F'+index,y);
  });
 }
 // Real document continuation of last route on page 1 before first route of page 2.
 txt(0,'Van TKS 2025',.368,532);
 txt(1,'H2',.368,74);
 txt(1,'Goytacazes(139)',.126,74);
 txt(1,'(35), Parque Rosário',.22,74);
 const data=Core.parseDecargoPages(pages.map(items=>({width:w,height:h,items})),regions);
 assert.equal(data.expectedCount,36);
 assert.equal(data.pageCount,3);
 assert.deepEqual(data.pageCounts,per);
 assert.equal(data.rows.length,36);
 assert.equal(data.rows[1].plate,'TZR8H80');
 assert.equal(data.rows[2].externalDriverId,'1000003');
 assert.equal(data.rows[15].page,1);
 assert.equal(data.rows[16].page,2);
 assert.equal(data.rows[35].page,3);
 assert.ok(data.rows[15].cityText.includes('Goytacazes'));
 assert.ok(!data.warnings.some(w=>w.includes('foram reconhecidas')));
});
test('count mismatch is reported, not silently accepted',()=>{
 const items=[],add=(str,x,y)=>items.push({str,transform:[1,0,0,1,w*x,h-y]});
 add('Data: 2026-12-03 · 36 rotas',.027,51);
 add('PM1_G1',.032,120);
 add('F2_PM1',.079,120);
 add('18',.537,120);
 add('Vuc LM 2026',.368,120);
 add('ABC0001',.705,120);
 const data=Core.parseDecargoPages([{width:w,height:h,items}],regions);
 assert.equal(data.rows.length,1);
 assert.equal(data.expectedCount,36);
 assert.ok(data.warnings.some(x=>/36 rotas.*1/.test(x)));
});


function officialPlatePage({heading='', values=[]}={}){
 const items=[];
 const add=(str,x,y)=>items.push({str,transform:[1,0,0,1,w*x,h-y]});
 if(heading)add(heading,.715,78);
 values.forEach((value,i)=>{
  const y=100+i*30;
  add('CPM_A'+(i+1),.064,y);
  add('B'+(i+1)+'_CPM',.16,y);
  add('18',.243,y);
  add('VUC',.31,y);
  if(value)add(value,.718,y);
 });
 return {width:w,height:h,items};
}
test('an official PDF without a plate header ignores occupancy and stop cells',()=>{
 const input=officialPlatePage({heading:'OCUPAÇÃO/PARADAS',values:['39,82','51','ABC1D23']});
 const result=Core.parseDecargoPages([input],regions);
 assert.equal(result.layout,'oficial');
 assert.deepEqual(result.rows.map(r=>r.code),['B1','B2','B3']);
 assert.deepEqual(result.rows.map(r=>r.plate),['','','']);
 assert.ok(!result.warnings.some(w=>/placa/i.test(w)),result.warnings.join('; '));
});
test('explicit plate header preserves valid values and invalid-value warnings',()=>{
 const first=officialPlatePage({heading:'Placa do veículo',values:['ABC1D23','XX?']});
 const second=officialPlatePage({values:['DEF4G56']});
 const result=Core.parseDecargoPages([first,second],regions);
 assert.deepEqual(result.rows.map(r=>r.plate),['ABC1D23','','DEF4G56']);
 assert.ok(result.warnings.some(w=>/B2: placa ilegível/.test(w)));
 assert.equal(result.warnings.filter(w=>/placa/i.test(w)).length,1);
});
