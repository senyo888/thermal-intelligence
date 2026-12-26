// SPDX-License-Identifier: GPL-3.0-only
import { readLockFacts } from '../providers/lock-control.js';
import { lyricIdentityConflict } from '../providers/identity.js';
import { switchTimestamp } from '../model/mapped-control.js';

const CHOICE_FIELDS = Object.freeze({
  set_hvac_mode: "hvac_mode",
  set_preset_mode: "preset_mode",
  set_fan_mode: "fan_mode",
  set_swing_mode: "swing_mode",
  set_swing_horizontal_mode: "swing_horizontal_mode",
});
const HVAC_MODES = new Set(["off", "heat", "cool", "heat_cool", "auto", "dry", "fan_only"]);
const ENTITY = /^climate\.[a-z0-9_]+$/;

function copyValues(service, values) {
  if (!values || typeof values !== "object" || Array.isArray(values)) throw Error("Invalid command values.");
  const prototype = Object.getPrototypeOf(values);
  if (prototype !== Object.prototype && prototype !== null) throw Error("Invalid command values.");
  const descriptors = Object.getOwnPropertyDescriptors(values);
  const keys = Reflect.ownKeys(descriptors);
  if (keys.some(key => typeof key !== "string" || !Object.hasOwn(descriptors[key], "value"))) {
    throw Error("Command values must be plain data.");
  }
  const result = Object.fromEntries(keys.map(key => [key, descriptors[key].value]));
  if (service === "set_temperature") {
    const single = keys.length === 1 && keys[0] === "temperature";
    const ranged = keys.length === 2 && keys.includes("target_temp_low") && keys.includes("target_temp_high");
    if (!single && !ranged) throw Error("Choose a single target or a complete target range.");
    if (keys.some(key => typeof result[key] !== "number" || !Number.isFinite(result[key]))) {
      throw Error("Target temperatures must be finite numbers.");
    }
    if (ranged && result.target_temp_low > result.target_temp_high) throw Error("Lower target exceeds upper target.");
  } else {
    const field = CHOICE_FIELDS[service];
    if (!field || keys.length !== 1 || keys[0] !== field) throw Error("Unsupported command fields.");
    const value = result[field];
    if (typeof value !== "string" || !value.trim() || value.length > 128 || /[\u0000-\u001f\u007f]/.test(value)) {
      throw Error("Choose a supported non-empty value.");
    }
    if (field === "hvac_mode" && !HVAC_MODES.has(value)) throw Error("Unsupported HVAC mode.");
  }
  return Object.freeze(result);
}

function context({ hass, entity, preview, contextKey, model }) {
  return {
    hass,
    entity,
    preview: preview !== false,
    contextKey,
    connected: hass?.connected === true,
    user: hass?.user?.id,
    admin: hass?.user?.is_admin === true,
    connection: hass?.connection,
    socket: hass?.connection?.socket,
    ready: model?.ready !== false,
    checkingLyric: model?.ready === false && model.checkingLyric === true,
    lyricIdentity: model?.lyricIdentity ?? null,
    temperatureKey: model?.temperatureKey ?? null,
    lockReady: model?.lockReady === true,
    mapped: model?.mapped,
  };
}

function trackingLyric(job) {
  return !!(job.lyricIdentity || job.recheckedLyric);
}

function awaitingLyricProof(value, job) {
  if (!value?.checkingLyric || !job) return false;
  if (job.service === 'set_hvac_mode') return true;
  return job.service === 'set_temperature' && !!job.temperatureKey && job.temperatureKey === value.temperatureKey;
}

function usable(value, kind = 'climate', observing = null) {
  const mapped = value.mapped?.allowed === true || (observing && value.mapped?.observationOnly === true);
  const climate = value.ready || awaitingLyricProof(value, observing);
  return value.connected && !value.preview && (kind === 'lock' ? value.lockReady && value.admin : kind === 'mapped' ? mapped : climate)
    && typeof value.user === "string" && value.user.length > 0
    && value.connection !== null && typeof value.connection === "object";
}

