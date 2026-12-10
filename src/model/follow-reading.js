// SPDX-License-Identifier: GPL-3.0-only
import {buildTelemetry,readOwnPath} from './readings.js';
const path='vtherm_over_climate.follow_underlying_temp_change';
export function pluginFollowNeeded(hass, entity) {
  const attrs=hass?.states?.[entity]?.attributes??{};
  return !readOwnPath(attrs,path).found && ['over_climate','over_climate_valve'].includes(readOwnPath(attrs,'configuration.type').value);
}
export function followReading(row,hass,config,climate,now,connected) {
  const attrs=hass?.states?.[config.entity]?.attributes??{};
  const type=readOwnPath(attrs,'configuration.type').value;
  const legacy=readOwnPath(attrs,path);
  if(!legacy.found)row={...row,source:{entity:null,attribute:null,verified:false}};
  if(typeof type==='string'&&!['over_climate','over_climate_valve'].includes(type))return {...row,status:'unsupported',value:null,detail:'Follow applies to a VT controlling a climate entity.'};
  // An explicitly unknown legacy field is still evidence, not permission to substitute a source.
  if(legacy.found)return row;
  const proof=climate.followSource;
  const note='VT 12 moved Follow to the optional VTherm Follow Device Changes integration. TI reads its switch on this thermostat’s device; it does not install or enable Follow.';
  if(!connected||!climate.available)return {...row,status:'unavailable',value:null,detail:note};
  if(!pluginFollowNeeded(hass,config.entity)||proof?.status!=='verified'||proof.anchor!==config.entity)return {...row,status:proof?.status==='disabled'?'disabled':'unknown',value:null,detail:`${note} ${proof?.status==='ambiguous'?'More than one matching source was found.':proof?.status==='not_found'?'No matching plugin switch was found.':'A current plugin source has not been verified.'}`};
  const state=hass?.states?.[proof.entity];
  const result=buildTelemetry(hass,{telemetry:[{kind:'follow',entity:proof.entity,label:'Follow device changes'}]},now,connected,climate)[0];
  if(state?.attributes?.restored===true)return {...result,status:'unavailable',value:null,detail:'This switch is restored data, not a current Follow observation.'};
  return {...result,detail:`${result.detail} The plugin follows device setpoint and mode changes. ${note}`};
}
