// Isolated demo of the actual board. No account, API, service worker or persisted data.
'use strict';
const fs=require('node:fs'),read=p=>fs.readFileSync(p,'utf8');
const html=read('index.html');
const shell=html.slice(0,html.indexOf('<script src="board.js">'))
 .replace(/<link rel="(manifest|apple-touch-icon)"[^>]*>/g,'')
 .replace(/<link rel="stylesheet" href="(ui-refresh|board)\.css">/g,(_,name)=>'<style>'+read(name+'.css')+'</style>')
 .replace('<head>',`<head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">`)
 .replace(/<button id="syncIndicator".*?<\/button>/,'<span class="sync-pill">Demonstração</span>');
const seed=JSON.parse(shell.match(/id="seed"[^>]*>(.*?)<\/script>/s)[1]);
if(['drivers','helpers','routes'].some(k=>seed[k].length))throw Error('Only empty seeds allowed for demo');
const main=html.split('<script>').find(s=>s.includes('const KEY=')).split('</script>')[0]
 .replace(/^const PREF_REFERENCE=.*$/m,'const PREF_REFERENCE=[];')
 .replaceAll('localStorage','demoStore');
const example=`
const demoStore={getItem(){return null},setItem(){},removeItem(){}};
const SyncCore=window.DecargoCore,auditActor=()=>'Exemplo';
${main}
date='2026-12-18';shift='pm1';db.settings.title='DECARGO · EXEMPLO';
db.drivers=['Ana Ribeiro','Bruno Moraes','Caio Lopes','Carla de Oliveira Gomes','Diego Pires','Elisa Vieira','Fabio Alves','Gisele Melo','Hugo Neves','Iara Dias','José Melo','Karen Souza','Luana Costa','Maria Rocha','Sofia Reis','Davi Silva'].map((name,i)=>({id:'ex'+i,name,plate:'EXX1A'+(20+i),modal:i===9?'m6':['m6','m8','m9','m5'][i%4],active:true,regions:i%2?'Campos':'Macaé'}));
const details={date,regionIds:['g1'],regionNames:['Campos'],planCity:'Campos dos Goytacazes',stops:58,packages:76,commercial:14,residential:62,planNeighborhoods:'Centro (36), Parque Rosário (22), Parque Santo Amaro (18)',routeType:'Padrão',volumeM3:'1.24',wave:2};
db.routes=db.drivers.slice(0,8).map((d,i)=>({...details,events:[],id:'rt'+i,driverId:d.id,driverName:d.name,plate:d.plate,planModal:mod(d.modal),shiftId:['am1','pm1','cpm'][Math.floor(i/3)],code:['A5','C10','C8','F15','H4','G3','C7','D2'][i],status:['out','loading','done','assigned','arrived','late','done','out'][i]}));
for(const code of ['B8','D9'])db.routes.push({...details,id:'gap'+code,events:[],code,shiftId:'pm1',driverId:'',status:'vacant',planModal:'Utilitário'});
document.addEventListener('click',e=>{
 if(e.target.closest('.board-config,nav,.bd-bar>button,.bd-date,.bd-plate,.bd-name:not(.gap .bd-name),.bd-status,.bd-turn,.bd-info+.menuaction')){
  e.preventDefault();e.stopImmediatePropagation();toast('Demonstração · teste a rota, o cluster ou Escalar.');
 }
},true);
render();
`;
const script=s=>'<script>'+s.replaceAll('</script','<\\/script')+'</script>';
const preview=(shell+script(read('sync-core.js'))+script(read('board.js'))+script(example)+'</body></html>')
 .replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
fs.writeFileSync('public/guia.html',read('guia.html').replace('src="exemplo.html"',()=> 'srcdoc="'+preview+'"'));
