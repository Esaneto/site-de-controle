'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const WaveReader=require('../wave-reader.js');
const known=['A17','F4','H11','D22','B7','G13'];
function word(text,x,y,h=16){return {text,x,y,h,width:Math.max(12,text.length*9),confidence:96}}
function check(words,expected){
 const result=WaveReader.detect(words,known,{width:700});
 const row=result.rows.find(r=>r.code===expected.code);
 assert.ok(row,'missing '+expected.code+' in '+JSON.stringify(result));
 assert.equal(row.wave,expected.wave,'wave mismatch '+JSON.stringify(result));
 assert.equal(row.slot,expected.slot,'slot mismatch '+JSON.stringify(result));
}
test('wave title above route, slot in same table row before code',()=>{
 check([word('ONDA',70,30),word('3',140,30),word('VAGA',35,72),word('ROTA',240,72),word('15',45,110),word('A17',245,110)],{code:'A17',wave:'3',slot:'15'});
});
test('reversed columns route before slot',()=>{
 check([word('ONDA',40,20),word('4',110,20),word('ROTA',50,55),word('VAGA',220,55),word('F4',55,102),word('22',220,102)],{code:'F4',wave:'4',slot:'22'});
});
test('slot above route in a vertical card',()=>{
 check([word('ONDA',70,22),word('2',130,22),word('17',120,83),word('H11',121,109)],{code:'H11',wave:'2',slot:'17'});
});
test('slot below route in a card',()=>{
 check([word('ONDA',70,22),word('5',125,22),word('B7',135,96),word('69',135,126)],{code:'B7',wave:'5',slot:'69'});
});
test('split code and OCR O/0 digit correction',()=>{
 check([word('ONDA',35,20),word('3',100,20),word('VAGA',40,50),word('ROTA',230,50),word('34',40,90),word('A',220,90),word('17',248,90)],{code:'A17',wave:'3',slot:'34'});
});
test('does not guess a wave without title',()=>{
 const r=WaveReader.detect([word('VAGA',20,50),word('ROTA',150,50),word('13',30,88),word('A17',160,88)],known,{width:700});
 assert.equal(r.rows[0].wave,'');
 assert.equal(r.rows[0].slot,'13');
});
test('unknown route is ignored rather than invented',()=>{
 const r=WaveReader.detect([word('ONDA',20,20),word('4',90,20),word('23',20,100),word('X999',200,100)],known,{width:700});
 assert.equal(r.rows.length,0);
});
test('many column permutations of route and slot positions',()=>{
 for(let i=0;i<120;i++){
  const x1=30+(i%4)*15,x2=230+(i%5)*10,reverse=i%2===1;
  const rw=reverse?x1:x2,sw=reverse?x2:x1;
  check([word('ONDA',Math.min(x1,x2),20),word('3',Math.min(x1,x2)+72,20),word('VAGA',sw,60),word('ROTA',rw,60),word('12',sw,100),word('A17',rw,100)],{code:'A17',wave:'3',slot:'12'});
 }
});

test('two different waves in side-by-side sections',()=>{
 const words=[word('ONDA',35,15),word('2',112,15),word('ONDA',390,15),word('4',460,15),
  word('15',35,95),word('A17',165,95),word('25',390,95),word('F4',525,95)];
 const data=WaveReader.detect(words,known,{width:700});
 assert.deepEqual(data.rows.find(x=>x.code==='A17')?.wave,'2');
 assert.deepEqual(data.rows.find(x=>x.code==='F4')?.wave,'4');
});
test('wave number is a column, not a separate title',()=>{
 const words=[word('ONDA',30,18),word('ROTA',150,18),word('VAGA',330,18),
  word('3',32,90),word('A17',150,90),word('18',334,90)];
 check(words,{code:'A17',wave:'3',slot:'18'});
});
test('reversed table order with wave, slot, route in separate columns',()=>{
 const words=[word('VAGA',35,18),word('ROTA',195,18),word('ONDA',350,18),
  word('29',35,85),word('F4',195,85),word('5',350,85)];
 check(words,{code:'F4',wave:'5',slot:'29'});
});

test('dock board with wave at left and numbered cells 1–23, route below number',()=>{
 const words=[word('Onda',40,25),word('5',95,25),word('Docas',200,25),word('internas',255,25)];
 for(let n=1;n<=23;n++){const x=200+(n-1)*54;words.push(word(String(n),x,70,11))}
 words.push(word('F2',200,90,11),word('R7',254,90,11),word('A3',308,90,11),word('B1',200+11*54,90,11),word('A17',200+14*54,90,11));
 const knownDock=['F2','R7','A3','B1','A17'];
 const res=WaveReader.detect(words,knownDock,{width:1600});
 for(const [code,slot] of [['F2','1'],['R7','2'],['A3','3'],['B1','12'],['A17','15']]){
  const row=res.rows.find(x=>x.code===code);assert.ok(row,code+' missing');assert.equal(row.wave,'5');assert.equal(row.slot,slot,code);
 }
});
test('two stacked dock boards use nearest preceding wave heading',()=>{
 const words=[];
 for(const [wave,base,route] of [['1',20,'A17'],['2',280,'F4']]){
  words.push(word('Onda',30,base),word(wave,95,base));
  for(let n=1;n<=15;n++)words.push(word(String(n),190+(n-1)*46,base+50,10));
  words.push(word(route,190+2*46,base+70,10));
 }
 const res=WaveReader.detect(words,['A17','F4'],{width:1000});
 assert.deepEqual(res.rows.find(x=>x.code==='A17')&&[res.rows.find(x=>x.code==='A17').wave,res.rows.find(x=>x.code==='A17').slot],['1','3']);
 assert.deepEqual(res.rows.find(x=>x.code==='F4')&&[res.rows.find(x=>x.code==='F4').wave,res.rows.find(x=>x.code==='F4').slot],['2','3']);
});
