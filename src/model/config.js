// SPDX-License-Identifier: GPL-3.0-only
import { validHumidityBands, legacyHumidityBands } from './humidity.js';
import { VT_READINGS } from './vt-catalog.js';
import { normalizeStatusPanels, assertStatusPanelData } from './status-panel-config.js';

export const LEGACY_CARD_TAG = 'thermal-intelligence-beta-card';
export const LEGACY_EDITOR_TAG = 'thermal-intelligence-beta-card-editor';
// Only prereleases from before the first stable card used the beta tag as their primary type.
const legacyPrerelease = typeof __TI_VERSION__ !== 'undefined' && /^(?:0\.\d+\.\d+|1\.0\.0)-/.test(__TI_VERSION__);
export const CARD_TAG = legacyPrerelease ? LEGACY_CARD_TAG : 'thermal-intelligence-thermostat';
export const EDITOR_TAG = legacyPrerelease ? LEGACY_EDITOR_TAG : 'thermal-intelligence-thermostat-editor';
export const CARD_TYPE = `custom:${CARD_TAG}`;
export const SCHEMA_VERSION = 1;
export const TELEMETRY_KINDS = ['temperature', 'humidity', 'trend', 'valve', 'energy', 'power', 'window', 'motion', 'presence', 'power_management', 'follow', 'custom'];
export const BACKGROUNDS = ['blue', 'plum', 'black'];
const FORBIDDEN_KEYS = new Set(['__proto__', 'prototype', 'constructor']);
const ENTITY = /^[a-z0-9_]+\.[a-z0-9_]+$/;

export function isRecord(value) {
  return value !== null && typeof value === 'object'
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

export function finiteNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || !value.trim() || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim())) return null;
  const result = Number(value);
  return Number.isFinite(result) ? result : null;
}

function numberOption(value, name, positive = false) {
  if (typeof value !== 'number' || !Number.isFinite(value) || (positive && value <= 0)) {
    throw new Error(`${name} must be a finite${positive ? ' positive' : ''} number.`);
  }
  return value;
}

function safeText(value, name, { empty = false } = {}) {
  if (typeof value !== 'string' || (!empty && !value.trim()) || /[\u0000-\u001f\u007f<>]/u.test(value)) {
    throw new Error(`${name} must be plain text.`);
  }
  return value;
}

export function assertConfigAuthorityData(raw) {
  if (!isRecord(raw)) throw new Error('Card configuration must be an object.');
  // Spreading configuration must never materialize accessor-backed command authority.
  const data = (object, key) => {
    const descriptor = Object.getOwnPropertyDescriptor(object, key);
    if (descriptor && !Object.hasOwn(descriptor, 'value')) throw new Error(`${key} must be plain configuration data.`);
    return descriptor?.value;
  };
  const schema = data(raw, 'schema_version'), mapping = data(raw, 'mapped_controls');
  const panels = data(raw, 'status_panels');
  if (panels !== undefined) assertStatusPanelData(panels);
  // Schema-1 blobs are inert. Walk only recognized schema-2 fields, never unrelated
  // future settings. JSON-shaped malformed rows still reach row-local validation.
  if (schema !== 2) return;
  const plain = value => {
    if (value && typeof value === 'object' && !Array.isArray(value) && !isRecord(value)) throw new Error('Optional control must use plain configuration objects.');
    return isRecord(value);
  };
  if (!plain(mapping)) return;
  data(mapping, 'version'); data(mapping, 'enabled');
  const items = data(mapping, 'items');
  if (!Array.isArray(items) || items.length !== 1) return;
  const item = data(items, '0');
  if (!plain(item)) return;
  for (const key of ['kind', 'entity', 'label', 'icon']) data(item, key);
}

