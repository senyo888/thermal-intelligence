// SPDX-License-Identifier: GPL-3.0-only
import { registryIds, registryIdsConflict } from './identity.js';

const text = value => typeof value === 'string' && value.trim().length > 0;
const enabled = entry => entry.disabled_by == null && entry.hidden_by == null;
const core = 'versatile_thermostat';
const plugin = 'vtherm_auto_start_stop';
const key = 'auto_start_stop_enable';
const thermostatIds = ['id', 'unique_id', 'config_entry_id'];
const identified = row => thermostatIds.some(field => text(row?.[field]));

// HA can replace or mutate a partial display row while the registry list is in
// flight. Preserve every known identifier, including those only present at
// provider verification. A device alone can host a different thermostat.
export function captureVTClimate(entity, identity, entities) {
  const cached = entities?.[entity];
  if (entities && !cached) return null;
  if (identity && (identity.entity_id !== entity || identity.platform !== core)) return null;
  if (cached && (!enabled(cached) || cached.hidden === true
      || cached.entity_id !== entity)) return null;
  // An omitted platform can rely on existing VT proof. A supplied platform
  // must agree, even when all the identifiers happen to match.
  if (cached && (Object.hasOwn(cached, 'platform') ? cached.platform !== core
      : !identified(identity?.verifiedIds))) return null;
  const ids = {};
  for (const row of [identity?.verifiedIds ?? identity, identity?.visibleIds, cached]) {
    if (registryIdsConflict(ids, row)) return null;
    Object.assign(ids, registryIds(row));
  }
  if (!identified(ids)) return null;
  return { ids, display: cached ? { ...cached } : null };
}

// A fresh click can select a replacement. Never reuse this display row as
// provider authority or let it change a lookup already in flight.
export function replacementVTClimate(entity, identity, entities) {
  const row = entities?.[entity];
  if (identity?.entity_id !== entity || identity.platform !== core || row?.platform !== core
      || !(registryIdsConflict(identity.verifiedIds, row) || registryIdsConflict(identity.visibleIds, row))) return null;
  return captureVTClimate(entity, null, entities);
}

// A reused entity ID may already belong to a different integration in the frontend.
function agreesWithCache(row, cached) {
  if (!cached || !enabled(cached) || cached.hidden === true) return false;
  // HA display rows omit null translation keys and some registry-only fields.
  if (cached.translation_key != null && cached.translation_key !== row.translation_key) return false;
  return ['entity_id', 'platform', 'device_id', 'config_entry_id', 'unique_id', 'id']
    .every(field => !Object.hasOwn(cached, field) || cached[field] === row[field]);
}

/** Registry-defined VT switch identity, never an entity-name guess. Navigation only. */
export function autoStartStopSwitch(entries, entity, entities, capturedClimate, verifiedIds) {
  if (!Array.isArray(entries) || typeof entity !== 'string' || !/^climate\.[a-z0-9_]+$/.test(entity)) return null;
  const anchors = entries.filter(row => row?.entity_id === entity);
  if (anchors.length !== 1) return null;
  const climate = anchors[0];
  if (climate.platform !== core || !enabled(climate) || !text(climate.device_id)
      || !text(climate.config_entry_id)) return null;
  // A registry list can omit the internal row ID present on a single-entry
  // read. Require a shared thermostat identifier and reject every conflict.
  if (verifiedIds && (registryIdsConflict(verifiedIds, climate)
      || !thermostatIds.some(field =>
        text(verifiedIds[field]) && verifiedIds[field] === climate[field]))) return null;
  if (capturedClimate && !agreesWithCache(climate, capturedClimate)) return null;
  if (entities && !agreesWithCache(climate, entities[entity])) return null;

  // Count competing identities before checking eligibility, including during migration.
  const pluginId = `${climate.unique_id}_${key}`;
  const switches = entries.filter(row => typeof row?.entity_id === 'string' && /^switch\.[a-z0-9_]+$/.test(row.entity_id));
  const candidates = switches.filter(row => {
    const sameDevice = row.device_id === climate.device_id;
    if (row.platform === core) return sameDevice && typeof row.unique_id === 'string' && /^.+_enable_auto_start_stop$/.test(row.unique_id);
    return row.platform === plugin && (sameDevice || row.unique_id === pluginId);
  });
  if (candidates.length !== 1) return null;
  const sw = candidates[0];
  if (!enabled(sw) || (entities && !agreesWithCache(sw, entities[sw.entity_id]))) return null;
  if (switches.filter(row => row.entity_id === sw.entity_id).length !== 1) return null;
  if (sw.platform === core) return sw.config_entry_id === climate.config_entry_id ? sw.entity_id : null;

  // Plugin 1.1.0 owns its own entry (possibly global). The VT climate's unique ID
  // is its core entry ID and must be the complete prefix of the plugin switch ID.
  if (climate.unique_id !== climate.config_entry_id || sw.unique_id !== pluginId || sw.translation_key !== key
      || sw.device_id !== climate.device_id || !text(sw.config_entry_id) || sw.config_entry_id === climate.config_entry_id) return null;
  if (entries.some(row => row !== climate && row?.platform === core && typeof row.entity_id === 'string' && row.entity_id.startsWith('climate.')
      && (row.device_id === climate.device_id || row.unique_id === climate.unique_id))) return null;
  return sw.entity_id;
}