function sameSessionAndTarget(a, b) {
  return a.entity === b.entity && a.user === b.user
    && a.connection === b.connection && a.socket === b.socket
    && a.contextKey === b.contextKey;
}

function sameContext(a, b, kind = 'climate', observing = null) {
  return usable(a, kind) && usable(b, kind, observing) && sameSessionAndTarget(a, b)
    && (kind !== 'mapped' || (a.mapped?.entity === b.mapped?.entity && a.mapped?.identityKey === b.mapped?.identityKey));
}

function serviceAvailable(hass, service, domain = 'climate') {
  return typeof hass?.callService === "function" && Object.hasOwn(hass?.services?.[domain] ?? {}, service);
}

function lockSettings(facts) {
  return JSON.stringify([facts.configured, facts.codeRequired, facts.lockUsers, facts.lockAutomations, facts.autoRelockSec]);
}

function timestamp(state) {
  const raw = state?.last_updated ?? state?.last_changed;
  return switchTimestamp({ last_updated: raw });
}

// A stored temperature or preset may survive a mode change. Its value in
// the new mode cannot confirm an adjustment made in the previous one.
function modeChanged(request, state) {
  return (request.service === 'set_temperature' || request.service === 'set_preset_mode')
    && state?.state !== request.baselineState;
}

function matches(state, service, values, kind) {
  if (!state || ["unknown", "unavailable"].includes(state.state)) return false;
  if (kind === 'lock') {
    const facts = readLockFacts(state);
    return facts.available && facts.ready && facts.configured && facts.known && facts.locked === values.locked;
  }
  if (kind === 'mapped') return state.state === (values.on ? 'on' : 'off');
  return Object.entries(values).every(([key, value]) => {
    const observed = service === "set_hvac_mode" ? state.state : state.attributes?.[key];
    return typeof value === "number"
      ? typeof observed === "number" && Number.isFinite(observed) && Math.abs(observed - value) < 1e-6
      : observed === value;
  });
}

function makeStatus(phase, message, job) {
  return Object.freeze({
    phase,
    message,
    ...(job ? { target: job.target, service: job.service, values: job.values,
      ...(job.kind !== 'climate' ? { domain: job.domain } : {}) } : {}),
  });
}

const IDLE_STATUS = makeStatus('idle', '');