/** Copy mapping data without evaluating accessors or aliasing nested JSON values. */
function snapshotMapping(value, seen = new WeakMap()) {
  if (!Array.isArray(value) && !isRecord(value)) return value;
  if (seen.has(value)) return seen.get(value);
  const copy = Array.isArray(value) ? [] : Object.create(Object.getPrototypeOf(value));
  seen.set(value, copy);
  const descriptors = Object.getOwnPropertyDescriptors(value);
  for (const descriptor of Object.values(descriptors)) {
    if (Object.hasOwn(descriptor, 'value')) descriptor.value = snapshotMapping(descriptor.value, seen);
  }
  return Object.defineProperties(copy, descriptors);
}

/** Project a dialog draft without executing accessors or serialization hooks.
 * Unknown JSON data stays independent; unsupported values make export incomplete.
 * The accepted configuration is never changed by this presentation-only copy.
 */
export function snapshotDialogConfig(config) {
  let complete = true;
  const omitted = Symbol('omitted'), ancestors = new WeakSet();
  const copy = value => {
    if (value === null || typeof value === 'string' || typeof value === 'boolean'
      || (typeof value === 'number' && Number.isFinite(value))) return value;
    if ((!Array.isArray(value) && !isRecord(value)) || ancestors.has(value)) {
      complete = false; return omitted;
    }
    ancestors.add(value);
    const descriptors = Object.getOwnPropertyDescriptors(value);
    const result = Array.isArray(value) ? new Array(descriptors.length.value) : Object.create(null);
    for (const [key, descriptor] of Object.entries(descriptors)) {
      if (!descriptor.enumerable) continue;
      if (!Object.hasOwn(descriptor, 'value')) { complete = false; continue; }
      const child = copy(descriptor.value);
      if (child !== omitted) Object.defineProperty(result, key, {value:child, enumerable:true, writable:true, configurable:true});
    }
    ancestors.delete(value);
    return result;
  };
  return {config:copy(config), complete};
}

