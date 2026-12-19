'use strict';
const fs=require('node:fs'),test=require('node:test'),vm=require('node:vm'),assert=require('node:assert/strict');
function fixture(){
 const html=fs.readFileSync('index.html','utf8'),elements={},storage=new Map();
 const el=id=>elements[id]??={value:'',validity:{},style:{},innerHTML:'',classList:{toggle(){},add(){},remove(){}},focus(){},querySelector(){},closest:()=>el('editor'),addEventListener(){}};
 el('seed').textContent=html.match(/id="seed"[^>]*>(.*?)<\/script>/s)[1];
 const ctx=vm.createContext({console,setInterval(){},setTimeout(){},clearTimeout(){},confirm:()=>true,scrollTo(){},addEventListener(){},navigator:{onLine:false},document:{body:el('body'),addEventListener(){},getElementById:el,querySelector:()=>el('editor'),querySelectorAll:()=>[]},localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)}});
 ctx.window=ctx;
 const run=code=>vm.runInContext(code,ctx);
 run(fs.readFileSync('board.js','utf8'));
 run(html.split('<script>').find(s=>s.includes('const KEY=')).split('</script>')[0]);
 run(fs.readFileSync('sync-core.js','utf8'));
 run("const SyncCore=DecargoCore,auditActor=()=> 'Teste';db.drivers=[{id:'a',name:'Primeiro Motorista',active:true,plate:'ABC1234',modal:'m6'},{id:'b',name:'Segundo Motorista',active:true,plate:'DEF1234',modal:'m8'}];render()");
 return {run,el};
}
module.exports={fixture};