/** Explicit climate, VT lock and mapped switch requests; observation never dispatches. */
export class CommandCoordinator {
  constructor({
    onChange = () => {}, refreshLyric, timeoutMs = 10000,
    setTimer = (callback, delay) => globalThis.setTimeout(callback, delay),
    clearTimer = id => globalThis.clearTimeout(id),
  } = {}) {
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > 60000) throw RangeError("Invalid request timeout.");
    if (typeof setTimer !== "function" || typeof clearTimer !== "function") throw TypeError("Invalid timer functions.");
    this._onChange = typeof onChange === "function" ? onChange : () => {};
    this._refreshLyric = refreshLyric;
    this._timeoutMs = timeoutMs;
    this._setTimer = setTimer;
    this._clearTimer = clearTimer;
    this._context = null;
    this._job = null;
    this._flight = null;
    this._disposed = false;
    this._status = IDLE_STATUS;
    this._presentationStatus = IDLE_STATUS;
    this._observedPresentation = null;
  }

  get status() { return this._status; }

  // The immutable result is evidence about one request, not the current setting.
  get presentationStatus() { return this._presentationStatus; }

  /** Clear the display while retaining the request result and any outstanding transport. */
  _retirePresentation() {
    if (this._presentationStatus === IDLE_STATUS) return;
    this._observedPresentation = null;
    this._presentationStatus = IDLE_STATUS;
    this._notify();
  }

  // An uncertain transport can still be in flight. Do not overlap another call.
  get busy() { return !this._disposed && (this._job !== null || this._flight !== null); }

  _notify() {
    if (this._disposed) return;
    try { this._onChange(this._presentationStatus); } catch { /* Presentation failures cannot replay or corrupt a request. */ }
  }

  _publish(phase, message, job) {
    const status = makeStatus(phase, message, job);
    this._observedPresentation = null;
    return this._recordStatus(status, job);
  }

  _recordStatus(status, job) {
    this._status = status;
    this._presentationStatus = job && job.context.entity !== this._context?.entity ? IDLE_STATUS : status;
    this._notify();
    return status;
  }

  _clearJobTimer(job) {
    if (job.timer === null) return;
    try { this._clearTimer(job.timer); } catch { /* Retired callbacks are harmless. */ }
    job.timer = null;
  }

  _timeout(job, deadlineContext = this._context) {
    const checkingIdentity = awaitingLyricProof(deadlineContext, job);
    if (job.accepted && job.observedMatch && checkingIdentity) {
      this._finish(job, "uncertain", "Request accepted. A matching setting was reported, but thermostat identity could not be verified before timeout. The request will not be repeated.");
      return;
    }
    const message = job.accepted
      ? "Request accepted, but the setting was not observed before timeout. It will not be repeated."
      : job.observedMatch && !checkingIdentity
        ? "A matching setting was observed, but the service response is missing. The request will not be repeated."
        : "The request outcome is uncertain. It will not be repeated.";
    this._finish(job, "uncertain", message);
  }

  // A background tab may receive both reports and service replies before
  // the browser runs an overdue timer. They cannot extend the original window.
  _expireIfDue(job, deadlineContext = this._context) {
    if (!job?.dispatched || Date.now() < job.deadline) return false;
    this._timeout(job, deadlineContext);
    return true;
  }

  _finish(job, phase, message) {
    if (this._job !== job || job.finished) return;
    job.finished = true;
    this._clearJobTimer(job);
    this._job = null;
    const status = makeStatus(phase, message, job);
    this._observedPresentation = phase === 'observed' ? {
      context: { ...job.context, hass: undefined }, kind: job.kind,
      target: job.target, service: job.service, values: job.values, baselineState: job.baselineState,
      timestamp: job.lastTimestamp,
    } : null;
    job.resolve(status);
    this._recordStatus(status, job);
  }

  _retire(job, reason) {
    this._finish(job, job.dispatched ? "uncertain" : "failed", job.dispatched
      ? `${reason} The request will not be repeated.`
      : "The request was cancelled before it was sent.");
  }

  _contextStillMatches(job) {
    const same = this._context && sameContext(job.context, this._context, job.kind, job.dispatched ? job : null)
      && sameContext(job.context, context({
        hass: job.context.hass,
        entity: job.context.entity,
        preview: false,
        contextKey: job.context.contextKey,
        model: { ready: job.context.ready, lockReady: job.context.lockReady, mapped: job.context.mapped },
      }), job.kind);
    if (!same || modeChanged(job, this._context.hass?.states?.[job.target])) return false;
    // An acknowledgement can follow a row mutation before the next hass update.
    if (job.lyricIdentity && lyricIdentityConflict(job.lyricIdentity, this._context.hass?.entities?.[job.target])) return false;
    if (job.kind === 'mapped') {
      const states = this._context.hass?.states;
      return states?.[job.target]?.entity_id === job.target && ['on', 'off'].includes(states[job.target].state)
        && states?.[job.context.entity]?.entity_id === job.context.entity
        && !['unknown', 'unavailable'].includes(states[job.context.entity].state);
    }
    if (trackingLyric(job)) {
      const current = this._context.hass.states?.[job.target];
      if (current?.entity_id !== job.target || !HVAC_MODES.has(current.state)) return false;
      if (job.service !== 'set_temperature') return true;
      if (job.temperatureKey !== this._context.temperatureKey) return false;
      const preset = current.attributes?.preset_mode;
      if (preset === job.temperaturePreset) return true;
      // Lyric can start a temporary hold as part of a temperature request.
      // Follow that change only once. It does not confirm the target.
      if (!job.dispatched || job.lyricIdentity?.platform !== 'lyric'
          || !['heat', 'cool', 'heat_cool'].includes(job.baselineState)
          || job.temperaturePreset !== 'NoHold' || preset !== 'TemporaryHold') return false;
      job.temperaturePreset = preset;
      return true;
    }
    if (job.kind !== 'lock') return same;
    const state = this._context.hass?.states?.[job.context.entity];
    const facts = readLockFacts(state);
    return state?.entity_id === job.context.entity && facts.available && facts.ready
      && facts.configured && facts.known && lockSettings(facts) === job.lockSettings;
  }

  _validation(job) {
    if (!this._contextStillMatches(job)) return { allowed: false, reason: "Control context changed." };
    if (!serviceAvailable(this._context.hass, job.service, job.domain)) return { allowed: false, reason: "The selected service is unavailable." };
    if (job.kind === 'lock' && !job.dispatched
        && readLockFacts(this._context.hass?.states?.[job.context.entity]).locked !== job.baselineLocked) {
      return { allowed: false, reason: 'The lock state changed. Review the current state before trying again.' };
    }
    if (job.kind === 'mapped' && !job.dispatched && this._context.hass?.states?.[job.target]?.state !== job.baselineState) {
      return { allowed: false, reason: 'The switch state changed. Review the current state before trying again.' };
    }
    try {
      const result = job.validate({ entity: job.context.entity, target: job.target, service: job.service, values: job.values,
        ...(job.dispatched && trackingLyric(job) ? {
          confirmingLyric: true, recheckedLyric: job.recheckedLyric === true, temperatureKey: job.temperatureKey,
        } : {}) });
      if (result && typeof result.then === "function") {
        // An unsupported asynchronous validator must not leave an unhandled rejection.
        Promise.resolve(result).catch(() => {});
        return { allowed: false, reason: "A synchronous capability check is required." };
      }
      if (result?.allowed === true) return { allowed: true };
      // Lock validation can only publish fixed text: no raw input or provider error may escape.
      const reason = job.kind === 'climate' && typeof result?.reason === "string"
        ? result.reason.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 240)
        : "";
      return { allowed: false, reason: reason || "Controls are not available." };
    } catch {
      return { allowed: false, reason: "Control validation could not complete." };
    }
  }

  updateContext({ hass, entity, preview, contextKey, model } = {}) {
    if (this._disposed) return this.status;
    const previous = this._context;
    this._context = context({ hass, entity, preview, contextKey, model });
    // A late registry reply cannot change which evidence was missing at expiry.
    if (this._expireIfDue(this._job, previous)) return this.status;
    if (this._job && !this._contextStillMatches(this._job)) {
      this._retire(this._job, "Control context changed; the outcome is uncertain.");
    } else if (awaitingLyricProof(this._context, this._job)) {
      this._job.recheckedLyric = true;
    } else if (previous?.checkingLyric && this._job?.recheckedLyric) {
      // Reconcile the latest report only after the card confirms the same thermostat.
      const job = this._job;
      this.observe(hass.states?.[job.target]);
      if (this._job === job && job.accepted && job.observedMatch) this._finishObserved(job);
    } else if (previous?.entity !== entity || (this._observedPresentation && !sameContext(this._observedPresentation.context, this._context, this._observedPresentation.kind, this._observedPresentation))) {
      this._retirePresentation();
    }
    return this.status;
  }

  request({ hass, entity, service, values, preview, validate, contextKey } = {}) {
    if (this._disposed) return Promise.resolve(makeStatus("failed", "This card is no longer active."));
    if (this.busy) return Promise.resolve(makeStatus("failed", "A previous request is still unresolved."));
    const reject = message => Promise.resolve(this._publish("failed", message));
    if (preview !== false) return reject("Controls are disabled during setup and preview.");
    if (typeof entity !== "string" || !ENTITY.test(entity)) return reject("Select a climate entity before controlling it.");
    if (service !== "set_temperature" && !Object.hasOwn(CHOICE_FIELDS, service)) return reject("Unsupported climate service.");
    if (typeof validate !== "function") return reject("A current capability check is required.");

    let copied;
    try { copied = copyValues(service, values); } catch (error) { return reject(error.message); }
    const prepared = this._prepareRequest({ hass, entity, service, values: copied, preview, validate, contextKey, kind: 'climate', domain: 'climate' });
    if (prepared.job) this._dispatch(prepared.job, { ...copied, entity_id: prepared.job.context.entity });
    return prepared.result;
  }

  requestLock({ hass, entity, locked, code, preview, validate, contextKey } = {}) {
    // This method creates no retained callbacks. The credential is used only for the immediate call.
    try {
      if (this._disposed) return Promise.resolve(makeStatus('failed', 'This card is no longer active.'));
      if (this.busy) return Promise.resolve(makeStatus('failed', 'A previous request is still unresolved.'));
      if (preview !== false) return this._rejectRequest('Controls are disabled during setup and preview.');
      if (typeof entity !== 'string' || !ENTITY.test(entity)) return this._rejectRequest('Select a climate entity before controlling it.');
      if (typeof locked !== 'boolean') return this._rejectRequest('Choose an explicit lock state.');
      if (typeof validate !== 'function') return this._rejectRequest('A current capability check is required.');
      const facts = readLockFacts(hass?.states?.[entity]);
      if (!facts.available || !facts.ready || !facts.configured || !facts.known) {
        return this._rejectRequest('Versatile Thermostat lock details are unavailable.');
      }
      if (facts.locked !== locked && facts.codeRequired && (typeof code !== 'string' || code.length === 0)) {
        return this._rejectRequest('Enter the configured lock code.');
      }
      const prepared = this._prepareRequest({
        hass, entity, service: locked ? 'lock' : 'unlock', values: Object.freeze({ locked }),
        preview, validate, contextKey, kind: 'lock', domain: 'versatile_thermostat', facts,
      });
      if (prepared.job) this._dispatch(prepared.job, facts.codeRequired
        ? { code, entity_id: prepared.job.context.entity } : { entity_id: prepared.job.context.entity });
      return prepared.result;
    } finally {
      code = undefined;
    }
  }

  _rejectRequest(message) { return Promise.resolve(this._publish('failed', message)); }

  requestMapped({ hass, entity, target, on, preview, validate, contextKey } = {}) {
    if (this._disposed) return Promise.resolve(makeStatus('failed', 'This card is no longer active.'));
    if (this.busy) return Promise.resolve(makeStatus('failed', 'A previous request is still unresolved.'));
    if (preview !== false) return this._rejectRequest('Controls are disabled during setup and preview.');
    if (typeof entity !== 'string' || !ENTITY.test(entity) || typeof target !== 'string' || !/^switch\.[a-z0-9_]+$/.test(target)) return this._rejectRequest('Select one thermostat and one explicit switch.');
    if (typeof on !== 'boolean' || typeof validate !== 'function') return this._rejectRequest('An explicit direction and current capability check are required.');
    if (target !== this._context?.mapped?.entity || this._context?.mapped?.allowed !== true) return this._rejectRequest('The selected switch is not eligible.');
    const prepared = this._prepareRequest({ hass, entity, target, service: on ? 'turn_on' : 'turn_off', values: Object.freeze({ on }), preview, validate, contextKey, kind: 'mapped', domain: 'switch' });
    if (prepared.job) this._dispatch(prepared.job, { entity_id: prepared.job.target });
    return prepared.result;
  }

  _prepareRequest({ hass, entity, target = entity, service, values, preview, validate, contextKey, kind, domain, facts }) {
    const reject = message => ({ result: this._rejectRequest(message) });
    const captured = context({
      hass, entity, preview,
      contextKey: contextKey === undefined ? this._context?.contextKey : contextKey,
      model: kind === 'lock' ? { lockReady: this._context?.lockReady } : kind === 'mapped' ? { mapped: this._context?.mapped } : undefined,
    });
    if (!usable(captured, kind)) return reject(kind === 'lock'
      ? 'An eligible administrator lock-control context is required.' : 'An active authenticated Home Assistant connection is required.');
    if (!this._context) this._context = captured;
    if (!sameContext(captured, this._context, kind)) return reject("The selected control context has changed.");
    if (!serviceAvailable(hass, service, domain)) return reject("The selected service is unavailable.");

    const baseline = hass.states?.[target];
    const job = {
      context: captured, target, service, values, validate, kind, domain,
      baselineState: baseline?.state,
      lyricIdentity: kind === 'climate' ? this._context.lyricIdentity : null,
      temperatureKey: service === 'set_temperature' ? this._context.temperatureKey : null,
      temperaturePreset: service === 'set_temperature' ? baseline?.attributes?.preset_mode : undefined,
      ...(kind === 'lock' ? { lockSettings: lockSettings(facts), baselineLocked: facts.locked } : {}),
      call: hass.callService.bind(hass), baseline,
      lastObservation: baseline, lastTimestamp: kind === 'mapped' ? switchTimestamp(baseline) : timestamp(baseline),
      accepted: false, observedMatch: false, dispatched: false,
      timer: null, finished: false, resolve: null,
    };
    const result = new Promise(resolve => { job.resolve = resolve; });
    // Reserve the gate before calling user-supplied validation to prevent reentrant writes.
    this._job = job;
    const initial = this._validation(job);
    if (this._job !== job) return { result };
    if (!initial.allowed) {
      this._finish(job, "failed", initial.reason);
      return { result };
    }
    if (kind === 'mapped' && baseline?.state === (values.on ? 'on' : 'off')) {
      if (!this._contextStillMatches(job) || this._context.hass?.states?.[target]?.state !== baseline.state) this._finish(job, 'failed', 'The switch context changed before confirmation.');
      else this._finish(job, 'observed', 'The requested switch state is already reported. No command was sent.');
      return { result };
    }
    if (kind === 'lock' && facts.locked === values.locked) {
      if (!this._contextStillMatches(job) || readLockFacts(this._context.hass?.states?.[entity]).locked !== values.locked) {
        this._finish(job, 'failed', 'The lock state changed. Review the current state before trying again.');
      } else {
        this._finish(job, 'observed', 'The requested lock state is already reported. No command was sent.');
      }
      return { result };
    }
    this._publish("pending", "Requesting the selected setting…", job);
    if (this._job !== job) return { result };

    // A presentation callback can change selection or readiness synchronously.
    const current = this._validation(job);
    if (!current.allowed || !this._contextStillMatches(job)) {
      this._finish(job, "failed", current.reason || "Control context changed before dispatch.");
      return { result };
    }
    try {
      job.deadline = Date.now() + this._timeoutMs;
      job.timer = this._setTimer(() => this._timeout(job), this._timeoutMs);
    } catch {
      this._finish(job, "failed", "The request could not be tracked safely.");
      return { result };
    }
    if (this._job !== job) return { result };

    return { result, job };
  }

  _dispatch(job, payload) {
    if (job.kind === 'mapped') {
      const current = this._validation(job);
      if (!current.allowed || this._job !== job || !this._contextStillMatches(job)
          || this._context.hass?.states?.[job.target]?.state !== job.baselineState
          || !serviceAvailable(this._context.hass, job.service, job.domain)) {
        this._finish(job, 'failed', 'Switch context changed before dispatch.');
        return;
      }
      // Capture immediately before the actual call, after synchronous validation/presentation.
      job.baseline = this._context.hass?.states?.[job.target];
      job.lastObservation = job.baseline;
      job.baselineTimestamp = switchTimestamp(job.baseline);
      job.lastTimestamp = job.baselineTimestamp;
    }
    this._flight = job;
    job.dispatched = true;
    try {
      const call = job.call(job.domain, job.service, payload);
      payload = undefined;
      this._trackTransport(job, call);
    } catch {
      this._transportSettled(job, false);
    } finally {
      payload = undefined;
    }
  }

  _trackTransport(job, call) {
    // These callbacks capture public job state, never the service payload or rejection object.
    Promise.resolve(call).then(
      () => this._transportSettled(job, true),
      () => this._transportSettled(job, false),
    );
  }

  _observedMessage(job) {
    if (job.service === 'set_temperature' && ['fan_only','dry'].includes(job.baselineState)) {
      return 'Thermostat target observed. Whether the equipment received a temperature command is unknown.';
    }
    return job.kind === 'lock' ? 'Requested lock state observed. Versatile Thermostat owns any automatic relocking.'
      : job.kind === 'mapped' ? 'Requested switch state reported after the request. Physical response and causation are unverified.'
      : 'Setting observed. This does not establish physical heating.';
  }

  _finishObserved(job) {
    if (trackingLyric(job)) {
      const valid = this._validation(job).allowed;
      const current = this._context.hass?.states?.[job.target];
      // Without a usable timestamp only the distinct snapshot we actually
      // observed can confirm equality. Never accept a mutated baseline.
      const distinctSnapshot = current === job.lastObservation && current !== job.baseline;
      if (!valid || current?.entity_id !== job.target || timestamp(current) !== job.lastTimestamp
          || (job.lastTimestamp === null && !distinctSnapshot)
          || !matches(current, job.service, job.values, job.kind)) {
        this._retire(job, 'The current thermostat report cannot confirm the request.');
        return;
      }
    }
    if (!this._expireIfDue(job)) this._finish(job, 'observed', this._observedMessage(job));
  }

  _transportSettled(job, accepted) {
    if (this._flight === job) this._flight = null;
    if (this._disposed) return;
    const retired = this._job !== job;
    if (!retired && trackingLyric(job)) this._expireIfDue(job);
    // A registry read can outlive the command. Even a late reply may be
    // the only update that reveals a missing row in the original session.
    const current = this._context;
    if (trackingLyric(job) && current && sameSessionAndTarget(job.context, current)
        && (this._job === job || !current.hass?.entities?.[job.target])) {
      try { this._refreshLyric?.(); } catch {
        this._retire(job, 'Thermostat identity could not be checked.');
      }
    }
    if (this._job !== job) {
      // A job retired above already notified listeners. An earlier retirement
      // still needs to release the local busy gate without changing its outcome.
      if (retired) this._notify();
      return;
    }
    if (this._expireIfDue(job)) return;
    if (!this._contextStillMatches(job)) {
      this._retire(job, "Control context changed; the outcome is uncertain.");
      return;
    }
    if (!accepted) {
      this._finish(job, "failed", "The service call failed; its effect is unknown. Check the current setting.");
      return;
    }
    job.accepted = true;
    // A newer report can already be visible before the next hass assignment.
    // While registry proof is pending, record contradictions too. An older
    // match restored before the registry answers cannot supersede them.
    const report = this._context.hass?.states?.[job.target];
    const stamp = trackingLyric(job) && job.observedMatch ? timestamp(report) : null;
    const newerMatch = stamp !== null && (job.lastTimestamp === null || stamp > job.lastTimestamp)
      && matches(report, job.service, job.values, job.kind);
    if (job.kind === 'mapped' || awaitingLyricProof(this._context, job) || newerMatch) {
      this.observe(report);
      if (this._job !== job) return;
    }
    if (job.observedMatch && !awaitingLyricProof(this._context, job)) {
      this._finishObserved(job);
    } else {
      this._publish("accepted", "Request accepted; waiting for the setting to be observed.", job);
    }
  }

  observe(state) {
    const presentation = this._observedPresentation;
    if (presentation && state?.entity_id === presentation.target) {
      const stamp = presentation.kind === 'mapped' ? switchTimestamp(state) : timestamp(state);
      if (['unknown', 'unavailable'].includes(state.state)
          || ((presentation.timestamp === null || stamp === null || stamp >= presentation.timestamp)
            && (modeChanged(presentation, state) || !matches(state, presentation.service, presentation.values, presentation.kind)))) {
        this._retirePresentation();
      } else if (stamp !== null && (presentation.timestamp === null || stamp > presentation.timestamp)) {
        presentation.timestamp = stamp;
      }
    }
    const job = this._job;
    if (this._disposed || !job?.dispatched || state?.entity_id !== job.target) return this.status;
    if (this._expireIfDue(job)) return this.status;
    if (!this._contextStillMatches(job)) {
      this._retire(job, "Control context changed; the outcome is uncertain.");
      return this.status;
    }
    const nextTimestamp = job.kind === 'mapped' ? switchTimestamp(state) : timestamp(state);
    if (trackingLyric(job) && job.observedMatch && nextTimestamp !== null && nextTimestamp === job.lastTimestamp
        && !matches(state, job.service, job.values, job.kind)) {
      this._retire(job, 'Conflicting thermostat reports share the same timestamp.');
      return this.status;
    }
    if (job.kind !== 'mapped' && state === job.lastObservation
        && !(trackingLyric(job) && nextTimestamp !== null && nextTimestamp > job.lastTimestamp)) {
      // A reused, untimed object can contradict a match, never establish
      // a new one. Restoring its value still needs a distinct report.
      if (trackingLyric(job) && job.observedMatch && job.lastTimestamp === null && nextTimestamp === null
          && !matches(state, job.service, job.values, job.kind)) {
        job.observedMatch = false;
        if (!job.accepted) this._publish("pending", "Requesting the selected setting…", job);
      }
      return this.status;
    }
    if (job.kind === 'mapped' && (job.baselineTimestamp === null || nextTimestamp === null)) {
      job.observedMatch = false;
      return this.status;
    }
    if (job.kind === 'mapped' && nextTimestamp === job.lastTimestamp) {
      // Conflicting evidence at the same instant cannot establish an order. A later
      // distinct update is required; another equal-time match cannot undo this doubt.
      const previousMatch = job.observedMatch;
      job.observedMatch = previousMatch && matches(state, job.service, job.values, job.kind);
      if (previousMatch && !job.observedMatch && !job.accepted) this._publish('pending', 'Conflicting switch updates; waiting for a later report.', job);
      return this.status;
    }
    if (job.lastTimestamp !== null && (nextTimestamp === null || nextTimestamp <= job.lastTimestamp)) return this.status;
    if (modeChanged(job, state)) {
      this._retire(job, "Thermostat mode changed. The outcome is uncertain.");
      return this.status;
    }
    job.lastObservation = state;
    if (nextTimestamp !== null) job.lastTimestamp = nextTimestamp;
    const reusedBaseline = trackingLyric(job) && nextTimestamp === null && state === job.baseline;
    job.observedMatch = !reusedBaseline && matches(state, job.service, job.values, job.kind);
    if (awaitingLyricProof(this._context, job)) return this.status;
    if (job.accepted && job.observedMatch) {
      this._finishObserved(job);
    } else if (!job.accepted) {
      this._publish("pending", job.observedMatch
        ? "A matching setting was observed; waiting for the service response."
        : "Requesting the selected setting…", job);
    }
    return this.status;
  }

  cancel(reason = "Tracking stopped; the request outcome is uncertain.", { kind } = {}) {
    // Mapped switches have independent proof and still follow updateContext.
    if (this._observedPresentation && (!kind || this._observedPresentation.kind === kind)) this._retirePresentation();
    if (this._job && (!kind || this._job.kind === kind)) this._retire(this._job, reason);
    return this.status;
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this._observedPresentation = null;
    if (this._job) this._retire(this._job, "The card was detached; the request outcome is uncertain.");
    this._presentationStatus = IDLE_STATUS;
    this._onChange = () => {};
    this._refreshLyric = null;
    this._context = null;
  }
}
