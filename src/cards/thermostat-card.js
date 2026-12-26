// SPDX-License-Identifier: GPL-3.0-only
import { bindHumidityTrack } from './humidity-track.js';
import { normalizeConfig, snapshotDialogConfig, CARD_TYPE, EDITOR_TAG } from '../model/config.js';
import { IDENTITY_REQUIRED, lyricIdentityConflict, lyricPlatformConflict, registryIds, registryIdsConflict } from '../providers/identity.js';
import { FollowRegistry } from '../providers/follow-registry.js';
import { pluginFollowNeeded } from '../model/follow-reading.js';
import { buildModel, matchesLyricIdentity, sameLyricIds, partialRegistryKey, rangeOnlyTarget, rangeRegistryKey, targetPayload, targetBoundary, quantize } from '../model/climate.js';
import { CommandCoordinator } from '../commands/coordinator.js';
import { styles, mappedControlStyles, expandedStyles } from './styles.js';
import { selectHeaderIcons } from '../model/header-icons.js';
import { compactHeader, headerPresentation } from './header-presentation.js';
import { renderCard } from './source-view.js';
import { renderDialog, dialogStyles, headerPreview } from './dialogs.js';
import { humidityBands, moveHumidityBoundary } from '../model/humidity.js';
import { lockCapability } from '../providers/lock-control.js';
import { lockDialog, lockScope, lockRelock } from './lock-dialog.js';
import { mappedCapability, ownValue } from '../model/mapped-control.js';
import { MappedRegistry, registryEventAffects } from '../providers/mapped-registry.js';
import { mappedDialog } from './mapped-dialog.js';
import { bindActivationFeedback, feedbackStyles } from './interaction-feedback.js';
import { IconSettingsDialog } from './icon-settings-dialog.js';
import { autoStartStopSwitch, captureVTClimate, replacementVTClimate } from '../providers/vt-feature-link.js';

const format = value => Number.isFinite(value) ? new Intl.NumberFormat(undefined, { maximumSignificantDigits: 12 }).format(value) : '—';
const REGISTRY_TIMEOUT_MS = 10000;
const RANGE_WATCH_LIMIT = 3;
const REGISTRY_READ_LIMIT = 3;
const REGISTRY_TIMEOUT = Symbol('Registry read timed out');
const registryKey = row => JSON.stringify(registryIds(row));
const conflictingFields = (ids, row) => Object.keys(ids).filter(key => registryIdsConflict({ [key]: ids[key] }, row));
const registryPlatform = (row, entity) => row?.entity_id === entity && typeof row.platform === 'string' && row.platform.trim()
  ? row.platform : null;

function confirmsField(key, left, right) {
  if (!Object.hasOwn(left, key) || !Object.hasOwn(right, key)) return false;
  // HA allows an unlinked device or config entry. Agreement on absence
  // still needs a real registry ID to settle a previous conflict.
  if ((key === 'device_id' || key === 'config_entry_id') && left[key] == null && right[key] == null) key = 'id';
  return typeof left[key] === 'string' && left[key].trim() !== '' && left[key] === right[key];
}

// A background tab can deliver a late reply before its timeout runs.
async function featureRegistryRead(hass, message) {
  const expiresAt = Date.now() + REGISTRY_TIMEOUT_MS;
  let timer;
  try {
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => reject(REGISTRY_TIMEOUT), REGISTRY_TIMEOUT_MS);
    });
    const reply = await Promise.race([hass.callWS(message), deadline]);
    if (Date.now() >= expiresAt) throw REGISTRY_TIMEOUT;
    return reply;
  } finally {
    clearTimeout(timer);
  }
}

function metadataUpdate(event, entity) {
  const data = ownValue(event, 'data');
  if (ownValue(data, 'action') !== 'update' || ownValue(data, 'entity_id') !== entity
      || Object.hasOwn(data, 'old_entity_id')) return false;
  if (!Object.hasOwn(data, 'changes')) return true;
  const changes = ownValue(data, 'changes');
  return !!changes && typeof changes === 'object' && !Array.isArray(changes)
    && !Object.hasOwn(changes, 'entity_id') && !Object.hasOwn(changes, 'platform')
    && !Object.keys(registryIds(changes)).length;
}

// Preserve the meaning of an already sent target through an identity check.
// Values themselves can change as the thermostat reports the requested target.
function temperatureKey(model) {
  if (!model.keys.length || !model.keys.every(key => Number.isFinite(model.targets[key]))) return null;
  // The coordinator checks the actual preset separately, including the
  // one-way hold transition Lyric can report after dispatch.
  return JSON.stringify([model.state, model.unit, model.min, model.max, model.step, model.keys]);
}

const previewHosts = new Set(['hui-card-preview', 'hui-dialog-edit-card', 'hui-dialog-create-card', 'hui-card-element-editor']);

