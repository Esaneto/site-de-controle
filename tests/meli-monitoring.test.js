'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {validateEvent,matchRoute,project}=require('../meli-monitoring');
const binding={externalRouteId:'meli-r1',externalDriverId:'meli-d1',routeId:'r1',driverId:'d1'};
const evt=(id,stage,time,extra={})=>({id,externalRouteId:'meli-r1',externalDriverId:'meli-d1',stage,at:'2026-12-08T'+time+'-03:00',...extra});
test('duplicates and out of order events do not regress stage',()=>{
 const arrived=evt('a','arrival','08:00:00'),loading=evt('b','loading','08:05:00',{dock:'H1'}),out=evt('c','departure','08:25:00');
 const p=project([out,loading,arrived,out],binding,Date.parse('2026-12-08T09:25:00-03:00'));
 assert.equal(p.status,'out');assert.equal(p.dock,'H1');assert.equal(p.eventCount,3);assert.equal(p.loadingSeconds,1200);assert.equal(p.routeSeconds,3600);
});
test('metrics, pending, estimate and completion',()=>{
 const out=evt('c','departure','08:00:00'),active=evt('d','in_route','09:00:00',{metrics:{total:100,delivered:48,failed:2}});
 const p=project([out,active],binding,Date.parse('2026-12-08T09:00:00-03:00'));
 assert.equal(p.pending,50);assert.equal(p.progress,50);assert.equal(p.successRate,.96);assert.equal(p.etaSeconds,3600);
 const finished=evt('e','completed','10:00:00',{metrics:{total:100,delivered:98,failed:2}});
 assert.equal(project([out,active,finished],binding).status,'done');
 assert.equal(project([out,active,finished],binding).etaSeconds,null);
});
test('rejects invalid totals and ambiguous identity',()=>{
 assert.throws(()=>validateEvent(evt('a','arrival','08:00:00',{metrics:{total:1,delivered:2,failed:0}})));
 const event=evt('a','arrival','08:00:00'),routes=[{id:'r1',driverId:'d1'}];
 assert.equal(matchRoute(routes,event,[binding]),routes[0]);
 assert.equal(matchRoute(routes,event,[binding,binding]),null);
 assert.equal(matchRoute([{id:'r1',driverId:'d2'}],event,[binding]),null);
});
test('empty source does not manufacture status or metrics',()=>{
 const p=project([],binding);assert.equal(p.status,null);assert.equal(p.progress,null);assert.equal(p.lastEventAt,null);
});
