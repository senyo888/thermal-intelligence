// SPDX-License-Identifier: GPL-3.0-only
import assert from "node:assert/strict";
import test from "node:test";
import { CommandCoordinator } from "../../src/commands/coordinator.js";

const ENTITY = "climate.test_thermostat";
const allow = () => ({ allowed: true });
const tick = () => new Promise(resolve => queueMicrotask(resolve));

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function state(temperature = 19, revision = 0, other = {}) {
  return {
    entity_id: ENTITY,
    state: "heat",
    attributes: { temperature, preset_mode: "eco" },
    last_updated: `2026-01-01T00:00:${String(revision).padStart(2, "0")}.000Z`,
    ...other,
  };
}

function setup(options = {}) {
  const transport = deferred();
  const calls = [];
  const notifications = [];
  const callbacks = new Map();
  let sequence = 0;
  const hass = {
    connected: true,
    connection: { socket: {} },
    user: { id: "synthetic-user" },
    services: { climate: Object.fromEntries([
      "set_temperature", "set_hvac_mode", "set_preset_mode", "set_fan_mode",
      "set_swing_mode", "set_swing_horizontal_mode",
    ].map(name => [name, {}])) },
    states: { [ENTITY]: state() },
    callService(domain, service, payload) {
      calls.push({ domain, service, payload, receiver: this });
      return transport.promise;
    },
  };
  const coordinator = new CommandCoordinator({
    timeoutMs: 25,
    setTimer(callback) { const id = ++sequence; callbacks.set(id, callback); return id; },
    clearTimer(id) { callbacks.delete(id); },
    onChange(status) { notifications.push(status); },
    ...options,
  });
  coordinator.updateContext({ hass, entity: ENTITY, preview: false });
  const request = overrides => coordinator.request({
    hass, entity: ENTITY, service: "set_temperature", values: { temperature: 21 },
    preview: false, validate: allow, ...overrides,
  });
  const timeout = () => { for (const callback of [...callbacks.values()]) callback(); };
  return { hass, transport, calls, notifications, callbacks, coordinator, request, timeout };
}

for (const change of ['expected', 'before dispatch', 'reversed', 'other preset', 'stale report', 'no acknowledgement']) {
  test(`Lyric hold transition is observation only (${change})`, async () => {
    const f = setup();
    const context = { hass: f.hass, entity: ENTITY, preview: false, model: {
      ready: true, temperatureKey: 'single', lyricIdentity: { entity_id: ENTITY, platform: 'lyric' },
    } };
    f.hass.states[ENTITY].attributes.preset_mode = 'NoHold';
    f.coordinator.updateContext(context);
    const result = f.request({ validate: () => {
      if (change === 'before dispatch') f.hass.states[ENTITY].attributes.preset_mode = 'TemporaryHold';
      return allow();
    } });
    if (change === 'before dispatch') {
      assert.equal(f.calls.length, 0);
      assert.equal((await result).phase, 'failed');
      return;
    }
    const report = (revision, preset_mode) => {
      f.hass.states[ENTITY] = state(21, revision, { attributes: { temperature: 21, preset_mode } });
      f.coordinator.updateContext(context);
      f.coordinator.observe(f.hass.states[ENTITY]);
    };
    report(change === 'stale report' ? 0 : 1, change === 'other preset' ? 'PermanentHold' : 'TemporaryHold');
    if (change === 'reversed') report(2, 'NoHold');
    assert.notEqual(f.coordinator.status.phase, 'observed');
    if (change !== 'no acknowledgement') f.transport.resolve();
    await tick();
    f.timeout();
    assert.equal((await result).phase, change === 'expected' ? 'observed' : 'uncertain');
    assert.equal(f.calls.length, 1);
    assert.deepEqual(f.calls[0].payload, { entity_id: ENTITY, temperature: 21 });
  });
}

test("default timers retain the browser global receiver when scheduling and clearing", async t => {
  const activeTimers = new Map();
  let scheduled = 0, cleared = 0;
  t.mock.method(globalThis, "setTimeout", function(callback, delay) {
    assert.equal(this, globalThis, "browser timer requires its global receiver");
    assert.equal(delay, 25);
    activeTimers.set(++scheduled, callback);
    return scheduled;
  });
  t.mock.method(globalThis, "clearTimeout", function(id) {
    assert.equal(this, globalThis, "browser timer cleanup requires its global receiver");
    cleared++;
    activeTimers.delete(id);
  });
  const f = setup({ setTimer: undefined, clearTimer: undefined });
  const pending = f.request();
  assert.equal(scheduled, 1);
  assert.equal(f.calls.length, 1, "timer binding must not block a valid request");
  f.transport.resolve();
  await tick();
  f.coordinator.observe(state(21, 1));
  assert.equal((await pending).phase, "observed");
  assert.equal(cleared, 1);
  assert.equal(activeTimers.size, 0);
});

test("dispatch retains target and source function; acceptance waits for fresh observation", async () => {
  const f = setup();
  const pending = f.request();
  assert.equal(f.calls.length, 1);
  assert.deepEqual(f.calls[0].payload, { temperature: 21, entity_id: ENTITY });
  assert.equal(f.calls[0].domain, "climate");
  assert.equal(f.calls[0].receiver, f.hass);
  f.transport.resolve();
  await tick();
  assert.equal(f.coordinator.status.phase, "accepted");
  assert.equal(f.coordinator.busy, true);
  f.coordinator.observe(state(21, 1));
  const outcome = await pending;
  assert.equal(outcome.phase, "observed");
  assert.match(outcome.message, /does not establish physical heating/);
  assert.equal(f.coordinator.busy, false);
  assert.equal(f.callbacks.size, 0);
});

