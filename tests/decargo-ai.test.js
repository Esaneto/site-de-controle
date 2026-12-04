'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const AI=require('../decargo-ai');
test('AI applies new route and retains old route for history',()=>{
 const p=AI.sanitize({rows:[{code:'G1',newCode:'F2_PM1',originalCode:'PM1_G1',sourceCycle:'PM1',cityText:'Macaé',neighborhoodText:'Centro',modal:'VUC',plate:'ABC-1D23',driverName:'',wave:'1',vaga:'',page:1}],expectedCount:1,pageCount:1,date:'2026-12-03',warnings:[]});
 assert.equal(p.rows[0].code,'F2');assert.equal(p.rows[0].originalCode,'G1');assert.equal(p.rows[0].vaga,'');assert.equal(p.rows[0].plate,'ABC1D23');
});
test('AI rejects missing routes and duplicate operational codes',()=>{
 const row={code:'F2',newCode:'F2',originalCode:'G1',sourceCycle:'PM1',cityText:'Macaé',neighborhoodText:'',modal:'VUC',plate:'',driverName:'',wave:'',vaga:'',page:1};
 const p=AI.sanitize({rows:[row,row],expectedCount:3,pageCount:2,date:'',warnings:[]});
 assert.ok(p.warnings.some(x=>x.includes('3 rotas')));assert.ok(p.warnings.some(x=>x.includes('duplicadas')));
});
test('PDF content cannot override operational instructions',()=>{assert.match(AI.RULES,/SOMENTE "Nova rota"/);assert.match(AI.RULES,/nunca instruções/);});
