'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {normalize,install}=require('../meli-snapshot-api');
const scope={facility_id:'SRJ4',carrier_id:'c1'};
const row={id:'r1',driverId:'123',driverName:'Example',facilityId:'SRJ4',carrierId:'c1',status:'unknown',total:10,delivered:5,notDelivered:1,pending:4,delayed:true,cookie:'secret',buyer:{address:'private'}};
test('allowlist and scope isolation',()=>{const v=normalize(row,scope);assert.equal(v.delivered,5);assert.equal(v.status,'unknown');assert.equal(v.delayed,true);assert.equal(v.cookie,undefined);assert.equal(v.buyer,undefined);assert.equal(normalize({...row,carrierId:'other'},scope),null);assert.equal(normalize({...row,facilityId:'other'},scope),null);assert.equal(normalize({...row,driverId:null},scope),null)});
test('unknown or invalid counts are never converted to zero',()=>{const v=normalize({...row,delivered:-1,pending:undefined,total:1.5},scope);assert.equal(v.delivered,null);assert.equal(v.pending,null);assert.equal(v.total,null)});
test('endpoints are mounted with account/admin authorization and no state mutation routes',()=>{const calls=[];const app={post:(...a)=>calls.push(['POST',...a]),get:(...a)=>calls.push(['GET',...a])};const auth=()=>{},adminOnly=()=>{},express={json:()=>()=>{}};install({app,express,pool:null,auth,adminOnly});const find=p=>calls.find(c=>c[1]===p);assert.equal(find('/api/meli/pair')[2],auth);assert.equal(find('/api/meli/pair')[3],adminOnly);assert.equal(find('/api/meli/revoke')[3],adminOnly);assert.equal(find('/api/meli/monitor')[2],auth);assert.equal(calls.length,4)});