test("an observation before service response is not acceptance; late rejection wins", async () => {
  const f = setup();
  const pending = f.request();
  f.coordinator.observe(state(21, 1));
  assert.equal(f.coordinator.status.phase, "pending");
  assert.match(f.coordinator.status.message, /waiting for the service response/);
  f.transport.reject(Error("synthetic rejection"));
  const result = await pending;
  assert.equal(result.phase, "failed");
  assert.match(result.message, /effect is unknown/);
  assert.equal(f.calls.length, 1);
});

test("fresh matching observation then acceptance produces observed state", async () => {
  const f = setup();
  const pending = f.request();
  f.coordinator.observe(state(21, 1));
  f.transport.resolve();
  assert.equal((await pending).phase, "observed");
});

test("a later external change replaces an earlier match before acknowledgement", async () => {
  const f = setup();
  const pending = f.request();
  f.coordinator.observe(state(21, 1));
  f.coordinator.observe(state(18, 2));
  f.transport.resolve();
  await tick();
  assert.equal(f.coordinator.status.phase, "accepted");
  f.timeout();
  assert.equal((await pending).phase, "uncertain");
  assert.equal(f.calls.length, 1);
});

test("baseline, stale timestamp and other entity cannot establish observed result", async () => {
  const f = setup();
  f.hass.states[ENTITY] = state(21, 3);
  const pending = f.request();
  f.transport.resolve();
  await tick();
  f.coordinator.observe(f.hass.states[ENTITY]);
  f.coordinator.observe(state(21, 2));
  f.coordinator.observe(state(21, 3));
  f.coordinator.observe(state(21, 4, { entity_id: "climate.other_test" }));
  assert.equal(f.coordinator.status.phase, "accepted");
  f.timeout();
  assert.equal((await pending).phase, "uncertain");
});

for (const change of ["entity", "user", "connection", "socket", "preview", "readiness", "config"]) {
  test(`pending request is retired when ${change} changes; original dispatch is never retargeted`, async () => {
    const f = setup();
    const original = f.hass.connection;
    const pending = f.request();
    let hass = { ...f.hass }, entity = ENTITY, preview = false, model, contextKey;
    if (change === "entity") entity = "climate.other_test";
    if (change === "user") hass = { ...hass, user: { id: "different-synthetic-user" } };
    if (change === "connection") hass = { ...hass, connection: { socket: {} } };
    if (change === "socket") original.socket = {};
    if (change === "preview") preview = true;
    if (change === "readiness") model = { ready: false };
    if (change === "config") contextKey = {};
    f.coordinator.updateContext({ hass, entity, preview, model, contextKey });
    assert.equal((await pending).phase, "uncertain");
    assert.equal(f.coordinator.busy, true);
    assert.equal((await f.request({ hass, entity, preview })).phase, "failed");
    assert.equal(f.calls.length, 1);
    assert.equal(f.calls[0].payload.entity_id, ENTITY);
    f.transport.resolve();
    await tick();
    assert.equal(f.coordinator.status.phase, "uncertain");
    assert.equal(f.coordinator.busy, false);
  });
}

test("disconnect and reconnect never replay or revive an old command", async () => {
  const f = setup();
  const pending = f.request();
  f.coordinator.updateContext({ hass: { ...f.hass, connected: false }, entity: ENTITY, preview: false });
  assert.equal((await pending).phase, "uncertain");
  f.coordinator.updateContext({ hass: f.hass, entity: ENTITY, preview: false });
  f.coordinator.observe(state(21, 1));
  f.transport.resolve();
  await tick();
  assert.equal(f.calls.length, 1);
  assert.equal(f.coordinator.status.phase, "uncertain");
});

test("rapid requests are refused while a request or transport is unresolved", async () => {
  const f = setup();
  const first = f.request();
  const second = await f.request({ values: { temperature: 22 } });
  assert.equal(second.phase, "failed");
  assert.equal(f.coordinator.status.phase, "pending");
  assert.equal(f.calls.length, 1);
  f.timeout();
  assert.equal((await first).phase, "uncertain");
  assert.equal(f.coordinator.busy, true);
  await f.request({ values: { temperature: 23 } });
  assert.equal(f.calls.length, 1);
  f.transport.reject(Error("late response"));
  await tick();
  assert.equal(f.coordinator.busy, false);
  assert.equal(f.coordinator.status.phase, "uncertain");
});

for (const last of ['acknowledgement', 'report', 'registry proof', 'report before deadline']) {
  test(`a delayed timer cannot extend a request awaiting ${last}`, async t => {
    let now = 1000;
    t.mock.method(Date, 'now', () => now);
    const f = setup();
    const context = { hass: f.hass, entity: ENTITY, preview: false };
    const ready = { ...context, model: { ready: true, temperatureKey: 'single' } };
    f.coordinator.updateContext(ready);
    const result = f.request();
    const [lateTimer] = f.callbacks.values();
    if (last === 'registry proof') {
      f.coordinator.updateContext({ ...context, model: { ready: false, checkingLyric: true, temperatureKey: 'single' } });
    }
    const report = () => f.coordinator.observe(f.hass.states[ENTITY] = state(21, 1));
    if (last === 'acknowledgement' || last === 'registry proof') report();
    if (last !== 'acknowledgement') { f.transport.resolve(); await tick(); }
    now += last === 'report before deadline' ? 24 : last === 'report' ? 25 : 26;
    if (last === 'acknowledgement') { f.transport.resolve(); await tick(); }
    else if (last === 'registry proof') f.coordinator.updateContext(ready);
    else report();
    const expected = last === 'report before deadline' ? 'observed' : 'uncertain';
    assert.equal(f.coordinator.status.phase, expected);
    lateTimer();
    assert.equal((await result).phase, expected);
    assert.equal(f.coordinator.busy, false);
    assert.equal(f.calls.length, 1);
  });
}

