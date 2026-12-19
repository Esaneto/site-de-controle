'use strict';
const fs=require('node:fs'),test=require('node:test'),vm=require('node:vm'),assert=require('node:assert/strict');
const {fixture}=require('./board-fixture');
test('planilha diária mantém motoristas sem rota e diferencia vínculos',()=>{
 const {run,el}=fixture();
 assert.match(el('main').innerHTML,/bd-name fleet/);
 assert.match(el('main').innerHTML,/bd-name partner/);
 run("Board.set('group','fleet')");
 assert.doesNotMatch(el('main').innerHTML,/Segundo Motorista/);
 run("Board.clear();Board.set('kind','free')");
 assert.match(el('main').innerHTML,/Primeiro Motorista/);
 assert.doesNotMatch(el('main').innerHTML,/Segundo Motorista/);
});
test('cria gap, atribui, atualiza status, desfaz e protege a rota contra duplicidade',()=>{
 const {run,el}=fixture();
 run('Board.edit()');el('bdCode').value='B13';el('bdShift').value='pm1';run('Board.submit()');
 assert.equal(run('db.routes.at(-1).status'),'vacant');
 run('Board.edit(db.routes.at(-1).id)');el('bdDriver').value='a';run('Board.submit()');
 assert.equal(run('db.routes.at(-1).driverId'),'a');
 run("Board.mark(db.routes.at(-1).id,'beep')");
 assert.match(el('main').innerHTML,/Bipou/);
 run('Board.undo()');assert.equal(run('db.routes.at(-1).status'),'to_assign');
 run('Board.edit();Board.submit()');assert.equal(run('db.routes.length'),1);
 run("Board.set('scope','am1')");assert.doesNotMatch(el('main').innerHTML,/Primeiro Motorista/);
 run("Board.clear();Board.toggle();Board.toggle();Board.more()");
 assert.doesNotMatch(el('nav').innerHTML,/Planejamento/);assert.match(el('dialog').innerHTML,/Horários das ondas/);
});

test('PDF sem motorista vira gaps e permite busca e avanço em uma equipe grande',()=>{
 const {run,el}=fixture(),app=fs.readFileSync('v2.js','utf8');
 const page={width:1000,height:600,items:[]};
 const put=(str,x,y)=>page.items.push({str,transform:[1,0,0,1,x,y]});
 for(const [str,x] of [['TIPO DE',442],['M³',503],['COM',570],['RES',601],['PARAD',631],['PKGS',671],['BULKYS',853]])put(str,x,550);
 for(const [code,y,type] of [['C18',480,'SAC'],['H1',432,'Híbrida']]){
  put('PM1_'+code,32,y);put(code+'_PM1',79,y);put('Utilitários',368,y);put(type,442,y);put('0.52',507,y);
  if(code==='C18'){put('1',547,y);put('Campos',126,y);put('Centro (65),',220,y-16);put('Vila',220,y-24);put('Romana (16) +4',220,y-32)}
  put('74',642,y);put('14',576,y);put('67',607,y);put('81',679,y);
 }
 const parsed=require('../sync-core').parseDecargoPages([page],run('db.regions'));
 assert.equal(parsed.rows.length,2);assert.equal(parsed.rows[0].routeType,'SAC');
 assert.equal(parsed.rows[0].volumeM3,'0.52');assert.match(parsed.rows[0].neighborhoodText,/Romana/);
 run("let planRows=[],planContext={parsed:"+JSON.stringify(parsed)+",date:'2026-12-18',shift:'pm1',reviewDone:new Set(),importStatus:'to_assign'}");
 run(app.slice(app.indexOf('function planPlateKey('),app.indexOf('async function readPlanPDF(')));
 run(app.slice(app.indexOf('function loadParsedPlan('),app.indexOf('function confirmScaleImport(')));
 run("db.drivers=Array.from({length:95},(_,i)=>({name:i===94?'Marcos Ávila':'Nome '+i,id:'t'+i,active:true,modal:'m6',regions:i===94?'Campos':'',plate:'ABC'+(1234+i)}));loadParsedPlan(false)");
 assert.equal(run('hasScaleDrivers()'),false);
 run("planRows.forEach((r,i)=>Object.entries({pc:r.code,pm:r.modal,pr:r.regions,pt:r.cityText,pp:r.plate,pb:r.neighborhoodText}).forEach(([prefix,v])=>$(prefix+i).value=v));confirmPlan()");
 assert.equal(run('db.routes.filter(r=>!r.driverId).length'),2);
 assert.equal((el('main').innerHTML.match(/class="bd-name/g)||[]).length,2);
 run("const target=db.routes.find(r=>r.code==='C18');Board.info(target.id)");
 for(const v of ['74','81','14','67','SAC'])assert.ok(el('dialog').innerHTML.includes('<dd>'+v+'</dd>'));
 run('Board.info(target.id,true)');assert.match(el('dialog').innerHTML,/Vila Romana/);
 el('bdShift').value='pm1';el('bdCode').value='C18';el('bdCity').value='Campos';el('bdModal').value='Utilitários';
 run('Board.pick(target.id)');
 assert.equal((el('bdChoices').innerHTML.match(/class="bd-option/g)||[]).length,6);
 assert.match(el('bdChoices').innerHTML,/Marcos Ávila/);
 for(const q of ['marcos avi','ABC1328']){el('bdLookup').value=q;run('Board.results()');assert.match(el('bdChoices').innerHTML,/Marcos Ávila/)}
 run("Board.choose('t94');Board.advance()");
 assert.match(el('dialog').innerHTML,/Escalar · H1/);
 assert.equal(run("db.routes.find(r=>r.code==='C18').driverId"),'t94');
 assert.equal(run("db.routes.find(r=>r.code==='C18').stops"),74);
 assert.equal(run('db.routes.filter(r=>!r.driverId).length'),1);
});
test('não calcula residenciais por subtração nem confunde zero e ausência',()=>{
 const {run,el}=fixture();
 run("db.routes=[{id:'t',date,code:'B4',shiftId:shift,commercial:0,stops:56,regionNames:[],regionIds:[],planNeighborhoods:'<img> (5)'}];Board.info('t')");
 assert.match(el('dialog').innerHTML,/Comerciais<\/dt><dd>0/);
 assert.match(el('dialog').innerHTML,/Residenciais<\/dt><dd>—/);
 run("Board.info('t',true)");assert.doesNotMatch(el('dialog').innerHTML,/<img>/);
});
