/* DECARGO wave-image interpreter — deterministic, local, no guessed assignments. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.WaveReader=api})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const clean=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^\w\s-]/g,' ').replace(/\s+/g,' ').trim();
 const compact=s=>clean(s).replace(/[^A-Z0-9]/g,'');
 const codePattern=/^[A-Z]{1,3}[0-9]{1,3}[A-Z]?$/;
 const numberPattern=/^(?:0?[1-9]|[1-9][0-9]{1,2})$/;
 const wavePattern=/\b(?:ONDA|WAVE)\s*(?:N[Oº°.]*)?\s*([1-9]\d?)\b|\b([1-9]\d?)\s*(?:A|ª|º)?\s*ONDA\b/i;
 const slotPattern=/\b(?:VAGA|BOX|DOCA|POSICAO|POSIÇÃO)\s*(?:N[Oº°.]*)?\s*([1-9]\d{0,2})\b/i;
 function normWord(w){
  if(!w)return null;const t=clean(w.text||w.str),bbox=w.bbox;
  const x=Number(w.x??(bbox?(bbox.x0+bbox.x1)/2:NaN)),y=Number(w.y??(bbox?(bbox.y0+bbox.y1)/2:NaN));
  if(!t||!Number.isFinite(x)||!Number.isFinite(y))return null;
  const h=Math.max(7,Number(w.h??(bbox?bbox.y1-bbox.y0:12))||12);
  const width=Math.max(7,Number(w.width??(bbox?bbox.x1-bbox.x0:NaN))||t.length*h*.56);
  return {text:t,x,y,h,width,confidence:Number(w.confidence??w.conf??70)};
 }
 function rowsOf(words){
  const sorted=[...words].sort((a,b)=>a.y-b.y||a.x-b.x),rows=[];
  for(const w of sorted){let row=rows.filter(r=>Math.abs(r.y-w.y)<=Math.max(6,Math.min(r.h,w.h)*.65)).sort((a,b)=>Math.abs(a.y-w.y)-Math.abs(b.y-w.y))[0];
   if(!row){row={y:w.y,h:w.h,items:[]};rows.push(row)}row.items.push(w);row.y=(row.y*(row.items.length-1)+w.y)/row.items.length;row.h=Math.max(row.h,w.h)}
  for(const row of rows){row.items.sort((a,b)=>a.x-b.x);row.text=row.items.map(x=>x.text).join(' ')}
  return rows.sort((a,b)=>a.y-b.y);
 }
 function normalizeCode(s,known){
  const raw=compact(s);
  if(known.has(raw))return raw;
  const m=raw.match(/^([A-Z]{1,3})([0-9OILSB]{1,4})([A-Z]?)$/);
  if(!m)return '';
  const fixed=m[1]+m[2].replace(/O/g,'0').replace(/[IL]/g,'1').replace(/S/g,'5').replace(/B/g,'8')+m[3];
  return known.has(fixed)?fixed:'';
 }
 function waveHeaders(rows){
  const found=[];
  for(const row of rows){
   const cells=row.items;
   // A heading can appear in any column; one row may contain several ONDA headings.
   if(cells.some(w=>/^(?:ROTA|VAGA|DOCA|BOX)$/.test(w.text)))continue;
   for(let i=0;i<cells.length;i++){
    const w=cells[i],m=w.text.match(/^(?:ONDA|WAVE)(\d{1,2})$/);
    let number=m?.[1]||'';
    if(!number&&/^(?:ONDA|WAVE)$/.test(w.text)){
     const near=cells.slice(i+1,i+4).find(n=>/^[1-9]\d?$/.test(n.text)&&n.x-w.x<Math.max(140,w.h*11));
     if(near)number=near.text;
    }
    if(number)found.push({wave:String(Number(number)),x:w.x,y:row.y,width:Math.max(w.width,70),kind:'title'});
   }
   if(!found.some(h=>Math.abs(h.y-row.y)<2)){
    const m=row.text.match(wavePattern);
    if(m){const w=cells.find(x=>/ONDA|WAVE/.test(x.text))||cells[0];found.push({wave:String(Number(m[1]||m[2])),x:w.x,y:row.y,width:Math.max(w.width,70),kind:'title'})}
   }
  }
  return found;
 }


 // Dock-board format: each numbered dock is a cell with its route directly below.
 // Unlike a generic table, 1..72 are positions and must not be confused with wave IDs.
 function detectDockGrid(words,known,headers){
  const candidates=[],warnings=[];
  const waveHeads=headers.filter(h=>h.wave&&Number(h.wave)<=30).sort((a,b)=>a.y-b.y);
  if(!waveHeads.length)return {rows:[],warnings};
  const routeWords=words.filter(w=>normalizeCode(w.text,known));
  const numbers=words.filter(w=>numberPattern.test(w.text)&&Number(w.text)>=1&&Number(w.text)<=150);
  // Estimate column pitch from consecutive dock numbers (e.g. 1,2,3...23).
  const rows=rowsOf(numbers),pitches=[];
  for(const row of rows){
   for(let i=1;i<row.items.length;i++){
    const a=row.items[i-1],b=row.items[i],dx=b.x-a.x;
    if(Number(b.text)===Number(a.text)+1&&dx>12&&dx<180)pitches.push(dx);
   }
  }
  pitches.sort((a,b)=>a-b);
  const pitch=pitches.length?pitches[Math.floor(pitches.length/2)]:null;
  if(!pitch||pitch<14)return {rows:[],warnings};
  const used=new Set();
  for(const route of routeWords){
   const code=normalizeCode(route.text,known);
   const nearest=numbers.map(n=>({n,dx:Math.abs(n.x-route.x),dy:route.y-n.y}))
    .filter(p=>p.dy>Math.max(3,route.h*.25)&&p.dy<Math.max(38,route.h*3.4)&&p.dx<Math.max(11,pitch*.43))
    .sort((a,b)=>a.dx/pitch+a.dy/60-(b.dx/pitch+b.dy/60))[0];
   if(!nearest)continue;
   const n=nearest.n;
   const wave=waveHeads.filter(h=>h.y<route.y).sort((a,b)=>b.y-a.y)[0];
   if(!wave)continue;
   const key=code+'|'+n.text+'|'+wave.wave;
   if(used.has(key))continue;used.add(key);
   candidates.push({code,wave:wave.wave,slot:String(Number(n.text)),confidence:'alta'});
  }
  const byCode=new Map();
  for(const row of candidates){
   const old=byCode.get(row.code);
   if(old&&(old.wave!==row.wave||old.slot!==row.slot)){
    byCode.set(row.code,{code:row.code,wave:'',slot:'',confidence:'baixa'});
    warnings.push('Rota '+row.code+': duas vagas ou ondas diferentes na mesma imagem.');
   }else if(!old)byCode.set(row.code,row);
  }
  return {rows:[...byCode.values()],warnings};
 }
 function detect(wordsInput,knownInput,options={}){
  const known=new Set((knownInput||[]).map(x=>compact(typeof x==='string'?x:x.code)).filter(Boolean));
  const words=(wordsInput||[]).map(normWord).filter(Boolean),rows=rowsOf(words),headers=waveHeaders(rows),warnings=[],candidates=[];
  const tableHeaders=rows.filter(r=>r.items.some(w=>/^(?:ROTA|CODIGO|COD|VAGA|DOCA|BOX|ONDA)$/.test(w.text))).map(r=>({
   y:r.y,
   cols:r.items.filter(w=>/^(?:ROTA|CODIGO|COD|VAGA|DOCA|BOX|ONDA)$/.test(w.text)).map(w=>({name:w.text,x:w.x}))
  }));
  function matchingHeader(code){
   return tableHeaders.filter(h=>h.y<code.y&&code.y-h.y<Math.max(180,code.h*14)&&h.cols.some(c=>/^(ROTA|CODIGO|COD)$/.test(c.name)&&Math.abs(c.x-code.x)<Math.max(100,code.h*7))).sort((a,b)=>b.y-a.y)[0]||null;
  }
  const maxWidth=Number(options.width)||Math.max(1,...words.map(w=>w.x+w.width/2));
  function inferWave(code){
   const above=headers.filter(h=>h.y<code.y&&code.y-h.y<maxWidth*2);
   if(!above.length)return '';
   // In side-by-side blocks, titles are normally near their own column.
   const scored=above.map(h=>{const dy=code.y-h.y,dx=Math.abs(h.x-code.x);return {...h,score:dy*.56+dx*.88}});
   scored.sort((a,b)=>a.score-b.score);
   const best=scored[0],next=scored[1];
   if(next&&next.wave!==best.wave&&next.score-best.score<Math.max(16,code.h*1.3))return '';
   return best.wave;
  }
  function assignWave(row,code){
   const direct=row.text.match(wavePattern);if(direct)return String(Number(direct[1]||direct[2]));
   const header=matchingHeader(code),waveCol=header?.cols.find(c=>c.name==='ONDA');
   if(waveCol){
    const nearest=row.items.filter(n=>/^[1-9]\d?$/.test(n.text)).sort((a,b)=>Math.abs(a.x-waveCol.x)-Math.abs(b.x-waveCol.x))[0];
    if(nearest&&Math.abs(nearest.x-waveCol.x)<Math.max(75,code.h*4))return String(Number(nearest.text));
   }
   return inferWave(code);
  }
  const used=new Set();
  for(const row of rows){
   // OCR may split A17 into A + 17; join adjacent words only when close.
   const tokens=[];
   row.items.forEach((w,i)=>{tokens.push(w);const n=row.items[i+1];
    if(n&&/^[A-Z]{1,3}$/.test(w.text)&&/^[0-9OILSB]{1,3}$/.test(n.text)&&n.x-w.x<(w.width+n.width)/2+Math.max(12,w.h)){
      tokens.push({...w,text:w.text+n.text,x:(w.x+n.x)/2,width:w.width+n.width});
    }});
   for(const word of tokens){const code=normalizeCode(word.text,known);if(!code)continue;
    const key=code+'|'+Math.round(word.y/7)+'|'+Math.round(word.x/12);
    if(used.has(key))continue;used.add(key);
    const directSlot=row.text.match(slotPattern);
    const rWave=assignWave(row,word);
    const choices=[];
    if(directSlot)choices.push({slot:directSlot[1],score:120,kind:'labeled'});
    const header=matchingHeader(word),slotCol=header?.cols.find(c=>/^(VAGA|DOCA|BOX)$/.test(c.name));
    if(slotCol){
     const n=row.items.filter(n=>numberPattern.test(n.text)).sort((a,b)=>Math.abs(a.x-slotCol.x)-Math.abs(b.x-slotCol.x))[0];
     if(n&&Math.abs(n.x-slotCol.x)<Math.max(75,word.h*5))choices.push({slot:n.text,score:135,kind:'header'});
    }
    // Search numbers on both sides of a route and directly above or below.
    for(const n of words){
     if(!numberPattern.test(n.text)||n===word||n.text===code)continue;
     if(headers.some(h=>Math.abs(h.y-n.y)<Math.max(6,n.h*.5)&&Math.abs(h.x-n.x)<150))continue;
     const dx=Math.abs(n.x-word.x),dy=Math.abs(n.y-word.y);
     if(dx>Math.max(330,word.h*21)||dy>Math.max(65,word.h*4.7))continue;
     if(dx<Math.max(15,word.h*.95)&&dy<Math.max(13,word.h*.8))continue;
     // Favor the same row and explicit labels, but also accept stacked slot/code cells.
     const sameRow=dy<Math.max(8,word.h*.68);
     const stacked=dx<Math.max(55,word.h*3.2)&&dy<Math.max(62,word.h*4);
     if(!sameRow&&!stacked)continue;
     const nearOtherCode=tokens.some(other=>other!==word&&normalizeCode(other.text,known)&&Math.abs(other.x-n.x)<Math.abs(word.x-n.x)&&Math.abs(other.y-n.y)<Math.abs(word.y-n.y)+7);
     if(nearOtherCode)continue;
     choices.push({slot:n.text,score:(sameRow?95:78)-dx*.2-dy*.7,kind:sameRow?'row':'stacked'});
    }
    choices.sort((a,b)=>b.score-a.score);
    let slot=choices[0]?.slot||'',ambiguous=false;
    if(choices[1]&&choices[0].slot!==choices[1].slot&&choices[0].score-choices[1].score<8&&!['labeled','header'].includes(choices[0].kind)){slot='';ambiguous=true}
    if(!slot)warnings.push('Rota '+code+': vaga '+(ambiguous?'ambígua':'não reconhecida'));
    if(!rWave)warnings.push('Rota '+code+': onda não reconhecida');
    candidates.push({code,wave:rWave,slot:slot.replace(/^0+(?=\d)/,''),score:(slot?55:0)+(rWave?25:0)+Math.max(0,Math.min(20,word.confidence/5)),x:word.x,y:word.y});
   }
  }
  const grid=detectDockGrid(words,known,headers);
  warnings.push(...grid.warnings);
  const byCode=new Map(grid.rows.map(r=>[r.code,{...r,score:r.wave&&r.slot?150:0}]));
  for(const c of candidates){
   if(byCode.has(c.code)&&byCode.get(c.code).score>=150)continue;
   const prev=byCode.get(c.code);
   if(!prev||c.score>prev.score)byCode.set(c.code,c);
   else if(prev.score===c.score&&(prev.slot!==c.slot||prev.wave!==c.wave)){byCode.set(c.code,{...c,slot:'',wave:'',score:0});warnings.push('Rota '+c.code+': leituras conflitantes — confira manualmente')}
  }
  const result=[...byCode.values()].map(({code,wave,slot,score})=>({code,wave,slot,confidence:score>=87?'alta':score>=72?'média':'baixa'}));
  return {rows:result,warnings:[...new Set(warnings)],recognized:result.length,complete:result.filter(x=>x.wave&&x.slot).length};
 }
 return {detect,detectDockGrid,rowsOf,normalizeCode};
});
