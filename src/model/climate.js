// SPDX-License-Identifier: GPL-3.0-only
import { finiteNumber, normalizeConfig } from './config.js';
import { buildSourceTelemetry } from './telemetry.js';
import { IDENTITY_REQUIRED, registryIds, registryIdsConflict, providerReadiness, resolveProvider } from '../providers/identity.js';
import { vthermDetails, vthermLock } from '../providers/vtherm.js';

export const FEATURES = Object.freeze({ TARGET_TEMPERATURE: 1, TARGET_TEMPERATURE_RANGE: 2, FAN_MODE: 8, PRESET_MODE: 16, SWING_MODE: 32, SWING_HORIZONTAL_MODE: 512 });
const own = (object, key) => object != null && Object.hasOwn(object, key);
const attr = (attributes, key) => own(attributes, key) ? attributes[key] : undefined;
const number = (attributes, key) => finiteNumber(attr(attributes, key));
const strings = (value) => Array.isArray(value) ? [...new Set(value.filter((item) => typeof item === 'string' && item.trim()))] : [];
const serviceAvailable = (hass, name) => own(hass?.services?.climate, name) && hass.services.climate[name] !== null && hass.services.climate[name] !== undefined;

// An omitted platform can signal a replacement under the same entity ID.
// Only registry identifiers and target support matter, never live temperatures.
export function partialRegistryKey(hass, entity) {
  const row = hass?.entities?.[entity];
  if (!row || row.entity_id !== entity || own(row, 'platform')) return null;
  const flags = hass.states?.[entity]?.attributes?.supported_features;
  const targets = Number.isSafeInteger(flags) && flags >= 0
    ? flags & (FEATURES.TARGET_TEMPERATURE | FEATURES.TARGET_TEMPERATURE_RANGE) : null;
  return JSON.stringify([targets, registryIds(row)]);
}

// Only observation treats an omitted device ID and a null device ID alike.
// Keep the raw fields for registry conflict checks and replacement detection.
function lyricObservationIds(row) {
  const ids = registryIds(row);
  if (ids.device_id === null) delete ids.device_id;
  return ids;
}

export function sameLyricIds(left, right, verified = null) {
  const prior = lyricObservationIds(left);
  const current = lyricObservationIds(right);
  // A sparse frontend row can gain the device already proved by the registry.
  // Never use that exception to compare two independent registry replies.
  if (!own(prior, 'device_id') && current.device_id != null && current.device_id === verified?.device_id) {
    delete current.device_id;
  }
  return JSON.stringify(prior) === JSON.stringify(current);
}

// A partial row still needs the checked target capabilities. Once the Lyric
// label returns, verify identity separately from the capabilities of the sent request.
export function matchesLyricIdentity(hass, entity, proof) {
  const row = hass?.entities?.[entity];
  if (!proof || !row || row.entity_id !== entity) return false;
  if (!own(row, 'platform')) return proof.key === partialRegistryKey(hass, entity);
  if (row.platform !== 'lyric') return false;
  const { verified } = proof;
  if (registryIdsConflict(verified, row)) return false;
  const visible = lyricObservationIds(proof.visible);
  const ids = lyricObservationIds(row);
  return Object.keys(visible).every(key => ids[key] === visible[key])
    && Object.keys(ids).every(key => own(visible, key) || ids[key] === verified[key]);
}

// A confirmed range-only replacement must not pass its edit permission
// to a different row, even when the row vanishes between two hass updates.
export function rangeOnlyTarget(hass, entity) {
  const flags = hass?.states?.[entity]?.attributes?.supported_features;
  return Number.isSafeInteger(flags) && flags >= 0 && !!(flags & FEATURES.TARGET_TEMPERATURE_RANGE)
    && !(flags & FEATURES.TARGET_TEMPERATURE);
}

export function rangeRegistryKey(hass, entity) {
  return rangeOnlyTarget(hass, entity) ? partialRegistryKey(hass, entity) : null;
}

function activityFor(state, provider, available, connected) {
  if (!connected) return { label: 'Disconnected', detail: 'Activity cannot be refreshed.' };
  if (!available) return { label: 'Unavailable', detail: 'The climate entity has no available state.' };
  const reported = attr(state.attributes, 'hvac_action');
  if (typeof reported !== 'string' || !reported.trim() || ['unknown', 'unavailable'].includes(reported)) return { label: 'Unknown', detail: 'No integration-reported activity is available.' };
  if (provider.kind === 'vtherm' && reported === 'heating') return { label: 'Heat requested', detail: 'Versatile Thermostat reports heating; physical heat delivery is not verified.' };
  return { label: `${reported.charAt(0).toUpperCase()}${reported.slice(1)} (reported)`, detail: 'Thermostat-reported activity; physical heat delivery is not verified.' };
}