test('a late report cannot release a pending transport when its timer was delayed', async t => {
  let now = 1000;
  t.mock.method(Date, 'now', () => now);
  const f = setup();
  const pending = f.request();
  now += 30;
  assert.equal(f.coordinator.observe(state(21, 1)).phase, 'uncertain');
  assert.equal(f.coordinator.busy, true);
  assert.equal((await f.request()).phase, 'failed');
  f.transport.resolve();
  await tick();
  assert.equal((await pending).phase, 'uncertain');
  assert.equal(f.coordinator.busy, false);
  assert.equal(f.calls.length, 1);
});

for (const [command, trigger] of [
  ['temperature', 'timer'], ['mode', 'timer'], ['temperature', 'late identity'],
  ['mode', 'late identity'], ['temperature', 'late failure'], ['mode', 'late failure'],
]) {
  test(`Lyric ${command} timeout distinguishes missing identity proof from a missing report (${trigger})`, async t => {
    let now = 1000;
    t.mock.method(Date, 'now', () => now);
    const f = setup();
    const context = { hass: f.hass, entity: ENTITY, preview: false };
    const ready = { ...context, model: { ready: true, temperatureKey: 'single' } };
    f.coordinator.updateContext(ready);
    const pending = f.request(command === 'mode' ? { service: 'set_hvac_mode', values: { hvac_mode: 'off' } } : {});
    f.coordinator.updateContext({ ...context, model: { ready: false, checkingLyric: true, temperatureKey: 'single' } });
    f.hass.states[ENTITY] = command === 'mode' ? state(19, 1, { state: 'off' }) : state(21, 1);
    f.coordinator.observe(f.hass.states[ENTITY]);
    f.transport.resolve();
    await tick();
    now += 25;
    if (trigger === 'timer') f.timeout();
    else f.coordinator.updateContext(trigger === 'late identity' ? ready : { ...context, model: { ready: false } });
    const result = await pending;
    assert.equal(result.phase, 'uncertain');
    assert.match(result.message, /matching setting/i);
    assert.match(result.message, /identity/i);
    assert.doesNotMatch(result.message, /setting was not observed/);
    f.coordinator.updateContext(ready);
    assert.equal(f.coordinator.status, result);
    assert.equal(f.calls.length, 1);
  });
}

test("timeout after acceptance is uncertain and does not repeat the command", async () => {
  const f = setup();
  const pending = f.request();
  f.transport.resolve();
  await tick();
  f.timeout();
  const result = await pending;
  assert.equal(result.phase, "uncertain");
  assert.match(result.message, /setting was not observed/);
  assert.equal(f.coordinator.busy, false);
  f.coordinator.observe(state(21, 1));
  assert.equal(f.coordinator.status, result);
  assert.equal(f.calls.length, 1);
});

for (const preview of [true, undefined, null, 0]) {
  test(`preview flag ${String(preview)} cannot write even when capability validation permits`, async () => {
    const f = setup();
    assert.equal((await f.request({ preview })).phase, "failed");
    assert.equal(f.calls.length, 0);
  });
}

test("known preview context cannot be bypassed by passing preview:false", async () => {
  const f = setup();
  f.coordinator.updateContext({ hass: f.hass, entity: ENTITY, preview: true });
  assert.equal((await f.request()).phase, "failed");
  assert.equal(f.calls.length, 0);
});

test("missing connection, user, service or capability permission fail closed", async () => {
  for (const change of ["connection", "user", "connected", "service", "validate", "deny"]) {
    const f = setup();
    if (change === "connection") f.hass.connection = undefined;
    if (change === "user") f.hass.user = undefined;
    if (change === "connected") f.hass.connected = undefined;
    if (change === "service") delete f.hass.services.climate.set_temperature;
    f.coordinator.updateContext({ hass: f.hass, entity: ENTITY, preview: false });
    const validate = change === "validate" ? undefined : change === "deny" ? () => ({ allowed: false, reason: "Not ready" }) : allow;
    assert.equal((await f.request({ validate })).phase, "failed", change);
    assert.equal(f.calls.length, 0, change);
  }
});

test("command schemas prevent service injection, target override and malformed values", async () => {
  const cases = [
    { entity: "switch.test_actuator" },
    { service: "turn_on", values: {} },
    { values: { temperature: 21, entity_id: "climate.other_test" } },
    { values: { temperature: "21" } },
    { values: { temperature: NaN } },
    { values: { temperature: Infinity } },
    { values: { target_temp_low: 20 } },
    { values: { target_temp_low: 23, target_temp_high: 20 } },
    { values: { temperature: 21, target_temp_low: 20, target_temp_high: 22 } },
    { service: "set_preset_mode", values: { preset_mode: "" } },
    { service: "set_preset_mode", values: { preset_mode: "\nboost" } },
    { service: "set_hvac_mode", values: { hvac_mode: "unsupported" } },
    { service: "set_fan_mode", values: { fan_mode: "auto", temperature: 21 } },
    { values: Object.create({ temperature: 21 }) },
    { values: Object.defineProperty({}, "temperature", { get() { throw Error("must not read"); }, enumerable: true }) },
  ];
  for (const override of cases) {
    const f = setup();
    assert.equal((await f.request(override)).phase, "failed");
    assert.equal(f.calls.length, 0);
  }
});

