// SPDX-License-Identifier: GPL-3.0-only
import {buildTelemetry, readOwnPath} from './readings.js';
export const statusTimestamp = value => Number.isFinite(Date.parse(value)) ? new Date(value).toISOString().slice(0,19).replace('T',' ')+' UTC' : 'Not reported';
const colours = {neutral:'#a9b8cb', active:'#62c9b5', warning:'#efb86b', error:'#ef7777'};
const display = value => typeof value === 'boolean' ? value ? 'On' : 'Off' : String(value);
function observation(hass, source, labels, climate, now, connected) {
  let row = buildTelemetry(hass, {telemetry:[{...source, kind:source.kind ?? 'custom'}]}, now, connected, climate)[0];
  const attrs = hass?.states?.[source.entity]?.attributes ?? {};
  if (row.status === 'available' && attrs.restored === true) row = {...row,status:'unavailable',value:null,detail:'Restored data is not a current observation.'};
  if (row.status === 'available' && source.climate_attribute && readOwnPath(attrs, source.climate_attribute).value !== climate.entity)
    row = {...row, status:'invalid', value:null, detail:'This source does not identify the selected thermostat.'};
  if (row.status === 'available' && source.ready_attribute && readOwnPath(attrs, source.ready_attribute).value !== true)
    row = {...row, status:'unknown', value:null, detail:'This source has not confirmed that its report is ready.'};
  if (row.status !== 'available') return {...row, text:row.status.charAt(0).toUpperCase()+row.status.slice(1), tone:'neutral'};
  const raw = source.attribute ? readOwnPath(attrs, source.attribute).value : hass.states[source.entity].state;
  const match = labels?.find(item => Object.is(item.value, raw));
  if (labels?.length && !match) return {...row, status:'unknown', value:null, text:'Unknown', tone:'neutral', detail:'The source reports a value outside the configured status labels.'};
  return {...row, text:match?.label ?? `${display(row.value)}${row.unit ? ` ${row.unit}` : ''}`, tone:match?.tone ?? 'neutral', detail:match?.description ?? row.detail};
}

/** Describe reported evidence; never calculate protection policy or grant controls. */
export function buildStatusPanels(hass, config, climate, now, connected) {
  return (config.status_panels ?? []).map(panel => {
    const row = observation(hass, panel.source, panel.states, climate, now, connected);
    const details = (panel.details ?? []).map(item => {
      const value = observation(hass, item, item.states, climate, now, connected);
      return {label:item.label, value:value.text, status:value.status, explanation:value.detail, source:value.source};
    });
    return {...row, kind:'status', label:panel.label, shortLabel:panel.label, key:`status:${panel.id}`, group:'primary', topic:'status',
      value:row.text, unit:null, entity:row.source.entity, attribute:row.source.attribute, icon:panel.icon ?? 'mdi:information-outline', colour:row.status === 'available' ? colours[row.tone] : '#8795a8',
      activity:row.status !== 'available' ? 'unknown' : row.tone === 'neutral' ? 'neutral' : 'active',
      detail:[row.detail, panel.description, 'Reported status only. TI does not apply protection, run timers or verify physical output.'].filter(Boolean).join(' '),
      statusDetails:details, detailRows:[{label:'Reported at', value:statusTimestamp(row.source.timestamp)}]};
  });
}