export function buildModel(hass, rawConfig, identity = null, { now = Date.now(), followSource = null } = {}) {
  const config = normalizeConfig(rawConfig);
  const state = own(hass?.states, config.entity) ? hass.states[config.entity] : null;
  const attributes = state?.attributes ?? {};
  const connected = hass?.connected === true || (hass?.connected !== false && hass?.connection?.connected === true);
  const available = !!state && typeof state.state === 'string' && !['unknown', 'unavailable', ''].includes(state.state);
  // In-place registry changes can precede the next hass update and render.
  const partial = identity?.platform === 'lyric' ? partialRegistryKey(hass, config.entity) : null;
  const replaced = identity?.rangeKey !== undefined && identity.rangeKey !== rangeRegistryKey(hass, config.entity);
  const proof = replaced || (partial !== null && partial !== identity.partialKey) ? IDENTITY_REQUIRED : identity;
  const provider = resolveProvider(config, proof, hass?.entities?.[config.entity]);
  const readiness = providerReadiness(provider, attributes);
  const ready = connected && available && readiness.ready;
  const unitValue = hass?.config?.unit_system?.temperature;
  const unit = ['°C', '°F'].includes(unitValue) ? unitValue : null;
  const min = number(attributes, 'min_temp');
  const max = number(attributes, 'max_temp');
  const advertisedStep = attr(attributes, 'target_temp_step');
  const step = advertisedStep !== undefined ? finiteNumber(advertisedStep) : config.step ?? (unit === '°C' ? 0.5 : unit === '°F' ? 1 : null);
  const stepSource = advertisedStep !== undefined ? 'entity' : config.step !== undefined ? 'configuration' : 'display increment';
  const flags = number(attributes, 'supported_features');
  const supported = Number.isSafeInteger(flags) && flags >= 0 ? flags : 0;
  const has = (flag) => (supported & flag) === flag;
  const boundsValid = min !== null && max !== null && min < max && Number.isFinite(max - min);
  // Lyric can report both endpoints in Heat or Cool, but its service only
  // consumes a pair in Auto. Never infer a writable setpoint from either end.
  const lyric = provider.status === 'verified' && identity.platform === 'lyric';
  const single = has(FEATURES.TARGET_TEMPERATURE);
  const range = has(FEATURES.TARGET_TEMPERATURE_RANGE);
  const singleMode = state?.state === 'heat' || state?.state === 'cool';
  let readOnlyRange = false;
  if (lyric && ready && singleMode && single && range && unit && boundsValid && attr(attributes, 'temperature') === null) {
    const low = number(attributes, 'target_temp_low');
    const high = number(attributes, 'target_temp_high');
    readOnlyRange = low !== null && high !== null && min <= low && low <= high && high <= max;
  }
  const ranged = readOnlyRange || (range && (state?.state === 'heat_cool' || (!lyric && !single)));
  const singleTarget = single && (!lyric || singleMode);
  const keys = ranged ? ['target_temp_low', 'target_temp_high'] : singleTarget ? ['temperature'] : [];
  const targets = Object.fromEntries(keys.map((key) => [key, number(attributes, key)]));
  const stepValid = step !== null && step > 0 && boundsValid && step <= max - min && Number.isSafeInteger(Math.floor((max - min) / step));
  const targetsValid = keys.length > 0 && keys.every((key) => targets[key] !== null && targets[key] >= min && targets[key] <= max)
    && (!ranged || targets.target_temp_low <= targets.target_temp_high);
  let reason = !config.entity ? 'Select a climate entity.' : !connected ? 'Home Assistant is disconnected.' : !available ? 'The climate entity is unavailable or unknown.' : !readiness.ready ? readiness.reason : '';
  const controlReason = reason;
  if (readOnlyRange) {
    provider.reason = 'Lyric reports both targets during automatic changeover. The range is read-only in Heat and Cool.';
    reason = provider.reason;
  }
  if (!reason) reason = !keys.length ? 'Temperature setting is unsupported.' : !unit ? 'Temperature unit is unknown.' : !boundsValid ? 'Temperature limits are invalid or unavailable.' : !stepValid ? 'Temperature step is invalid.' : !targetsValid ? 'The current target is invalid or unavailable.' : !serviceAvailable(hass, 'set_temperature') ? 'The set_temperature service is unavailable.' : '';
  const canSet = ready && !reason;
  const choiceSpecs = [
    ['hvac_mode', 'HVAC mode', 'hvac_modes', null, 'set_hvac_mode'],
    ['preset_mode', 'Preset', 'preset_modes', FEATURES.PRESET_MODE, 'set_preset_mode'],
    ['fan_mode', 'Fan', 'fan_modes', FEATURES.FAN_MODE, 'set_fan_mode'],
    ['swing_mode', 'Swing', 'swing_modes', FEATURES.SWING_MODE, 'set_swing_mode'],
    ['swing_horizontal_mode', 'Horizontal swing', 'swing_horizontal_modes', FEATURES.SWING_HORIZONTAL_MODE, 'set_swing_horizontal_mode'],
  ];
  const choices = choiceSpecs.map(([key, label, list, flag, service]) => {
    const options = strings(attr(attributes, list));
    const capability = flag === null || has(flag);
    const enabled = ready && capability && options.length > 0 && serviceAvailable(hass, service);
    const value = key === 'hvac_mode' ? state?.state ?? null : attr(attributes, key) ?? null;
    const reason = controlReason || (!capability ? 'Unsupported by this climate entity.' : !options.length ? 'No supported options reported.' : !serviceAvailable(hass, service) ? `The ${service} service is unavailable.` : '');
    return { key, label, options: capability ? options : [], value, service, enabled, status: !capability ? 'unsupported' : enabled ? 'available' : 'unavailable', reason };
  });
  if (provider.kind === 'vtherm') {
    const version = attr(attributes, 'version');
    if (typeof version === 'string' && version.trim()) provider.version = version;
  }
  const current = number(attributes, 'current_temperature');
  const presentation = buildSourceTelemetry(hass, config, { entity: config.entity, followSource, attrs: attributes, state: state?.state ?? null, action: available ? attr(attributes, 'hvac_action') ?? null : null, provider, ready, available, current, unit, min, max, ranged, keys, targets, choices }, now, connected);
  return {
    entity: config.entity, name: config.name || attr(attributes, 'friendly_name') || config.entity || 'Thermal Intelligence',
    provider, connected, available, ready, readiness, unit, min, max, step, stepSource,
    lock: provider.kind === 'vtherm' ? vthermLock(attributes, connected && available) : null,
    keys, targets, ranged, readOnlyRange, current, choices, canSet, reason,
    attrs: attributes, state: state?.state ?? null, action: available ? attr(attributes, 'hvac_action') ?? null : null,
    activity: activityFor(state, provider, available, connected),
    ownership: { label: 'Unknown', detail: 'No authoritative ownership contract is configured; presets and temperatures do not establish ownership.' },
    ...presentation, details: provider.kind === 'vtherm' ? vthermDetails(attributes, connected && available) : [],
  };
}