test("captured values and published status cannot be changed by the caller", async () => {
  const f = setup();
  const values = { temperature: 21 };
  const pending = f.request({ values });
  values.temperature = 30;
  assert.equal(f.calls[0].payload.temperature, 21);
  assert.equal(f.coordinator.status.values.temperature, 21);
  assert.throws(() => { f.coordinator.status.values.temperature = 31; }, TypeError);
  assert.throws(() => { f.coordinator.status.target = "climate.other_test"; }, TypeError);
  f.transport.resolve();
  await tick();
  f.coordinator.observe(state(21, 1));
  assert.equal((await pending).phase, "observed");
});

test("callback exceptions cannot poison command state", async () => {
  const f = setup({ onChange() { throw Error("synthetic render error"); } });
  const pending = f.request();
  f.transport.resolve();
  await tick();
  f.coordinator.observe(state(21, 1));
  assert.equal((await pending).phase, "observed");
  assert.equal(f.coordinator.busy, false);
});

test("reentrant preview change during notification prevents dispatch", async () => {
  let f;
  f = setup({ onChange(status) {
    if (status.phase === "pending") f.coordinator.updateContext({ hass: f.hass, entity: ENTITY, preview: true });
  } });
  assert.equal((await f.request()).phase, "failed");
  assert.equal(f.calls.length, 0);
});

test("capability is rechecked immediately before dispatch", async () => {
  const f = setup();
  let checks = 0;
  const outcome = await f.request({ validate() { return { allowed: ++checks === 1, reason: "Readiness changed" }; } });
  assert.equal(outcome.phase, "failed");
  assert.equal(f.calls.length, 0);
});

test("reentrant validation cannot dispatch overlapping commands", async () => {
  const f = setup();
  const attempts = [];
  const pending = f.request({ validate() {
    attempts.push(f.request({ values: { temperature: 25 } }));
    return { allowed: true };
  } });
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].payload.temperature, 21);
  for (const attempt of attempts) assert.equal((await attempt).phase, "failed");
  f.transport.resolve();
  await tick();
  f.coordinator.observe(state(21, 1));
  assert.equal((await pending).phase, "observed");
});

test("the original call function is used even if presentation replaces the live function", async () => {
  let f;
  f = setup({ onChange(status) {
    if (status.phase === "pending") f.hass.callService = () => { throw Error("replacement must not dispatch"); };
  } });
  const pending = f.request();
  assert.equal(f.calls.length, 1);
  f.transport.resolve();
  await tick();
  f.coordinator.observe(state(21, 1));
  assert.equal((await pending).phase, "observed");
});

test("validation exceptions and asynchronous permission do not grant control", async () => {
  for (const validate of [
    () => { throw Error("bad model"); },
    async () => ({ allowed: true }),
    async () => { throw Error("asynchronous validator failed"); },
  ]) {
    const f = setup();
    assert.equal((await f.request({ validate })).phase, "failed");
    assert.equal(f.calls.length, 0);
  }
});

test("in-place connection mutation before service settlement retires tracking", async () => {
  const f = setup();
  const pending = f.request();
  f.hass.connection.socket = {};
  f.transport.resolve();
  assert.equal((await pending).phase, "uncertain");
  assert.equal(f.calls.length, 1);
});

test("a synchronous service throw fails without replay or leaving the busy gate locked", async () => {
  const f = setup();
  f.hass.callService = () => { throw Error("synthetic transport error"); };
  const outcome = await f.request();
  assert.equal(outcome.phase, "failed");
  assert.match(outcome.message, /effect is unknown/);
  assert.equal(f.coordinator.busy, false);
  assert.equal(f.callbacks.size, 0);
});

test("cancel and dispose retire tracking without claiming remote cancellation", async () => {
  for (const action of ["cancel", "dispose"]) {
    const f = setup();
    const pending = f.request();
    f.coordinator[action]();
    assert.equal((await pending).phase, "uncertain");
    const before = f.coordinator.status;
    f.transport.resolve();
    await tick();
    f.coordinator.observe(state(21, 1));
    assert.equal(f.coordinator.status, before);
    assert.equal(f.calls.length, 1);
    assert.equal(f.callbacks.size, 0);
    if (action === "dispose") {
      assert.equal((await f.request()).phase, "failed");
      assert.equal(f.coordinator.busy, false);
    }
  }
});

test("complete ranges and provider-exposed Frost are dispatched without reinterpretation", async () => {
  const cases = [
    { service: "set_temperature", values: { target_temp_low: 18, target_temp_high: 23 }, attributes: { target_temp_low: 18, target_temp_high: 23 } },
    { service: "set_preset_mode", values: { preset_mode: "frost" }, attributes: { preset_mode: "frost" } },
    { service: "set_fan_mode", values: { fan_mode: "auto" }, attributes: { fan_mode: "auto" } },
    { service: "set_swing_mode", values: { swing_mode: "on" }, attributes: { swing_mode: "on" } },
    { service: "set_swing_horizontal_mode", values: { swing_horizontal_mode: "auto" }, attributes: { swing_horizontal_mode: "auto" } },
  ];
  for (const item of cases) {
    const f = setup();
    const pending = f.request(item);
    f.transport.resolve();
    await tick();
    f.coordinator.observe(state(19, 1, { attributes: item.attributes }));
    assert.equal((await pending).phase, "observed");
    assert.deepEqual(f.calls[0].payload, { ...item.values, entity_id: ENTITY });
  }
});

