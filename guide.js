// Generate a static, script-free example with fictional names and plates.
const {fixture}=require('./tests/board-fixture');
const fs=require('node:fs'),{el,run}=fixture();
run(`date='2026-12-18';
db.drivers=['Ana Ribeiro','Bruno Moraes','Caio Lopes','Carla de Oliveira Gomes','Diego Pires','Elisa Vieira','Fabio Alves','Gisele Melo','Hugo Neves','Iara Dias','José Melo','Karen Souza','Luana Costa','Maria Rocha'].map((name,i)=>({id:'ex'+i,name,plate:'EXX1A'+(20+i),modal:['m6','m8','m9','m5'][i%4],active:true}));
db.routes=db.drivers.slice(0,9).map((d,i)=>({id:'rt'+i,driverId:d.id,date,shiftId:['am1','pm1','cpm'][Math.floor(i/3)],code:['A5','C10','C8','F15','H4','G3','C7','D2','F4'][i],regionIds:['g'+(i+1)],regionNames:['Exemplo'],status:['out','loading','done','assigned','arrived','late','done','out','arrived'][i],wave:i%3+1}));
db.routes.push({id:'gap',date,code:'B8',shiftId:'pm1',regionIds:['g3'],regionNames:['Exemplo'],status:'vacant',planModal:'Van'});
render()`);
const html=fs.readFileSync('index.html','utf8');
const sample=html.split('<body>')[0].replace(/<link rel="(manifest|apple-touch-icon)"[^>]*>/g,'')+
 `<body class="board-open"><header><strong>DECARGO · EXEMPLO</strong><button class="sync-pill">● Demonstração</button><button class="board-config">⚙</button></header><main>${el('main').innerHTML}</main><nav>${el('nav').innerHTML}</nav></body></html>`;
const preview=sample.replace(/ on\w+="[^"]*"/g,'').replace('<body class','<body inert class')
 .replace(/<link rel="stylesheet" href="(ui-refresh|board)\.css">/g,(_,name)=>'<style>'+fs.readFileSync(name+'.css','utf8')+'</style>')
 .replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
fs.writeFileSync('public/guia.html',fs.readFileSync('guia.html','utf8').replace('src="exemplo.html"',()=> 'srcdoc="'+preview+'"'));