/** Clamp to the valid min-anchored grid; never manufacture a non-grid maximum. */
export function quantize(value, min, max, step) {
  if (![value, min, max, step].every((item) => typeof item === 'number' && Number.isFinite(item)) || min >= max || !Number.isFinite(max - min) || step <= 0 || step > max - min || !Number.isSafeInteger(Math.floor((max - min) / step))) throw new Error('Invalid temperature value, limits or step.');
  const last = Math.floor((max - min) / step + 1e-9);
  const position = Math.max(0, Math.min(last, Math.round((Math.max(min, Math.min(max, value)) - min) / step)));
  const result = min + position * step;
  // Remove binary floating-point noise without erasing a small valid increment.
  const digits = Math.max(0, Math.min(100, Math.ceil(-Math.log10(step)) + 10));
  return Number(result.toFixed(digits));
}

/** First or last min-anchored grid point inside this endpoint's allowed interval. */
export function targetBoundary(model, key, end) {
  if (!model?.canSet || !model.keys?.includes(key)) throw new Error('Temperature control is unavailable.');
  const { min, max, step } = model;
  const lower = model.ranged && key === 'target_temp_high' ? model.targets.target_temp_low : min;
  const upper = model.ranged && key === 'target_temp_low' ? model.targets.target_temp_high : max;
  const first = Math.ceil((lower - min) / step - 1e-9);
  const last = Math.floor((upper - min) / step + 1e-9);
  if (first > last) throw new Error('No valid temperature step within this range.');
  const value = quantize(min + (end ? last : first) * step, min, max, step);
  if (value < lower || value > upper) throw new Error('No valid temperature step within this range.');
  return value;
}

/** Return temperature parameters only. The dispatcher owns the captured entity ID. */
export function targetPayload(model, key, proposedValue) {
  if (!model?.canSet || !model.keys?.includes(key)) throw new Error(model?.reason || 'Temperature control is unavailable.');
  const value = quantize(proposedValue, model.min, model.max, model.step);
  const values = { ...model.targets, [key]: value };
  if (model.ranged && (values.target_temp_low === null || values.target_temp_high === null || values.target_temp_low > values.target_temp_high)) throw new Error('The low target must not exceed the high target.');
  return values;
}