test("HVAC mode observation reads state, not a coincidental attribute", async () => {
  const f = setup();
  const pending = f.request({ service: "set_hvac_mode", values: { hvac_mode: "off" } });
  f.transport.resolve();
  await tick();
  f.coordinator.observe(state(19, 1, { attributes: { hvac_mode: "off" } }));
  assert.equal(f.coordinator.status.phase, "accepted");
  f.coordinator.observe(state(19, 2, { state: "off" }));
  assert.equal((await pending).phase, "observed");
});

test('observed presentation follows current context without rewriting the request result', async () => {
  const variants = [
    { entity: 'climate.other' }, { contextKey: 2 }, { preview: true },
    { model: { ready: false } },
    f => ({ hass: { ...f.hass, connected: false } }),
    f => ({ hass: { ...f.hass, connection: { socket: {} } } }),
    f => ({ hass: { ...f.hass, user: { id: 'another-user' } } }),
  ];
  for (const variant of variants) {
    const f = setup(), pending = f.request();
    f.transport.resolve(); await tick();
    f.coordinator.observe(state(21, 1));
    const outcome = await pending;
    assert.equal(f.coordinator.presentationStatus, outcome);
    const change = typeof variant === 'function' ? variant(f) : variant;
    f.coordinator.updateContext({ hass: f.hass, entity: ENTITY, preview: false, ...change });
    assert.equal(f.coordinator.presentationStatus.phase, 'idle');
    assert.equal(f.coordinator.status, outcome, 'historical evidence remains immutable');
    f.coordinator.updateContext({ hass: f.hass, entity: ENTITY, preview: false });
    assert.equal(f.coordinator.presentationStatus.phase, 'idle', 'reconnect cannot revive success');
    assert.equal(f.calls.length, 1);
  }
});

test('new contrary reports retire success presentation; ordinary telemetry and older reports do not', async () => {
  const f = setup(), pending = f.request();
  f.transport.resolve(); await tick(); f.coordinator.observe(state(21, 2));
  const outcome = await pending;
  f.coordinator.observe(state(19, 1));
  f.coordinator.observe(state(21, 3));
  f.coordinator.observe(state(19, 2));
  assert.equal(f.coordinator.presentationStatus, outcome);
  f.coordinator.observe(state(22, 4));
  assert.equal(f.coordinator.presentationStatus.phase, 'idle');
  f.coordinator.observe(state(21, 5));
  assert.equal(f.coordinator.presentationStatus.phase, 'idle');
  assert.equal(f.coordinator.status, outcome);
  assert.equal(f.calls.length, 1);
});

test('presentation changes cannot clear an unresolved transport or revive its late success', async () => {
  const f = setup(), pending = f.request();
  f.coordinator.observe(state(21, 1));
  assert.equal(f.coordinator.presentationStatus.phase, 'pending');
  f.timeout(); const outcome = await pending;
  f.coordinator.cancel();
  f.coordinator.updateContext({ hass: { ...f.hass, connected: false }, entity: ENTITY, preview: false });
  assert.equal(f.coordinator.presentationStatus, outcome);
  assert.equal(outcome.phase, 'uncertain');
  assert.equal(f.coordinator.busy, true);
  f.transport.resolve(); await tick();
  assert.equal(f.coordinator.busy, false);
  assert.equal(f.coordinator.presentationStatus, outcome);
  assert.equal(f.calls.length, 1);
});

test('switching thermostats retires the displayed warning without releasing the original flight', async () => {
  const f = setup();
  const pending = f.request();
  f.coordinator.updateContext({hass:f.hass, entity:'climate.other', preview:false});
  const outcome = await pending;
  assert.equal(outcome.phase, 'uncertain');
  assert.equal(outcome.target, ENTITY);
  assert.equal(f.coordinator.status, outcome);
  assert.equal(f.coordinator.presentationStatus.phase, 'idle');
  assert.equal(f.coordinator.busy, true);
  assert.equal((await f.request()).phase, 'failed');
  f.transport.reject(new Error('Late rejection'));
  await tick();
  assert.equal(f.coordinator.busy, false);
  assert.equal(f.coordinator.status, outcome);
  assert.equal(f.notifications.at(-1).phase, 'idle');
  assert.deepEqual(f.calls.map(call => call.payload.entity_id), [ENTITY]);
});

test('unavailable observation, detachment and disposal dismiss success but preserve its result', async () => {
  for (const invalidate of [f => f.coordinator.observe(state(21, 2, { state: 'unavailable' })), f => f.coordinator.cancel(), f => f.coordinator.dispose()]) {
    const f = setup(), pending = f.request();
    f.transport.resolve(); await tick(); f.coordinator.observe(state(21, 1));
    const outcome = await pending; invalidate(f);
    assert.equal(f.coordinator.presentationStatus.phase, 'idle');
    assert.equal(f.coordinator.status, outcome);
    assert.equal(f.calls.length, 1);
  }
});

