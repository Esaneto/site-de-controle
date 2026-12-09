'use strict';
// Internal normalized contract only. These are NOT verified Mercado Livre event names.
// Call only after an authorized provider adapter has authenticated and mapped events.
const stages=Object.freeze({arrival:1,loading:2,departure:3,in_route:4,completed:5});
const statuses=Object.freeze({arrival:'arrived',loading:'loading',departure:'out',in_route:'out',completed:'done'});
const identifier=v=>typeof v==='string'&&v.trim().length>0&&v.length<=160;
const count=v=>Number.isSafeInteger(v)&&v>=0;
function validateEvent(e){
 if(!e||!identifier(e.id)||!identifier(e.externalRouteId)||!identifier(e.externalDriverId)||!Object.hasOwn(stages,e.stage)||typeof e.at!=='string'||!Number.isFinite(Date.parse(e.at))||!/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(e.at))throw Error('Invalid normalized event');
 if(e.dock!==undefined&&!identifier(e.dock))throw Error('Invalid dock');
 if(e.metrics!==undefined){const m=e.metrics;if(!m||![m.total,m.delivered,m.failed].every(count)||m.delivered+m.failed>m.total)throw Error('Invalid metrics');}
 return {id:e.id,externalRouteId:e.externalRouteId,externalDriverId:e.externalDriverId,stage:e.stage,at:new Date(e.at).toISOString(),...(e.dock?{dock:e.dock}:{}),...(e.metrics?{metrics:{total:e.metrics.total,delivered:e.metrics.delivered,failed:e.metrics.failed}}:{})};
}
// Events are matched only through explicitly verified provider route AND driver IDs.
// Never match by name or by a reused route code (e.g. H1).
function matchRoute(routes,event,bindings){
 const e=validateEvent(event);
 const matches=bindings.filter(b=>b.externalRouteId===e.externalRouteId&&b.externalDriverId===e.externalDriverId);
 if(matches.length!==1)return null;
 const b=matches[0],r=routes.filter(r=>r.id===b.routeId&&r.driverId===b.driverId&&r.driverId);
 return r.length===1?r[0]:null;
}
// Read-only projection. Does not release drivers or mutate the operational database.
function project(events,binding,now=Date.now()){
 if(!binding||!identifier(binding.externalRouteId)||!identifier(binding.externalDriverId))throw Error('Invalid binding');
 const byId=new Map();
 for(const raw of events){const e=validateEvent(raw);if(e.externalRouteId!==binding.externalRouteId||e.externalDriverId!==binding.externalDriverId)continue;
  if(byId.has(e.id)&&JSON.stringify(byId.get(e.id))!==JSON.stringify(e))throw Error('Conflicting event ID');byId.set(e.id,e);}
 const sorted=[...byId.values()].sort((a,b)=>Date.parse(a.at)-Date.parse(b.at)||stages[a.stage]-stages[b.stage]||a.id.localeCompare(b.id));
 const times={};let stage=null,metrics=null,dock=null;
 for(const e of sorted){if(!times[e.stage])times[e.stage]=e.at;
  if(!stage||stages[e.stage]>=stages[stage]){stage=e.stage;if(e.dock&&e.stage==='loading')dock=e.dock;}
  if(e.metrics)metrics=e.metrics;
 }
 const duration=(a,b)=>a&&b&&Date.parse(b)>=Date.parse(a)?Math.round((Date.parse(b)-Date.parse(a))/1000):null;
 const nowIso=new Date(now).toISOString(),departure=times.departure||times.in_route;
 const routeSeconds=duration(departure,times.completed||nowIso);
 const pending=metrics?metrics.total-metrics.delivered-metrics.failed:null;
 const processed=metrics?metrics.delivered+metrics.failed:null;
 const progress=metrics&&metrics.total>0?Math.round(processed/metrics.total*100):null;
 const successRate=processed>0?metrics.delivered/processed:null;
 const etaSeconds=stage&&['departure','in_route'].includes(stage)&&routeSeconds>0&&processed>0&&pending>0?Math.round(routeSeconds/processed*pending):null;
 return {stage,status:stage?statuses[stage]:null,dock,times,metrics,pending,progress,successRate,loadingSeconds:duration(times.loading,departure||(stage==='loading'?nowIso:null)),routeSeconds,etaSeconds,lastEventAt:sorted.at(-1)?.at||null,eventCount:sorted.length};
}
module.exports={validateEvent,matchRoute,project};
