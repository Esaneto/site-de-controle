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
 run("Board.clear();Board.toggle();Board.toggle();switchTab('planning')");
 assert.match(el('main').innerHTML,/Horários das ondas/);
});