test('retiring successful presentation notifies once without rewriting the result or dispatching', async () => {
  for (const retire of [
    f => f.coordinator.updateContext({ hass:f.hass, entity:ENTITY, preview:false, contextKey:2 }),
    f => f.coordinator.observe(state(22, 2)),
    f => f.coordinator.observe(state(21, 0, { state:'unavailable' })),
    f => f.coordinator.cancel(),
  ]) {
    const f=setup(), pending=f.request();
    f.transport.resolve(); await tick(); f.coordinator.observe(state(21, 1));
    const outcome=await pending, count=f.notifications.length;
    retire(f);
    assert.equal(f.notifications.length, count+1);
    assert.equal(f.notifications.at(-1).phase, 'idle');
    assert.equal(f.coordinator.status, outcome);
    retire(f);
    assert.equal(f.notifications.length, count+1);
    assert.equal(f.calls.length, 1);
  }
});

test('submillisecond contrary climate reports supersede a match before acknowledgement', async () => {
  for (const field of ['last_updated', 'last_changed']) {
    const f = setup();
    const result = f.request();
    const observation = (temperature, fraction) => state(temperature, 0, {
      last_updated: undefined, [field]: `2026-01-01T00:00:01.${fraction}Z`,
    });
    f.coordinator.observe(observation(21, '001100'));
    f.coordinator.observe(observation(19, '001900'));
    f.transport.resolve(); await tick();
    assert.equal(f.coordinator.status.phase, 'accepted');
    f.coordinator.observe(observation(21, '001901'));
    assert.equal((await result).phase, 'observed');
    assert.equal(f.calls.length, 1);
  }
});

for (const [service, values, mode] of [
  ['set_temperature', {temperature:21}, 'fan_only'],
  ['set_preset_mode', {preset_mode:'comfort'}, 'dry'],
]) {
  test(`${service} cannot be confirmed by the same setting in ${mode} or on return`, async () => {
    for (const acceptedFirst of [true, false]) {
      const f = setup(), pending = f.request({ service, values });
      if (acceptedFirst) { f.transport.resolve(); await tick(); }
      else f.coordinator.observe(state(21, 1, {attributes:values}));
      f.coordinator.observe(state(21, 2, {state:mode, attributes:values}));
      assert.equal(f.coordinator.status.phase, 'uncertain');
      assert.equal(f.coordinator.busy, !acceptedFirst);
      f.coordinator.observe(state(21, 3, {attributes:values}));
      f.transport.resolve(); await tick();
      assert.equal((await pending).phase, 'uncertain');
      assert.equal(f.coordinator.busy, false);
      assert.equal(f.calls.length, 1);
    }
  });
}

test('a mode change during synchronous presentation prevents temperature dispatch', async () => {
  const f = setup({onChange(status) {
    if (status.phase === 'pending') f.hass.states[ENTITY] = state(19, 1, {state:'dry'});
  }});
  const pending = f.request();
  assert.equal(f.calls.length, 0);
  assert.equal((await pending).phase, 'failed');
});

test('changing mode retires displayed target confirmation without rewriting its result', async () => {
  const f = setup(), pending = f.request();
  f.transport.resolve(); await tick();
  f.coordinator.observe(state(21, 2));
  const result = await pending;
  f.coordinator.observe(state(21, 1, {state:'dry'}));
  assert.equal(f.coordinator.presentationStatus.phase, 'observed');
  f.coordinator.observe(state(21, 3, {state:'dry'}));
  assert.equal(f.coordinator.presentationStatus.phase, 'idle');
  assert.equal(f.coordinator.status, result);
  assert.equal(f.calls.length, 1);
});

test('without target evidence an identity check only defers a dispatched mode under its original deadline', async () => {
  const f = setup();
  const mode = { service: 'set_hvac_mode', values: { hvac_mode: 'off' } };
  const checking = { hass: f.hass, entity: ENTITY, preview: false, model: { ready: false, checkingLyric: true } };
  const result = f.request(mode);
  const [timer] = f.callbacks.keys();
  f.coordinator.updateContext(checking);
  f.hass.states[ENTITY] = state(19, 1, { state: 'off' });
  f.coordinator.observe(f.hass.states[ENTITY]);
  f.transport.resolve();
  await tick();
  assert.equal(f.coordinator.status.phase, 'accepted');
  assert.deepEqual([...f.callbacks.keys()], [timer]);
  f.timeout();
  assert.equal((await result).phase, 'uncertain');
  assert.equal((await f.request(mode)).phase, 'failed');
  assert.equal(f.calls.length, 1);
  for (const request of [{}, { service: 'set_preset_mode', values: { preset_mode: 'comfort' } }]) {
    const other = setup();
    const pending = other.request(request);
    other.coordinator.updateContext({ ...checking, hass: other.hass });
    assert.equal((await pending).phase, 'uncertain');
  }
});

test('a superseded mode observation cannot complete a request after a provider check', async () => {
  const f = setup();
  const result = f.request({ service: 'set_hvac_mode', values: { hvac_mode: 'off' } });
  const current = { hass: f.hass, entity: ENTITY, preview: false };
  f.coordinator.updateContext({ ...current, model: { ready: false, checkingLyric: true } });
  for (const [mode, time] of [['off', 1], ['heat', 2], ['off', 1]]) {
    f.hass.states[ENTITY] = state(19, time, { state: mode });
    f.coordinator.observe(f.hass.states[ENTITY]);
  }
  f.transport.resolve();
  await tick();
  f.coordinator.updateContext(current);
  assert.equal(f.coordinator.status.phase, 'accepted');
  f.hass.states[ENTITY] = state(19, 3, { state: 'off' });
  f.coordinator.observe(f.hass.states[ENTITY]);
  assert.equal((await result).phase, 'observed');
  assert.equal(f.calls.length, 1);
});

