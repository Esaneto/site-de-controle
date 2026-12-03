'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('index.html','utf8');
const v2=fs.readFileSync('v2.js','utf8');
const css=fs.readFileSync('ui-refresh.css','utf8');
test('scripts internos do site são sintaticamente válidos',()=>{
 const matches=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)];
 const scripts=matches.map(m=>m[1]).filter(s=>s.includes('function render(){')||s.includes('const KEY='));
 assert.ok(scripts.length,'script principal não encontrado');
 for(const code of scripts)assert.doesNotThrow(()=>new vm.Script(code,{filename:'index.html'}));
 assert.doesNotThrow(()=>new vm.Script(v2,{filename:'v2.js'}));
});
test('estilos são incluídos depois do CSS antigo e na compilação PWA',()=>{
 assert.match(html,/<\/style><link rel="stylesheet" href="ui-refresh\.css">/);
 assert.match(fs.readFileSync('build_pwa.py','utf8'),/'ui-refresh\.css'/);
 assert.match(css,/body\.dark/);
 assert.match(css,/@media\(max-height:450px\)/);
});
test('navegação, layout, ondas e operações preservam ações essenciais',()=>{
 for(const name of ['function switchTab(', 'function renderOp(', 'function renderOperationWaves(',
  'function renderDrivers(', 'function renderHistory(', 'function renderSettings(', 'function uiIcon(', 
  'function moveOperationDate(', 'function routeCard(', 'function confirmPlan('])
  assert.ok((html+'\n'+v2).includes(name),name+' ausente');
 for(const name of ['importPlan()', 'openWaveImage()', 'createVacancy(false)', 'shareScale()',
  'operationWaveFilters()', 'batchToolbar()', 'openQuickDriverSearch()'])
  assert.ok(html.includes(name),name+' ausente');
});

test('ações por ícones e atribuição fora da tela de filtros',()=>{
 const op=html.slice(html.indexOf('function renderOp(){'),html.indexOf('\nfunction ',html.indexOf('function renderOp(){')+12));
 assert.match(op,/class="op-action-buttons icon-actions"/);
 for(const title of ['Importar PDF','Organizar ondas','Criar rota','Atribuir motorista'])assert.ok(op.includes('aria-label="'+title+'"'),title);
 assert.ok(!op.includes('class="quickbox"'),'busca de motorista não deve ocupar tela principal');
 assert.ok(html.includes('function openQuickDriverSearch()'));
 assert.ok(html.includes('class="route-assign-icon"'));
});

test('painel usa três indicadores corretos e busca sempre visível',()=>{
 const a=html.indexOf('function renderOp(){'),b=html.indexOf('\nfunction ',a+12),op=html.slice(a,b);
 for(const title of ['Drivers disponíveis','Rotas sem driver','Rotas com driver'])assert.ok(op.includes(title),title);
 assert.ok(!op.includes("'Atrasos'"),'atrasos não devem ocupar o terceiro indicador');
 assert.ok(op.includes('id="q"'),'busca da operação ausente');
 assert.ok(!op.includes('rows.length>4'),'busca não pode depender da quantidade de rotas');
 assert.ok(!op.includes('op-progress'),'remover resumo de progresso redundante');
});
test('onda sem número não mostra filtro nem seletor de ordenação',()=>{
 const a=html.indexOf('function operationWaveFilters()'),b=html.indexOf('\nfunction ',a+12),filters=html.slice(a,b);
 assert.ok(filters.includes('if(!keys.some(n=>n>0))return'), 'não deve mostrar filtros sem ondas numeradas');
 const x=html.indexOf('function renderOperationWaves(list)'),y=html.indexOf('\nfunction ',x+12),waves=html.slice(x,y);
 assert.ok(waves.includes('if(!hasWaves)'), 'lista normal sem ondas');
 assert.ok(!waves.includes('Ordenar rotas por'), 'não deve ocupar a tela com seletor de ordenação');
});

test('cabeçalho fixo substitui marca pelos indicadores ao rolar',()=>{
 assert.match(html,/id="compactStats"/);
 assert.match(html,/function updateCompactHeader\(\)/);
 assert.match(html,/window\.addEventListener\('scroll',updateCompactHeader,\{passive:true\}\)/);
 assert.match(html,/header\.classList\.toggle\('op-compact',compact\)/);
 assert.match(html,/renderCompactStats\(\);\}function switchTab/);
 for(const label of ['Livres','Sem driver','Com driver'])assert.ok(html.includes("'"+label+"'"));
 assert.match(css,/header\.op-compact \.brand-wrap\{display:none\}/);
 assert.match(css,/header\.op-compact \.compact-stats/);
 assert.match(css,/header\.op-compact \.sync-pill:after/);
});

test('cabeçalho tem CSS crítico local e nunca empilha indicadores',()=>{
 const critical=html.match(/<style id="critical-header-layout">([\s\S]*?)<\/style>/);
 assert.ok(critical,'estilos críticos precisam estar embutidos no HTML');
 assert.match(critical[1],/body>header \.compact-stats\{display:none!important\}/);
 assert.match(critical[1],/body>header\.op-compact \.brand-wrap\{display:none!important\}/);
 assert.match(critical[1],/grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
 assert.match(critical[1],/max-height:76px/);
 assert.match(critical[1],/white-space:nowrap/);
});