export function normalizeConfig(raw) {
  assertConfigAuthorityData(raw);
  if (raw.type !== undefined && raw.type !== CARD_TYPE && raw.type !== `custom:${LEGACY_CARD_TAG}`) throw new Error(`Card type must be ${CARD_TYPE}.`);
  const schemaVersion = Object.getOwnPropertyDescriptor(raw, 'schema_version')?.value;
  if (schemaVersion !== undefined && ![SCHEMA_VERSION, 2].includes(schemaVersion)) throw new Error('Unsupported configuration schema_version.');
  const entity = raw.entity === undefined ? '' : raw.entity;
  if (typeof entity !== 'string' || (entity !== '' && (!ENTITY.test(entity) || !entity.startsWith('climate.')))) {
    throw new Error('Select a climate entity.');
  }
  const adapter = raw.adapter === undefined ? 'auto' : raw.adapter;
  if (!['auto', 'standard', 'vtherm'].includes(adapter)) throw new Error('Adapter must be auto, standard or vtherm.');
  const background = raw.background === undefined ? 'blue' : raw.background;
  if (!BACKGROUNDS.includes(background)) throw new Error('Background must be blue, plum or black.');
  // Retain a saved prototype setting for round trips; the source UI uses background.
  if (raw.theme !== undefined && !['auto', 'light', 'dark'].includes(raw.theme)) throw new Error('Legacy theme must be auto, light or dark.');
  const result = { ...raw, type: CARD_TYPE, schema_version: schemaVersion ?? SCHEMA_VERSION, entity, adapter, background };
  if (raw.status_panels !== undefined) result.status_panels = normalizeStatusPanels(raw.status_panels);
  if (Object.hasOwn(raw, 'mapped_controls')) result.mapped_controls = snapshotMapping(raw.mapped_controls);
  for (const key of ['trend_entity', 'humidity_entity', 'valve_position_entity']) {
    if (raw[key] !== undefined && (typeof raw[key] !== 'string' || (raw[key] !== '' && (!ENTITY.test(raw[key]) || !raw[key].startsWith('sensor.'))))) {
      throw new Error(`${key} must be a sensor entity ID or empty.`);
    }
  }
  if (raw.response_arc !== undefined) {
    if (!isRecord(raw.response_arc)) throw new Error('response_arc must be an object.');
    const response = { ...raw.response_arc };
    for (const [key, domain] of [['room_sensor', 'sensor'], ['native_thermostat', 'climate'], ['confirmed_output', 'climate'], ['heat_source', 'climate']]) {
      const value = response[key];
      if (value !== undefined && (typeof value !== 'string' || (value !== '' && (!ENTITY.test(value) || !value.startsWith(`${domain}.`))))) {
        throw new Error(`response_arc.${key} must be a ${domain} entity ID or empty.`);
      }
    }
    if (response.freshness_minutes !== undefined) {
      numberOption(response.freshness_minutes, 'response_arc.freshness_minutes', true);
      if (response.freshness_minutes > 30) throw new Error('response_arc.freshness_minutes must be at most 30 minutes.');
    }
    result.response_arc = response;
  }
  if (raw.name !== undefined) result.name = safeText(raw.name, 'Name', { empty: true });
  if (raw.step !== undefined) result.step = numberOption(raw.step, 'Step', true);
  for (const key of ['show_activity', 'show_details']) {
    if (raw[key] !== undefined && typeof raw[key] !== 'boolean') throw new Error(`${key} must be true or false.`);
    result[key] = raw[key] ?? true;
  }
  if (raw.preset_labels !== undefined && !isRecord(raw.preset_labels)) throw new Error('preset_labels must be an object.');
  result.preset_labels = {};
  for (const [key, label] of Object.entries(raw.preset_labels ?? {})) {
    if (FORBIDDEN_KEYS.has(key)) throw new Error('Invalid preset label key.');
    safeText(key, 'Preset key');
    result.preset_labels[key] = safeText(label, 'Preset label');
  }
  if (raw.telemetry !== undefined && !Array.isArray(raw.telemetry)) throw new Error('telemetry must be an array.');
  result.telemetry = (raw.telemetry ?? []).map((entry) => {
    if (!isRecord(entry) || !TELEMETRY_KINDS.includes(entry.kind)) throw new Error('Unsupported telemetry kind.');
    if (typeof entry.entity !== 'string' || (entry.entity !== '' && !ENTITY.test(entry.entity))) throw new Error('Telemetry entity must be an entity ID or empty.');
    const copy = { ...entry };
    if (['temperature','humidity','trend','valve','energy','power'].includes(entry.kind) && entry.unit_attribute !== undefined) {
      safeText(entry.unit_attribute, 'Measurement unit attribute');
      if (!entry.attribute || entry.unit_attribute.split('.').some(part => !/^\w+$/.test(part) || FORBIDDEN_KEYS.has(part))) {
        throw new Error('A measurement unit attribute requires a numeric reading, a value attribute and a safe own-property path.');
      }
    }
    if (entry.attribute !== undefined) {
      safeText(entry.attribute, 'Telemetry attribute');
      if (entry.attribute.split('.').some((part) => !part || FORBIDDEN_KEYS.has(part))) throw new Error('Invalid telemetry attribute path.');
    }
    for (const key of ['label', 'unit']) if (entry[key] !== undefined) safeText(entry[key], `Telemetry ${key}`);
    if (entry.max_age_seconds !== undefined) numberOption(entry.max_age_seconds, 'Telemetry max_age_seconds', true);
    return copy;
  });
  if (raw.features !== undefined && !Array.isArray(raw.features)) throw new Error('features must be an array.');
  result.features = (raw.features ?? []).map((entry) => {
    if (!isRecord(entry) || typeof entry.entity !== 'string' || (entry.entity !== '' && !ENTITY.test(entry.entity))) throw new Error('A feature requires an entity ID or an empty setup source.');
    const copy = { ...entry };
    for (const key of ['label', 'unit']) if (entry[key] !== undefined) safeText(entry[key], `Feature ${key}`, { empty: true });
    if (entry.attribute !== undefined && entry.attribute !== '') {
      safeText(entry.attribute, 'Feature attribute');
      if (entry.attribute.split('.').some((part) => !/^\w+$/.test(part) || FORBIDDEN_KEYS.has(part))) throw new Error('Invalid feature attribute path.');
    }
    if (entry.icon !== undefined && (typeof entry.icon !== 'string' || !/^[a-z0-9_-]+:[a-z0-9_-]+$/i.test(entry.icon))) throw new Error('Feature icon must be a named icon, such as mdi:thermometer.');
    if (entry.preset !== undefined) {
      safeText(entry.preset, 'Feature preset');
      if (FORBIDDEN_KEYS.has(entry.preset)) throw new Error('Invalid feature preset value.');
    }
    return copy;
  });
  if (raw.vt_telemetry !== undefined) {
    if (!Array.isArray(raw.vt_telemetry) || new Set(raw.vt_telemetry).size !== raw.vt_telemetry.length || raw.vt_telemetry.some(key=>typeof key!=='string'||!Object.hasOwn(VT_READINGS,key))) throw new Error('Choose supported VT readings.');
    result.vt_telemetry = [...raw.vt_telemetry];
  }
  if (raw.header_icons !== undefined) {
    if (!isRecord(raw.header_icons)) throw new Error('header_icons must be an object.');
    result.header_icons = {...raw.header_icons};
    for (const key of ['hidden','order']) if (raw.header_icons[key] !== undefined) {
      const values=raw.header_icons[key];
      if (Array.isArray(values) && values.length > 256) {
        throw new Error(key === 'hidden'
          ? 'You can hide up to 256 top-row icons. Show a hidden icon or remove an unused key from header_icons.hidden in the card’s YAML.'
          : 'You can order up to 256 top-row icons. Remove unused keys from header_icons.order in the card’s YAML.');
      }
      if (!Array.isArray(values)||new Set(values).size!==values.length||values.some(value=>typeof value!=='string'||!value.length||value.length>2048||/[\u0000-\u001f\u007f]/u.test(value))) throw new Error(`header_icons.${key} must contain unique reading keys.`);
      result.header_icons[key]=[...values];
    }
  }
  for(const key of ['control_source','house_preset','schedule','schedule_preset']) if(raw[key]!==undefined) {
    const mapping=raw[key];
    if(!isRecord(mapping)||typeof mapping.entity!=='string'||(mapping.entity!==''&&!ENTITY.test(mapping.entity)))throw new Error(`${key} requires an entity ID or an empty source.`);
    for(const field of ['attribute','climate_attribute','ready_attribute'])if(mapping[field]!==undefined){
      safeText(mapping[field],`${key}.${field}`);
      if(mapping[field].split('.').some(part=>!/^\w+$/.test(part)||FORBIDDEN_KEYS.has(part)))throw new Error(`Invalid ${key} attribute path.`);
    }
    if(mapping.max_age_seconds!==undefined)numberOption(mapping.max_age_seconds,`${key}.max_age_seconds`,true);
    if(mapping.clear_attributes!==undefined&&(!Array.isArray(mapping.clear_attributes)||mapping.clear_attributes.length>16||mapping.clear_attributes.some(path=>typeof path!=='string'||!path.length||path.split('.').some(part=>!/^\w+$/.test(part)||FORBIDDEN_KEYS.has(part)))))throw new Error(`Invalid ${key} clear attributes.`);
    result[key]={...mapping};
  }
  if (raw.humidity_bands !== undefined) {
    if (!isRecord(raw.humidity_bands)) throw new Error('humidity_bands must be an object.');
    if (!validHumidityBands(raw.humidity_bands) && !legacyHumidityBands(raw.humidity_bands)) throw new Error('Humidity guides require ordered integer dry_below < good_min < good_max < wet_above within 0–100, or explicit legacy low < high bounds. Do not mix the formats.');
    result.humidity_bands = { ...raw.humidity_bands };
  }
  return result;
}