for (const scenario of ['new snapshot', 'early acknowledgement', 'no usable dates', 'reused baseline',
  'unobserved replacement', 'contrary report', 'lost timestamp', 'stale timestamp', 'expired']) {
  test(`Lyric snapshot confirmation after a recheck with ${scenario}`, async () => {
    const f = setup();
    const current = { hass: f.hass, entity: ENTITY, preview: false };
    const ready = { ...current, model: { ready: true, temperatureKey: 'single' } };
    const stamp = ['lost timestamp', 'stale timestamp'].includes(scenario) ? {} :
      { last_updated: scenario === 'no usable dates' ? 'invalid' : undefined };
    const baseline = f.hass.states[ENTITY] = state(19, 3, stamp);
    f.coordinator.updateContext(ready);
    const result = f.request();
    f.coordinator.updateContext({ ...current, model: { ready: false, checkingLyric: true, temperatureKey: 'single' } });
    if (scenario === 'early acknowledgement') { f.transport.resolve(); await tick(); }
    const next = state(21, 2, scenario === 'lost timestamp' ? { last_updated: undefined } : stamp);
    if (scenario === 'reused baseline') baseline.attributes.temperature = 21;
    else f.hass.states[ENTITY] = next;
    f.coordinator.observe(f.hass.states[ENTITY]);
    assert.notEqual(f.coordinator.status.phase, 'observed');
    if (scenario === 'expired') f.timeout();
    f.coordinator.updateContext(ready);
    if (scenario === 'unobserved replacement') f.hass.states[ENTITY] = { ...next };
    if (scenario === 'contrary report') next.attributes.temperature = 18;
    if (scenario !== 'early acknowledgement') { f.transport.resolve(); await tick(); }
    f.timeout();
    const valid = ['new snapshot', 'early acknowledgement', 'no usable dates'].includes(scenario);
    assert.equal((await result).phase, valid ? 'observed' : 'uncertain');
    assert.equal(f.calls.length, 1);
  });
}

for (const change of ['same context', 'new entity', 'new socket', 'new configuration', 'new user']) {
  test(`expired Lyric request cannot affect another registry context after ${change}`, async () => {
    let checks = 0;
    const f = setup({ refreshLyric() { checks++; } });
    const model = { ready: true, temperatureKey: 'single',
      lyricIdentity: { entity_id: ENTITY, platform: 'lyric', visibleIds: {} } };
    f.hass.entities = { [ENTITY]: { entity_id: ENTITY, platform: 'lyric' } };
    const current = { hass: f.hass, entity: ENTITY, preview: false, model };
    f.coordinator.updateContext(current);
    const result = f.request();
    f.timeout();
    const expired = await result;
    assert.equal(expired.phase, 'uncertain');
    if (change === 'new entity') current.entity = 'climate.other';
    if (change === 'new configuration') current.contextKey = 2;
    if (change === 'new socket') f.hass.connection.socket = {};
    if (change === 'new user') f.hass.user = { id: 'another-user' };
    f.coordinator.updateContext(current);
    delete f.hass.entities[ENTITY];
    f.transport.resolve();
    await tick();
    assert.equal(checks, change === 'same context' ? 1 : 0);
    assert.equal(f.coordinator.status, expired);
    assert.equal(f.coordinator.busy, false);
    assert.equal(f.calls.length, 1);
  });
}

for (const order of ['report first', 'acknowledgement first', 'never cached']) {
  test(`Lyric request across frontend row removal with ${order}`, async () => {
    const f = setup();
    const identity = { entity_id: ENTITY, platform: 'lyric', visibleIds: order === 'never cached' ? null : {} };
    f.hass.entities = order === 'never cached' ? {} : { [ENTITY]: { entity_id: ENTITY, platform: 'lyric' } };
    f.coordinator.updateContext({ hass: f.hass, entity: ENTITY, preview: false,
      model: { ready: true, temperatureKey: 'single', lyricIdentity: identity } });
    const result = f.request();
    const report = () => f.coordinator.observe(f.hass.states[ENTITY] = state(21, 1));
    if (order === 'report first') report();
    else { f.transport.resolve(); await tick(); }
    delete f.hass.entities[ENTITY];
    if (order === 'report first') f.transport.resolve();
    else report();
    await tick();
    assert.equal(f.coordinator.status.phase, order === 'never cached' ? 'observed' : 'uncertain');
    assert.equal((await result).phase, f.coordinator.status.phase);
    assert.equal(f.calls.length, 1);
  });
}

