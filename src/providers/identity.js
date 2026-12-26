// SPDX-License-Identifier: GPL-3.0-only
import { readOwnPath } from '../model/telemetry.js';

const own = (object, key) => object != null && Object.hasOwn(object, key);

// Missing proof can allow an explicit adapter. Conflicting proof never can.
export const IDENTITY_REQUIRED = Symbol('registry proof required');

// Frontend rows can omit registry fields. Compare only shared identifiers,
// treating absent device IDs (undefined in the frontend, null in HA) alike.
const registryFields = ['id', 'unique_id', 'config_entry_id', 'device_id'];
export function registryIds(row) {
  const ids = {};
  for (const key of registryFields) {
    if (own(row, key)) ids[key] = row[key] ?? null;
  }
  return ids;
}

export function registryIdsConflict(left, right) {
  return registryFields.some(key => own(left, key) && own(right, key)
    && (left[key] ?? null) !== (right[key] ?? null));
}

export function lyricPlatformConflict(identity, entry) {
  if (!identity?.platform || !entry?.platform || identity.platform === 'versatile_thermostat') return false;
  return entry.entity_id === identity.entity_id && entry.platform !== identity.platform
    && (identity.platform === 'lyric' || entry.platform === 'lyric');
}

// A replacement can keep both the entity ID and the Lyric platform. Compare
// the current row with snapshots, never with the mutable frontend row itself.
export function lyricIdentityConflict(identity, entry) {
  if (lyricPlatformConflict(identity, entry)) return true;
  if (identity?.platform !== 'lyric') return false;
  // Losing a previously visible device is different from an optional ID
  // that was absent all along. A partial row can also contradict the old ID.
  if (identity.visibleIds?.device_id != null && !own(entry, 'device_id')) return true;
  // An empty ID snapshot still represents a row the card has seen. Only
  // a registry lookup without a frontend row can start without one.
  if (!entry) return identity.visibleIds != null;
  const verified = identity.verifiedIds ?? identity;
  // A cached row may omit device_id entirely. A new device cannot vouch
  // for itself just because there was no shared field to compare.
  if (own(entry, 'device_id') && entry.device_id != null
      && verified.device_id == null && identity.visibleIds?.device_id == null) return true;
  return entry.entity_id !== identity.entity_id || registryIdsConflict(verified, entry)
    || registryIdsConflict(identity.visibleIds, entry);
}

export function resolveProvider(config, identity, currentEntry) {
  const unknown = (status, reason) => ({ kind: 'unknown', status, label: 'Provider unverified', evidence: 'No matching registry evidence', reason });
  if (!config.entity) return unknown('unconfigured', 'Select a climate entity.');
  const unverifiedVT = currentEntry?.entity_id === config.entity
    && currentEntry.platform === 'versatile_thermostat' && identity?.platform !== 'versatile_thermostat';
  if (unverifiedVT || identity === IDENTITY_REQUIRED || lyricIdentityConflict(identity, currentEntry)) {
    return unknown('invalid', 'Controls are paused until Home Assistant verifies the thermostat provider.');
  }
  if (identity !== null && identity !== undefined) {
    if (!own(identity, 'entity_id') || identity.entity_id !== config.entity || !own(identity, 'platform') || typeof identity.platform !== 'string' || !identity.platform.trim()) {
      return unknown('invalid', 'Registry identity does not match the selected entity.');
    }
    const isVT = identity.platform === 'versatile_thermostat';
    if (!isVT && config.adapter === 'vtherm') return unknown('invalid', 'The selected VT adapter conflicts with the entity registry.');
    return {
      kind: isVT ? 'vtherm' : 'standard', status: 'verified',
      label: isVT ? 'Versatile Thermostat' : 'Home Assistant climate',
      evidence: `Entity registry: ${identity.platform}`,
      reason: isVT && config.adapter === 'standard' ? 'Registry identifies VT; VT readiness restrictions remain active.' : '',
    };
  }
  if (config.adapter === 'auto') return unknown('unknown', 'Provider lookup is pending or unavailable. Select an adapter explicitly if this entity is not registered.');
  return {
    kind: config.adapter, status: 'configured',
    label: config.adapter === 'vtherm' ? 'Versatile Thermostat' : 'Home Assistant climate',
    evidence: 'Explicit card configuration; registry unavailable', reason: '',
  };
}

export function providerReadiness(provider, attributes) {
  if (provider.kind === 'unknown') return { status: 'unknown', ready: false, reason: provider.reason };
  if (provider.kind === 'standard') return { status: 'not_applicable', ready: true, reason: 'No additional readiness contract is declared for standard climate entities.' };
  if (!own(attributes, 'is_ready') || typeof attributes.is_ready !== 'boolean') {
    return { status: 'unknown', ready: false, reason: 'Versatile Thermostat readiness is unknown.' };
  }
  // VT retains the previous locked flag when both lock scopes are disabled.
  // Only explicit disabled configuration retires that flag; unknown stays guarded.
  if (attributes.is_ready && readOwnPath(attributes, 'is_lock_configured').value !== false) {
    const locked = readOwnPath(attributes, 'specific_states.is_locked');
    const lockUsers = readOwnPath(attributes, 'lock_manager.lock_users');
    if (locked.value === true && lockUsers.value !== false) return { status: 'locked', ready: false, reason: 'Versatile Thermostat is locked for user control, or the lock scope is unknown.' };
    if (own(attributes, 'is_lock_configured') && attributes.is_lock_configured === true && typeof locked.value !== 'boolean') return { status: 'unknown', ready: false, reason: 'Versatile Thermostat lock state is unknown.' };
  }
  return attributes.is_ready
    ? { status: 'ready', ready: true, reason: 'Versatile Thermostat reports initialization complete.' }
    : { status: 'not_ready', ready: false, reason: 'Versatile Thermostat is not ready.' };
}
