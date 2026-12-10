// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import {buildModel} from '../../src/model/climate.js';
import {normalizeConfig} from '../../src/model/config.js';
import {FollowRegistry,resolveFollowSource} from '../../src/providers/follow-registry.js';
const entity='climate.example',source='sensor.example_status',now=Date.parse('2026-12-01T12:00:00Z');
const entries=[{entity_id:entity,platform:'versatile_thermostat',device_id:'vt-device'},
  {entity_id:'switch.renamed_follow',platform:'vtherm_follow_device_changes',device_id:'vt-device',translation_key:'follow_device_changes'}];
const panel={id:'cutoff',label:'Warm-room cutoff',source:{entity:source,attribute:'limiting'},states:[{value:true,label:'Limiting',tone:'warning'},{value:false,label:'Not limiting'}],details:[{label:'Reason',entity:source,attribute:'reason'},{label:'Threshold',entity:source,attribute:'threshold',kind:'temperature',unit:'°C'}]};
function fixture(){
  const config={entity,adapter:'vtherm',vt_telemetry:['follow'],status_panels:[structuredClone(panel)]};
  const hass={connected:true,config:{unit_system:{temperature:'°C'}},services:{climate:{set_temperature:{}}},states:{
    [entity]:{state:'heat',attributes:{configuration:{type:'over_climate'},is_ready:true,is_lock_configured:false,supported_features:1,temperature:20,current_temperature:19,min_temp:7,max_temp:30,target_temp_step:.5}},
    [source]:{state:'ok',attributes:{limiting:true,reason:'Above threshold',threshold:22},last_updated:new Date(now).toISOString()},
    'switch.renamed_follow':{state:'on',attributes:{}}}};
  const model=(proof=resolveFollowSource(entries,entity),time=now)=>buildModel(hass,config,null,{now:time,followSource:proof});
  return {hass,config,model,row:()=>model().headerOptions.find(row=>row.key==='status:cutoff'),follow:()=>model().vtReadings.find(row=>row.vtKey==='follow')};
}
test('status panels group exact reported facts without changing climate authority',()=>{
  const f=fixture(),row=f.row();assert.equal(row.value,'Limiting');assert.equal(row.activity,'active');
  assert.equal(row.statusDetails[0].value,'Above threshold');assert.equal(row.statusDetails[1].value,'22 °C');
  assert.match(row.detail,/does not apply protection/);assert.equal(f.model().canSet,true);
  f.hass.states[entity].attributes.is_ready=false;assert.equal(f.row().status,'available');assert.equal(f.model().canSet,false);
});
test('configured labels cannot turn unknown, missing, restored, stale or unexpected values into healthy status',()=>{
  for(const [value,status] of [[null,'unknown'],[undefined,'unknown'],['unknown','unknown'],['unavailable','unavailable'],['false','unknown'],[false,'available']]){
    const f=fixture();f.hass.states[source].attributes.limiting=value;assert.equal(f.row().status,status);
    if(value===false)assert.equal(f.row().value,'Not limiting');
  }
  const f=fixture();delete f.hass.states[source].attributes.limiting;assert.equal(f.row().status,'unavailable');
  f.hass.states[source].attributes.limiting=true;f.hass.states[source].attributes.restored=true;assert.equal(f.row().status,'unavailable');
  delete f.hass.states[source].attributes.restored;f.config.status_panels[0].source.max_age_seconds=10;
  assert.equal(f.model(undefined,now+11000).headerOptions.find(row=>row.key==='status:cutoff').status,'stale');
  f.hass.connected=false;assert.equal(f.row().status,'unavailable');
});
test('supporting evidence degrades independently and guards must positively match',()=>{
  const f=fixture();f.hass.states[source].attributes.threshold='warm';assert.equal(f.row().statusDetails[1].status,'invalid');assert.equal(f.row().value,'Limiting');
  f.config.status_panels[0].source.climate_attribute='thermostat';assert.equal(f.row().status,'invalid');
  f.hass.states[source].attributes.thermostat=entity;f.config.status_panels[0].source.ready_attribute='ready';assert.equal(f.row().status,'unknown');
  f.hass.states[source].attributes.ready=true;assert.equal(f.row().status,'available');
});
test('status config stays per-card and preserves inert future data; unsafe or oversized data is rejected',()=>{
  const input={status_panels:[{...panel,future:{values:[1,true]},source:{...panel.source,future:'kept'}}]};
  const result=normalizeConfig(input);result.status_panels[0].future.values.push(2);assert.deepEqual(input.status_panels[0].future.values,[1,true]);
  for(const change of [p=>p.states[0].value='unknown',p=>p.source.attribute='__proto__.bad',p=>p.states[0].tone='green;url(x)',p=>p.details=Array(13).fill(p.details[0]),p=>p.source.max_age_seconds=-1]){
    const p=structuredClone(panel);change(p);assert.throws(()=>normalizeConfig({status_panels:[p]}));
  }
  let reads=0;const p=structuredClone(panel);Object.defineProperty(p.source,'entity',{get(){reads++;return source;}});
  assert.throws(()=>normalizeConfig({status_panels:[p]}));assert.equal(reads,0);
  assert.throws(()=>normalizeConfig({get status_panels(){reads++;return [];}}));assert.equal(reads,0);
});
test('VT 12 Follow uses the exact plugin identity and live switch without enabling it',()=>{
  const f=fixture();assert.equal(f.follow().value,'On');assert.equal(f.follow().label,'Follow device changes');
  f.hass.states['switch.renamed_follow'].state='off';assert.equal(f.follow().value,'Off');
  for(const state of ['unknown','unavailable','invalid']){f.hass.states['switch.renamed_follow'].state=state;assert.notEqual(f.follow().status,'available');}
  f.hass.states['switch.renamed_follow'].state='on';f.hass.states['switch.renamed_follow'].attributes.restored=true;assert.equal(f.follow().status,'unavailable');
});
test('hidden but enabled VT and Follow entries retain live observations; disabled entries do not',()=>{
  const f=fixture();
  const hidden=entries.map(row=>({...row,hidden_by:'user',disabled_by:null}));
  const proof=resolveFollowSource(hidden,entity);
  assert.equal(proof.status,'verified');
  assert.equal(f.model(proof).vtReadings.find(row=>row.vtKey==='follow').value,'On');
  hidden[1].disabled_by='user';assert.equal(resolveFollowSource(hidden,entity).status,'disabled');
  hidden[1].disabled_by=null;hidden[0].disabled_by='user';assert.equal(resolveFollowSource(hidden,entity).status,'unavailable');
});
test('unverified plugin Follow never attributes a reading to an absent legacy source',()=>{
  const f=fixture();
  for(const status of ['idle','loading','unavailable','ambiguous','not_found','disabled']){
    const row=f.model({status}).vtReadings.find(row=>row.vtKey==='follow');
    assert.equal(row.source.entity,null);assert.equal(row.source.attribute,null);assert.equal(row.source.verified,false);
    assert.equal(row.value,null);
  }
  f.hass.connected=false;assert.equal(f.follow().source.entity,null);
  f.hass.connected=true;f.hass.states[entity].attributes.vtherm_over_climate={follow_underlying_temp_change:null};
  assert.equal(f.follow().source.entity,entity);assert.equal(f.follow().source.attribute,'vtherm_over_climate.follow_underlying_temp_change');
});
test('legacy Follow presence is authoritative even when unknown; unsupported VT types remain explicit',()=>{
  const f=fixture();f.hass.states[entity].attributes.vtherm_over_climate={follow_underlying_temp_change:false};assert.equal(f.follow().value,'Off');
  f.hass.states[entity].attributes.vtherm_over_climate.follow_underlying_temp_change=null;assert.equal(f.follow().status,'unknown');
  f.hass.states[entity].attributes.configuration.type='over_switch';assert.equal(f.follow().status,'unsupported');
});
test('names, another device, disabled sources, duplicates and ambiguous VT devices cannot prove Follow',()=>{
  for(const alter of [rows=>rows[1].platform='template',rows=>rows[1].device_id='other',rows=>rows[1].translation_key='other',rows=>rows[0].platform='generic_thermostat']){
    const rows=structuredClone(entries);alter(rows);assert.notEqual(resolveFollowSource(rows,entity).status,'verified');
  }
  assert.equal(resolveFollowSource([...entries,{...entries[1],entity_id:'switch.duplicate'}],entity).status,'ambiguous');
  assert.equal(resolveFollowSource([...entries,{...entries[0],entity_id:'climate.other'}],entity).status,'ambiguous');
  assert.equal(resolveFollowSource([entries[0],{...entries[1],disabled_by:'user'}],entity).status,'disabled');
  const f=fixture();assert.equal(f.model({status:'verified',anchor:'climate.other',entity:entries[1].entity_id}).vtReadings.find(row=>row.vtKey==='follow').status,'unknown');
  assert.match(f.model({status:'not_found'}).vtReadings.find(row=>row.vtKey==='follow').detail,/No matching plugin switch/);
});
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('Follow registry subscribes before listing, invalidates on events and ignores retired responses',async()=>{
  const requests=[],pending=[];let event,unsubscribed=0;
  const hass={connected:true,user:{id:'one'},connection:{socket:{},subscribeEvents:async(callback,type)=>{requests.push(type);event=callback;return ()=>unsubscribed++;}},callWS:message=>{requests.push(message.type);return new Promise(resolve=>pending.push(resolve));}};
  const registry=new FollowRegistry(()=>{});registry.sync(hass,entity,true);await tick();
  assert.deepEqual(requests,['entity_registry_updated','config/entity_registry/list']);pending.shift()(entries);await tick();assert.equal(registry.proof.status,'verified');
  event({data:{action:'remove',entity_id:entries[1].entity_id}});assert.equal(registry.proof.status,'loading');await tick();
  const stale=pending.shift();hass.connection.socket={};registry.sync(hass,entity,true);stale(entries);await tick();assert.equal(registry.proof.status,'loading');assert.equal(unsubscribed,1);
  pending.shift()([]);await tick();assert.equal(registry.proof.status,'unavailable');registry.stop();assert.equal(unsubscribed,2);
  assert.ok(requests.every(type=>['entity_registry_updated','config/entity_registry/list'].includes(type)));
});
test('Follow registry denied subscription cannot reuse proof or issue fallback writes',async()=>{
  const registry=new FollowRegistry(()=>{});let calls=0;
  registry.sync({connected:true,user:{id:'one'},connection:{subscribeEvents:async()=>{throw Error('denied');}},callWS:()=>calls++},entity,true);
  await tick();assert.equal(registry.proof.status,'unavailable');assert.equal(calls,0);registry.stop();
});
test('Follow registry retries failed subscriptions with capped backoff and recovers in the same session',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let attempts=0,lists=0,unsubscribed=0,deny=true;
  const hass={connected:true,user:{id:'one'},connection:{socket:{},subscribeEvents:async()=>{
    attempts++;if(deny)throw Error('temporarily unavailable');return()=>unsubscribed++;
  }},callWS:async message=>{assert.equal(message.type,'config/entity_registry/list');lists++;return entries;}};
  const registry=new FollowRegistry(()=>{});t.after(()=>registry.stop());
  registry.sync(hass,entity,true);await tick();assert.equal(attempts,1);
  for(const delay of [1000,2000,4000,8000,16000,30000,30000]){
    const before=attempts;
    for(let i=0;i<10;i++)registry.sync(hass,entity,true);
    t.mock.timers.tick(delay-1);await tick();assert.equal(attempts,before);assert.equal(registry.proof.status,'unavailable');assert.equal(lists,0);
    t.mock.timers.tick(1);await tick();assert.equal(attempts,before+1);
  }
  deny=false;t.mock.timers.tick(30000);await tick();
  assert.equal(lists,1);assert.equal(registry.proof.status,'verified');
  const recovered=attempts;t.mock.timers.tick(60000);await tick();assert.equal(attempts,recovered);
  registry.stop();assert.equal(unsubscribed,1);
});
test('retiring a Follow session cancels its scheduled retry and ignores late subscription success',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let attempts=0,lists=0,resolveSubscription,unsubscribed=0;
  const hass={connected:true,user:{id:'one'},connection:{socket:{},subscribeEvents:()=>{
    attempts++;return attempts===1?Promise.reject(Error('temporary')):new Promise(resolve=>resolveSubscription=resolve);
  }},callWS:()=>{lists++;return Promise.resolve(entries);}};
  const registry=new FollowRegistry(()=>{});t.after(()=>registry.stop());
  registry.sync(hass,entity,true);await tick();registry.stop();
  t.mock.timers.tick(30000);await tick();assert.equal(attempts,1);
  registry.sync(hass,entity,true);await tick();assert.equal(attempts,2);
  registry.sync(hass,entity,false);resolveSubscription(()=>{unsubscribed++;return Promise.reject(Error('cleanup unavailable'));});await tick();
  assert.equal(unsubscribed,1);assert.equal(lists,0);assert.equal(registry.proof.status,'idle');
  t.mock.timers.tick(30000);await tick();assert.equal(attempts,2);
});