export class ThermalIntelligenceCard extends HTMLElement {
  constructor() {
    super(); this.attachShadow({ mode: 'open' }); bindActivationFeedback(this.shadowRoot);
    this._view = document.createElement('div'); this.shadowRoot.append(this._view);
    this._animationOffset = Date.now() % 4000;
    this.config = normalizeConfig({}); this._preview = false; this._editMode = false;
    this._identity = null; this._identityToken = 0; this._knownVT = new Set(); this._vtByConnection = new WeakMap(); this._configRevision = 0;
    // Every entry requires an independent registry read. The platform can be
    // unknown after reconnect, or provisional while the first read is pending.
    this._requiredIdentities = new Map();
    this._rangeWatchFailures = 0;
    this._open = false; this._activeTarget = 'temperature'; this._registryStatus = 'idle';
    this._coordinator = new CommandCoordinator({ refreshLyric: () => this._refreshLyricOnReply(), onChange: status => {
      this._manualFeedback=null;
      if(status.phase==='observed'&&status.service==='set_temperature') {
        const current=buildModel(this._hass??{},this.config,this._identity);
        const matches=status.target===current.entity&&Object.entries(status.values).every(([key,value])=>
          typeof current.targets[key]==='number'&&Number.isFinite(current.targets[key])&&Math.abs(current.targets[key]-value)<1e-6);
        if(matches)this._manualFeedback={status,tuple:this._manualTuple()};
      }
      this._scheduleRender();
    } });
    this._followRegistry = new FollowRegistry(() => this._scheduleRender());
    this._mappedChecks = new Map();
    this._mappedIdFields = new Map();
    this._mappedRegistry = new MappedRegistry(anchor => this._mappedChanged(anchor));
  }
  static getStubConfig(hass, entities = [], fallback = []) {
    const candidates = [...entities, ...fallback, ...Object.keys(hass?.states ?? {})];
    return { type: CARD_TYPE, entity: candidates.find(id => typeof id === 'string' && id.startsWith('climate.')) ?? '', adapter: 'auto' };
  }
  static async getConfigElement() { return document.createElement(EDITOR_TAG); }
  getCardSize() { return this._open ? 10 : 6; }
  getGridOptions() { return { columns: 6, min_columns: 4, rows: 'auto' }; }
  _retireLookup() {
    this._stopRangeWatch();
    // A card edit can retain the mapped anchor but starts a new lookup.
    this._recheckedAnchor = null;
    // An edit or reattachment must not turn provisional display data into
    // verified proof just because the previous request was cancelled.
    const entity = this.config.entity;
    const current = this._hass?.entities?.[entity];
    if (this._registryStatus === 'verified' && lyricIdentityConflict(this._identity, current)) {
      this._invalidateIdentity(registryPlatform(current, entity));
    } else if (this._registryStatus === 'loading' && !this._requiredIdentities.has(entity)) {
      const row = current?.entity_id === entity && typeof current.platform === 'string' && current.platform.trim()
        ? current : this._lookupRow;
      if (row) this._invalidateIdentity(row.platform, { provisional: true });
    }
    this._lookupRow = null;
    this._registryKey = null;
    this._identityToken++;
  }
  setConfig(config) {
    const next = normalizeConfig(config);
    this._retireLookup();
    this._closeDialog(); this._cancelDraft(); this.config = next; this._configRevision++;
    this._identity = null;
    this._refreshIdentity(); this._updateContext(); this._scheduleRender();
  }
  set hass(value) {
    this._hass = value;
    this._syncIdentityContext();
    this._refreshIdentity();
    const model = this.model();
    this._updateContext(model);
    this._coordinator.observe(value?.states?.[this.config.entity]);
    this._coordinator.observe(value?.states?.[this._mappedCapability(model).entity]);
    this._scheduleRender();
  }
  get hass() { return this._hass; }
  set preview(value) { this._featureLookup=null; this._preview = value === true; this._cancelDraft(); this._updateContext(); this._scheduleRender(); }
  get preview() { return this._preview; }
  set editMode(value) { this._featureLookup=null; this._editMode = value === true; this._cancelDraft(); this._updateContext(); this._scheduleRender(); }
  get editMode() { return this._editMode; }
  connectedCallback() { this._refreshIdentity(); this._updateContext(); this._scheduleRender(); }
  disconnectedCallback() { this._closeDialog(); this._followRegistry.stop(); this._mappedRegistry.stop(); clearTimeout(this._collapseTimer); clearTimeout(this._freshnessTimer); this._retireLookup(); this._cancelDraft(); this._coordinator.cancel('Card detached. Any remote outcome remains unverified.'); this._cardNotice(this.model()); this._expireNotice(); }
  _isPreview() {
    if (this._preview || this._editMode || this.config.preview === true) return true;
    let node = this;
    while (node) {
      if (previewHosts.has(node.localName)) return true;
      node = node.parentElement ?? node.getRootNode?.().host ?? null;
    }
    return false;
  }
  _updateContext(model = this.model()) {
    if (this._draftContext && !this._draftStillValid(model)) this._cancelDraft('Thermostat context changed. The draft was cancelled.');
    if(this._featureLookup&&(!this._guard(model).allowed||model.vtReadings.find(row=>row.vtKey==='auto_start_stop')?.status!=='available'))this._featureLookup=null;
    if (this._featureLookup && !this._featureLookup.matches()) {
      this._featureLookup.cancel();
      this._featureLookup = null;
    }
    const capability = this._lockCapability();
    const mapped = this._mappedCapability(model);
    const checkingLyric = this._checkingTargets() && !!this._lyricTargetCheck.climateIdentity
      && this.isConnected && model.available && this._hass.states?.[this.config.entity]?.entity_id === this.config.entity;
    const trackTemperature = checkingLyric || (this._identity?.platform === 'lyric' && model.canSet);
    this._coordinator.updateContext({ hass: this._hass, entity: this.config.entity, preview: this._isPreview(), contextKey: this._configRevision,
      model: { ready: model.ready && this._registryStatus !== 'loading', checkingLyric,
        lyricIdentity: this._identity?.platform === 'lyric' ? this._identity : null,
        temperatureKey: trackTemperature ? temperatureKey(model) : null, lockReady: capability.allowed, mapped } });
    this._checkLockIntent(capability);
    this._checkMappedIntent(mapped);
  }
  _refreshLyricOnReply() {
    // The service response can arrive after an in-place change to the row
    // but before the next hass assignment. Use the normal verification path.
    if (!this.isConnected || !this._sameSession(this._identityContext, this._session())) return;
    const entity = this.config.entity, cached = this._hass.entities?.[entity];
    const partial = partialRegistryKey(this._hass, entity);
    if (this._registryStatus === 'loading') {
      // This may be the only callback that sees a temporary removal.
      if (this._queueIdentityChange(partial, cached)) this._updateContext();
      return;
    }
    if (this._registryStatus !== 'verified' || this._identity?.platform !== 'lyric') return;
    if (lyricIdentityConflict(this._identity, cached) || (partial && partial !== this._identity.partialKey)) {
      this._refreshIdentity();
      this._updateContext();
    }
  }
  _checkingTargets() {
    const check = this._lyricTargetCheck, entity = this.config.entity;
    if (this._registryStatus !== 'loading' || !check || check.candidate !== this._requiredIdentities.get(entity)) return false;
    return check.climateIdentity ? matchesLyricIdentity(this._hass, entity, check.climateIdentity)
      : this._lookupPartialKey === partialRegistryKey(this._hass, entity);
  }
  _mappedChanged(anchor) {
    const pending = this._requiredIdentities.get(this.config.entity);
    if (anchor && pending?.switchRead) this._checkSwitchRead(pending, pending.switchRead);
    this._updateContext();
    this._retryVTCorrection(anchor);
    this._recheckMappedConflict(anchor);
    this._scheduleRender();
  }
  _retryVTCorrection(anchor) {
    const entity = this.config.entity;
    const correction = this._requiredIdentities.get(entity)?.vtCorrection;
    const visible = this._hass.entities?.[entity];
    // Three independent reads can fail against a lagging frontend row.
    // Only a new mapped read and a correction of every disputed field
    // can justify one final VT lookup. Neither can grant controls.
    if (correction && this._registryStatus === 'unavailable' && this._registryAttempts === REGISTRY_READ_LIMIT
        && anchor?.platform === 'versatile_thermostat' && this._mappedRegistry.proof.anchor === anchor
        && visible?.entity_id === entity && (!Object.hasOwn(visible, 'platform') || visible.platform === anchor.platform)
        && sameLyricIds(correction.ids, anchor) && !registryIdsConflict(visible, anchor)
        && correction.fields.every(key => confirmsField(key, visible, anchor))) {
      this._refreshIdentity({ correctedVT: { anchor, fields: correction.fields } });
    }
  }
  _recheckMappedConflict(anchor) {
    // Either lookup can finish first. Each new mapped read has a distinct
    // anchor object. A second disagreement must not start a read loop.
    if (!anchor || anchor === this._recheckedAnchor
        || !this._mappedEvidence().needsRecheck || this._mappedRegistry.proof.anchor !== anchor) return;
    // A saved mapping can reveal a new registry ID for the same VT. Only
    // another VT read can settle that dispute, never a Standard fallback.
    const vt = this._knownVT.has(this.config.entity);
    if (vt && (anchor.platform !== 'versatile_thermostat' || this._identity.platform !== anchor.platform)) return;
    this._recheckedAnchor = anchor;
    this._registryStatus = 'unavailable';
    this._invalidateIdentity(vt ? anchor.platform : null);
    this._refreshIdentity();
  }
  _rememberMappedIds(entity, anchor, direct, reset) {
    // Either read can be richer, even for an ordinary thermostat. Keep only
    // field names as a veto during an outage, never as proof of identity.
    const fields = reset ? new Set() : this._mappedIdFields.get(entity) ?? new Set();
    for (const ids of [registryIds(anchor), direct ?? {}]) {
      for (const [key, value] of Object.entries(ids)) {
        if (value != null) fields.add(key);
      }
    }
    this._mappedIdFields.set(entity, fields);
    return fields;
  }
  _mappedEvidence() {
    const proof = this._mappedRegistry.sync(this._hass, this.config, this.isConnected);
    const verified = this._registryStatus === 'verified' && this._sameSession(this._identityContext, this._session());
    const conflict = verified && !!proof.anchor
      && (this._identity.platform !== proof.anchor.platform || registryIdsConflict(this._identity.verifiedIds, proof.anchor));
    const matches = verified && !!proof.anchor && !conflict;
    const pairAgreed = matches && proof.status === 'verified';
    const entity = this.config.entity;
    const restrictiveAnchor = ['lyric', 'versatile_thermostat'].includes(proof.anchor?.platform);
    const previous = this._mappedChecks.get(entity);
    const restricted = restrictiveAnchor || !!previous || this._identity?.platform === 'lyric';
    const ordinaryConflict = conflict && !restrictiveAnchor && !this._knownVT.has(entity) && this._identity.platform !== 'lyric';
    const mismatch = (restricted && conflict) || ordinaryConflict;
    // The two thermostat reads can agree before the optional switch answers.
    // Only independent, matching registry replies can clear a dispute this way.
    const exact = matches && sameLyricIds(proof.anchor, this._identity.verifiedIds);
    const visible = this._hass?.entities?.[entity];
    const direct = verified ? this._identity.verifiedIds : null;
    // A switch refresh can remove the anchor before the range listener
    // starts. Retain its extra identifiers only to veto a replacement.
    if (pairAgreed && this._identity.rangeKey && this._identity.registryRead && !this._rangeWatch?.stop) {
      this._identity.activationIds = { ...registryIds(proof.anchor), ...this._identity.activationIds, ...direct };
    }
    // A verified switch can accompany a sparse thermostat reply. Only a
    // pair with matching thermostat identifiers can retire earlier fields.
    const fields = this._mappedRegistry.ids
      ? this._rememberMappedIds(entity, proof.anchor, direct, pairAgreed && exact) : [];
    // A confirmed unlink on a Standard thermostat is not an omitted
    // field, even when its optional switch has not answered.
    const lostField = matches && [...fields].some(key => proof.anchor[key] == null && direct[key] == null
      && (restrictiveAnchor || !previous?.disputed?.has(key) || !confirmsField(key, proof.anchor, direct)));
    const thermostatAgreed = pairAgreed || (exact && this._identity.registryRead
      && !lostField
      && (!visible || (visible.entity_id === entity
        && (!Object.hasOwn(visible, 'platform') || visible.platform === proof.anchor.platform)
        && !registryIdsConflict(visible, proof.anchor))));
    // A refresh can remove the anchor before the thermostat reply. Only
    // an already matched thermostat can survive that gap. Its earlier
    // identifiers can veto a replacement, never verify the current read.
    const replaced = verified && previous?.anchor
      && (previous.anchor.platform !== this._identity.platform || !sameLyricIds(previous.ids, this._identity.verifiedIds));
    // Every provider must prove the fields that actually changed. Two
    // sparse rows omitting the disputed ID cannot settle that conflict.
    const disputed = new Set(previous?.disputed);
    if (mismatch) for (const key of conflictingFields(direct, proof.anchor)) disputed.add(key);
    // A switch refresh can deliver several sparse rows before the user
    // retries. Keep the first value for each field until verification ends.
    // These observations can veto a reply, never authorize a control.
    const retryIds = this._rangeWatch?.retryIds;
    if (retryIds) {
      for (const ids of [direct, registryIds(proof.anchor)]) {
        if (!ids) continue;
        for (const key of conflictingFields(retryIds, ids)) disputed.add(key);
        for (const [key, value] of Object.entries(ids)) {
          if (!Object.hasOwn(retryIds, key)) retryIds[key] = value;
        }
      }
    }
    const missingProof = disputed.size > 0 && (!matches || !this._identity.registryRead
      || [...disputed].some(key => !confirmsField(key, proof.anchor, direct)));
    const unconfirmed = missingProof || (replaced && !(thermostatAgreed && exact));
    if (verified && !this._mappedRegistry.ids) {
      this._mappedIdFields.delete(entity);
      this._mappedChecks.delete(entity);
    } else if (thermostatAgreed && !restrictiveAnchor && !unconfirmed) {
      this._mappedChecks.delete(entity);
    } else if (mismatch || unconfirmed || (restricted && lostField)) {
      this._mappedChecks.set(entity, { ...previous, disputed, status: 'disputed' });
    } else if (restrictiveAnchor && (thermostatAgreed || previous?.status !== 'disputed')) {
      if (matches) this._mappedChecks.set(entity, { status: 'matched', anchor: proof.anchor, ids: this._identity.verifiedIds });
      // Omitted fields neither contradict the last match nor replace its IDs.
      else if (previous?.anchor?.platform !== proof.anchor.platform
          || registryIdsConflict(previous.anchor, proof.anchor) || registryIdsConflict(previous.ids, proof.anchor)) {
        this._mappedChecks.set(entity, { ...previous, status: 'pending' });
      }
    }
    const check = this._mappedChecks.get(entity);
    const requiresThermostat = !!check || this._identity?.platform === 'lyric';
    const blocked = (check && check.status !== 'matched') || (requiresThermostat && !verified);
    // A sparse VT cache can omit IDs from a previous match without
    // contradicting any field. Request proof once, never from the cache.
    const cachedVTDispute = matches && blocked && proof.anchor.platform === 'versatile_thermostat'
      && !this._identity.registryRead;
    return { proof: conflict ? null : proof, needsRecheck: mismatch || cachedVTDispute || (matches && missingProof),
      requiresThermostat, thermostatVerified: pairAgreed && !blocked,
      climateIdentity: blocked ? IDENTITY_REQUIRED : this._identity };
  }
  _mappedCapability(model = this.model()) {
    const { proof, requiresThermostat, thermostatVerified } = this._mappedEvidence();
    const entity = this.config.entity;
    const timeoutOnly = this._requiredIdentities.get(entity)?.timeoutOnly === true
      && this._sameSession(this._identityContext, this._session()) && !this._lookupRow
      && !registryPlatform(this._hass?.entities?.[entity], entity);
    return mappedCapability({ config:this.config, hass:this._hass, proof, model, checkingTargets:this._checkingTargets(),
      requiresThermostat, thermostatVerified, timeoutOnly,
      preview:this._isPreview(), attached:this.isConnected, knownVT:this._knownVT.has(this.config.entity) });
  }
  _lockCapability() {
    return lockCapability({ hass:this._hass, entity:this.config.entity, identity:this._identity, registryStatus:this._registryStatus, preview:this._isPreview(), attached:this.isConnected });
  }
  _session() {
    return { connection:this._hass?.connection, socket:this._hass?.connection?.socket, user:this._hass?.user?.id, connected:this._hass?.connected === true };
  }
  _sameSession(a, b) { return !!a && Object.keys(b).every(key => a[key] === b[key]); }
  async _openAutoStartStop() {
    const root=this._dialogHost?.shadowRoot,entity=this.config.entity,revision=this._configRevision,session=this._session();
    if(!root||this._featureLookup)return;
    const current=()=>root===this._dialogHost?.shadowRoot&&entity===this.config.entity&&revision===this._configRevision&&this._sameSession(session,this._session());
    const eligible=()=>current()&&this._guard().allowed&&this.model().vtReadings.find(row=>row.vtKey==='auto_start_stop')?.status==='available';
    if(!eligible())return;
    if(typeof this._hass?.callWS!=='function') {
      const node=root.querySelector('[data-vt-feature-status]');if(node)node.textContent='VT switch identity cannot be checked in this connection. Open VT device settings instead.';return;
    }
    const message=text=>{if(current()){const node=root.querySelector('[data-vt-feature-status]');if(node)node.textContent=text;}};
    const unavailable='A unique available VT auto start/stop switch could not be verified. Open VT device settings to check the feature.';
    const original = this._identity;
    const verified = captureVTClimate(entity, original, this._hass.entities);
    const captured = verified ?? replacementVTClimate(entity, original, this._hass.entities);
    if (!captured) { message(unavailable); return; }
    let proof = verified ? original : null;
    const matches = () => {
      if (this._identity !== original) return false;
      const climate = captureVTClimate(entity, proof, this._hass.entities);
      return climate && (!captured.display || climate.display) && !registryIdsConflict(captured.ids, climate.ids);
    };
    const token = { matches, cancel: () => message(unavailable) };
    this._featureLookup = token;
    const valid = () => {
      if (this._featureLookup !== token || !eligible()) return false;
      if (matches()) return true;
      token.cancel();
      return false;
    };
    message('Finding this thermostat’s VT switch…');
    try {
      // Bind a replacement independently for this navigation only. A switch
      // lookup cannot grant thermostat, lock or mapped-switch permissions.
      if (!verified) {
        const row = await featureRegistryRead(this._hass, { type: 'config/entity_registry/get', entity_id: entity });
        if (!valid()) return;
        if (row?.entity_id !== entity || row.platform !== 'versatile_thermostat'
            || row.disabled_by != null || row.hidden_by != null || row.hidden === true
            || !Object.keys(captured.ids).every(key => confirmsField(key, captured.ids, row))) {
          token.cancel(); return;
        }
        proof = { entity_id: entity, platform: row.platform, verifiedIds: registryIds(row) };
      }
      const entries = await featureRegistryRead(this._hass, { type: 'config/entity_registry/list' });
      if (!valid()) return;
      const target=autoStartStopSwitch(entries,entity,this._hass.entities,captured.display,verified ? captured.ids : proof.verifiedIds),state=target?this._hass.states?.[target]:null;
      if(!target||state?.entity_id!==target||state.attributes?.restored===true||!['on','off'].includes(state.state)) {
        message(unavailable);return;
      }
      // No service is dispatched. Subsequent actions belong to HA's native dialog.
      this._closeDialog();this._moreInfo(target);
    } catch {if(this._featureLookup===token)message('VT switch identity could not be checked. No controls were opened. Try again.');}
    finally {if(this._featureLookup===token)this._featureLookup=null;}
  }
  _syncIdentityContext() {
    const next = this._session();
    if (this._sameSession(this._identityContext, next)) return;
    this._stopRangeWatch();
    this._featureLookup=null;
    // Carry the need for proof across reconnects, never the old session's platform.
    for (const entity of this._requiredIdentities.keys()) this._requiredIdentities.set(entity, { platform: null });
    this._identityContext = next; this._identityToken++; this._registryKey = null; this._identity = null; this._registryStatus = 'idle';
    if (next.connection && typeof next.connection === 'object') {
      if (!this._vtByConnection.has(next.connection)) this._vtByConnection.set(next.connection, new Set());
      this._knownVT = this._vtByConnection.get(next.connection);
    } else this._knownVT = new Set();
  }
  _invalidateIdentity(platform, { provisional = false } = {}) {
    if (this._registryStatus === 'verified') this._registryStatus = 'unavailable';
    this._identity = IDENTITY_REQUIRED;
    // Keep a distinct candidate for every change so an earlier reply cannot
    // verify a replacement that switched away and back during the lookup.
    this._requiredIdentities.set(this.config.entity, { platform, provisional });
  }
  _partialRange() {
    return rangeRegistryKey(this._hass, this.config.entity) !== null;
  }
  _retainRangeRetry(key, identity) {
    this._rangeRecovery = { key, platform: identity.platform, ids: registryKey(identity.visibleIds) };
  }
  _rangeWatchKey() {
    const entity = this.config.entity, row = this._hass?.entities?.[entity];
    const recovery = this._rangeRecovery;
    // A returning label cannot satisfy a pending read. Keep its listener and
    // retry budget only for the same previously verified range thermostat.
    if (recovery && registryPlatform(row, entity) === recovery.platform
        && rangeOnlyTarget(this._hass, entity) && registryKey(row) === recovery.ids) return recovery.key;
    return rangeRegistryKey(this._hass, entity);
  }
  _stopRangeWatch() {
    const watch = this._rangeWatch;
    clearTimeout(watch?.timer);
    this._rangeWatch = null;
    this._rangeRecovery = null;
    this._rangeWatchFailures = 0;
    try { Promise.resolve(watch?.stop?.()).catch(() => {}); } catch { /* A retired callback is inert. */ }
  }
  _rangeRetry() {
    const watch = this._rangeWatch, entity = this.config.entity;
    const exhausted = watch?.stop ? this._registryAttempts >= REGISTRY_READ_LIMIT
      : this._rangeWatchFailures >= RANGE_WATCH_LIMIT;
    if (!exhausted) return null;
    if (!this.isConnected || this._isPreview() || this.config.adapter === 'vtherm') return null;
    // A retry can discover a replacement VT before its mapped read arrives.
    // Only matching VT provider evidence may offer another independent read.
    if (this._knownVT.has(entity) && (!watch?.stop
        || this._mappedRegistry.proof.anchor?.platform !== 'versatile_thermostat')) return null;
    const session = this._session();
    if (!session.connected || !session.user || !this._sameSession(this._identityContext, session)
        || typeof session.connection?.subscribeEvents !== 'function' || typeof this._hass.callWS !== 'function') return null;
    const key = this._rangeWatchKey();
    if (!key) return null;
    // The previous read allows a retry only. Listener setup can fail
    // before activation invalidates the initial verified identity.
    const target = this._requiredIdentities.get(entity);
    if (this._rangeRecovery?.key === key && target) {
      if (!watch?.stop) return { kind: 'listener', pending: !!watch, target };
      return { kind: 'read', pending: this._registryStatus === 'loading', target };
    }
    if (watch?.stop || this._registryStatus !== 'verified' || !this._identity?.registryRead
        || this._identity.entity_id !== entity || this._identity.rangeKey !== key) return null;
    return { kind: 'listener', pending: !!watch, target: this._identity };
  }
  _retryRangeVerification(target) {
    const retry = this._rangeRetry();
    if (!retry || retry.pending || retry.target !== target) return;
    if (retry.kind === 'listener') this._syncRangeWatch({ manual: true });
    else {
      if (this._mappedRegistry.ids) this._rangeWatch.retryIds ??= registryIds(this._mappedRegistry.proof.anchor);
      this._refreshIdentity({ manualRangeRead: true });
      this._updateContext();
      this._scheduleRender();
    }
  }
  _syncRangeWatch({ manual = false } = {}) {
    const { connection, connected, user } = this._identityContext;
    // A read made before subscription cannot cover a change during the
    // listener gap. Retiring the listener must not revive that old proof.
    if (this._rangeRecovery && this._registryStatus === 'verified' && !this._rangeWatch?.stop
        && this._identity.rangeKey !== rangeRegistryKey(this._hass, this.config.entity)) {
      this._invalidateIdentity(null);
    }
    const key = this._rangeWatchKey();
    if (!this.isConnected || !connected || !user || !key) {
      if (this._rangeWatch || this._rangeWatchFailures || this._rangeRecovery) this._stopRangeWatch();
      return;
    }
    if (this._rangeRecovery && this._rangeRecovery.key !== key) {
      this._rangeRecovery = null;
      if (this._rangeWatch) delete this._rangeWatch.retryIds;
    }
    // Loss of the subscription method alone must not clear a previous failure.
    if (this._rangeWatch || typeof connection?.subscribeEvents !== 'function') return;
    if (!manual && this._rangeWatchFailures >= RANGE_WATCH_LIMIT) return;
    const watch = this._rangeWatch = { session: this._identityContext, entity: this.config.entity };
    if (manual) this._scheduleRender();
    // A replacement may leave both visible IDs and feature bits untouched.
    const changed = event => {
      if (this._rangeWatch === watch && this._sameSession(watch.session, this._session())
          && registryEventAffects(event, [watch.entity])) this._recheckRange(event);
    };
    const failed = () => {
      // Retry on a later update. A retired subscription cannot clear its successor.
      if (this._rangeWatch !== watch) return;
      clearTimeout(watch.timer);
      this._rangeWatch = null;
      // An explicit attempt never replenishes the automatic budget.
      if (!manual) this._rangeWatchFailures++;
      if (this._rangeWatchFailures >= RANGE_WATCH_LIMIT) this._scheduleRender();
    };
    const expiresAt = Date.now() + REGISTRY_TIMEOUT_MS;
    watch.timer = setTimeout(failed, REGISTRY_TIMEOUT_MS);
    Promise.resolve().then(() => this._rangeWatch === watch
      ? connection.subscribeEvents(changed, 'entity_registry_updated') : null).then(stop => {
      if (Date.now() >= expiresAt || !this._sameSession(watch.session, this._session())) failed();
      if (this._rangeWatch !== watch) return typeof stop === 'function' ? stop() : undefined;
      if (typeof stop !== 'function') throw new Error('Registry subscription unavailable');
      clearTimeout(watch.timer);
      watch.stop = stop;
      // Even the first snapshot can predate the listener. Close that gap
      // before permitting range edits, also when the old read is in flight.
      this._recheckRange(undefined, { activated: true });
    }).catch(failed);
  }
  _recheckRange(event, { activated = false } = {}) {
    const entity = this.config.entity;
    if (!this.isConnected || (this._knownVT.has(entity) && !this._rangeRecovery)) return;
    // Keep any disputed provider pinned. A notification invalidates a pending
    // answer but cannot establish identity or extend the retry budget.
    const expected = this._requiredIdentities.get(entity);
    this._cancelDraft();
    const loading = this._registryStatus === 'loading';
    const partial = rangeRegistryKey(this._hass, entity);
    const lyric = loading ? this._lyricTargetCheck?.climateIdentity && this._lyricTargetCheck.candidate === expected
      : this._registryStatus === 'verified' && this._identity.platform === 'lyric';
    // Activation alone does not contradict a dispatched request. This
    // includes a switch-only check with no transferable climate proof.
    const continuing = activated && (lyric || this._checkingTargets());
    if (partial && (continuing || (lyric && metadataUpdate(event, entity)))) {
      // Reuse the observation-only check. A second event still supersedes
      // the pending read, even if the visible fields haven't changed.
      if (loading) this._readAgain = true;
      this._refreshIdentity({ recheckRange: true });
    } else {
      // Activation is not a registry change. Preserve only the independent
      // switch exception from an undisputed timeout on this same row.
      const verified = this._registryStatus === 'verified' && this._identity.registryRead ? this._identity : null;
      if (partial && verified?.rangeKey === partial && this._rangeWatch) this._retainRangeRetry(partial, verified);
      const sameRow = activated && partial && (verified ? verified.rangeKey : this._lookupPartialKey) === partial;
      if (!sameRow || !expected?.timeoutOnly) {
        this._invalidateIdentity(expected?.platform ?? null, expected);
        // The initial read can finish on either side of listener activation.
        // Its IDs can veto a changed mapping, never authorize a climate edit.
        if (sameRow && (loading || verified) && !expected && !this._lookupRow && this._registryAttempts === 0) {
          const candidate = this._requiredIdentities.get(entity);
          candidate.activationOnly = true;
          if (verified) this._checkSwitchRead(candidate, {
            entity_id: entity, platform: verified.platform, ...(verified.activationIds ?? verified.verifiedIds),
          });
        }
      }
      const watched = this._rangeWatchKey();
      if (loading && watched) this._readAgain = true;
      else {
        this._identityToken++;
        this._registryStatus = 'unavailable';
        if (watched) this._refreshIdentity();
      }
    }
    this._updateContext(); this._scheduleRender();
  }
  _checkSwitchRead(candidate, entry) {
    // A superseded read cannot verify either control. Keep its identifiers
    // as a veto if the mapped thermostat is still being looked up.
    const platform = registryPlatform(entry, this.config.entity);
    const anchor = this._mappedRegistry.proof.anchor;
    const ids = registryIds(entry);
    const changed = platform && anchor ? conflictingFields(ids, anchor) : [];
    if (changed.length) {
      // A sparse retry cannot settle a conflict by omitting the changed ID.
      const previous = this._mappedChecks.get(this.config.entity);
      const disputed = new Set(previous?.disputed);
      for (const key of changed) disputed.add(key);
      this._mappedChecks.set(this.config.entity, { ...previous, disputed, status: 'disputed' });
    }
    if (!platform || platform === 'lyric' || platform === 'versatile_thermostat'
        || registryIdsConflict(this._lookupIds, entry)
        || (anchor && (platform !== anchor.platform || changed.length))) {
      delete candidate.activationOnly;
      delete candidate.timeoutOnly;
      delete candidate.switchRead;
    } else {
      candidate.switchRead = { entity_id: entry.entity_id, platform, ...registryIds(anchor), ...ids };
    }
  }
  _queueIdentityChange(partial, cached, reply) {
    const entity = this.config.entity;
    const changedIds = cached?.entity_id === entity && registryIdsConflict(this._lookupIds, cached);
    // A partial row can also arrive after a removal started an uncached read.
    const changedPartial = partial && partial !== this._lookupPartialKey
      && (this._lookupPartialKey || this._requiredIdentities.has(entity));
    // A platform change can supersede a read without changing any ID.
    // A matching Lyric label during a target-only check still uses that proof.
    const platform = registryPlatform(cached, entity);
    const check = this._lyricTargetCheck, expected = this._requiredIdentities.get(entity);
    // An uncached recheck can see a full Lyric row for the first time
    // while waiting. Remember it even if Lyric was already required.
    if (platform === 'lyric' && expected && !expected.provisional && !this._lookupPartialKey) {
      this._lookupPlatform ??= platform;
    }
    const changedPlatform = this._lookupPlatform
      ? partial || (platform && platform !== this._lookupPlatform)
      : this._lookupPartialKey && platform && !this._checkingTargets();
    // Even a temporary disappearance invalidates a Lyric reply. A provisional
    // label alone must not prevent a fresh standard provider from recovering.
    if (!cached && (this._lookupPlatform || this._lookupPartialKey || this._lookupRow)) this._lookupRowRemoved = true;
    const checkingKnownRow = expected && !expected.provisional && (this._lookupPlatform === 'lyric' || this._lookupPartialKey);
    const removed = this._lookupRowRemoved && (checkingKnownRow || reply?.platform === 'lyric');
    if (!removed && !changedIds && !changedPartial && !changedPlatform) return false;
    if (!removed && changedPartial && !changedIds && !changedPlatform && check && check.candidate === expected) {
      // A mapped switch has its own identity and observation gate. It may
      // remain eligible even when climate evidence cannot be carried forward.
      this._lookupPartialKey = partial;
      this._lookupRange = this._partialRange();
      const proof = check.climateIdentity;
      if (proof && sameLyricIds(proof.visible, cached, proof.verified)) {
        proof.visible = registryIds(cached);
        proof.key = partial;
      } else check.climateIdentity = null;
    } else if (platform) {
      this._invalidateIdentity(platform);
    } else {
      // A new ID requires independent proof, even if the original row returns.
      this._invalidateIdentity(expected?.platform ?? null, expected);
    }
    this._readAgain = true;
    return true;
  }
  _repeatIdentityRead(reply) {
    // The frontend can mutate a row before the next hass assignment.
    const entity = this.config.entity;
    this._queueIdentityChange(partialRegistryKey(this._hass, entity), this._hass.entities?.[entity], reply);
    if (!this._readAgain) return false;
    // Keep a switch-only check distinct from a verified climate observation.
    const continuation = this._checkingTargets() ? this._lyricTargetCheck : null;
    this._registryStatus = 'unavailable';
    this._refreshIdentity({ continuation });
    this._updateContext(); this._scheduleRender();
    return true;
  }
  async _refreshIdentity({ recheckRange = false, continuation = null, correctedVT = null, manualRangeRead = false } = {}) {
    const hass = this._hass, entity = this.config.entity;
    if (!hass || !entity) { this._registryStatus = 'idle'; return; }
    this._syncIdentityContext();
    this._syncRangeWatch();
    const key = `${entity}|${this._configRevision}`;
    if (this._registryKey !== key) {
      this._registryKey = key; this._registryAttempts = 0; this._registryRetryAt = 0; this._registryStatus = 'idle';
    }
    const cached = hass.entities?.[entity];
    const validCache = registryPlatform(cached, entity);
    const cachedVT = validCache && cached.platform === 'versatile_thermostat';
    let checkingTargets = !!continuation, climateIdentity = continuation?.climateIdentity ?? null;
    if (this._registryStatus === 'verified') {
      if (cachedVT && this._identity.platform !== 'versatile_thermostat' && this._identity.platform !== 'lyric') {
        this._acceptIdentity(cached);
        return;
      }
      const conflict = lyricIdentityConflict(this._identity, cached);
      // A matching full row closes the partial interval. If the platform
      // disappears again, the old interval cannot grant a range edit.
      if (this._identity.rangeKey && validCache && cached.platform === this._identity.platform
          && registryKey(cached) === registryKey(this._identity.visibleIds)
          && !registryIdsConflict(this._identity.verifiedIds, cached)) this._identity.rangeKey = null;
      const rangeKey = rangeRegistryKey(hass, entity);
      const replaced = this._identity.rangeKey !== undefined && this._identity.rangeKey !== rangeKey;
      // Losing just the platform label invalidates the old identity. Keep
      // permission to request a fresh read, even if listener setup retries.
      if (this._identity.verifiedRange) {
        if (!rangeOnlyTarget(hass, entity) || cached?.entity_id !== entity
            || registryKey(cached) !== registryKey(this._identity.visibleIds)
            || (Object.hasOwn(cached, 'platform') && cached.platform !== this._identity.platform)) {
          this._identity.verifiedRange = false;
        } else if (rangeKey && this._identity.rangeKey === null) {
          this._retainRangeRetry(rangeKey, this._identity);
        }
      }
      if (!conflict && !replaced) {
        if (this._identity.platform !== 'lyric') return;
        const partial = partialRegistryKey(hass, entity);
        if (!partial) {
          this._identity.partialKey = null;
          // Remember IDs supplied later by the frontend, without replacing
          // independent registry evidence or forgetting omitted fields.
          if (validCache === 'lyric') Object.assign(this._identity.visibleIds ??= {}, registryIds(cached));
          const proof = this._identity.climateProof;
          if (proof && !matchesLyricIdentity(hass, entity, proof)) {
            this._identity.climateProof = null;
            this._coordinator.cancel('Thermostat identity changed. The previous outcome is uncertain.', { kind: 'climate' });
          }
        }
        if (!partial || (partial === this._identity.partialKey && !recheckRange)) return;
        // Losing only the platform label also needs a read. Retain observation
        // of a dispatched request while that read verifies the same IDs.
        if (sameLyricIds(this._identity.visibleIds, cached, this._identity.verifiedIds)) {
          climateIdentity = { visible: registryIds(cached), verified: this._identity.verifiedIds, key: partial };
        }
        // A mapped switch can independently retain its own observation proof.
        checkingTargets = !!climateIdentity || this._identity.partialKey !== null;
      }
      this._registryStatus = 'unavailable';
      this._invalidateIdentity(conflict ? validCache : null);
    }
    // A conflicting row cannot confirm itself. Require an independent read in
    // this session, even if the row disappears or the adapter is explicit.
    const needsRead = this._requiredIdentities.has(entity);
    if (needsRead) {
      this._identity = IDENTITY_REQUIRED;
      const pending = this._requiredIdentities.get(entity);
      // The first standard row seen during a read is tentative. Reconcile it
      // with the reply below, even if it disappears in the meantime.
      const tentative = pending.platform === null && this._registryStatus === 'loading' && !cachedVT;
      if (validCache && !tentative && pending.platform !== cached.platform) {
        this._invalidateIdentity(cached.platform);
      }
    } else if (this._knownVT.has(entity)) this._identity = { entity_id: entity, platform: 'versatile_thermostat' };
    if (hass.connected !== true) { this._registryStatus = 'unavailable'; return; }
    const expected = this._requiredIdentities.get(entity);
    const partial = partialRegistryKey(hass, entity);
    if (this._registryStatus === 'loading') {
      if (this._queueIdentityChange(partial, cached)) return;
      // Retire the pending candidate even if the row later changes back
      // or disappears. A later read must prove the replacement.
      if ((this._lookupRange && !partial && !this._checkingTargets())
          || (partial && partial !== this._lookupPartialKey) || registryIdsConflict(this._lookupIds, cached)) {
        if (validCache) this._invalidateIdentity(cached.platform);
        else this._invalidateIdentity(expected?.platform ?? null, expected);
        return;
      }
      if (cached?.entity_id === entity) Object.assign(this._lookupIds, registryIds(cached));
      // A display row cannot waive VT checks while the registry read is
      // pending. Keep restrictive evidence even if the row later disappears.
      if (!needsRead && cachedVT) {
        this._identityToken++;
        this._acceptIdentity(cached);
      } else if (validCache && (!needsRead || expected.platform === null) && !this._knownVT.has(entity)) {
        if (lyricPlatformConflict(this._lookupRow, cached)) this._invalidateIdentity(cached.platform);
        else this._lookupRow = { entity_id: entity, platform: cached.platform };
      }
      return;
    }
    if (validCache && !needsRead && (cachedVT || !this._knownVT.has(entity))) {
      this._acceptIdentity(cached);
      this._recheckMappedConflict(this._mappedRegistry.proof.anchor);
      return;
    }
    if (typeof hass.callWS !== 'function') { this._registryStatus = 'unavailable'; return; }
    // A returning name still needs a read after listener activation.
    if (this._rangeRecovery && !this._rangeWatch?.stop && !partial) return;
    // Only failed reads consume the budget. Superseded responses never
    // verify a candidate and cannot prevent the latest check from starting.
    // A click permits one request through the same validation path. Leave
    // the exhausted budget in place, including when an event supersedes it.
    if (!correctedVT && !manualRangeRead
        && (this._registryAttempts >= REGISTRY_READ_LIMIT || Date.now() < this._registryRetryAt)) return;
    this._readAgain = false;
    const recovery = this._rangeRecovery;
    const session = this._session();
    const currentVT = () => {
      const row = this._hass.entities?.[entity];
      return row?.entity_id === entity && row.platform === 'versatile_thermostat' ? row : null;
    };
    this._lookupRow = null;
    this._lookupRowRemoved = false;
    this._lookupPlatform = validCache;
    this._lookupPartialKey = climateIdentity?.key ?? partial;
    this._lookupRange = this._partialRange();
    this._lyricTargetCheck = checkingTargets ? { candidate: expected, climateIdentity } : null;
    this._lookupIds = registryIds(cached);
    const token = ++this._identityToken; this._registryStatus = 'loading';
    // Do not let an unanswered socket request hold a queued check forever.
    // The deadline belongs to this read, independent of later notifications.
    const expiresAt = Date.now() + REGISTRY_TIMEOUT_MS;
    let timer;
    try {
      const request = hass.callWS({ type: 'config/entity_registry/get', entity_id: entity });
      const deadline = new Promise(resolve => {
        timer = setTimeout(() => resolve(REGISTRY_TIMEOUT), REGISTRY_TIMEOUT_MS);
      });
      const entry = await Promise.race([request, deadline]);
      if (token !== this._identityToken || !this._sameSession(session, this._session()) || this.config.entity !== entity) return;
      // A retry already running when the listener activated cannot verify
      // the new snapshot. It can still contradict the switch's proof.
      const candidate = this._requiredIdentities.get(entity);
      if (this._readAgain && (candidate?.timeoutOnly || candidate?.activationOnly)
          && entry !== REGISTRY_TIMEOUT && Date.now() < expiresAt) {
        this._checkSwitchRead(candidate, entry);
      }
      if (correctedVT && this._mappedRegistry.proof.anchor !== correctedVT.anchor) throw new Error('VT check superseded');
      if (this._repeatIdentityRead(entry)) return;
      // A late response can win the race in a throttled browser tab.
      if (entry === REGISTRY_TIMEOUT || Date.now() >= expiresAt) throw REGISTRY_TIMEOUT;
      if (entry?.entity_id !== entity || typeof entry.platform !== 'string' || !entry.platform.trim()) throw new Error('Invalid identity');
      const current = this._hass.entities?.[entity];
      if (expected !== this._requiredIdentities.get(entity)) throw new Error('Registry candidate changed');
      if (recovery && (this._rangeRecovery !== recovery || this._rangeWatchKey() !== recovery.key)) {
        throw new Error('Range thermostat changed during verification');
      }
      if (lyricPlatformConflict(entry, current) || lyricPlatformConflict(this._lookupRow, current)) {
        this._invalidateIdentity(current.platform);
        throw new Error('Conflicting registry response');
      }
      // A transient row is evidence of a possible change, never proof.
      // A disputed first read needs a new independent response.
      if (lyricPlatformConflict(entry, this._lookupRow)) {
        this._invalidateIdentity(null, { provisional: true });
        throw new Error('Registry evidence changed during lookup');
      }
      // Check the snapshot again before accepting a reply. In-place changes
      // can reach the card without a hass update. A Lyric reply must
      // account for a real device ID seen during the check.
      const latest = partialRegistryKey(this._hass, entity);
      const missingDevice = entry.platform === 'lyric' && !Object.hasOwn(entry, 'device_id')
        && (this._lookupIds.device_id != null || current?.device_id != null);
      if (correctedVT && (!sameLyricIds(correctedVT.anchor, entry) || current?.entity_id !== entity
          || !correctedVT.fields.every(key => confirmsField(key, current, entry)))) {
        throw new Error('VT replacement changed during verification');
      }
      if (missingDevice || (this._lookupRange && !latest && !this._checkingTargets())
          || (latest && latest !== partial) || registryIdsConflict(this._lookupIds, current)
          || registryIdsConflict(this._lookupIds, entry) || registryIdsConflict(current, entry)) {
        this._invalidateIdentity(expected?.platform ?? null, expected);
        if (this._registryAttempts === REGISTRY_READ_LIMIT - 1 && this._knownVT.has(entity) && this._mappedRegistry.ids
            && entry.platform === 'versatile_thermostat' && current?.entity_id === entity && registryIdsConflict(current, entry)) {
          const ids = registryIds(entry);
          this._requiredIdentities.get(entity).vtCorrection = { ids, fields: conflictingFields(ids, current) };
        }
        throw new Error('Registry row changed during lookup');
      }
      if (expected) {
        // A frontend row can omit the platform. A supplied platform must
        // agree with the fresh registry response for this exact entity.
        const disagrees = current && (current.entity_id !== entity
          || (Object.hasOwn(current, 'platform') && current.platform !== entry.platform));
        // A missing provisional row cannot veto an independent replacement
        // read. Keep confirmed conflicts and VT restrictions until matched.
        const pinned = !expected.provisional || expected.platform === 'versatile_thermostat';
        if (disagrees || (this._knownVT.has(entity) && entry.platform !== 'versatile_thermostat')
            || (pinned && expected.platform !== null && entry.platform !== expected.platform)) {
          throw new Error('Registry identity changed during lookup');
        }
      }
      if (checkingTargets && entry.platform !== 'lyric') {
        this._coordinator.cancel('Thermostat provider changed. Check the current switch state.', { kind: 'mapped' });
      }
      const accepted = entry.platform === 'versatile_thermostat' ? entry : currentVT() ?? entry;
      this._acceptIdentity(accepted, { registryRead: accepted === entry, manualRangeRead });
    } catch (error) {
      if (token !== this._identityToken || !this._sameSession(session, this._session())) return;
      // A mapping refresh can finish on either side of this reply. Keep
      // the correction pending for a matching new anchor in either order.
      if (correctedVT && this._mappedRegistry.proof.anchor !== correctedVT.anchor) {
        this._registryStatus = 'unavailable';
        this._updateContext();
        this._retryVTCorrection(this._mappedRegistry.proof.anchor);
        this._scheduleRender();
        return;
      }
      const requirement = this._requiredIdentities.get(entity);
      if (correctedVT && requirement) delete requirement.vtCorrection;
      const expired = error === REGISTRY_TIMEOUT || Date.now() >= expiresAt;
      if (!expired && requirement) {
        delete requirement.timeoutOnly;
        delete requirement.activationOnly;
        delete requirement.switchRead;
      }
      if (this._repeatIdentityRead()) return;
      // An expired read, including a late rejection, cannot fall back to
      // an unverified frontend row or an explicitly selected adapter.
      const current = this._hass.entities?.[entity];
      const valid = current?.entity_id === entity && typeof current.platform === 'string' && current.platform.trim();
      if (expired && (!requirement || requirement.activationOnly)) {
        if (!requirement) this._invalidateIdentity(null, { provisional: true });
        else delete requirement.activationOnly;
        // Only this undisputed timeout can leave an independent switch usable.
        // Replacing the candidate for a conflict or session change drops it.
        if (!this._lookupRow && !valid) this._requiredIdentities.get(entity).timeoutOnly = true;
      }
      if (!this._requiredIdentities.has(entity) && lyricPlatformConflict(this._lookupRow, current)) {
        this._invalidateIdentity(current.platform);
      }
      if (valid && !this._requiredIdentities.has(entity) && (currentVT() || !this._knownVT.has(entity))) {
        this._acceptIdentity(current);
      } else {
        if (this._lookupRow && !this._requiredIdentities.has(entity)) this._invalidateIdentity(null, { provisional: true });
        this._registryStatus = 'unavailable';
        if (!manualRangeRead) {
          this._registryAttempts++;
          this._registryRetryAt = Date.now() + 1000 * 2 ** (this._registryAttempts - 1);
        }
      }
    } finally {
      clearTimeout(timer);
    }
    this._updateContext();
    this._recheckMappedConflict(this._mappedRegistry.proof.anchor);
    this._scheduleRender();
  }
  _acceptIdentity(entry, { registryRead = false, manualRangeRead = false } = {}) {
    const rechecking = this._registryStatus === 'loading' && this._lyricTargetCheck;
    const sameLyric = entry.platform === 'lyric' && rechecking?.climateIdentity && this._checkingTargets()
      && sameLyricIds(rechecking.climateIdentity.verified, entry);
    if (!sameLyric && this._identity?.platform !== entry.platform
        && (rechecking || ['versatile_thermostat', 'lyric'].includes(entry.platform))) {
      this._coordinator.cancel('Thermostat provider changed. The previous outcome is uncertain.', { kind: 'climate' });
    }
    if (entry.platform === 'lyric') this._requiredIdentities.set(entry.entity_id, { platform: null });
    else this._requiredIdentities.delete(entry.entity_id);
    this._identity = { entity_id: entry.entity_id, platform: entry.platform, device_id:entry.device_id, registryRead };
    this._identity.verifiedIds = registryIds(entry);
    this._lookupRow = null;
    const visible = this._hass.entities?.[entry.entity_id];
    this._identity.visibleIds = visible ? registryIds(visible) : null;
    if (entry.platform === 'lyric') {
      // Restoring the same platform label does not replace an independently
      // verified thermostat. Keep its evidence separate from the read trigger.
      this._identity.climateProof = sameLyric ? rechecking.climateIdentity : null;
      this._identity.partialKey = partialRegistryKey(this._hass, entry.entity_id);
    } else if (entry.platform !== 'versatile_thermostat') {
      this._identity.rangeKey = rangeRegistryKey(this._hass, entry.entity_id);
      this._identity.verifiedRange = registryRead && rangeOnlyTarget(this._hass, entry.entity_id)
        && visible?.entity_id === entry.entity_id && (!Object.hasOwn(visible, 'platform') || visible.platform === entry.platform);
    }
    if (entry.platform === 'versatile_thermostat') this._knownVT.add(entry.entity_id);
    else this._knownVT.delete(entry.entity_id);
    this._registryStatus = 'verified';
    if (manualRangeRead) {
      // A conflicting provider (including a ready VT) has no usable proof.
      // While the mapped thermostat read is pending, a later reply could
      // still dispute this one. Keep the exhausted budget in either case.
      const { proof, climateIdentity } = this._mappedEvidence();
      if ((this._mappedRegistry.ids && !proof?.anchor) || climateIdentity === IDENTITY_REQUIRED) {
        this._invalidateIdentity(this._knownVT.has(entry.entity_id) ? entry.platform : null);
        return;
      }
    }
    if (this._rangeRecovery && !this._partialRange()) this._stopRangeWatch();
    this._rangeRecovery = null;
    if (this._identity.rangeKey && registryRead && !this._rangeWatch?.stop
        && (this._rangeWatch || this._rangeWatchFailures)) {
      this._retainRangeRetry(this._identity.rangeKey, this._identity);
    }
    if (this._rangeWatch) delete this._rangeWatch.retryIds;
    this._registryAttempts = 0; this._registryRetryAt = 0;
  }
  _manualTuple() {
    const state=this._hass?.states?.[this.config.entity],attrs=state?.attributes??{};
    return JSON.stringify([state?.state,attrs.preset_mode,attrs.temperature,attrs.target_temp_low,attrs.target_temp_high]);
  }
  model() {
    const followSource=this._followRegistry.sync(this._hass,this.config.entity,this.isConnected && pluginFollowNeeded(this._hass,this.config.entity));
    const { climateIdentity } = this._mappedEvidence();
    const waitingForWatch = (this._rangeWatch || this._rangeWatchFailures) && !this._rangeWatch?.stop
      && !this._knownVT.has(this.config.entity) && climateIdentity?.platform !== 'lyric';
    const model=buildModel(this._hass ?? {}, this.config, waitingForWatch ? IDENTITY_REQUIRED : climateIdentity,{followSource});
    const status=this._coordinator.presentationStatus;
    if(this._manualFeedback&&this._manualFeedback.tuple!==this._manualTuple())this._manualFeedback=null;
    const manual=model.headerOptions.find(row=>row.key==='control:manual_adjustment');
    if(manual&&this._manualFeedback?.status===status&&status.phase==='observed'&&status.service==='set_temperature'&&status.target===model.entity&&!this.config.control_source?.entity) {
      manual.headerEligible=true;manual.status='available';manual.activity='active';manual.value='Manual input';manual.detail='This card’s temperature request was acknowledged and a matching target was observed. This last-action indication does not establish continuing control ownership.';
      model.headerTelemetry=selectHeaderIcons(model.headerOptions,this.config);
    }
    return model;
  }
  _guard(model = this.model()) {
    if (!this.isConnected) return { allowed: false, reason: 'Card is detached.' };
    if (this._isPreview()) return { allowed: false, reason: 'Controls are disabled while previewing or editing.' };
    if (this._hass?.connected !== true || !this._hass?.user?.id || !this._hass?.connection) return { allowed:false, reason:'An active authenticated Home Assistant connection is required.' };
    if (this._registryStatus === 'loading') return { allowed: false, reason: 'Checking thermostat provider identity.' };
    return { allowed: model.ready === true, reason: model.reason || 'Thermostat control is unavailable.' };
  }
  async _request(service, values) {
    this._draftMessage = ''; this._updateContext();
    return this._coordinator.request({
      hass: this._hass, entity: this.config.entity, service, values,
      preview: this._isPreview(),
      validate: ({ values: captured, confirmingLyric, recheckedLyric, temperatureKey: originalKey }) => {
        const model = this.model(), gate = this._guard(model);
        if (!gate.allowed) return gate;
        // A late acknowledgement may precede the next hass assignment.
        if (confirmingLyric && (!this._sameSession(this._identityContext, this._session())
            || this._identity?.platform !== 'lyric'
            || (recheckedLyric && !matchesLyricIdentity(this._hass, this.config.entity, this._identity.climateProof)))) {
          return { allowed: false, reason: 'The thermostat identity changed while checking the request.' };
        }
        if (service === 'set_temperature') {
          if (confirmingLyric && originalKey !== temperatureKey(model)) return { allowed: false };
          const keys = Object.keys(captured);
          const valid = model.canSet && keys.length === model.keys.length && keys.every(key => model.keys.includes(key)
            && captured[key] >= model.min && captured[key] <= model.max && Math.abs(quantize(captured[key], model.min, model.max, model.step) - captured[key]) < 1e-8)
            && (!model.ranged || captured.target_temp_low <= captured.target_temp_high);
          return { allowed: valid === true, reason: model.reason || 'The requested targets no longer match the current limits or step.' };
        }
        const choice = model.choices.find(row => row.service === service);
        return { allowed: choice?.enabled === true && choice.options.includes(captured[choice.key]), reason: 'This control is not supported or available.' };
      },
    });
  }
  _temperature(value, key = this._targetKey(this.model())) {
    const model = this.model();
    try {
      const payload = targetPayload(model, key, value);
      if (Object.entries(payload).every(([name, target]) => model.targets[name] === target)) return Promise.resolve();
      return this._request('set_temperature', payload);
    }
    catch (error) { this._draftMessage = error.message; this._draftNoticeKey = {}; this._scheduleRender(); return Promise.resolve(); }
  }
  _targetKey(model) { return model.keys.includes(this._activeTarget) ? this._activeTarget : model.keys[0]; }
  _signature(model) { return JSON.stringify([this.config.entity, this._configRevision, this._isPreview(), this._targetKey(model), model.ready, model.canSet, model.unit, model.min, model.max, model.step, model.keys, model.targets, model.state, model.attrs.preset_mode, model.provider]); }
  _startDraft(model = this.model()) { this._draftContext = { session:this._session(), signature:this._signature(model) }; }
  _draftStillValid(model = this.model()) { return !!this._draftContext && this._sameSession(this._draftContext.session, this._session()) && this._draftContext.signature === this._signature(model) && this._guard(model).allowed && !this._coordinator.busy; }
  _cancelDraft(message = '') { this._drag = null; this._draft = null; this._draftContext = null; if (message) { this._draftMessage = message; this._draftNoticeKey = {}; } }
  _scheduleRender() {
    if (this._renderQueued) return;
    this._renderQueued = true;
    queueMicrotask(() => {
      this._renderQueued = false;
      if (!this.isConnected) return;
      if (this._draftContext) this._refreshArcDuringDraft();
      else this.render();
    });
  }
  _refreshArcDuringDraft() {
    // Keep pointer capture and the target draft mounted while response evidence expires.
    const model = this.model(), arc = model.arc;
    const colour = /^#[0-9a-f]{6}$/i.test(arc?.color ?? '') ? arc.color : '#94a3b8';
    const surface = this.shadowRoot.querySelector('ha-card');
    if (surface) {
      surface.style.setProperty('--accent', colour);
      surface.dataset.arcState = arc?.responding ? 'responding' : 'not-responding';
      surface.dataset.arcReason = arc?.reason || 'unavailable';
    }
    for (const circle of this.shadowRoot.querySelectorAll('[data-response-arc]')) circle.setAttribute('stroke', colour);
    // Refresh observations in place without replacing the captured dial, buttons or controls.
    const observations = new Map(compactHeader(model).map(row=>[row.key,row]));
    for (const indicator of this._view.querySelectorAll('[data-telemetry-key]')) {
      const observation = observations.get(indicator.dataset.telemetryKey);
      if (!observation) continue;
      const presentation = headerPresentation(observation);
      indicator.title = presentation.title;
      indicator.setAttribute('aria-label', presentation.title);
      indicator.style.setProperty('--telemetry-colour', presentation.colour);
      indicator.dataset.activity = observation.activity ?? 'unknown';
      indicator.innerHTML = presentation.content;
    }
    this._viewHTML = null;
    this._renderDialog();
    this._scheduleFreshness();
  }
  _pointerAngle(event) {
    try {
      const svg = this.shadowRoot.querySelector('.dial > svg'), matrix = svg?.getScreenCTM();
      if (!matrix || !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return null;
      const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
      if (!Number.isFinite(point.x) || !Number.isFinite(point.y) || Math.hypot(point.x - 100, point.y - 100) < 1) return null;
      return Math.atan2(point.y - 100, point.x - 100) * 180 / Math.PI;
    } catch { return null; }
  }
  _paintDraft(value) {
    // Draft painting changes the mounted DOM independently of the rendered model.
    // Always restore authoritative markup when the gesture ends or is cancelled.
    this._viewHTML = null;
    const model = this.model(), key = this._targetKey(model);
    const polar = (radius, angle) => [100 + radius * Math.cos(angle * Math.PI / 180), 100 + radius * Math.sin(angle * Math.PI / 180)];
    const angle = 135 + 270 * (value - model.min) / (model.max - model.min), [x, y] = polar(72, angle);
    const output = this.shadowRoot.querySelector(`[data-value="${key}"]`);
    if (output) output.textContent = format(value) + model.unit;
    const node = this.shadowRoot.querySelector(`[data-marker="${key}"]`);
    if (node) {
      node.style.left = `${(x - 10) / 180 * 100}%`; node.style.top = `${y / 184 * 100}%`;
      node.setAttribute('aria-valuenow', value); node.setAttribute('aria-valuetext', `${format(value)} ${model.unit}, draft`); node.dataset.active = 'true';
    }
    const visual = this.shadowRoot.querySelector(`[data-marker-visual="${key}"]`);
    if (visual) {
      visual.setAttribute('transform', `translate(${x} ${y})`);
      visual.querySelector('.target-dot')?.setAttribute('r', '4');
      visual.classList.toggle('keyboard-focus', !!node?.matches(':focus-visible'));
    }
    const caption = this.shadowRoot.querySelector(`[data-target-edit="${key}"]`);
    if (caption) { caption.textContent = 'Draft'; caption.hidden = false; caption.title = 'Adjustment has not been sent.'; }
    const arrow = this.shadowRoot.querySelector('#arrow');
    if (arrow) { arrow.style.display = ''; arrow.setAttribute('d', `M ${polar(76, angle)} L ${polar(84, angle)} M ${polar(80, angle-2.4)} L ${polar(84, angle)} L ${polar(80, angle+2.4)}`); }
    const selected = 20 * (value - model.min) / (model.max - model.min);
    this.shadowRoot.querySelectorAll('.diamond').forEach((tick, i) => {
      tick.classList.toggle('selected', i <= Math.round(selected));
      const distance = Math.abs(i-selected), lift = distance < 1.5 ? 2.5*(1+Math.cos(Math.PI*distance/1.5)) : 0, radians = (135+i*13.5)*Math.PI/180;
      tick.style.setProperty('--tick-x', `${(Math.cos(radians)*lift).toFixed(3)}px`);
      tick.style.setProperty('--tick-y', `${(Math.sin(radians)*lift).toFixed(3)}px`);
    });
    this.shadowRoot.querySelector('.dial > svg')?.classList.add('adjusting');
  }
  _boundedDraft(model, key, proposed) {
    const lower = targetBoundary(model, key, false), upper = targetBoundary(model, key, true);
    return targetPayload(model, key, Math.max(lower, Math.min(upper, proposed)))[key];
  }
  _bindMarker(marker, model) {
    if (!model.canSet || !this._guard(model).allowed || this._coordinator.busy) return;
    const key = marker.dataset.marker;
    marker.onpointerdown = event => {
      if (event.button !== 0 || event.isPrimary === false || this._drag) return;
      event.preventDefault(); marker.focus({preventScroll:true}); this._activity();
      this._activeTarget = key; this._startDraft();
      const current = this.model(), value = current.targets[key];
      this._draft = value;
      this._drag = { pointer:event.pointerId, x:event.clientX, y:event.clientY, moved:false, initial:value,
        lastAngle:this._pointerAngle(event), offset:270*(value-current.min)/(current.max-current.min) };
      try { marker.setPointerCapture(event.pointerId); this._paintDraft(value); }
      catch { this._cancelDraft('Adjustment could not start. Try again.'); this._scheduleRender(); }
    };
    const move = event => {
      const drag = this._drag;
      if (!drag || drag.pointer !== event.pointerId) return false;
      if (!this._draftStillValid()) { this._cancelDraft('Thermostat context changed. The draft was cancelled.'); this._scheduleRender(); return false; }
      const angle = this._pointerAngle(event); if (angle === null) return false;
      if (!drag.moved && Math.hypot(event.clientX-drag.x,event.clientY-drag.y) < 2) return true;
      if (drag.lastAngle === null) { drag.lastAngle = angle; return true; }
      drag.moved = true;
      drag.offset = Math.max(0,Math.min(270,drag.offset+(angle-drag.lastAngle+540)%360-180)); drag.lastAngle = angle;
      const current = this.model();
      try {
        this._draft = this._boundedDraft(current,key,current.min+drag.offset/270*(current.max-current.min));
        this._paintDraft(this._draft); return true;
      } catch { this._cancelDraft('The temperature draft is no longer valid.'); this._scheduleRender(); return false; }
    };
    marker.onpointermove = move;
    marker.onpointerup = event => {
      if (!this._drag || this._drag.pointer !== event.pointerId) return;
      const initial = this._drag.initial;
      const valid = move(event) && this._draftStillValid(), value = this._draft;
      this._cancelDraft();
      if (marker.hasPointerCapture(event.pointerId)) marker.releasePointerCapture(event.pointerId);
      if (valid && value !== null && value !== initial) this._temperature(value,key);
      this._activity(); this._scheduleRender();
    };
    marker.onpointercancel = () => { this._cancelDraft('Adjustment cancelled.'); this._scheduleRender(); };
    marker.onlostpointercapture = () => { if (this._drag) { this._cancelDraft('Adjustment cancelled.'); this._scheduleRender(); } };
    marker.onkeydown = event => {
      const current = this.model(), value = this._draft ?? current.targets[key];
      if (event.key === 'Escape') { this._cancelDraft(); this._scheduleRender(); return; }
      const amounts = { ArrowUp:current.step, ArrowRight:current.step, ArrowDown:-current.step, ArrowLeft:-current.step, PageUp:current.step*5, PageDown:-current.step*5 };
      if (!(event.key in amounts) && !['Home','End'].includes(event.key)) return;
      event.preventDefault();
      if (this._drag || (event.repeat && !this._draftContext)) return;
      if (!this._draftContext) { this._activeTarget = key; this._startDraft(current); }
      if (!this._draftStillValid(current)) { this._cancelDraft(); this._scheduleRender(); return; }
      try {
        const next = ['Home','End'].includes(event.key) ? targetBoundary(current,key,event.key === 'End') : value+amounts[event.key];
        this._draft = this._boundedDraft(current,key,next); this._paintDraft(this._draft); this._activity();
      }
      catch { this._cancelDraft(); this._scheduleRender(); }
    };
    marker.onkeyup = event => {
      if (!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','PageUp','PageDown','Home','End','Enter'].includes(event.key)) return;
      if (this._draft !== null && this._draft !== undefined && !this._drag) {
        const value = this._draft, valid = this._draftStillValid(); this._cancelDraft();
        if (valid) this._temperature(value,key); this._scheduleRender();
      }
    };
    marker.onfocus = () => this.shadowRoot.querySelector(`[data-marker-visual="${key}"]`)?.classList.add('keyboard-focus');
    marker.onblur = () => {
      this.shadowRoot.querySelector(`[data-marker-visual="${key}"]`)?.classList.remove('keyboard-focus');
      if (this._draftContext) { this._cancelDraft(); this._scheduleRender(); }
    };
  }
  _activity() {
    clearTimeout(this._collapseTimer);
    if (!this._open || !this.isConnected) return;
    this._collapseTimer = setTimeout(() => {
      if (this._draftContext || this._coordinator.busy || this._dialogHost || this.shadowRoot.activeElement) { this._activity(); return; }
      this._open = false; this._scheduleRender();
    }, 30000);
  }
  _moreInfo(entity = this.config.entity) {
    this._closeDialog();
    if (entity) this.dispatchEvent(new CustomEvent('hass-more-info', { detail:{entityId:entity}, bubbles:true, composed:true }));
  }
  _deviceSettings() {
    const id=this._identity?.device_id;
    if(this._registryStatus!=='verified'||typeof id!=='string'||!/^[-a-z0-9_]{1,128}$/i.test(id)) {this._moreInfo();return;}
    this._closeDialog();
    history.pushState(null,'',`/config/devices/device/${encodeURIComponent(id)}`);
    window.dispatchEvent(new CustomEvent('location-changed'));
  }
  _bindDevice(button) {
    let timer=null,start=null,held=false;
    const clear=()=>{clearTimeout(timer);timer=null;start=null;};
    button.onpointerdown=event=>{
      if(event.button!==0||event.isPrimary===false)return;clear();held=false;
      start={x:event.clientX,y:event.clientY};
      timer=setTimeout(()=>{clear();if(button.isConnected){held=true;this._deviceSettings();}},600);
    };
    button.onpointermove=event=>{if(start&&Math.hypot(event.clientX-start.x,event.clientY-start.y)>10)clear();};
    button.onpointerup=clear;button.onpointercancel=clear;button.onlostpointercapture=clear;
    button.onclick=()=>{clear();if(held){held=false;return;}this._openDialog('overview');};
    button.onkeydown=event=>{if(event.key==='Enter'&&event.shiftKey){event.preventDefault();clear();this._deviceSettings();}};
  }
  _closeDialog() {
    this._featureLookup=null;
    this._iconSettings?.close();this._iconSettings=null;
    this._mappedIntent = null;
    this._clearLockCode(); this._lockIntent = null;
    const host = this._dialogHost,returnFocus=this._dialogReturnFocus; this._dialogHost = null; this._dialogSpec = null; this._dialogMarkup = null; this._settingsDraft = null; this._displayDraft = null;this._displayExportComplete = false;this._dialogReturnFocus=null;
    host?.shadowRoot.querySelector('dialog')?.close(); host?.remove(); this._activity();
    if(host&&returnFocus)this.shadowRoot.querySelector(`[data-focus="${CSS.escape(returnFocus)}"]`)?.focus({preventScroll:true});
  }
  _openDialog(kind='overview',rowKey,draftOverride) {
    if (kind === 'overview' && this._identity?.platform === 'lyric' && !this._coordinator.busy
        && this._partialRange() && ['heat', 'cool'].includes(this._hass?.states?.[this.config.entity]?.state)) {
      this._refreshIdentity({ recheckRange: true });
      this._updateContext(); this._scheduleRender();
    }
    const capability = kind === 'lock' ? this._lockCapability() : null;
    const mapped = kind === 'mapped' ? this._mappedCapability() : null;
    if (kind === 'mapped' && (!mapped.allowed || this._coordinator.busy)) return;
    if (kind === 'lock' && (!capability.allowed || this._coordinator.busy)) return;
    // Pointer activation in WebKit may leave focus on another control.
    const returnFocus = kind === 'mapped' ? 'mapped-control'
      : this._dialogReturnFocus || this.shadowRoot.activeElement?.getAttribute('data-focus');
    this._closeDialog(); this._cancelDraft(); this._dialogSpec = {kind,rowKey};
    const draft = snapshotDialogConfig(draftOverride||this.config);
    this._displayDraft = draft.config; this._displayExportComplete = draft.complete; this._dialogReturnFocus=returnFocus;
    if (kind === 'lock') this._lockIntent = { entity:this.config.entity, revision:this._configRevision, session:this._session(), signature:capability.signature, locked:!capability.locked, codeRequired:capability.codeRequired, submitted:false, invalid:false, message:'' };
    if (kind === 'mapped') this._mappedIntent = { entity:this.config.entity, target:mapped.entity, item:mapped.item, revision:this._configRevision, session:this._session(), signature:mapped.signature, identityKey:mapped.identityKey, on:mapped.reported === 'off', submitted:false, invalid:false, message:'' };
    this._dialogHost = document.createElement('div'); this._dialogHost.attachShadow({mode:'open'});
    bindActivationFeedback(this._dialogHost.shadowRoot);
    this._dialogHost.style.cssText='--primary-text-color:#eff5ff;--secondary-text-color:#a9b8cb;--card-background-color:#0d1622;--input-fill-color:#152234;--secondary-background-color:#152234;--divider-color:#34465c;--primary-color:#8ac9f1;color-scheme:dark';
    this.shadowRoot.append(this._dialogHost);
    if(kind==='icons'){this._iconSettings=new IconSettingsDialog(this,this._dialogHost.shadowRoot);this._iconSettings.open();this._scheduleFreshness();return;}
    this._renderDialog(true);
  }
  _renderDialog(show=false) {
    if (!this._dialogHost || !this._dialogSpec) return;
    if (this._dialogSpec.kind === 'icons') {this._iconSettings?.update();return;}
    if (this._dialogSpec.kind === 'lock') { this._renderLockDialog(show); return; }
    if (this._dialogSpec.kind === 'mapped') { this._renderMappedDialog(show); return; }
    // Keep the actual editor node and its draft while telemetry changes.
    if (!show && this._dialogSpec.kind === 'settings') {
      const editor = this._dialogHost.shadowRoot.querySelector('[data-dialog-editor]'); if (editor) editor.hass = this._hass;
      const preview = this._dialogHost.shadowRoot.querySelector('.preview'); if (preview) preview.innerHTML = headerPreview(this.model());
      return;
    }
    const root = this._dialogHost.shadowRoot, model = this.model();
    const active = root.activeElement;
    const focus = active?.getAttribute('data-focus');
    const summaryId = active?.tagName === 'SUMMARY' ? active.parentElement.id : null;
    const actionAttribute = ['data-dialog-close','data-dialog-info','data-dialog-preset','data-dialog-settings','data-reading-key','data-vt-auto-start-stop','data-show-presets'].find(name=>active?.hasAttribute(name));
    const actionValue = actionAttribute ? active.getAttribute(actionAttribute) : null;
    const openSections = [...root.querySelectorAll('details[open][id]')].map(node=>node.id);
    const scroll = root.querySelector('.content,.body')?.scrollTop || 0;
    const result = renderDialog({...this._dialogSpec,model,config:this._displayDraft||this.config,savedConfig:this.config,allowed:this._guard(model).allowed,busy:this._coordinator.busy,preview:this._isPreview(),statusMessage:this._statusMessage(model)});
    const old = root.querySelector('dialog'), wasOpen = old?.open;
    if (!show && old?.dataset.view==='humidity' && active?.hasAttribute('data-humidity-boundary')) {this._paintHumidityDraft(result.html);return;}
    if (!show && result.html === this._dialogMarkup) return;
    this._dialogMarkup = result.html;
    old?.close(); root.innerHTML = `<style>${result.styles||dialogStyles}${feedbackStyles}</style>${result.html}`;
    const dialog = root.querySelector('dialog');
    dialog.addEventListener('cancel', event=>{event.preventDefault();this._closeDialog();});
    for (const button of root.querySelectorAll('[data-dialog-close]')) button.onclick=()=>this._closeDialog();
    for (const button of root.querySelectorAll('[data-dialog-info]')) button.onclick=()=>this._moreInfo(button.dataset.dialogInfo);
    for (const button of root.querySelectorAll('[data-dialog-preset]')) button.onclick=()=>this._request('set_preset_mode',{preset_mode:button.dataset.dialogPreset});
    for (const button of root.querySelectorAll('[data-dialog-settings]')) button.onclick=()=>this._openDialog('settings');
    root.querySelector('[data-show-presets]')?.addEventListener('click',()=>this._openDialog('presets'));
    for (const button of root.querySelectorAll('[data-vt-settings]')) button.onclick=()=>this._deviceSettings();
    for (const button of root.querySelectorAll('[data-reading-key]')) button.onclick=()=>this._openDialog('telemetry',button.dataset.readingKey);
    root.querySelector('[data-vt-auto-start-stop]')?.addEventListener('click',()=>this._openAutoStartStop());
    const editor = root.querySelector('[data-dialog-editor]');
    if (!this._displayExportComplete && root.querySelector('[data-copy-settings],[data-copy-humidity]')) {
      for (const button of root.querySelectorAll('[data-copy-settings],[data-copy-humidity]')) button.disabled = true;
      const notice = document.createElement('p'); notice.className = 'note'; notice.dataset.exportUnavailable = '';
      notice.textContent = 'This configuration contains values that cannot be copied safely. Edit the card in Home Assistant; export is unavailable here.';
      root.querySelector('.body,.content')?.prepend(notice);
    }
    if (editor) {
      editor.exportOnly=true; editor.setConfig(this._displayDraft); editor.hass = this._hass;
      editor.addEventListener('config-changed',event=>{
        event.stopPropagation(); this._settingsDraft=event.detail.config;
        const output=root.querySelector('[data-settings-export]');if(output)output.value=this._displayExportComplete?JSON.stringify(this._settingsDraft,null,2):'';
      });
      const output=root.querySelector('[data-settings-export]');if(output){output.value=this._displayExportComplete?JSON.stringify(this._displayDraft,null,2):'';output.disabled=!this._displayExportComplete;}
      root.querySelector('[data-copy-settings]')?.addEventListener('click',async()=>{
        if(!this._displayExportComplete)return;
        const statusNode=root.querySelector('[data-dialog-status]');
        try {await navigator.clipboard.writeText(JSON.stringify(this._settingsDraft||this._displayDraft,null,2));if(statusNode)statusNode.textContent='Configuration copied. Paste it into this card’s Home Assistant configuration editor, then save.';}
        catch {
          if(root!==this._dialogHost?.shadowRoot||root.querySelector('[data-settings-export]')!==output)return;
          for(let section=output?.closest('details');section;section=section.parentElement?.closest('details'))section.open=true;
          output?.focus();output?.select();
          if(statusNode)statusNode.textContent='Select and copy the configuration shown. Save it in this card’s Home Assistant configuration editor.';
        }
      });
    }
    const humidityBar = root.querySelector('dialog[data-view=humidity] .bar');
    if (humidityBar) bindHumidityTrack(humidityBar);
    for(const input of root.querySelectorAll('[data-humidity-boundary]'))input.oninput=()=>{
      const key=input.dataset.humidityBoundary, current=humidityBands(this._displayDraft)||this._displayDraft.humidity_bands||{};
      const number=input.value.trim()===''?NaN:Number(input.value);
      this._displayDraft={...this._displayDraft,humidity_bands:input.type==='range'?moveHumidityBoundary(current,key,number):{...current,[key]:number}};
      const update=renderDialog({...this._dialogSpec,model:this.model(),config:this._displayDraft,savedConfig:this.config});this._paintHumidityDraft(update.html);
    };
    root.querySelector('[data-copy-humidity]')?.addEventListener('click',async()=>{
      if(!this._displayExportComplete||!humidityBands(this._displayDraft))return;
      const statusNode=root.querySelector('[data-dialog-status]');
      const text=JSON.stringify(this._displayDraft,null,2);
      try{await navigator.clipboard.writeText(text);if(statusNode)statusNode.textContent='Configuration copied. Paste it into this card’s Home Assistant configuration editor, then save.';}
      catch{
        if(root!==this._dialogHost?.shadowRoot||root.querySelector('dialog')?.dataset.view!=='humidity')return;
        let output=root.querySelector('[data-humidity-export]');
        if(!output){output=document.createElement('textarea');output.dataset.humidityExport='';output.readOnly=true;output.setAttribute('aria-label','Draft humidity configuration');output.style.cssText='width:100%;min-height:150px;color:inherit;background:#0b1420';root.querySelector('.body').append(output);}
        this._syncHumidityExport();
        if(!output.disabled){output.focus();output.select();}
        if(statusNode)statusNode.textContent=output.disabled?'Correct the humidity boundaries before copying.':'Select and copy the configuration shown below, then save it in this card’s Home Assistant editor.';
      }
    });
    for (const id of openSections) root.querySelector(`#${CSS.escape(id)}`)?.setAttribute('open','');
    if (show || wasOpen) dialog.showModal();
    const content=root.querySelector('.content,.body');if(content)content.scrollTop=scroll;
    if (focus) root.querySelector(`[data-focus="${CSS.escape(focus)}"]`)?.focus({preventScroll:true});
    else if(summaryId)root.querySelector(`#${CSS.escape(summaryId)} > summary`)?.focus({preventScroll:true});
    else if(actionAttribute)root.querySelector(`[${actionAttribute}="${CSS.escape(actionValue)}"]`)?.focus({preventScroll:true});
  }
  _mappedIntentReason(intent, capability) {
    if (!intent || this._mappedIntent !== intent || intent.entity !== this.config.entity || intent.target !== capability.entity
        || intent.revision !== this._configRevision || !this._sameSession(intent.session, this._session())) return 'Control context changed. Close and reopen the switch control.';
    if (intent.invalid) return intent.message;
    if (!capability.allowed) return capability.reason;
    if (intent.signature !== capability.signature) return 'Switch state or eligibility changed. Close and reopen to choose an action.';
    return '';
  }
  _checkMappedIntent(capability = this._mappedCapability()) {
    const intent = this._mappedIntent;
    if (!intent || intent.invalid) return;
    const reason = intent.submitted
      ? ((!capability.allowed && !capability.observationOnly) || intent.identityKey !== capability.identityKey || !this._sameSession(intent.session, this._session()) ? 'Switch control is no longer available. Check its current state.' : '')
      : this._mappedIntentReason(intent, capability);
    if (reason) { intent.invalid = true; intent.message = reason; }
  }
  _renderMappedDialog(show = false) {
    const intent = this._mappedIntent, root = this._dialogHost?.shadowRoot;
    if (!intent || !root) return;
    const capability = this._mappedCapability(); this._checkMappedIntent(capability);
    if (!root.querySelector('[data-mapped-dialog]')) {
      root.innerHTML = `<style>${feedbackStyles}</style>` + mappedDialog(intent.item, intent.on);
      root.querySelector('dialog').addEventListener('cancel', event => { event.preventDefault(); this._closeDialog(); });
      root.querySelector('[data-mapped-close]').onclick = () => this._closeDialog();
      root.querySelector('[data-mapped-submit]').onclick = () => this._submitMapped();
    }
    root.querySelector('[data-mapped-current]').textContent = `Switch reports: ${this._hass?.connected === true ? capability.reported : 'unavailable'}`;
    const status = this._coordinator.presentationStatus;
    const invalidConfirmation = intent.invalid && !intent.submitted
      ? capability.allowed ? 'This confirmation is no longer valid. Close and reopen the switch control.' : capability.reason
      : '';
    root.querySelector('[data-mapped-message]').textContent = invalidConfirmation || intent.message || (intent.submitted
      ? status.domain === 'switch' && status.target === intent.target ? status.message : 'Check the current reported state before another action.'
      : 'No command has been sent.');
    root.querySelector('[data-mapped-close]').textContent = intent.submitted ? 'Close' : 'Cancel';
    root.querySelector('[data-mapped-submit]').disabled = intent.submitted || intent.invalid || !capability.allowed || this._coordinator.busy;
    if (show) root.querySelector('dialog').showModal();
  }
  _submitMapped() {
    const intent = this._mappedIntent;
    if (!intent || intent.submitted || intent.invalid || this._coordinator.busy) return;
    const reason = this._mappedIntentReason(intent, this._mappedCapability());
    if (reason) { intent.invalid = true; intent.message = reason; this._renderMappedDialog(); return; }
    intent.submitted = true; this._draftMessage = ''; this._updateContext();
    this._coordinator.requestMapped({
      hass:this._hass, entity:intent.entity, target:intent.target, on:intent.on, preview:this._isPreview(), contextKey:intent.revision,
      validate: ({ entity, target, values }) => ({ allowed: !this._mappedIntentReason(intent, this._mappedCapability()) && entity === intent.entity && target === intent.target && values.on === intent.on }),
    });
    this._renderMappedDialog(); this._scheduleRender();
  }
  _clearLockCode() {
    const input = this._dialogHost?.shadowRoot.querySelector('[data-lock-code]');
    if (input) input.value = '';
  }
  _lockIntentReason(intent, capability) {
    if (!intent || this._lockIntent !== intent || intent.entity !== this.config.entity || intent.revision !== this._configRevision || !this._sameSession(intent.session, this._session())) return 'Thermostat context changed. Close and reopen lock controls.';
    if (intent.invalid) return intent.message || 'The lock action is no longer available. Close and reopen lock controls.';
    if (!capability.allowed) return capability.reason || 'Lock control is unavailable. Close and reopen when available.';
    if (intent.signature !== capability.signature) return 'Lock state or settings changed. Close and reopen to choose an action.';
    return '';
  }
  _checkLockIntent(capability = this._lockCapability()) {
    const intent = this._lockIntent;
    if (!intent || intent.invalid) return;
    // An expected observation after dispatch must not invalidate its own request.
    const reason = intent.submitted
      ? (!capability.allowed || !this._sameSession(intent.session, this._session()) ? 'Lock control is no longer available. Check the current state before trying again.' : '')
      : this._lockIntentReason(intent, capability);
    if (reason) { intent.invalid = true; intent.message = reason; this._clearLockCode(); }
  }
  _renderLockDialog(show=false) {
    const intent = this._lockIntent, root = this._dialogHost?.shadowRoot;
    if (!intent || !root) return;
    const capability = this._lockCapability(); this._checkLockIntent(capability);
    if (!root.querySelector('[data-lock-dialog]')) {
      const name = this.config.name || this._hass?.states?.[intent.entity]?.attributes?.friendly_name || intent.entity;
      root.innerHTML = `<style>${feedbackStyles}</style>` + lockDialog({ name, locked:intent.locked, codeRequired:intent.codeRequired });
      root.querySelector('dialog').addEventListener('cancel', event=>{event.preventDefault();this._closeDialog();});
      for (const button of root.querySelectorAll('[data-lock-close]')) button.onclick=()=>this._closeDialog();
      root.querySelector('form').onsubmit=event=>{event.preventDefault();this._submitLock();};
      root.querySelector('[data-lock-code]').oninput=()=>this._renderLockDialog();
    }
    const model = this.model(), observable = model.connected === true && model.available === true
      && this._registryStatus === 'verified' && this._identity?.entity_id === this.config.entity
      && this._identity?.platform === 'versatile_thermostat' && this._hass?.states?.[this.config.entity]?.entity_id === this.config.entity;
    const configured = model.attrs.is_lock_configured;
    const state = !observable ? 'Unavailable' : configured === false ? 'Lock not configured' : model.lock?.status === 'locked' ? 'Locked' : model.lock?.status === 'unlocked' ? 'Unlocked' : 'Unknown';
    root.querySelector('[data-lock-current]').textContent = `VT reports: ${state}`;
    root.querySelector('[data-lock-scope]').textContent = observable && configured === true ? lockScope(capability) : 'Lock details are unavailable.';
    root.querySelector('[data-lock-relock]').textContent = observable && configured === true ? lockRelock(capability) : '';
    const input = root.querySelector('[data-lock-code]');
    input.disabled = !intent.codeRequired || intent.submitted || intent.invalid;
    const status = this._coordinator.presentationStatus;
    const ownStatus = intent.submitted && status.target === intent.entity && status.domain === 'versatile_thermostat';
    root.querySelector('[data-lock-message]').textContent = intent.message || (ownStatus ? status.message : intent.submitted ? 'Check the current reported state before another action.' : '');
    root.querySelector('[data-lock-dismiss]').textContent = intent.submitted ? 'Close' : 'Cancel';
    root.querySelector('[data-lock-submit]').disabled = intent.submitted || intent.invalid || !capability.allowed || this._coordinator.busy || (intent.codeRequired && input.value.length === 0);
    if (show) root.querySelector('dialog').showModal();
  }
  _submitLock() {
    const intent = this._lockIntent, root = this._dialogHost?.shadowRoot;
    if (!intent || !root || intent.submitted || intent.invalid || this._coordinator.busy) return;
    const capability = this._lockCapability(), reason = this._lockIntentReason(intent, capability);
    if (reason) { intent.invalid = true; intent.message = reason; this._clearLockCode(); this._renderLockDialog(); return; }
    let code = intent.codeRequired ? root.querySelector('[data-lock-code]').value : undefined;
    if (intent.codeRequired && code.length === 0) { root.querySelector('[data-lock-code]').focus(); return; }
    intent.submitted = true; this._clearLockCode(); this._draftMessage = ''; this._updateContext();
    try {
      const result = this._coordinator.requestLock({
        hass:this._hass, entity:intent.entity, locked:intent.locked, code,
        preview:this._isPreview(), contextKey:intent.revision,
        validate: ({ entity, values }) => {
          const current = this._lockCapability();
          const invalid = this._lockIntentReason(intent, current);
          return { allowed:!invalid && entity === intent.entity && values.locked === intent.locked, reason:invalid || 'The selected lock action is no longer available.' };
        },
      });
      code = undefined;
      Promise.resolve(result).catch(()=>{
        if (this._lockIntent !== intent) return;
        intent.message = 'The lock request could not be completed. Check the current state before trying again.';
        this._renderLockDialog();
      });
    } catch {
      intent.message = 'The lock request could not be completed. Check the current state before trying again.';
    } finally { code = undefined; this._renderLockDialog(); this._scheduleRender(); }
  }
  _syncHumidityExport() {
    const output=this._dialogHost?.shadowRoot.querySelector('[data-humidity-export]');if(!output)return;
    const valid=this._displayExportComplete&&!!humidityBands(this._displayDraft);
    output.value=valid?JSON.stringify(this._displayDraft,null,2):'';output.disabled=!valid;
  }
  _paintHumidityDraft(html) {
    const root=this._dialogHost?.shadowRoot;if(!root)return;
    const template=document.createElement('template');template.innerHTML=html;const next=template.content;
    const status=next.querySelector('dialog')?.getAttribute('data-reading-status');if(status)root.querySelector('dialog')?.setAttribute('data-reading-status',status);
    // Update the source preview without replacing focused fields or a captured slider.
    for(const selector of ['.track','.preview','.reading','.saved-guide','[data-dialog-status]']) {
      const current=root.querySelector(selector), replacement=next.querySelector(selector);
      if(current&&replacement){current.innerHTML=replacement.innerHTML;const style=replacement.getAttribute('style');if(style!==null)current.setAttribute('style',style);}
    }
    for(const input of root.querySelectorAll('[data-humidity-boundary]')){
      const selector=`input[type="${input.type}"][data-humidity-boundary="${CSS.escape(input.dataset.humidityBoundary)}"]`, replacement=next.querySelector(selector);
      if(!replacement)continue;
      if(input!==root.activeElement||input.type==='range')input.value=replacement.value;
      input.disabled=replacement.disabled;
      for(const attribute of ['aria-invalid','aria-valuetext'])if(replacement.hasAttribute(attribute))input.setAttribute(attribute,replacement.getAttribute(attribute));
    }
    const copy=root.querySelector('[data-copy-humidity]'), newCopy=next.querySelector('[data-copy-humidity]');if(copy&&newCopy)copy.disabled=!this._displayExportComplete||newCopy.disabled;
    this._syncHumidityExport();
    for(const button of root.querySelectorAll('[data-dialog-info]'))button.onclick=()=>this._moreInfo(button.dataset.dialogInfo);
  }
  _scheduleFreshness() {
    clearTimeout(this._freshnessTimer);
    const now = Date.now();
    const deadlines = [...this.config.telemetry,...(this.config.status_panels??[]).flatMap(panel=>[panel.source,...panel.details??[]]),...['control_source','house_preset','schedule','schedule_preset'].map(key=>this.config[key]).filter(Boolean)].filter(row=>row.max_age_seconds && row.entity).map(row=>{
      const stamp = Date.parse(this._hass?.states?.[row.entity]?.last_updated);
      return stamp > now ? stamp + 1 : stamp + row.max_age_seconds * 1000 + 1;
    }).filter(deadline=>Number.isFinite(deadline) && deadline > now);
    if(this.config.vt_telemetry?.includes('temperature_seen')||this._dialogSpec?.kind==='icons')deadlines.push(now+30000);
    const arcExpiry = this.model().arc?.expiresAt;
    if (Number.isFinite(arcExpiry) && arcExpiry + 1 > now) deadlines.push(arcExpiry + 1);
    if(this.isConnected && deadlines.length) this._freshnessTimer = setTimeout(()=>this._scheduleRender(), Math.min(30000, Math.max(1, Math.min(...deadlines)-now)));
  }
  _statusMessage(model) {
    const status = this._coordinator.presentationStatus;
    const current = this._registryStatus === 'loading' ? 'Checking thermostat provider identity…'
      : model.readiness.status === 'locked' ? '' : model.reason || '';
    if (!model.ready && current) {
      return status.phase !== 'idle' && status.phase !== 'observed' ? `${current} ${status.message}` : current;
    }
    if (status.phase === 'idle' && this._coordinator.busy) return 'Waiting for an earlier request from this card to finish.';
    return this._draftMessage || (status.phase !== 'idle' ? status.message : current);
  }
  _expireNotice() {
    clearTimeout(this._noticeTimer); this._noticeTimer = null; this._noticeMessage = '';
    this._paintNotice();
  }
  _paintNotice() {
    // Expiry must not replace controls, interrupt a draft or move keyboard focus.
    const notice = this._view.querySelector('[data-request-status]');
    if (notice) { notice.hidden = !this._noticeMessage; notice.textContent = this._noticeMessage || ''; }
  }
  _cardNotice(model, rangeRetry) {
    const status = this._coordinator.presentationStatus;
    const reason = rangeRetry || this._registryStatus === 'loading' || model.ready || model.readiness.status === 'locked' ? '' : model.reason || '';
    const draft = this._draftMessage ? this._draftNoticeKey : null;
    const request = ['failed', 'uncertain'].includes(status.phase) ? status : null;
    const keys = [reason, draft, request];
    if (!this._noticeKeys || keys.some((key, index) => key !== this._noticeKeys[index])) {
      this._expireNotice(); this._noticeKeys = keys;
      if (this.isConnected && (reason || draft || request)) {
        this._noticeMessage = this._statusMessage(model);
        this._noticeTimer = setTimeout(() => this._expireNotice(), 10000);
      }
    }
    return this._noticeMessage || '';
  }
  render() {
    const model = this.model();
    const focused = this.shadowRoot.activeElement?.getAttribute('data-focus');
    const headerScroll = this.shadowRoot.querySelector('[data-header-telemetry]')?.scrollLeft || 0;
    const statusMessage = this._statusMessage(model);
    const rangeRetry = this._rangeRetry();
    this._cardNotice(model, rangeRetry);
    // Unrelated HA updates must not replace an open native select or its focus.
    // Readiness, capabilities and command status still participate in this markup.
    const html = `<style>${styles}${mappedControlStyles}${expandedStyles}${feedbackStyles}</style>` + renderCard({ config:this.config,model,open:this._open,allowed:this._guard(model).allowed,lockAllowed:this._lockCapability().allowed,optionalControl:this._mappedCapability(model),busy:this._coordinator.busy,requestPhase:this._coordinator.presentationStatus.phase,
      rangeRetry, draftValues:this._draftContext?{...model.targets,[this._targetKey(model)]:this._draft}:null,statusMessage,preview:this._isPreview(),animationOffset:this._animationOffset });
    const retryIdentity = rangeRetry?.target ?? null;
    if (html === this._viewHTML && retryIdentity === this._retryIdentity) {
      this._paintNotice();
      this._renderDialog(); this._scheduleFreshness(); return;
    }
    this._view.innerHTML = html; this._viewHTML = html;
    this._retryIdentity = retryIdentity;
    const retry = this._view.querySelector('[data-retry-range]');
    if (retry && !rangeRetry.pending) retry.onclick = () => {
      if (this._view.contains(retry)) this._retryRangeVerification(retryIdentity);
    };
    this._paintNotice();
    this.shadowRoot.querySelector('[data-expand]')?.addEventListener('click',()=>{this._open=!this._open;this._activity();this.render();});
    for (const button of this.shadowRoot.querySelectorAll('[data-details]')) button.onclick=()=>this._moreInfo();
    for (const button of this.shadowRoot.querySelectorAll('[data-info]')) button.onclick=()=>this._moreInfo(button.dataset.info);
    for (const button of this.shadowRoot.querySelectorAll('[data-device]')) this._bindDevice(button);
    for (const button of this.shadowRoot.querySelectorAll('[data-lock-controls]')) button.onclick=()=>this._openDialog('lock');
    this.shadowRoot.querySelector('[data-mapped-control]')?.addEventListener('click', () => this._openDialog('mapped'));
    for (const button of this.shadowRoot.querySelectorAll('[data-status-overview]')) button.onclick=()=>this._openDialog('overview');
    for (const button of this.shadowRoot.querySelectorAll('[data-presets]')) button.onclick=()=>this._openDialog('presets');
    for (const button of this.shadowRoot.querySelectorAll('[data-icon-settings]')) button.onclick=()=>this._openDialog('icons');
    for (const button of this.shadowRoot.querySelectorAll('[data-readings]')) button.onclick=()=>this._openDialog('readings');
    for (const button of this.shadowRoot.querySelectorAll('[data-card-settings]')) button.onclick=()=>this._openDialog('settings');
    for (const button of this.shadowRoot.querySelectorAll('[data-vt-settings]')) button.onclick=()=>this._deviceSettings();
    for (const button of this.shadowRoot.querySelectorAll('[data-telemetry-topic]')) button.onclick=()=>this._openDialog('telemetry',button.dataset.telemetryKey||button.dataset.telemetryTopic);
    for (const button of this.shadowRoot.querySelectorAll('[data-adjust]')) button.onclick=()=>{const current=this.model(),key=button.dataset.adjust;this._temperature(current.targets[key]+Number(button.dataset.delta)*current.step,key);this._activity();};
    for (const button of this.shadowRoot.querySelectorAll('[data-preset]')) button.onclick=()=>{this._request('set_preset_mode',{preset_mode:button.dataset.preset});this._activity();};
    for (const select of this.shadowRoot.querySelectorAll('[data-choice]')) select.onchange=()=>{const choice=this.model().choices.find(row=>row.key===select.dataset.choice);if(choice)this._request(choice.service,{[choice.key]:select.value});this._activity();};
    for (const marker of this.shadowRoot.querySelectorAll('[data-marker]')) this._bindMarker(marker,model);
    const strip=this.shadowRoot.querySelector('[data-header-telemetry]');
    if(strip){strip.scrollLeft=headerScroll;strip.onkeydown=event=>{if(event.target!==strip)return;const moves={ArrowLeft:-120,ArrowRight:120};if(event.key in moves){event.preventDefault();strip.scrollLeft+=moves[event.key];}else if(['Home','End'].includes(event.key)){event.preventDefault();strip.scrollLeft=event.key==='Home'?0:strip.scrollWidth;}};strip.onfocusin=event=>{if(event.target===strip||!event.target.matches(':focus-visible'))return;const box=strip.getBoundingClientRect(),item=event.target.getBoundingClientRect();if(item.left<box.left)strip.scrollLeft-=box.left-item.left;else if(item.right>box.right)strip.scrollLeft+=item.right-box.right;};}
    if (focused === 'retry-range' && !retry) this._view.querySelector('[data-device]')?.focus({preventScroll:true});
    else if (focused) this.shadowRoot.querySelector(`[data-focus="${CSS.escape(focused)}"]`)?.focus({preventScroll:true});
    this._renderDialog(); this._scheduleFreshness();
  }
}
