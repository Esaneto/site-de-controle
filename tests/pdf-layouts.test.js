// Run: node tests/pdf-layouts.test.js
const assert=require('node:assert/strict');
const Core=require('../sync-core.js');
const regions=[{id:'g1',name:'Campos'},{id:'g2',name:'Macaé'}];
const names=['Motorista','Rota','Destino','Modal','Ciclo'];
const data={Motorista:'João Victor Inacia',Rota:'F4',Destino:'Macaé',Modal:'Van',Ciclo:'PM1'};
let count=0;
function shuffle(a,seed){a=[...a];for(let i=a.length-1;i>0;i--){seed=(seed*1664525+1013904223)>>>0;const j=seed%(i+1);[a[i],a[j]]=[a[j],a[i]]}return a}
function make(order,offset,page=0){
 const items=[],w=1200,base=offset,step=180;
 const add=(str,x,y)=>items.push({str,transform:[1,0,0,1,x,y]});
 order.forEach((name,i)=>{add(name,base+i*step,720);add(data[name],base+i*step,685)});
 return {width:w,height:800,items};
}
for(let seed=1;seed<=250;seed++){
 const order=shuffle(names,seed),offset=5+(seed%35),page=make(order,offset);
 const out=Core.parseScalePages([page],regions);
 assert.equal(out.rows.length,1,'row missing at seed '+seed);
 assert.equal(out.rows[0].driverName,data.Motorista,'wrong driver at seed '+seed);
 assert.equal(out.rows[0].code,'F4','wrong code at seed '+seed);
 assert.equal(out.rows[0].regionText,'Macaé','wrong destination at seed '+seed);
 assert.equal(out.rows[0].sourceCycle,'PM1','wrong cycle at seed '+seed);
 count++;
}
const pages=[make(shuffle(names,10),15),make(shuffle(names,11),15)];
assert.equal(Core.parseScalePages(pages,regions).rows.length,2);
console.log('Passed '+count+' shuffled PDF layouts plus multi-page case.');