for (const recovery of ['no refresh', 'same object', 'new snapshot', 'timestamp', 'baseline']) {
  test(`Lyric timestamp-free contradiction before acknowledgement with ${recovery}`, async () => {
    const f = setup();
    const untimed = temperature => state(temperature, 0, { last_updated: undefined });
    const baseline = f.hass.states[ENTITY] = untimed(19);
    f.coordinator.updateContext({ hass: f.hass, entity: ENTITY, preview: false,
      model: { ready: true, temperatureKey: 'single', lyricIdentity: { platform: 'lyric', entity_id: ENTITY } } });
    const result = f.request();
    const report = f.hass.states[ENTITY] = untimed(21);
    f.coordinator.observe(report);
    report.attributes.temperature = 18;
    f.coordinator.observe(report);
    const restored = recovery === 'new snapshot' ? untimed(21) : recovery === 'baseline' ? baseline : report;
    restored.attributes.temperature = 21;
    if (recovery === 'timestamp') restored.last_updated = state(21, 5).last_updated;
    f.hass.states[ENTITY] = restored;
    if (recovery !== 'no refresh') f.coordinator.observe(restored);
    f.transport.resolve();
    await tick();
    f.timeout();
    assert.equal((await result).phase, ['new snapshot', 'timestamp'].includes(recovery) ? 'observed' : 'uncertain');
    assert.equal(f.calls.length, 1);
  });
}

for (const change of ['retired', 'failure']) {
  test(`Lyric reply cannot confirm a request after a registry refresh ends in ${change}`, async () => {
    const f = setup({ refreshLyric() {
      if (change === 'failure') throw Error('Unavailable');
      f.coordinator.cancel();
    } });
    f.coordinator.updateContext({ hass: f.hass, entity: ENTITY, preview: false,
      model: { ready: true, temperatureKey: 'single', lyricIdentity: { platform: 'lyric', entity_id: ENTITY } } });
    const result = f.request();
    f.hass.states[ENTITY] = state(21, 1);
    f.coordinator.observe(f.hass.states[ENTITY]);
    f.transport.resolve();
    assert.equal((await result).phase, 'uncertain');
    assert.equal(f.coordinator.status.phase, 'uncertain');
    assert.equal(f.calls.length, 1);
  });
}

test('Lyric temperature verification holds only the original dispatched request until fresh proof', async () => {
  const f = setup();
  const context = { hass:f.hass, entity:ENTITY, preview:false };
  const key = 'single';
  const verified = { ...context, model:{ ready:true, temperatureKey:key } };
  const checking = { ...context, model:{ ready:false, checkingLyric:true, temperatureKey:key } };
  f.coordinator.updateContext(verified);
  const result = f.request();
  const timers = [...f.callbacks.keys()];
  f.coordinator.updateContext(checking);
  f.hass.states[ENTITY] = state(21, 1);
  f.coordinator.observe(f.hass.states[ENTITY]);
  f.transport.resolve();
  await tick();
  assert.equal(f.coordinator.status.phase, 'accepted');
  assert.equal((await f.request()).phase, 'failed');
  assert.deepEqual([...f.callbacks.keys()], timers);
  f.coordinator.updateContext(verified);
  assert.equal((await result).phase, 'observed');
  assert.equal(f.calls.length, 1);
  f.coordinator.updateContext(checking);
  assert.equal((await f.request()).phase, 'failed');
  assert.equal(f.calls.length, 1);
});

for (const command of ['temperature', 'mode']) {
  for (const [conflict, restored] of [[1, 1], [2, 1], [2, 2], [2, 3]]) {
    test(`Lyric ${command} remembers a conflict at ${conflict} during verification before a match at ${restored}`, async () => {
      const f = setup();
      const ready = { hass: f.hass, entity: ENTITY, preview: false,
        model: { ready: true, temperatureKey: 'single', lyricIdentity: { entity_id: ENTITY, platform: 'lyric' } } };
      const match = revision => command === 'mode' ? state(19, revision, { state: 'off' }) : state(21, revision);
      f.coordinator.updateContext(ready);
      const result = f.request(command === 'mode' ? { service: 'set_hvac_mode', values: { hvac_mode: 'off' } } : {});
      f.hass.states[ENTITY] = match(1);
      f.coordinator.observe(f.hass.states[ENTITY]);
      f.coordinator.updateContext({ ...ready, model: { ready: false, checkingLyric: true, temperatureKey: 'single' } });
      // The state dictionary can change twice without another hass assignment.
      f.hass.states[ENTITY] = state(19, conflict);
      f.transport.resolve();
      await tick();
      assert.notEqual(f.coordinator.status.phase, 'observed');
      f.hass.states[ENTITY] = match(restored);
      f.coordinator.updateContext(ready);
      f.timeout();
      assert.equal((await result).phase, restored > conflict ? 'observed' : 'uncertain');
      assert.equal(f.calls.length, 1);
    });
  }
}

test('Lyric temperature verification rejects conflicting reports and changed target semantics', async () => {
  for (const change of ['shape', 'contradiction', 'deadline', 'late validation']) {
    const f = setup();
    const context = { hass:f.hass, entity:ENTITY, preview:false };
    const verified = { ...context, model:{ ready:true, temperatureKey:'single' } };
    f.coordinator.updateContext(verified);
    let allowed = true;
    const result = f.request({ validate:() => ({ allowed }) });
    f.coordinator.updateContext({ ...context, model:{ ready:false, checkingLyric:true, temperatureKey:'single' } });
    f.hass.states[ENTITY] = state(21, 1);
    f.coordinator.observe(f.hass.states[ENTITY]);
    if (change === 'contradiction') f.coordinator.observe(state(20, 1));
    if (change === 'shape') verified.model.temperatureKey = 'range';
    if (change === 'deadline') f.timeout();
    f.coordinator.updateContext(verified);
    if (change === 'late validation') allowed = false;
    f.transport.resolve();
    await tick();
    assert.equal((await result).phase, 'uncertain', change);
    assert.equal(f.calls.length, 1);
  }
});
