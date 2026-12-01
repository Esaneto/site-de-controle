const CACHE=__CACHE__,ASSETS=__ASSETS__;
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS.map(a=>new Request(a,{cache:'reload'})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url);
 if(e.request.method!=='GET'||u.origin!==self.location.origin||u.pathname.startsWith('/api/')||u.pathname==='/health')return;
 if(e.request.mode==='navigate'){
  e.respondWith((async()=>{
   const c=await caches.open(CACHE),cached=await c.match('./index.html');
   try{const controller=new AbortController(),t=setTimeout(()=>controller.abort(),3500);try{const r=await fetch(e.request,{cache:'no-cache',signal:controller.signal});if(r.ok)return r;}finally{clearTimeout(t)}}catch{}
   return cached||fetch(e.request);
  })());return
 }
 const url=new URL(e.request.url);url.search='';
 const allowed=ASSETS.some(a=>new URL(a,self.location.href).href===url.href);
 if(allowed)e.respondWith(caches.open(CACHE).then(c=>c.match(url.href)).then(r=>r||fetch(e.request)));
});