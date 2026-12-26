// SPDX-License-Identifier: GPL-3.0-only
import { test, expect } from '@playwright/test';
const card = p => p.locator('thermal-intelligence-beta-card').first();
const button = p => card(p).locator('[data-mapped-control]');
const dialog = p => card(p).locator('[data-mapped-dialog]');
const submit = p => dialog(p).locator('[data-mapped-submit]');
const editor = p => p.locator('thermal-intelligence-beta-card-editor').first();
const calls = p => p.evaluate(() => fixture.calls);
const increase = p => card(p).locator('[data-adjust="temperature"][data-delta="1"]');

async function setup(page, options = {}) {
  await page.evaluate(options => {
    fixture.reset(options.vt ? 'vt' : 'standard');
    fixture.registryListeners = new Set();
    fixture.hass.connection.subscribeEvents = async fn => { fixture.registryListeners.add(fn); return () => fixture.registryListeners.delete(fn); };
    fixture.hass.entities = {};
    fixture.registry = {
      'climate.fixture_thermostat': { entity_id:'climate.fixture_thermostat', platform:options.vt ? 'versatile_thermostat' : 'honeywell', id:'example-anchor', device_id:null },
      'switch.fixture_aux': { entity_id:'switch.fixture_aux', platform:options.platform || 'honeywell', id:'example-switch', device_id:null },
    };
    // Device-less entries in HA's frontend own an undefined device_id; the API returns null.
    fixture.hass.entities = Object.fromEntries(Object.entries(fixture.registry).map(([id, entry]) => [id, {...entry, device_id:undefined}]));
    fixture.hass.callWS = async message => { if(fixture.registryFailure) throw Error('Unavailable');return structuredClone(fixture.registry[message.entity_id]); };
    fixture.hass.states['switch.fixture_aux'] = {entity_id:'switch.fixture_aux',state:options.on ? 'on' : 'off',last_updated:'2026-01-01T00:00:00.000Z',attributes:{friendly_name:'Example emergency heat'}};
    fixture.hass.services.switch = {turn_on:{},turn_off:{}};
    Object.assign(fixture.hass.states['climate.fixture_thermostat'].attributes,{supported_features:25,fan_mode:'auto',fan_modes:['auto','on']});
    fixture.applySwitch = on => {
      const old=fixture.hass.states['switch.fixture_aux']; fixture.switchSequence=(fixture.switchSequence||0)+1;
      fixture.hass.states={...fixture.hass.states,'switch.fixture_aux':{...old,state:on?'on':'off',last_updated:new Date(Date.UTC(2026,0,1,0,0,fixture.switchSequence)).toISOString()}};
      fixture.hass.states['climate.fixture_thermostat']={...fixture.hass.states['climate.fixture_thermostat'],state:on?'heat':'off'};
      fixture.refresh();
    };
    fixture.hass.callService = (domain,service,payload) => {
      const call={domain,service,payload:structuredClone(payload)};fixture.calls.push(call);
      if(fixture.behavior==='pending')return new Promise((resolve,reject)=>fixture.pending.push({resolve,reject,call}));
      if(fixture.behavior==='reject')return Promise.reject(Error('synthetic private refusal'));
      if(domain==='switch'&&fixture.behavior==='observe')setTimeout(()=>fixture.applySwitch(service==='turn_on'),30);
      return Promise.resolve();
    };
    fixture.configure({...fixture.config,schema_version:options.schema || 2,show_details:options.details !== false,mapped_controls:{version:1,enabled:true,extra:{keep:true},items:[{kind:'switch_on_off',entity:'switch.fixture_aux',label:options.label || 'Emergency heat',icon:'mdi:radiator',future:'keep'}]}});
    fixture.editor.setConfig(fixture.config);fixture.refresh();fixture.cards[0]._open=true;fixture.cards[0].render();
  }, options);
  if(!options.vt && options.schema !== 1) await expect.poll(()=>page.evaluate(()=>fixture.cards[0]._mappedRegistry.proof.status)).toBe('verified');
}

test.beforeEach(async({page}) => {page.errors=[];page.on('pageerror',e=>page.errors.push(e.message));await page.goto('/');await expect(card(page)).toBeVisible();});
test.afterEach(async({page})=>expect(page.errors).toEqual([]));

test('both explicit directions confirm the exact switch, then follow Honeywell mode effects without compensation', async({page}) => {
  for(const on of [false,true]){
    await setup(page,{on});await button(page).click();await expect(dialog(page)).toContainText('switch.fixture_aux');
    await expect(dialog(page)).toContainText('Turning it off may stop heating');expect(await calls(page)).toEqual([]);
    await expect(submit(page)).toHaveText(on?'Turn off':'Turn on');await submit(page).click();
    await expect(dialog(page).locator('[data-mapped-message]')).toContainText('Requested switch state reported');
    expect(await calls(page)).toEqual([{domain:'switch',service:on?'turn_off':'turn_on',payload:{entity_id:'switch.fixture_aux'}}]);
    expect(await page.evaluate(()=>fixture.hass.states['climate.fixture_thermostat'].state)).toBe(on?'off':'heat');
    await expect(submit(page)).toBeDisabled();
  }
});

// Let the mapping verify independently while the thermostat's read is pending.
async function pendingThermostat(page, { adapter = 'standard', partial = false, on = false, platform = 'lyric', holdSwitch = false } = {}) {
  await setup(page, { on });
  await page.evaluate(({ adapter, partial, platform, holdSwitch }) => {
    fixture.cards.pop().remove();
    const id = fixture.config.entity;
    fixture.registry[id].platform = platform;
    if (partial) fixture.hass.entities[id] = { entity_id: id };
    else delete fixture.hass.entities[id];
    const read = fixture.hass.callWS;
    // Keep a simulated disagreement in place through the independent
    // recheck. Otherwise the fixture immediately replies with the mapping.
    window.repeatThermostatReply = overrides => {
      Object.assign(fixture.registry[id], overrides);
      window.climateRead.resolve();
    };
    fixture.hass.callWS = message => {
      if (holdSwitch && message.entity_id === 'switch.fixture_aux') {
        return new Promise((_, reject) => { window.rejectSwitch = reject; });
      }
      if (message.entity_id !== id || window.climateRead) return read(message);
      return new Promise((resolve, reject) => {
        window.climateRead = { resolve: overrides => resolve({ ...fixture.registry[id], ...overrides }), reject };
      });
    };
    const fresh = fixture.addCard({ ...fixture.config, adapter });
    fresh._open = true;
    fresh.render();
  }, { adapter, partial, platform, holdSwitch });
  if (holdSwitch) return page.waitForFunction(() => !!window.rejectSwitch);
  await expect.poll(() => page.evaluate(() => fixture.cards[0]._mappedRegistry.proof.status)).toBe('verified');
}

for (const transition of ['reconnect', 'reattach', 'edit', 'repeated edit', 'rejected', 'wrong device']) {
  test(`VT sparse cache needs a fresh thermostat read after ${transition}`, async ({ page }) => {
    await page.clock.install();
    await pendingThermostat(page, { platform: 'versatile_thermostat', partial: true });
    await page.evaluate(() => {
      fixture.hass.states[fixture.config.entity].attributes.is_ready = true;
      window.climateRead.resolve();
    });
    await expect(increase(page)).toBeEnabled();
    await page.evaluate(() => {
      const id = fixture.config.entity, row = fixture.registry[id];
      Object.assign(row, { id: 'full', unique_id: 'one', config_entry_id: 'entry', device_id: 'device' });
      fixture.hass.entities[id] = { entity_id: id, platform: row.platform, device_id: row.device_id };
      fixture.refresh();
    });
    await expect.poll(() => page.evaluate(() => fixture.cards[0]._identity?.verifiedIds?.id)).toBe('full');
    await expect(increase(page)).toBeEnabled();
    await page.evaluate(transition => {
      const id = fixture.config.entity, card = fixture.cards[0], read = fixture.hass.callWS;
      window.thermostatReads = 0;
      fixture.hass.callWS = async message => {
        if (message.entity_id !== id) return read(message);
        window.thermostatReads++;
        const entry = await read(message);
        if (transition === 'rejected') throw Error('Unavailable');
        if (transition === 'wrong device') entry.device_id = 'other';
        return entry;
      };
      if (transition === 'reconnect') {
        fixture.hass.connection.socket = {};
        fixture.refresh();
      } else if (transition === 'reattach') {
        card.remove();
        document.querySelector('#cards').append(card);
      } else card.setConfig({ ...fixture.config, name: 'Edited' });
    }, transition);
    if (transition === 'repeated edit') {
      await expect(increase(page)).toBeEnabled();
      await page.evaluate(() => fixture.cards[0].setConfig({ ...fixture.config, name: 'Edited again' }));
    }
    await page.evaluate(() => { for (let i = 0; i < 5; i++) fixture.refresh(); });
    const ok = !['rejected', 'wrong device'].includes(transition);
    expect(await page.evaluate(() => window.thermostatReads))
      .toBe(['reconnect', 'reattach', 'repeated edit'].includes(transition) ? 2 : 1);
    await expect(increase(page)).toBeEnabled({ enabled: ok });
    await expect(button(page)).toBeDisabled();
    expect(await calls(page)).toEqual([]);
    await page.evaluate(() => { fixture.cards[0]._temperature(21.5); });
    expect(await calls(page)).toHaveLength(ok ? 1 : 0);
    if (!ok) await verifyVTRetry(page);
  });
}

async function verifyVTRetry(page) {
  await page.clock.fastForward(1100);
  await page.evaluate(() => {
    fixture.hass.callWS = async ({ entity_id }) => ({ ...fixture.registry[entity_id] });
    fixture.refresh();
  });
  await expect(increase(page)).toBeEnabled();
  await expect(button(page)).toBeDisabled();
  expect(await calls(page)).toEqual([]);
  await increase(page).click();
  expect(await calls(page)).toEqual([{ domain: 'climate', service: 'set_temperature',
    payload: { entity_id: 'climate.fixture_thermostat', temperature: 21.5 } }]);
}

for (const [partial, outcome] of [
  [false, 'ready'], [true, 'ready'], [true, 'switch failed'], [false, 'switch pending'],
  [true, 'unready'], [false, 'locked'], [true, 'missing readiness'], [true, 'different ID'],
  [false, 'wrong provider'], [true, 'rejected'], [false, 'missing ID'],
]) {
  test(`VT mapped replacement with a ${partial ? 'partial' : 'missing'} row and ${outcome}`, async ({ page }) => {
    if (outcome === 'rejected') await page.clock.install();
    await pendingThermostat(page, { platform: 'versatile_thermostat', partial, adapter: partial ? 'standard' : 'auto' });
    await page.evaluate(() => {
      fixture.hass.states[fixture.config.entity].attributes.is_ready = true;
      window.climateRead.resolve();
    });
    await expect(increase(page)).toBeEnabled();
    await page.evaluate(outcome => {
      const id = fixture.config.entity, attrs = fixture.hass.states[id].attributes;
      if (outcome === 'unready') attrs.is_ready = false;
      if (outcome === 'missing readiness') delete attrs.is_ready;
      if (outcome === 'locked') Object.assign(attrs, { is_lock_configured: true,
        specific_states: { is_locked: true }, lock_manager: { lock_users: true } });
      fixture.registry[id].id = 'replacement';
      window.readCount = 0;
      fixture.hass.callWS = async ({ entity_id }) => {
        const entry = { ...fixture.registry[entity_id] };
        if (entity_id !== id) {
          if (outcome === 'switch failed') throw Error('Unavailable');
          if (outcome === 'switch pending') return new Promise(() => {});
        } else if (++window.readCount === 2) {
          await new Promise(resolve => { window.completeRead = resolve; });
          if (outcome === 'different ID') entry.id = 'example-anchor';
          if (outcome === 'wrong provider') entry.platform = 'generic_thermostat';
          if (outcome === 'missing ID') delete entry.id;
          if (outcome === 'rejected') throw Error('Unavailable');
        }
        return entry;
      };
      for (const notify of fixture.registryListeners) notify({ data: { action: 'update', entity_id: 'switch.fixture_aux' } });
    }, outcome);
    await expect(increase(page)).toBeDisabled();
    await expect(button(page)).toBeDisabled();
    expect(await page.evaluate(() => window.readCount)).toBe(2);
    await page.evaluate(() => { fixture.cards[0]._temperature(21.5); window.completeRead(); });
    await page.evaluate(() => { for (let i = 0; i < 5; i++) fixture.refresh(); });
    const allowed = ['ready', 'switch failed', 'switch pending'].includes(outcome);
    await expect(increase(page)).toBeEnabled({ enabled: allowed });
    await expect(button(page)).toBeDisabled();
    expect(await page.evaluate(() => window.readCount)).toBe(2);
    expect(await calls(page)).toEqual([]);
    await page.evaluate(() => { fixture.cards[0]._temperature(21.5); });
    expect(await calls(page)).toEqual(allowed ? [{ domain: 'climate', service: 'set_temperature',
      payload: { entity_id: 'climate.fixture_thermostat', temperature: 21.5 } }] : []);
    if (outcome === 'rejected') await verifyVTRetry(page);
  });
}

async function pendingVTCorrection(page, outcome) {
  await page.clock.install();
  await setup(page);
  await page.evaluate(() => {
    const id = fixture.config.entity;
    fixture.hass.states[id].attributes.is_ready = true;
    fixture.registry[id].platform = 'versatile_thermostat';
    fixture.hass.entities[id] = { ...fixture.registry[id] };
    fixture.hass.connection.socket = {};
    fixture.refresh();
  });
  await expect(increase(page)).toBeEnabled();
  await page.evaluate(() => {
    const id = fixture.config.entity;
    fixture.registry[id].id = 'replacement';
    window.reads = 0;
    fixture.hass.callWS = async ({ entity_id }) => {
      if (entity_id === id) window.reads++;
      return { ...fixture.registry[entity_id] };
    };
    for (const notify of fixture.registryListeners) notify({ data: { action: 'update', entity_id: id } });
  });
  for (const delay of [1100, 2100, 4100]) {
    await page.clock.fastForward(delay);
    await page.evaluate(() => fixture.refresh());
  }
  expect(await page.evaluate(() => window.reads)).toBe(4);
  await expect(increase(page)).toBeDisabled();
  await page.evaluate(outcome => {
    const id = fixture.config.entity, attrs = fixture.hass.states[id].attributes;
    if (outcome === 'unready') attrs.is_ready = false;
    if (outcome === 'locked') Object.assign(attrs, { is_lock_configured: true,
      specific_states: { is_locked: true }, lock_manager: { lock_users: true } });
    fixture.hass.entities[id].id = 'replacement';
    const read = fixture.hass.callWS;
    fixture.hass.callWS = async message => {
      const reply = await read(message);
      if (message.entity_id === id && window.reads === 6) {
        await new Promise(resolve => { window.finish = resolve; });
        if (outcome === 'rejected') throw Error('Read unavailable');
        if (outcome === 'missing ID') delete reply.id;
      }
      return reply;
    };
    fixture.refresh();
  }, outcome);
  await expect(increase(page)).toBeDisabled();
  expect(await page.evaluate(() => window.reads)).toBe(6);
}

for (const outcome of ['ready', 'locked', 'unready', 'rejected', 'missing ID']) {
  test(`VT corrected registry row after three conflicting reads (${outcome})`, async ({ page }) => {
    await pendingVTCorrection(page, outcome);
    await page.evaluate(() => window.finish());
    await page.clock.fastForward(20000);
    await page.evaluate(() => { for (let n = 0; n < 8; n++) fixture.refresh(); });
    expect(await page.evaluate(() => window.reads)).toBe(6);
    await expect(increase(page)).toBeEnabled({ enabled: outcome === 'ready' });
    await expect(button(page)).toBeDisabled();
    expect(await calls(page)).toEqual([]);
    await page.evaluate(() => { fixture.cards[0]._temperature(21.5); });
    expect(await calls(page)).toHaveLength(outcome === 'ready' ? 1 : 0);
  });
}

for (const order of ['anchor first', 'direct first', 'late rejection', 'timeout', 'changed ID', 'locked', 'failed correction']) {
  test(`VT superseded correction requires current proof (${order})`, async ({ page }) => {
    await pendingVTCorrection(page, order === 'late rejection' ? 'rejected' : order);
    await page.evaluate(order => {
      const id = fixture.config.entity;
      fixture.hass.callWS = async ({ entity_id }) => {
        const row = { ...fixture.registry[entity_id] };
        if (entity_id !== id) return row;
        const n = ++window.reads;
        if (n === 7) {
          await new Promise(resolve => { window.anchor = resolve; });
          if (order === 'changed ID') row.id = 'different';
        }
        if (n === 8) {
          await new Promise(resolve => { window.confirm = resolve; });
          if (order === 'failed correction') throw Error('Unavailable');
        }
        return row;
      };
      for (const notify of fixture.registryListeners) notify({ data: { action: 'update', entity_id: 'switch.fixture_aux' } });
    }, order);
    if (order !== 'direct first') await page.evaluate(() => window.anchor());
    if (order === 'timeout') await page.clock.fastForward(10001);
    else await page.evaluate(() => window.finish());
    await expect(increase(page)).toBeDisabled();
    if (order === 'direct first') await page.evaluate(() => window.anchor());
    const matching = order !== 'changed ID';
    expect(await page.evaluate(() => window.reads)).toBe(matching ? 8 : 7);
    await expect(increase(page)).toBeDisabled();
    if (matching) await page.evaluate(() => window.confirm());
    if (order === 'timeout') await page.evaluate(() => window.finish());
    await page.clock.fastForward(60000);
    await page.evaluate(() => { for (let n = 0; n < 6; n++) fixture.refresh(); });
    const ready = matching && !['locked', 'failed correction'].includes(order);
    expect(await page.evaluate(() => window.reads)).toBe(matching ? 8 : 7);
    await expect(increase(page)).toBeEnabled({ enabled: ready });
    await expect(button(page)).toBeDisabled();
    expect(await calls(page)).toEqual([]);
    await page.evaluate(() => { fixture.cards[0]._temperature(21.5); });
    expect(await calls(page)).toHaveLength(ready ? 1 : 0);
  });
}

for (const outcome of ['matched', 'stale', 'omitted', 'rejected', 'changed again', 'null ID', 'empty ID', 'blank ID', 'numeric ID']) {
  test(`ordinary mapped identifier replacement needs independent agreement (${outcome})`, async ({ page }) => {
    await pendingThermostat(page, { platform: 'honeywell', partial: true });
    await page.evaluate(() => window.climateRead.resolve());
    await button(page).click();
    await expect(submit(page)).toBeEnabled();
    await page.evaluate(outcome => {
      const id = fixture.config.entity;
      fixture.registry[id].id = 'replacement';
      window.reads = 0;
      fixture.hass.callWS = async ({ entity_id }) => {
        const reply = { ...fixture.registry[entity_id] };
        if (entity_id === id && ++window.reads === 2) {
          await new Promise(resolve => { window.finish = resolve; });
          if (outcome === 'stale') reply.id = 'example-anchor';
          if (outcome === 'omitted') delete reply.id;
          if (outcome.endsWith(' ID')) reply.id = fixture.registry[id].id;
          if (outcome === 'rejected') throw Error('Unavailable');
        }
        return reply;
      };
      window.reloadPair = () => {
        for (const notify of fixture.registryListeners) notify({ data: { action: 'update', entity_id: 'switch.fixture_aux' } });
      };
      window.reloadPair();
    }, outcome);
    await expect(button(page)).toBeDisabled();
    await expect(submit(page)).toBeDisabled();
    expect(await page.evaluate(() => window.reads)).toBe(2);
    const invalid = outcome.endsWith(' ID');
    if (outcome === 'changed again' || invalid) await page.evaluate(outcome => {
      const values = { 'changed again': 'later', 'null ID': null, 'empty ID': '', 'blank ID': '  ', 'numeric ID': 3 };
      fixture.registry[fixture.config.entity].id = values[outcome];
      window.reloadPair();
    }, outcome);
    await page.evaluate(() => window.finish());
    await page.evaluate(() => { for (let n = 0; n < 5; n++) fixture.refresh(); });
    const eligible = ['matched', 'changed again'].includes(outcome);
    await expect(button(page)).toBeEnabled({ enabled: eligible });
    if (!invalid) expect(await page.evaluate(() => window.reads)).toBe(outcome === 'changed again' ? 4 : 2);
    else {
      await expect(increase(page)).toBeDisabled();
      await page.evaluate(() => { fixture.cards[0]._temperature(21.5); });
      expect(await calls(page)).toEqual([]);
      await page.evaluate(() => {
        fixture.registry[fixture.config.entity].id = 'recovered';
        window.reloadPair();
      });
      await expect(button(page)).toBeEnabled();
      await expect(increase(page)).toBeEnabled();
    }
    await expect(submit(page)).toBeDisabled();
    await page.evaluate(() => fixture.cards[0]._submitMapped());
    expect(await calls(page)).toEqual([]);
    if (eligible) {
      await dialog(page).press('Escape');
      await button(page).click();
      await submit(page).click();
      expect(await calls(page)).toEqual([{ domain: 'switch', service: 'turn_on', payload: { entity_id: 'switch.fixture_aux' } }]);
    }
  });
}

for (const field of ['device_id', 'config_entry_id']) {
  for (const outcome of ['verified', 'no registry ID', 'switch stalled', 'switch rejected', 'link omitted']) {
    test(`ordinary mapped identifier dispute after clearing ${field} (${outcome})`, async ({ page }) => {
      await pendingThermostat(page, { platform: 'honeywell', partial: true });
      await page.evaluate(field => window.climateRead.resolve({ [field]: null }), field);
      await page.evaluate(({ field, keepId }) => {
        const row = fixture.registry[fixture.config.entity];
        if (!keepId) delete row.id;
        row[field] = 'new-link';
        window.reloadPair = () => {
          for (const notify of fixture.registryListeners) notify({ data: { action: 'update', entity_id: 'switch.fixture_aux' } });
        };
        window.reloadPair();
      }, { field, keepId: outcome !== 'no registry ID' });
      await expect(button(page)).toBeEnabled();
      expect(await page.evaluate(field => fixture.cards[0]._identity.verifiedIds[field], field)).toBe('new-link');
      await page.evaluate(({ field, outcome }) => {
        const read = fixture.hass.callWS;
        const id = fixture.config.entity;
        fixture.hass.callWS = message => {
          if (message.entity_id === id || !outcome.startsWith('switch')) return read(message);
          if (outcome === 'switch rejected') return Promise.reject(Error('Unavailable'));
          return new Promise(() => {});
        };
        fixture.registry[id][field] = null;
        window.reloadPair();
        if (outcome === 'link omitted') delete fixture.registry[id][field];
      }, { field, outcome });
      const editable = outcome === 'verified' || outcome.startsWith('switch');
      await expect(button(page)).toBeEnabled({ enabled: outcome === 'verified' });
      await expect(increase(page)).toBeEnabled({ enabled: editable });
      expect(await calls(page)).toEqual([]);
      await page.evaluate(() => { fixture.cards[0]._temperature(21.5); });
      expect(await calls(page)).toHaveLength(editable ? 1 : 0);
    });
  }
}

for (const platform of ['honeywell', 'lyric', 'versatile_thermostat']) {
  for (const field of ['device_id', 'config_entry_id']) {
    for (const outage of ['pending', 'rejected']) {
      test(`${platform} confirms removal of a disputed ${field} with a ${outage} switch`, async ({ page }) => {
        await pendingThermostat(page, { platform, partial: true });
        await page.evaluate(field => {
          const id = fixture.config.entity;
          fixture.hass.states[id].attributes.is_ready = true;
          fixture.registry[id][field] = 'original-link';
          window.refreshSwitch = () => {
            for (const notify of fixture.registryListeners) notify({ data: { action: 'update', entity_id: 'switch.fixture_aux' } });
          };
          window.refreshSwitch();
          window.climateRead.resolve();
        }, field);
        await expect(increase(page)).toBeEnabled();
        await expect.poll(() => page.evaluate(field => fixture.cards[0]._identity.verifiedIds[field], field)).toBe('original-link');
        await page.evaluate(({ field, outage }) => {
          const id = fixture.config.entity;
          const read = fixture.hass.callWS;
          window.unlinkReads = [];
          window.restorePair = () => { fixture.hass.callWS = read; window.refreshSwitch(); };
          fixture.hass.callWS = async message => {
            if (message.entity_id === 'switch.fixture_aux') {
              if (outage === 'rejected') throw Error('Switch unavailable');
              return new Promise(() => {});
            }
            const row = await read(message);
            if (message.entity_id === id) window.unlinkReads.push([row.id, row[field]]);
            return row;
          };
          fixture.registry[id][field] = null;
          window.refreshSwitch();
        }, { field, outage });
        // Both thermostat reads explicitly report the unlink with the same registry ID.
        await expect.poll(() => page.evaluate(() => window.unlinkReads)).toEqual([
          ['example-anchor', null], ['example-anchor', null],
        ]);
        await expect(button(page)).toBeDisabled();
        const independent = platform === 'honeywell';
        await expect(increase(page)).toBeEnabled({ enabled: independent });
        expect(await calls(page)).toEqual([]);
        if (!independent) {
          await page.evaluate(() => fixture.cards[0]._temperature(21.5));
          expect(await calls(page)).toEqual([]);
        }
        await page.evaluate(() => window.restorePair());
        await expect.poll(() => page.evaluate(() => fixture.cards[0]._mappedRegistry.proof.status)).toBe('verified');
        await expect(increase(page)).toBeEnabled();
        await expect(button(page)).toBeEnabled({ enabled: platform !== 'versatile_thermostat' });
        expect(await calls(page)).toEqual([]);
        await increase(page).click();
        expect(await calls(page)).toEqual([{ domain: 'climate', service: 'set_temperature',
          payload: { entity_id: 'climate.fixture_thermostat', temperature: 21.5 } }]);
      });
    }
  }
}

for (const adapter of ['auto', 'standard']) {
  for (const partial of [false, true]) {
    test(`initial Lyric verification holds the switch with ${adapter} and a ${partial ? 'partial' : 'missing'} row`, async ({ page }) => {
      await pendingThermostat(page, { adapter, partial, on: partial });
      await expect(button(page)).toBeDisabled();
      await expect(button(page)).toHaveText(partial ? 'On' : 'Off');
      await expect(card(page).locator('[data-mapped-reason]')).toBeVisible();
      await page.evaluate(() => {
        const c = fixture.cards[0];
        c._openDialog('mapped');
        c._submitMapped();
      });
      await expect(dialog(page)).toHaveCount(0);
      expect(await calls(page)).toEqual([]);
      await page.evaluate(() => window.climateRead.resolve());
      await expect(button(page)).toBeEnabled();
      await button(page).click();
      expect(await calls(page)).toEqual([]);
      await submit(page).click();
      await expect(dialog(page)).toContainText('Requested switch state reported');
      expect(await calls(page)).toEqual([{ domain: 'switch', service: partial ? 'turn_off' : 'turn_on',
        payload: { entity_id: 'switch.fixture_aux' } }]);
    });
  }
}

for (const platform of ['lyric', 'versatile_thermostat']) {
  for (const refresh of ['pending', 'failed']) {
    test(`initial ${platform} evidence survives a ${refresh} switch refresh before the first thermostat reply`, async ({ page }) => {
      await pendingThermostat(page, { platform, partial: refresh === 'pending', holdSwitch: refresh === 'failed' });
      await expect.poll(() => page.evaluate(() => fixture.cards[0]._mappedRegistry.proof.anchor?.platform)).toBe(platform);
      await page.evaluate(refresh => {
        fixture.hass.callWS = async () => {
          if (refresh === 'failed') throw Error('Unavailable');
          return new Promise(() => {});
        };
        window.refreshSwitch = () => {
          for (const notify of fixture.registryListeners) notify({ data: { action: 'update', entity_id: 'switch.fixture_aux' } });
        };
        window.refreshSwitch();
        window.climateRead.resolve({ platform: 'honeywell' });
      }, refresh);
      await page.evaluate(() => {
        const c = fixture.cards[0];
        c._temperature(21.5);
        c._request('set_hvac_mode', { hvac_mode: 'off' });
      });
      expect(await calls(page)).toEqual([]);
      await expect(increase(page)).toBeDisabled();
      await expect(button(page)).toBeDisabled();
      await page.evaluate(() => {
        fixture.hass.callWS = async ({ entity_id }) => ({ ...fixture.registry[entity_id] });
        fixture.registry[fixture.config.entity].platform = 'honeywell';
        window.refreshSwitch();
      });
      await expect(increase(page)).toBeEnabled();
      expect(await calls(page)).toEqual([]);
    });
  }
}

for (const [platform, change, reply] of [
  ['lyric', 'target support', 'same'], ['lyric', 'name', 'same'], ['versatile_thermostat', 'name', 'same'],
  ['lyric', 'target support', 'other device'], ['lyric', 'name', 'other provider'],
]) {
  test(`a verified ${platform} survives a failed switch refresh only with the same thermostat (${change}, ${reply})`, async ({ page }) => {
    await pendingThermostat(page, { platform, partial: true });
    await page.evaluate(() => {
      fixture.hass.states[fixture.config.entity].attributes.is_ready = true;
      window.climateRead.resolve();
    });
    await expect(increase(page)).toBeEnabled();
    await page.evaluate(change => {
      window.climateRead = null;
      if (change === 'name') fixture.configure({ ...fixture.config, name: 'Renamed', adapter: 'standard' });
      else {
        fixture.hass.states[fixture.config.entity].attributes.supported_features ^= 2;
        fixture.refresh();
      }
      fixture.hass.callWS = async () => { throw Error('Unavailable'); };
      for (const notify of fixture.registryListeners) notify({ data: { action: 'update', entity_id: 'switch.fixture_aux' } });
    }, change);
    await expect(increase(page)).toBeDisabled();
    await page.evaluate(reply => {
      if (reply === 'other provider') window.climateRead.resolve({ platform: 'honeywell' });
      else if (reply === 'other device') window.climateRead.resolve({ device_id: 'replacement' });
      else window.climateRead.resolve();
    }, reply);
    await page.evaluate(() => fixture.refresh());
    await expect(increase(page)).toBeEnabled({ enabled: reply === 'same' });
    await expect(button(page)).toBeDisabled();
    expect(await calls(page)).toEqual([]);
    await page.evaluate(() => { fixture.cards[0]._temperature(21.5); });
    expect(await calls(page)).toEqual(reply === 'same' ? [{ domain: 'climate', service: 'set_temperature',
      payload: { entity_id: 'climate.fixture_thermostat', temperature: 21.5 } }] : []);
  });
}

for (const platform of ['lyric', 'versatile_thermostat']) {
  test(`two incomplete ${platform} replies cannot clear a disputed thermostat ID`, async ({ page }) => {
    await pendingThermostat(page, { platform, partial: true });
    await page.evaluate(() => {
      fixture.hass.states[fixture.config.entity].attributes.is_ready = true;
      window.climateRead.resolve();
    });
    await expect(increase(page)).toBeEnabled();
    await page.evaluate(() => {
      const id = fixture.config.entity;
      fixture.registry[id].id = 'replacement';
      window.reads = 0;
      fixture.hass.callWS = async ({ entity_id }) => {
        if (entity_id === id && ++window.reads === 2) await new Promise(resolve => { window.finish = resolve; });
        return { ...fixture.registry[entity_id] };
      };
      window.reloadPair = () => {
        for (const notify of fixture.registryListeners) notify({ data: { action: 'update', entity_id: 'switch.fixture_aux' } });
      };
      window.reloadPair();
    });
    await expect(increase(page)).toBeDisabled();
    await page.evaluate(() => {
      delete fixture.registry[fixture.config.entity].id;
      window.reloadPair();
    });
    await expect.poll(() => page.evaluate(() => fixture.cards[0]._mappedRegistry.proof.status)).toBe('verified');
    await page.evaluate(() => window.finish());
    await page.evaluate(() => fixture.cards[0]._temperature(21.5));
    expect(await calls(page)).toEqual([]);
    await expect(increase(page)).toBeDisabled();
    await expect(button(page)).toBeDisabled();
    await page.evaluate(() => {
      fixture.registry[fixture.config.entity].id = 'replacement';
      window.reloadPair();
    });
    await expect(increase(page)).toBeEnabled();
    await expect(button(page)).toBeEnabled({ enabled: platform === 'lyric' });
    expect(await calls(page)).toEqual([]);
  });

  for (const change of ['identical', 'sparse', 'conflicting', 'device_id', 'id', 'both missing ID']) {
    test(`an intervening ${platform} mapping cannot lose the last match during a switch outage (${change})`, async ({ page }) => {
      await pendingThermostat(page, { platform, partial: true });
      await page.evaluate(() => {
        fixture.hass.states[fixture.config.entity].attributes.is_ready = true;
        window.climateRead.resolve();
      });
      await expect(increase(page)).toBeEnabled();
      await page.evaluate(change => {
        window.climateRead = null;
        fixture.configure({ ...fixture.config, adapter: 'standard', name: 'Edited' });
        fixture.hass.callWS = async ({ entity_id }) => {
          if (entity_id === 'switch.fixture_aux') throw Error('Unavailable');
          const anchor = { ...fixture.registry[entity_id] };
          if (change === 'sparse' || change === 'both missing ID') delete anchor.id;
          else if (change === 'conflicting') anchor.id = 'other';
          else if (change !== 'identical') delete anchor[change];
          return anchor;
        };
        window.refreshSwitch = () => {
          for (const notify of fixture.registryListeners) notify({ data: { action: 'update', entity_id: 'switch.fixture_aux' } });
        };
        window.refreshSwitch();
      }, change);
      await expect.poll(() => page.evaluate(() => fixture.cards[0]._mappedRegistry.proof.status)).toBe('unavailable');
      await page.evaluate(change => {
        if (['identical', 'sparse', 'conflicting'].includes(change)) {
          fixture.hass.callWS = async () => { throw Error('Unavailable'); };
          window.refreshSwitch();
          window.climateRead.resolve();
        } else if (change === 'both missing ID') {
          delete fixture.registry[fixture.config.entity].id;
          window.climateRead.resolve();
        } else window.climateRead.resolve({ [change]: 'replacement' });
      }, change);
      await page.evaluate(() => { fixture.refresh(); fixture.cards[0]._temperature(21.5); });
      await expect(button(page)).toBeDisabled();
      const unchanged = change === 'identical' || change === 'sparse';
      expect(await calls(page)).toEqual(unchanged ? [{ domain: 'climate', service: 'set_temperature',
        payload: { entity_id: 'climate.fixture_thermostat', temperature: 21.5 } }] : []);
      if (!unchanged) {
        await expect(increase(page)).toBeDisabled();
        await page.evaluate(change => {
          if (change === 'device_id' || change === 'id') fixture.registry[fixture.config.entity][change] = 'replacement';
          fixture.hass.callWS = async ({ entity_id }) => ({ ...fixture.registry[entity_id] });
          window.refreshSwitch();
        }, change);
        await expect(increase(page)).toBeEnabled();
        expect(await calls(page)).toEqual([]);
      }
    });
  }
}

for (const change of ['device replacement', 'row removal']) {
  test(`thermostat recovery after a Lyric ${change} just before detachment`, async ({ page }) => {
    await pendingThermostat(page, { partial: true });
    await page.evaluate(() => window.climateRead.resolve());
    await expect(increase(page)).toBeEnabled();
    await expect(button(page)).toBeEnabled();
    await page.evaluate(change => {
      const id = fixture.config.entity;
      if (change === 'device replacement') fixture.hass.entities[id].device_id = 'replacement';
      else delete fixture.hass.entities[id];
      fixture.cards[0].remove();
    }, change);
    expect(await page.evaluate(() => fixture.registryListeners.size)).toBe(0);
    expect(page.errors).toEqual([]);
    await page.evaluate(() => {
      const id = fixture.config.entity;
      fixture.hass.entities[id] = { entity_id: id };
      window.climateRead = null;
      document.querySelector('#cards').append(fixture.cards[0]);
    });
    await expect(increase(page)).toBeDisabled();
    await expect(button(page)).toBeDisabled();
    await page.evaluate(() => window.climateRead.resolve());
    await expect(increase(page)).toBeEnabled();
    await expect(button(page)).toBeEnabled();
    expect(await calls(page)).toEqual([]);
  });
}

for (const outage of ['stalled', 'failed']) {
  test(`thermostat recovery keeps earlier IDs through a disputed pair and a ${outage} switch`, async ({ page }) => {
    await pendingThermostat(page, { partial: true });
    await page.evaluate(() => window.climateRead.resolve());
    await expect(increase(page)).toBeEnabled();
    await page.evaluate(() => {
      const id = fixture.config.entity;
      const sparse = { entity_id: id, platform: 'lyric' };
      fixture.registry[id] = { ...sparse, unique_id: 'replacement' };
      fixture.hass.callWS = () => new Promise(resolve => {
        window.confirmReplacement = () => resolve({ ...fixture.registry[id] });
      });
      fixture.configure({ ...fixture.config, name: 'Edited' });
      // The switch answers, but the mapped thermostat confirms neither ID.
      fixture.hass.callWS = async ({ entity_id }) => entity_id === id ? sparse : { ...fixture.registry[entity_id] };
      window.refreshSwitch = () => {
        for (const notify of fixture.registryListeners) notify({ data: { action: 'update', entity_id: 'switch.fixture_aux' } });
      };
      window.refreshSwitch();
    });
    await expect.poll(() => page.evaluate(() => fixture.cards[0]._mappedRegistry.proof.status)).toBe('verified');
    await page.evaluate(() => window.confirmReplacement());
    await expect(increase(page)).toBeDisabled();
    await page.evaluate(outage => {
      fixture.hass.callWS = async ({ entity_id }) => {
        if (entity_id === fixture.config.entity) return { ...fixture.registry[entity_id] };
        if (outage === 'stalled') return new Promise(() => {});
        throw Error('Switch unavailable');
      };
      window.refreshSwitch();
    }, outage);
    await expect.poll(() => page.evaluate(() => fixture.cards[0]._mappedRegistry.proof.anchor?.unique_id)).toBe('replacement');
    await page.evaluate(() => { fixture.refresh(); fixture.cards[0]._temperature(21.5); });
    expect(await calls(page)).toEqual([]);
    await expect(increase(page)).toBeDisabled();
    await expect(button(page)).toBeDisabled();
    await page.evaluate(() => {
      fixture.hass.callWS = async ({ entity_id }) => ({ ...fixture.registry[entity_id] });
      window.refreshSwitch();
    });
    await expect(increase(page)).toBeEnabled();
    await expect(button(page)).toBeEnabled();
    expect(await calls(page)).toEqual([]);
  });
}

for (const origin of ['ordinary', 'restrictive']) {
  for (const platform of ['lyric', 'versatile_thermostat']) {
    test(`thermostat recovery retains an ID supplied only by the first ${origin} mapping before ${platform}`, async ({ page }) => {
      await pendingThermostat(page, { platform: origin === 'ordinary' ? 'honeywell' : platform });
      await page.evaluate(() => {
        const id = fixture.config.entity;
        fixture.hass.states[id].attributes.is_ready = true;
        delete fixture.registry[id].id;
        fixture.hass.callWS = () => new Promise(resolve => { window.finishCheck = resolve; });
        window.climateRead.resolve({ platform: 'honeywell' });
      });
      if (origin === 'ordinary') await expect(increase(page)).toBeEnabled();
      else await page.waitForFunction(() => !!window.finishCheck);
      await page.evaluate(platform => {
        const id = fixture.config.entity;
        fixture.registry[id].platform = platform;
        fixture.hass.callWS = async ({ entity_id }) => {
          if (entity_id !== id) throw Error('Switch unavailable');
          return { ...fixture.registry[id] };
        };
        window.refreshSwitch = () => {
          for (const notify of fixture.registryListeners) notify({ data: { action: 'update', entity_id: 'switch.fixture_aux' } });
        };
        window.refreshSwitch();
      }, platform);
      await expect.poll(() => page.evaluate(() => fixture.cards[0]._mappedRegistry.proof.status)).toBe('unavailable');
      await page.evaluate(() => window.finishCheck?.({ ...fixture.registry[fixture.config.entity] }));
      await page.evaluate(() => { fixture.refresh(); fixture.cards[0]._temperature(21.5); });
      expect(await calls(page)).toEqual([]);
      await expect(increase(page)).toBeDisabled();
      await expect(button(page)).toBeDisabled();
      await page.evaluate(() => {
        fixture.hass.callWS = async ({ entity_id }) => ({ ...fixture.registry[entity_id] });
        window.refreshSwitch();
      });
      await expect(increase(page)).toBeEnabled();
      expect(await calls(page)).toEqual([]);
    });
  }
}

for (const platform of ['lyric', 'versatile_thermostat', 'honeywell']) {
  for (const outcome of ['pending', 'rejected', 'incomplete identity']) {
    test(`independent thermostat recovery for ${platform} when the switch lookup returns ${outcome}`, async ({ page }) => {
      const partial = outcome !== 'pending';
      await pendingThermostat(page, { partial, adapter: partial ? 'auto' : 'standard',
        platform: platform === 'honeywell' ? 'lyric' : 'honeywell' });
      await page.evaluate(() => window.climateRead.resolve());
      await expect(increase(page)).toBeEnabled();
      await page.evaluate(({ platform, outcome }) => {
        const id = fixture.config.entity;
        fixture.hass.states[id].attributes.is_ready = true;
        fixture.registry[id].platform = platform;
        window.thermostatReads = 0;
        fixture.hass.callWS = async ({ entity_id }) => {
          if (entity_id !== id) {
            if (outcome === 'pending') return new Promise(() => {});
            throw Error('Switch missing');
          }
          const entry = { ...fixture.registry[id] };
          if (++window.thermostatReads === 1) {
            if (outcome === 'incomplete identity') delete entry.id;
            return entry;
          }
          return new Promise(resolve => { window.confirmThermostat = () => resolve(entry); });
        };
        for (const notify of fixture.registryListeners) notify({ data: { action: 'update', entity_id: 'switch.fixture_aux' } });
      }, { platform, outcome });
      await expect(increase(page)).toBeDisabled();
      await expect(button(page)).toBeDisabled();
      await page.evaluate(() => window.confirmThermostat());
      await page.evaluate(() => { fixture.refresh(); fixture.refresh(); });
      expect(await page.evaluate(() => window.thermostatReads)).toBe(2);
      await expect(button(page)).toBeDisabled();
      expect(await calls(page)).toEqual([]);
      if (platform === 'versatile_thermostat') {
        await page.evaluate(() => { fixture.hass.states[fixture.config.entity].attributes.is_ready = false; fixture.refresh(); });
        await expect(increase(page)).toBeDisabled();
        await page.evaluate(() => { fixture.hass.states[fixture.config.entity].attributes.is_ready = true; fixture.refresh(); });
      }
      const allowed = outcome !== 'incomplete identity';
      await expect(increase(page)).toBeEnabled({ enabled: allowed });
      await page.evaluate(() => { fixture.cards[0]._temperature(21.5); });
      expect(await calls(page)).toEqual(allowed ? [{ domain: 'climate', service: 'set_temperature',
        payload: { entity_id: 'climate.fixture_thermostat', temperature: 21.5 } }] : []);
    });
  }
}

for (const partial of [false, true]) {
  test(`cached thermostat recovery starts a single disputed read after a failed ${partial ? 'partial' : 'uncached'} lookup`, async ({ page }) => {
    await page.clock.install();
    await pendingThermostat(page, { partial });
    await page.evaluate(() => window.climateRead.reject(Error('Unavailable')));
    await page.evaluate(() => {
      const id = fixture.config.entity;
      fixture.hass.entities[id] = { entity_id: id, platform: 'honeywell' };
      // The mapping can see an in-place update before HA supplies the next snapshot.
      fixture.cards[0].render();
    });
    await expect.poll(() => page.evaluate(() => fixture.cards[0]._mappedRegistry.proof.anchor?.platform)).toBe('lyric');
    await page.evaluate(() => {
      const read = fixture.hass.callWS;
      window.independentReads = [];
      fixture.hass.callWS = message => { window.independentReads.push(message.entity_id); return read(message); };
      fixture.refresh();
    });
    await page.evaluate(() => { for (let i = 0; i < 4; i++) { fixture.refresh(); fixture.cards[0].render(); } });
    expect(await page.evaluate(() => window.independentReads)).toEqual(['climate.fixture_thermostat']);
    await expect(increase(page)).toBeDisabled();
    await expect(button(page)).toBeDisabled();
    await page.clock.fastForward(1100);
    await page.evaluate(() => {
      const id = fixture.config.entity;
      fixture.hass.entities[id] = { ...fixture.registry[id] };
      fixture.refresh();
    });
    await expect(increase(page)).toBeEnabled();
    await expect(button(page)).toBeEnabled();
    expect(await calls(page)).toEqual([]);
  });
}

for (const reply of ['lyric', 'versatile_thermostat', 'persistent conflict']) {
  test(`an older Standard reply triggers one thermostat recheck for a current anchor with ${reply}`, async ({ page }) => {
    const platform = reply === 'persistent conflict' ? 'lyric' : reply;
    await pendingThermostat(page, { adapter: 'auto', partial: reply === 'lyric', platform });
    await page.evaluate(() => {
      fixture.hass.states[fixture.config.entity].attributes.is_ready = false;
      window.rechecks = [];
      fixture.hass.callWS = message => new Promise(resolve => {
        window.rechecks.push({ entity: message.entity_id, resolve });
      });
      window.climateRead.resolve({ platform: 'honeywell' });
    });
    await page.evaluate(() => { for (let i = 0; i < 3; i++) fixture.refresh(); });
    expect(await page.evaluate(() => window.rechecks.map(r => r.entity))).toEqual(['climate.fixture_thermostat']);
    await expect(increase(page)).toBeDisabled();
    await expect(button(page)).toBeDisabled();
    await page.evaluate(reply => {
      const entry = fixture.registry[fixture.config.entity];
      window.rechecks[0].resolve(reply === 'persistent conflict' ? { ...entry, platform: 'honeywell' } : entry);
    }, reply);
    await page.evaluate(() => { for (let i = 0; i < 3; i++) fixture.refresh(); });
    await expect(increase(page)).toBeEnabled({ enabled: reply === 'lyric' });
    await expect(button(page)).toBeEnabled({ enabled: reply === 'lyric' });
    expect(await page.evaluate(() => window.rechecks.length)).toBe(1);
    expect(await calls(page)).toEqual([]);
  });
}

async function pendingRangeListener(page, on = false) {
  await page.clock.install();
  await setup(page, { on });
  await page.evaluate(() => {
    const id = fixture.config.entity, h = fixture.hass;
    fixture.cards.pop().remove();
    h.entities[id] = { entity_id: id };
    Object.assign(h.states[id].attributes, { supported_features: 2, temperature: null,
      target_temp_low: 19, target_temp_high: 24 });
    const read = h.callWS;
    window.reads = 0;
    window.pendingReads = {};
    h.callWS = message => {
      if (message.entity_id === id && ++window.reads !== 2) {
        return new Promise((resolve, reject) => {
          window.reply = { resolve, reject };
          window.pendingReads[window.reads] = window.reply;
        });
      }
      return read(message);
    };
    const subscribe = h.connection.subscribeEvents;
    h.connection.subscribeEvents = fn => {
      if (window.activate) return subscribe(fn);
      return new Promise(resolve => {
        window.activate = () => resolve(() => {});
        window.notifyRange = fn;
      });
    };
    // HA can assign hass before the card is attached. The direct read
    // then reaches its own deadline before the range subscription does.
    const c = document.createElement('thermal-intelligence-beta-card');
    c.setConfig({ ...fixture.config, adapter: 'standard' });
    c.hass = h;
    c._open = true;
    fixture.cards.push(c);
  });
  await page.clock.fastForward(4000);
  await page.evaluate(() => document.querySelector('#cards').append(fixture.cards[0]));
}

async function exhaustedMappedRange(page) {
  await pendingRangeListener(page, false);
  await page.evaluate(() => window.pendingReads[1].resolve({ ...fixture.registry[fixture.config.entity] }));
  await expect.poll(() => page.evaluate(() => fixture.cards[0]._mappedRegistry.proof.status)).toBe('verified');
  await page.evaluate(() => window.activate());
  for (let read = 3; read <= 5; read++) {
    await page.evaluate(n => window.pendingReads[n].reject(Error('offline')), read);
    await page.clock.fastForward(5000);
    await page.evaluate(() => fixture.refresh());
  }
  const retry = card(page).getByRole('button', { name: 'Retry verification' });
  await expect(retry).toBeEnabled();
  return retry;
}

for (const order of ['switch first', 'thermostat first']) {
  test(`range verification retry when the integration returns keeps a mapped dispute blocked (${order})`, async ({ page }) => {
    const retry = await exhaustedMappedRange(page);
    await page.evaluate(() => {
      const id = fixture.config.entity;
      fixture.hass.entities[id].platform = fixture.registry[id].platform;
      fixture.refresh();
    });
    await expect(retry).toBeEnabled();
    await retry.click();
    // Restoring the label triggers a separate check for the mapped switch.
    expect(await page.evaluate(() => window.reads)).toBe(7);
    const resolve = n => page.evaluate(n => {
      const entry = { ...fixture.registry[fixture.config.entity] };
      if (n === 7) entry.id = 'other';
      window.pendingReads[n].resolve(entry);
    }, n);
    await resolve(order === 'switch first' ? 6 : 7);
    await expect(button(page)).toBeDisabled();
    expect(await page.evaluate(() => fixture.cards[0].model().canSet)).toBe(false);
    await resolve(order === 'switch first' ? 7 : 6);
    await expect(retry).toBeEnabled();
    await expect(button(page)).toBeDisabled();
    expect(await page.evaluate(() => fixture.cards[0].model().canSet)).toBe(false);
    await retry.click();
    await page.evaluate(() => window.pendingReads[8].resolve({ ...fixture.registry[fixture.config.entity] }));
    await expect(button(page)).toBeEnabled();
    expect(await page.evaluate(() => fixture.cards[0].model().canSet)).toBe(true);
    expect(await calls(page)).toEqual([]);
  });
}

for (const conflict of ['registry ID', 'provider']) {
  test(`range verification retry keeps the read budget exhausted on a mapped ${conflict} conflict`, async ({ page }) => {
    const retry = await exhaustedMappedRange(page);
    await retry.click();
    await page.evaluate(conflict => {
      const entry = { ...fixture.registry[fixture.config.entity] };
      if (conflict === 'provider') entry.platform = 'lyric';
      else entry.id = 'other-thermostat';
      window.pendingReads[6].resolve(entry);
    }, conflict);
    await page.clock.fastForward(30000);
    await page.evaluate(() => { for (let i = 0; i < 5; i++) fixture.refresh(); });
    expect(await page.evaluate(() => window.reads)).toBe(6);
    await expect(button(page)).toBeDisabled();
    expect(await page.evaluate(() => fixture.cards[0].model().canSet)).toBe(false);
    await retry.click();
    await page.evaluate(() => window.pendingReads[7].resolve({ ...fixture.registry[fixture.config.entity] }));
    await expect(button(page)).toBeEnabled();
    await expect(retry).toHaveCount(0);
    expect(await page.evaluate(() => fixture.cards[0].model().canSet)).toBe(true);
    expect(await calls(page)).toEqual([]);
  });
}

for (const changed of ['id', 'device_id']) {
  test(`range verification retry blocks a ready VT with a conflicting mapped ${changed}`, async ({ page }) => {
    const retry = await exhaustedMappedRange(page);
    await retry.click();
    await page.evaluate(changed => {
      const id = fixture.config.entity;
      Object.assign(fixture.hass.states[id].attributes, { is_ready: true, is_lock_configured: false });
      window.pendingReads[6].resolve({ ...fixture.registry[id], platform: 'versatile_thermostat', [changed]: 'replacement' });
    }, changed);
    await page.clock.fastForward(5000);
    await page.evaluate(() => {
      fixture.refresh();
      fixture.cards[0]._temperature(19.5, 'target_temp_low');
    });
    expect(await calls(page)).toEqual([]);
    await expect(button(page)).toBeDisabled();
    await expect(retry).toHaveCount(0);
    expect(await page.evaluate(() => fixture.cards[0].model().canSet)).toBe(false);
    expect(await page.evaluate(() => window.reads)).toBe(6);
  });
}

for (const order of ['mapped first', 'direct first', 'no mapped reply', 'late match', 'first retry']) {
  test(`range verification retry stays bounded during a switch refresh (${order})`, async ({ page }) => {
    const retry = await exhaustedMappedRange(page);
    const conflict = async n => page.evaluate(n => window.pendingReads[n].resolve({
      ...fixture.registry[fixture.config.entity], id: 'replacement',
    }), n);
    const match = async n => page.evaluate(n => window.pendingReads[n].resolve({ ...fixture.registry[fixture.config.entity] }), n);
    const mapped = order === 'first retry' ? 6 : 7;
    if (mapped === 7) {
      await retry.click();
      await conflict(6);
      await expect(retry).toBeEnabled();
    }
    await page.evaluate(() => {
      for (const notify of fixture.registryListeners) notify({ data: { action: 'update', entity_id: 'switch.fixture_aux' } });
    });
    if (order === 'mapped first') await match(mapped);
    await retry.click();
    if (order === 'late match') await match(mapped + 1);
    else await conflict(mapped + 1);
    expect(await page.evaluate(() => fixture.cards[0].model().canSet)).toBe(false);
    if (!['mapped first', 'no mapped reply'].includes(order)) await match(mapped);
    for (let i = 0; i < 3; i++) {
      await page.clock.fastForward(5000);
      await page.evaluate(() => fixture.refresh());
    }
    expect(await page.evaluate(() => window.reads)).toBe(mapped + 1);
    await expect(retry).toBeEnabled();
    await expect(button(page)).toBeDisabled();
    expect(await page.evaluate(() => fixture.cards[0].model().canSet)).toBe(false);
    if (order !== 'no mapped reply') {
      await retry.click();
      await match(mapped + 2);
      await expect(button(page)).toBeEnabled();
      await expect(retry).toHaveCount(0);
      expect(await page.evaluate(() => fixture.cards[0].model().canSet)).toBe(true);
    }
    expect(await calls(page)).toEqual([]);
  });
}

for (const outcome of ['ready', 'locked', 'unready', 'different provider', 'superseded']) {
  test(`range verification retry can confirm a replacement VT after a late mapped reply (${outcome})`, async ({ page }) => {
    const retry = await exhaustedMappedRange(page);
    await page.evaluate(outcome => {
      const id = fixture.config.entity;
      const attrs = fixture.hass.states[id].attributes;
      Object.assign(attrs, { is_ready: outcome !== 'unready', is_lock_configured: outcome === 'locked' });
      if (outcome === 'locked') Object.assign(attrs, { specific_states: { is_locked: true }, lock_manager: { lock_users: true } });
      window.replacement = { ...fixture.registry[id], platform: 'versatile_thermostat', id: 'new-vt' };
      for (const notify of fixture.registryListeners) notify({ data: { action: 'update', entity_id: 'switch.fixture_aux' } });
    }, outcome);
    await retry.click();
    await page.evaluate(() => window.pendingReads[7].resolve(window.replacement));
    await expect(button(page)).toBeDisabled();
    expect(await page.evaluate(() => fixture.cards[0].model().canSet)).toBe(false);
    await page.evaluate(() => window.pendingReads[6].resolve(window.replacement));
    await page.clock.fastForward(10000);
    await page.evaluate(() => fixture.refresh());
    expect(await page.evaluate(() => window.reads)).toBe(7);
    await expect(retry).toBeEnabled();
    expect(await page.evaluate(() => fixture.cards[0].model().canSet)).toBe(false);
    await retry.click();
    await page.evaluate(outcome => {
      if (outcome === 'superseded') window.notifyRange({ data: { action: 'update', entity_id: fixture.config.entity } });
      const reply = outcome === 'different provider' ? fixture.registry[fixture.config.entity] : window.replacement;
      window.pendingReads[8].resolve(reply);
    }, outcome);
    await page.clock.fastForward(10000);
    await page.evaluate(() => fixture.refresh());
    expect(await page.evaluate(() => window.reads)).toBe(8);
    expect(await page.evaluate(() => fixture.cards[0].model().canSet)).toBe(outcome === 'ready');
    await expect(button(page)).toBeDisabled();
    if (['superseded', 'different provider'].includes(outcome)) await expect(retry).toBeEnabled();
    else await expect(retry).toHaveCount(0);
    expect(await calls(page)).toEqual([]);
  });
}

for (const field of ['id', 'device_id', 'unique_id', 'config_entry_id']) {
  for (const first of ['mapped', 'direct']) {
    test(`range verification retry requires the disputed ${field} after the ${first} VT reply arrives first`, async ({ page }) => {
      const retry = await exhaustedMappedRange(page);
      await page.evaluate(field => {
        const id = fixture.config.entity;
        Object.assign(fixture.hass.states[id].attributes, { is_ready: true, is_lock_configured: false });
        window.direct = { ...fixture.registry[id], platform: 'versatile_thermostat', [field]: 'old' };
        window.mapped = { ...window.direct, [field]: 'current' };
        for (const notify of fixture.registryListeners) notify({ data: { action: 'update', entity_id: 'switch.fixture_aux' } });
      }, field);
      await retry.click();
      const mapped = () => page.evaluate(() => window.pendingReads[6].resolve(window.mapped));
      if (first === 'mapped') await mapped();
      await page.evaluate(() => window.pendingReads[7].resolve(window.direct));
      if (first === 'direct') {
        await expect(retry).toHaveCount(0);
        await mapped();
      }
      await retry.click();
      await page.evaluate(field => {
        const sparse = { ...window.mapped };
        delete sparse[field];
        window.pendingReads[8].resolve(sparse);
      }, field);
      await page.clock.fastForward(5000);
      await page.evaluate(() => {
        fixture.refresh();
        fixture.cards[0]._temperature(19.5, 'target_temp_low');
      });
      expect(await calls(page)).toEqual([]);
      expect(await page.evaluate(() => fixture.cards[0].model().canSet)).toBe(false);
      await retry.click();
      await page.evaluate(() => window.pendingReads[9].resolve(window.mapped));
      await expect(retry).toHaveCount(0);
      expect(await page.evaluate(() => [window.reads, fixture.cards[0].model().canSet])).toEqual([9, true]);
      await expect(button(page)).toBeDisabled();
      expect(await calls(page)).toEqual([]);
    });
  }
}

for (const provider of ['honeywell', 'lyric', 'versatile_thermostat']) {
  for (const gap of ['first mapping', 'next mapping', 'next direct']) {
    test(`range verification retry remembers ${provider} identifiers through a sparse ${gap}`, async ({ page }) => {
      const retry = await exhaustedMappedRange(page);
      const refreshSwitch = () => page.evaluate(() => {
        for (const notify of fixture.registryListeners) notify({ data: { action: 'update', entity_id: 'switch.fixture_aux' } });
      });
      const resolve = (read, id) => page.evaluate(({ read, id, provider }) => {
        const entry = { ...fixture.registry[fixture.config.entity], platform: provider, id };
        if (!id) delete entry.id;
        window.pendingReads[read].resolve(entry);
      }, { read, id, provider });
      await page.evaluate(() => {
        const state = fixture.hass.states[fixture.config.entity];
        state.state = 'heat_cool';
        Object.assign(state.attributes, { is_ready: true, is_lock_configured: false });
      });
      await refreshSwitch();
      await retry.click();
      await resolve(7, 'earlier');
      await resolve(6, gap === 'first mapping' ? null : 'earlier');
      await refreshSwitch();
      await resolve(8, gap === 'next mapping' ? null : 'current');
      await retry.click();
      await resolve(9, gap === 'next mapping' ? 'current' : null);
      await page.clock.fastForward(5000);
      await page.evaluate(() => {
        fixture.refresh();
        fixture.cards[0]._temperature(19.5, 'target_temp_low');
      });
      expect(await calls(page)).toEqual([]);
      expect(await page.evaluate(() => fixture.cards[0].model().canSet)).toBe(false);
      await expect(button(page)).toBeDisabled();
      await refreshSwitch();
      await resolve(10, 'current');
      await retry.click();
      await resolve(11, 'current');
      await expect(retry).toHaveCount(0);
      expect(await page.evaluate(() => [window.reads, fixture.cards[0].model().canSet])).toEqual([11, true]);
      expect(await calls(page)).toEqual([]);
    });
  }
}

test('accepting a Standard registry reply retires a temporary display row', async ({ page }) => {
  await pendingThermostat(page, { platform: 'honeywell' });
  await page.evaluate(() => {
    const id = fixture.config.entity;
    fixture.hass.entities[id] = { ...fixture.registry[id] };
    fixture.refresh();
    delete fixture.hass.entities[id];
    fixture.refresh();
    window.climateRead.resolve();
  });
  await expect.poll(() => page.evaluate(() => fixture.cards[0]._registryStatus)).toBe('verified');
  expect(await page.evaluate(() => fixture.cards[0]._lookupRow)).toBeNull();
  await expect(button(page)).toBeEnabled();
  expect(await calls(page)).toEqual([]);
});

for (const outcome of ['unchanged', 'matching refresh', 'different ID', 'different platform', 'removed', 'rejected']) {
  test(`verified Standard pair before range listener activation (${outcome})`, async ({ page }) => {
    await pendingRangeListener(page, outcome === 'matching refresh');
    await page.evaluate(() => window.pendingReads[1].resolve({ ...fixture.registry[fixture.config.entity] }));
    await expect.poll(() => page.evaluate(() => {
      const c = fixture.cards[0];
      return [c._registryStatus, c._mappedRegistry.proof.status];
    })).toEqual(['verified', 'verified']);
    await page.evaluate(() => window.activate());
    await expect(button(page)).toBeDisabled();
    await page.evaluate(outcome => {
      const id = fixture.config.entity;
      if (outcome === 'removed') window.notifyRange({ data: { action: 'remove', entity_id: id } });
      else if (outcome === 'rejected') window.pendingReads[3].reject(Error('Unavailable'));
      else if (outcome !== 'unchanged') {
        for (const notify of fixture.registryListeners) notify({ data: { action: 'update', entity_id: 'switch.fixture_aux' } });
        const anchor = { ...fixture.registry[id] };
        if (outcome === 'different ID') anchor.id = 'replacement';
        if (outcome === 'different platform') anchor.platform = 'generic_thermostat';
        window.pendingReads[4].resolve(anchor);
      }
    }, outcome);
    await page.clock.fastForward(10001);
    const eligible = outcome === 'unchanged' || outcome === 'matching refresh';
    await expect(button(page)).toBeEnabled({ enabled: eligible });
    expect(await page.evaluate(() => fixture.cards[0].model().canSet)).toBe(false);
    await expect(card(page).locator('[data-adjust]:enabled')).toHaveCount(0);
    expect(await calls(page)).toEqual([]);
    if (!eligible) return;

    await button(page).click();
    await expect(submit(page)).toBeEnabled();
    if (outcome === 'unchanged') {
      await page.evaluate(() => window.notifyRange({ data: { action: 'remove', entity_id: fixture.config.entity } }));
      await expect(submit(page)).toBeDisabled();
      await page.evaluate(() => fixture.cards[0]._submitMapped());
      expect(await calls(page)).toEqual([]);
    } else {
      await submit(page).click();
      expect(await calls(page)).toEqual([{ domain: 'switch', service: 'turn_off', payload: { entity_id: 'switch.fixture_aux' } }]);
    }
  });
}

for (const timing of ['before activation', 'during recheck', 'after timeout']) {
  test(`a richer mapped identity survives a switch refresh ${timing} and a sparse retry`, async ({ page }) => {
    await pendingRangeListener(page);
    await page.evaluate(() => {
      const id = fixture.config.entity;
      // Only the mapping supplies the original registry ID.
      window.pendingReads[1].resolve({ entity_id: id, platform: fixture.registry[id].platform });
      window.refreshSwitch = () => {
        for (const notify of fixture.registryListeners) notify({ data: { action: 'update', entity_id: 'switch.fixture_aux' } });
      };
    });
    await expect.poll(() => page.evaluate(() => fixture.cards[0]._registryStatus)).toBe('verified');
    if (timing === 'before activation') await page.evaluate(() => window.refreshSwitch());
    await page.evaluate(() => window.activate());
    if (timing === 'after timeout') {
      await page.clock.fastForward(10001);
      await button(page).click();
      await expect(submit(page)).toBeEnabled();
    }
    if (timing !== 'before activation') await page.evaluate(() => window.refreshSwitch());
    await page.evaluate(index => {
      const anchor = fixture.registry[fixture.config.entity];
      anchor.id = 'replacement';
      window.pendingReads[index].resolve({ ...anchor });
    }, timing === 'before activation' ? 3 : 4);
    if (timing !== 'after timeout') await page.clock.fastForward(10001);
    await expect(button(page)).toBeDisabled();
    await page.clock.fastForward(1100);
    await page.evaluate(() => {
      fixture.refresh();
      const id = fixture.config.entity;
      window.reply.resolve({ entity_id: id, platform: fixture.registry[id].platform });
    });
    await expect.poll(() => page.evaluate(() => window.reads)).toBe(6);
    await expect(button(page)).toBeDisabled();
    expect(await page.evaluate(() => fixture.cards[0].model().canSet)).toBe(false);
    await page.evaluate(() => window.reply.resolve({ ...fixture.registry[fixture.config.entity] }));
    await expect(button(page)).toBeEnabled();
    expect(await page.evaluate(() => fixture.cards[0].model().canSet)).toBe(true);
    if (timing === 'after timeout') {
      await expect(submit(page)).toBeDisabled();
      await page.evaluate(() => fixture.cards[0]._submitMapped());
    }
    expect(await calls(page)).toEqual([]);
  });
}

for (const outcome of ['silent', 'matching', 'conflicting', 'rejection', 'registry removal', 'invalid retry']) {
  test(`early range listener followed by a thermostat timeout (${outcome})`, async ({ page }) => {
    await pendingRangeListener(page);
    await page.evaluate(() => window.activate());
    await page.evaluate(outcome => {
      const id = fixture.config.entity;
      if (outcome === 'registry removal') window.notifyRange({ data: { entity_id: id, action: 'remove' } });
      if (outcome === 'rejection') window.reply.reject(Error('Unavailable'));
      if (outcome === 'matching') window.reply.resolve({ ...fixture.registry[id] });
      if (outcome === 'conflicting') window.reply.resolve({ ...fixture.registry[id], platform: 'lyric' });
    }, outcome);
    await page.clock.fastForward(6100);
    expect(await page.evaluate(() => window.reads)).toBe(3);
    if (outcome === 'invalid retry') await page.evaluate(() => window.reply.resolve({}));
    await page.clock.fastForward(10001);
    const eligible = ['silent', 'matching'].includes(outcome);
    await expect(button(page)).toBeEnabled({ enabled: eligible });
    expect(await page.evaluate(() => fixture.cards[0].model().canSet)).toBe(false);
    expect(await calls(page)).toEqual([]);
    if (eligible) {
      await button(page).click();
      await submit(page).click();
      expect(await calls(page)).toEqual([{ domain: 'switch', service: 'turn_on', payload: { entity_id: 'switch.fixture_aux' } }]);
    }
  });
}

for (const outcome of ['direct first', 'anchor first', 'different ID', 'other platform', 'invalid', 'rejection']) {
  test(`mapped refresh gap during listener activation (${outcome})`, async ({ page }) => {
    await pendingRangeListener(page);
    await page.clock.fastForward(6100);
    await button(page).click();
    await expect(submit(page)).toBeEnabled();
    await page.clock.fastForward(1100);
    await page.evaluate(() => { fixture.refresh(); window.activate(); });
    await page.evaluate(() => {
      for (const notify of fixture.registryListeners) notify({ data: { action: 'update', entity_id: 'switch.fixture_aux' } });
    });
    await expect(submit(page)).toBeDisabled();
    const resolveAnchor = () => page.evaluate(() => window.pendingReads[4].resolve({ ...fixture.registry[fixture.config.entity] }));
    if (outcome === 'anchor first') await resolveAnchor();
    await page.evaluate(outcome => {
      const reply = { ...fixture.registry[fixture.config.entity] };
      if (outcome === 'different ID') reply.id = 'changed';
      if (outcome === 'other platform') reply.platform = 'generic_thermostat';
      if (outcome === 'invalid') delete reply.entity_id;
      if (outcome === 'rejection') window.pendingReads[3].reject(Error('Unavailable'));
      else window.pendingReads[3].resolve(reply);
    }, outcome);
    if (outcome !== 'anchor first') {
      await expect(button(page)).toBeDisabled();
      await resolveAnchor();
    }
    await expect(button(page)).toBeEnabled({ enabled: outcome.endsWith('first') });
    expect(await page.evaluate(() => fixture.cards[0].model().canSet)).toBe(false);
    await page.evaluate(() => { fixture.cards[0]._submitMapped(); });
    expect(await calls(page)).toEqual([]);
    await page.evaluate(() => window.pendingReads[5].resolve({ ...fixture.registry[fixture.config.entity] }));
    await expect(button(page)).toBeEnabled();
    await expect(submit(page)).toBeDisabled();
    expect(await calls(page)).toEqual([]);
  });
}

for (const outcome of ['matched', 'rejected', 'registry event', 'pending retry rejected', 'pending retry conflicts',
  'provider changed while off', 'provider changed while on']) {
  test(`late range listener activation preserves a timed-out Standard switch until ${outcome}`, async ({ page }) => {
    await pendingRangeListener(page, outcome === 'provider changed while on');
    await page.clock.fastForward(6100);
    await button(page).click();
    await expect(submit(page)).toBeEnabled();
    const pending = outcome.startsWith('pending retry');
    if (!pending) await page.evaluate(() => window.activate());
    await expect(submit(page)).toBeEnabled();
    expect(await page.evaluate(() => fixture.cards[0].model().canSet)).toBe(false);
    await page.clock.fastForward(1100);
    await page.evaluate(() => fixture.refresh());
    if (pending) await page.evaluate(() => window.activate());
    await expect(submit(page)).toBeEnabled();
    await page.evaluate(outcome => {
      const id = fixture.config.entity;
      if (outcome === 'registry event') window.notifyRange({ data: { action: 'remove', entity_id: id } });
      else if (outcome.endsWith('rejected')) window.reply.reject(Error('Unavailable'));
      else if (outcome === 'pending retry conflicts') window.reply.resolve({ ...fixture.registry[id], id: 'replacement' });
      else if (outcome.startsWith('provider changed')) window.reply.resolve({ ...fixture.registry[id], platform: 'generic_thermostat' });
      else window.reply.resolve({ ...fixture.registry[id] });
    }, outcome);
    await expect(submit(page)).toBeEnabled({ enabled: outcome === 'matched' });
    expect(await calls(page)).toEqual([]);
    await page.evaluate(() => { fixture.cards[0]._submitMapped(); });
    expect(await calls(page)).toEqual(outcome === 'matched'
      ? [{ domain: 'switch', service: 'turn_on', payload: { entity_id: 'switch.fixture_aux' } }] : []);
    if (outcome.startsWith('provider changed')) {
      await expect(button(page)).toBeDisabled();
      expect(await page.evaluate(() => window.reads)).toBe(4);
      await page.evaluate(() => window.reply.resolve({ ...fixture.registry[fixture.config.entity] }));
      await expect(button(page)).toBeEnabled();
      await expect(submit(page)).toBeDisabled();
      expect(await calls(page)).toEqual([]);
    }
  });
}

for (const retry of ['rejection', 'invalid reply']) {
  test(`a timeout followed by a retry with ${retry} retires the Standard switch confirmation`, async ({ page }) => {
    await page.clock.install();
    await pendingThermostat(page, { platform: 'honeywell', partial: retry === 'invalid reply' });
    await page.clock.fastForward(10100);
    await button(page).click();
    await expect(submit(page)).toBeEnabled();
    await page.clock.fastForward(1100);
    await page.evaluate(retry => {
      window.climateRead = null;
      fixture.refresh();
      if (retry === 'rejection') window.climateRead.reject(Error('Unavailable'));
      else window.climateRead.resolve({ entity_id: 'climate.other' });
    }, retry);
    await expect(submit(page)).toBeDisabled();
    await expect(button(page)).toBeDisabled();
    await expect(increase(page)).toBeDisabled();
    await page.clock.fastForward(2100);
    await page.evaluate(() => fixture.refresh());
    await expect(increase(page)).toBeEnabled();
    await expect(button(page)).toBeEnabled();
    await expect(submit(page)).toBeDisabled();
    await page.evaluate(() => fixture.cards[0]._submitMapped());
    expect(await calls(page)).toEqual([]);
  });
}

for (const outcome of ['rejection', 'timeout', 'provider conflict', 'device conflict', 'VT']) {
  test(`initial Lyric verification holds the switch after ${outcome}`, async ({ page }) => {
    await page.clock.install();
    await pendingThermostat(page, { partial: true });
    if (outcome === 'timeout') await page.clock.fastForward(10100);
    await page.evaluate(outcome => {
      if (outcome === 'rejection') window.climateRead.reject(Error('Unavailable'));
      else if (outcome === 'provider conflict') window.repeatThermostatReply({ platform: 'generic_thermostat' });
      else if (outcome === 'device conflict') window.repeatThermostatReply({ device_id: 'replacement' });
      else if (outcome === 'VT') window.climateRead.resolve({ platform: 'versatile_thermostat' });
      else window.climateRead.resolve();
    }, outcome);
    await expect(button(page)).toBeDisabled();
    await page.evaluate(() => {
      const c = fixture.cards[0];
      c._openDialog('mapped');
      c._submitMapped();
    });
    expect(await calls(page)).toEqual([]);
    if (outcome === 'rejection' || outcome === 'timeout') {
      await page.clock.fastForward(1100);
      await page.evaluate(() => fixture.refresh());
      await expect(button(page)).toBeEnabled();
      expect(await calls(page)).toEqual([]);
    }
  });
}

for (const partial of [false, true]) {
  test(`mapped Lyric evidence blocks Standard climate fallback after rejection with a ${partial ? 'partial' : 'missing'} row`, async ({ page }) => {
    await page.clock.install();
    await pendingThermostat(page, { partial });
    await page.evaluate(() => window.climateRead.reject(Error('Unavailable')));
    await page.evaluate(() => {
      const c = fixture.cards[0];
      c._temperature(21.5);
      c._request('set_hvac_mode', { hvac_mode: 'off' });
    });
    expect(await calls(page)).toEqual([]);
    await expect(increase(page)).toBeDisabled();
    await expect(button(page)).toBeDisabled();
    await page.clock.fastForward(1100);
    await page.evaluate(() => fixture.refresh());
    await expect(increase(page)).toBeEnabled();
    expect(await calls(page)).toEqual([]);
    await increase(page).click();
    expect(await calls(page)).toEqual([{ domain: 'climate', service: 'set_temperature',
      payload: { entity_id: 'climate.fixture_thermostat', temperature: 21.5 } }]);
  });

  test(`verified non-Lyric switch survives a thermostat timeout with a ${partial ? 'partial' : 'missing'} row`, async ({ page }) => {
    await page.clock.install();
    await pendingThermostat(page, { partial, platform: 'honeywell', on: partial });
    await expect(button(page)).toBeEnabled();
    if (partial) await button(page).click();
    await page.clock.fastForward(10100);
    await page.evaluate(() => window.climateRead.resolve());
    await expect(increase(page)).toBeDisabled();
    if (!partial) {
      await expect(button(page)).toBeEnabled();
      await button(page).click();
    }
    await expect(submit(page)).toBeEnabled();
    expect(await calls(page)).toEqual([]);
    await submit(page).click();
    await expect(dialog(page)).toContainText('Requested switch state reported');
    expect(await calls(page)).toEqual([{ domain: 'switch', service: partial ? 'turn_off' : 'turn_on',
      payload: { entity_id: 'switch.fixture_aux' } }]);
  });
}

for (const [platform, thermostat] of [['lyric', 'honeywell'], ['honeywell', 'lyric'], ['lyric', 'lyric']]) {
  test(`a switch-only refresh preserves the ${platform} mapping decision for a verified ${thermostat} thermostat`, async ({ page }) => {
    await pendingThermostat(page, { platform, partial: true });
    await page.evaluate(platform => window.repeatThermostatReply({ platform }), thermostat);
    const matches = platform === thermostat;
    await expect(increase(page)).toBeEnabled({ enabled: matches });
    await page.evaluate(() => {
      fixture.hass.callWS = async () => new Promise((_, reject) => { window.rejectMapping = reject; });
      for (const notify of fixture.registryListeners) notify({ data: { action: 'update', entity_id: 'switch.fixture_aux' } });
    });
    await expect(button(page)).toBeDisabled();
    await expect(increase(page)).toBeEnabled({ enabled: matches });
    await page.evaluate(() => window.rejectMapping(Error('Unavailable')));
    await expect.poll(() => page.evaluate(() => fixture.cards[0]._mappedRegistry.proof.status)).toBe('unavailable');
    await expect(increase(page)).toBeEnabled({ enabled: matches });
    await page.evaluate(() => { fixture.cards[0]._temperature(21.5); });
    expect(await calls(page)).toEqual(matches ? [{ domain: 'climate', service: 'set_temperature',
      payload: { entity_id: 'climate.fixture_thermostat', temperature: 21.5 } }] : []);
  });
}

for (const platform of ['lyric', 'versatile_thermostat']) {
  test(`a ${platform} anchor vetoes Standard climate fallback even if the switch read stalls or rejects`, async ({ page }) => {
    await pendingThermostat(page, { platform, holdSwitch: true });
    await page.evaluate(() => {
      fixture.hass.states[fixture.config.entity].attributes.is_ready = false;
      window.climateRead.reject(Error('Unavailable'));
    });
    await page.evaluate(() => { fixture.cards[0]._temperature(21.5); });
    expect(await calls(page)).toEqual([]);
    await expect(increase(page)).toBeDisabled();
    await expect(button(page)).toBeDisabled();
    await page.evaluate(() => window.rejectSwitch(Error('Unavailable')));
    await page.evaluate(() => { fixture.cards[0]._request('set_hvac_mode', { hvac_mode: 'off' }); });
    expect(await calls(page)).toEqual([]);
    await expect(increase(page)).toBeDisabled();
    await expect(button(page)).toBeDisabled();
  });
}

test('late mapped Lyric evidence retires a Standard draft before key release', async ({ page }) => {
  await pendingThermostat(page, { platform: 'honeywell' });
  await page.evaluate(() => window.climateRead.reject(Error('Unavailable')));
  await expect(increase(page)).toBeEnabled();
  await card(page).locator('[data-marker="temperature"]').focus();
  await page.keyboard.down('ArrowUp');
  expect(await page.evaluate(() => fixture.cards[0]._draft)).toBe(21.5);
  await page.evaluate(() => {
    fixture.registry[fixture.config.entity].platform = 'lyric';
    for (const notify of fixture.registryListeners) notify({ data: { action: 'update', entity_id: 'switch.fixture_aux' } });
  });
  await expect(increase(page)).toBeDisabled();
  expect(await page.evaluate(() => fixture.cards[0]._draft)).toBeNull();
  await page.keyboard.up('ArrowUp');
  await page.evaluate(() => fixture.cards[0]._request('set_preset_mode', { preset_mode: 'eco' }));
  expect(await calls(page)).toEqual([]);
});

test('a non-Lyric switch stays independent through the last thermostat timeout but loses stale confirmation', async ({ page }) => {
  await page.clock.install();
  await pendingThermostat(page, { platform: 'honeywell' });
  for (const delay of [0, 1100, 2100]) {
    if (delay) {
      await page.clock.fastForward(delay);
      await page.evaluate(() => { window.climateRead = null; fixture.refresh(); });
    }
    await page.clock.fastForward(10100);
    await expect(increase(page)).toBeDisabled();
    await expect(button(page)).toBeEnabled();
  }
  await button(page).click();
  await page.evaluate(() => {
    fixture.hass.states['switch.fixture_aux'].state = 'unavailable';
    fixture.refresh();
  });
  await expect(submit(page)).toBeDisabled();
  await page.evaluate(() => {
    fixture.hass.states['switch.fixture_aux'].state = 'off';
    fixture.refresh();
    fixture.cards[0]._submitMapped();
  });
  await expect(submit(page)).toBeDisabled();
  expect(await calls(page)).toEqual([]);
});

for (const change of ['socket', 'user']) {
  test(`a new ${change} cannot pair a fresh switch lookup with the previous Lyric verification`, async ({ page }) => {
    await pendingThermostat(page);
    await page.evaluate(() => window.climateRead.resolve());
    await expect(button(page)).toBeEnabled();
    await page.evaluate(change => {
      // The session can change in place before the next hass assignment.
      if (change === 'socket') fixture.hass.connection.socket = {};
      else fixture.hass.user.id = 'other-user';
      fixture.cards[0].render();
    }, change);
    await expect.poll(() => page.evaluate(() => fixture.cards[0]._mappedRegistry.proof.status)).toBe('verified');
    await page.evaluate(() => fixture.cards[0].render());
    await expect(button(page)).toBeDisabled();
    await expect(increase(page)).toBeDisabled();
    await page.evaluate(() => {
      window.climateRead = null;
      fixture.refresh();
    });
    await expect(button(page)).toBeDisabled();
    await page.evaluate(() => window.climateRead.resolve());
    await expect(button(page)).toBeEnabled();
    expect(await calls(page)).toEqual([]);
  });
}

test('a superseded first Lyric reply cannot enable a mapped switch after reconnect', async ({ page }) => {
  await pendingThermostat(page);
  await page.evaluate(() => {
    const old = window.climateRead;
    window.climateRead = null;
    fixture.hass.connection.socket = {};
    fixture.refresh();
    old.resolve();
  });
  await expect.poll(() => page.evaluate(() => fixture.cards[0]._mappedRegistry.proof.status)).toBe('verified');
  await expect(button(page)).toBeDisabled();
  await page.evaluate(() => window.climateRead.resolve());
  await expect(button(page)).toBeEnabled();
  expect(await calls(page)).toEqual([]);
});

for (const reply of ['generic_thermostat', 'lyric', 'versatile_thermostat', 'rejected']) {
  test(`a mapped registry reload cannot bypass initial Lyric verification before a ${reply} response`, async ({ page }) => {
    await pendingThermostat(page, { partial: true });
    await page.evaluate(() => {
      fixture.registry[fixture.config.entity].platform = 'generic_thermostat';
      for (const notify of fixture.registryListeners) {
        notify({ data: { action: 'update', entity_id: 'switch.fixture_aux' } });
      }
    });
    await expect.poll(() => page.evaluate(() => fixture.cards[0]._mappedRegistry.proof.anchor?.platform)).toBe('generic_thermostat');
    await page.evaluate(() => fixture.cards[0].render());
    await expect(button(page)).toBeDisabled();
    await page.evaluate(reply => {
      const c = fixture.cards[0];
      c._openDialog('mapped');
      c._submitMapped();
      if (reply === 'rejected') window.climateRead.reject(Error('Unavailable'));
      else window.repeatThermostatReply({ platform: reply });
    }, reply);
    if (reply === 'generic_thermostat') await expect(button(page)).toBeEnabled();
    else await expect(button(page)).toBeDisabled();
    if (reply === 'rejected' || reply === 'lyric') await expect(increase(page)).toBeDisabled();
    expect(await calls(page)).toEqual([]);
  });
}

for (const reply of ['matching', 'conflicting', 'timeout', 'rejection']) {
  test(`a complete Lyric row arriving during initial switch verification with ${reply}`, async ({ page }) => {
    await page.clock.install();
    await pendingThermostat(page);
    await page.evaluate(() => {
      const id = fixture.config.entity;
      fixture.hass.entities[id] = { ...fixture.registry[id] };
      fixture.refresh();
    });
    await expect.poll(() => page.evaluate(() => fixture.cards[0]._mappedRegistry.proof.status)).toBe('verified');
    await expect(button(page)).toBeDisabled();
    if (reply === 'timeout') await page.clock.fastForward(10100);
    await page.evaluate(reply => {
      if (reply === 'rejection') window.climateRead.reject(Error('Unavailable'));
      else if (reply === 'conflicting') window.climateRead.resolve({ platform: 'generic_thermostat' });
      else window.climateRead.resolve();
    }, reply);
    // A complete matching frontend row can verify a first lookup after a
    // read failure. A timeout or conflict requires a new independent check.
    if (reply === 'matching' || reply === 'rejection') await expect(button(page)).toBeEnabled();
    else await expect(button(page)).toBeDisabled();
    expect(await calls(page)).toEqual([]);
  });
}

for (const partial of [true, false]) {
  test(`a new mapped Lyric conflict starts one independent read with a ${partial ? 'partial' : 'missing'} row`, async ({ page }) => {
    await pendingThermostat(page, { partial, platform: 'generic_thermostat' });
    await page.evaluate(() => window.climateRead.resolve());
    await expect(increase(page)).toBeEnabled();
    await page.evaluate(() => {
      const id = fixture.config.entity;
      fixture.registry[id].platform = 'lyric';
      const read = fixture.hass.callWS;
      window.anchorReads = 0;
      fixture.hass.callWS = message => {
        if (message.entity_id === id && ++window.anchorReads > 1) {
          return new Promise(resolve => { window.verifyReplacement = () => resolve({ ...fixture.registry[id] }); });
        }
        return read(message);
      };
      for (const notify of fixture.registryListeners) notify({ data: { action: 'update', entity_id: id } });
    });
    await expect(increase(page)).toBeDisabled();
    await expect(button(page)).toBeDisabled();
    await page.evaluate(() => {
      for (let i = 0; i < 4; i++) { fixture.refresh(); fixture.cards[0].render(); }
    });
    expect(await page.evaluate(() => window.anchorReads)).toBe(2);
    await page.evaluate(() => window.verifyReplacement());
    await expect(increase(page)).toBeEnabled();
    await expect(button(page)).toBeEnabled();
    expect(await page.evaluate(() => window.anchorReads)).toBe(2);
    expect(await calls(page)).toEqual([]);
  });
}

for (const platform of ['lyric', 'versatile_thermostat']) {
  for (const refresh of ['pending', 'failed']) {
    test(`a ${refresh} mapping refresh cannot erase a ${platform} dispute during a thermostat recheck`, async ({ page }) => {
      await pendingThermostat(page, { partial: refresh === 'pending', platform: 'honeywell' });
      await page.evaluate(() => window.climateRead.resolve());
      await expect(increase(page)).toBeEnabled();
      await page.evaluate(platform => {
        const id = fixture.config.entity;
        window.reloadMapping = entity_id => {
          for (const notify of fixture.registryListeners) notify({ data: { action: 'update', entity_id } });
        };
        fixture.registry[id].platform = platform;
        window.reloadMapping(id);
        window.climateRead = null;
      }, platform);
      await expect.poll(() => page.evaluate(() => !!window.climateRead)).toBe(true);
      await expect(increase(page)).toBeDisabled();
      await page.evaluate(refresh => {
        window.normalRead = fixture.hass.callWS;
        fixture.hass.callWS = async () => {
          if (refresh === 'failed') throw Error('Unavailable');
          return new Promise(() => {});
        };
        window.reloadMapping(refresh === 'pending' ? fixture.config.entity : 'switch.fixture_aux');
        window.climateRead.resolve({ platform: 'honeywell' });
      }, refresh);
      await page.evaluate(() => { fixture.cards[0]._temperature(21.5); });
      expect(await calls(page)).toEqual([]);
      await expect(increase(page)).toBeDisabled();
      await expect(button(page)).toBeDisabled();
      await page.evaluate(() => {
        fixture.hass.callWS = window.normalRead;
        fixture.registry[fixture.config.entity].platform = 'honeywell';
        window.reloadMapping(fixture.config.entity);
      });
      await expect(increase(page)).toBeEnabled();
      await expect(button(page)).toBeEnabled();
      expect(await calls(page)).toEqual([]);
    });
  }
}

for (const transition of ['card edit', 'socket', 'user']) {
  test(`a Lyric mapping seen before a ${transition} recheck still requires current thermostat evidence`, async ({ page }) => {
    await pendingThermostat(page, { platform: 'honeywell' });
    await page.evaluate(() => window.climateRead.resolve());
    await expect(button(page)).toBeEnabled();
    await page.evaluate(transition => {
      fixture.registry[fixture.config.entity].platform = 'lyric';
      if (transition === 'card edit') {
        for (const notify of fixture.registryListeners) notify({ data: { action: 'update', entity_id: 'switch.fixture_aux' } });
        // Keep the independent recheck pending until the edit retires it.
        window.climateRead = null;
      } else {
        if (transition === 'socket') fixture.hass.connection.socket = {};
        else fixture.hass.user.id = 'other-user';
        fixture.cards[0].render();
      }
    }, transition);
    await expect.poll(() => page.evaluate(() => fixture.cards[0]._mappedRegistry.proof.anchor?.platform)).toBe('lyric');
    await expect(button(page)).toBeDisabled();
    await page.evaluate(transition => {
      window.climateRead = null;
      if (transition === 'card edit') fixture.configure({ ...fixture.config, adapter: 'standard', name: 'Edited' });
      else fixture.refresh();
      fixture.registry[fixture.config.entity].platform = 'generic_thermostat';
      for (const notify of fixture.registryListeners) notify({ data: { action: 'update', entity_id: 'switch.fixture_aux' } });
    }, transition);
    await expect.poll(() => page.evaluate(() => fixture.cards[0]._mappedRegistry.proof.anchor?.platform)).toBe('generic_thermostat');
    await page.evaluate(() => fixture.cards[0].render());
    await expect(button(page)).toBeDisabled();
    await page.evaluate(() => window.climateRead.resolve());
    await expect(button(page)).toBeEnabled();
    expect(await calls(page)).toEqual([]);
  });
}

test('an independent standard switch stays usable while a non-Lyric provider loads', async ({ page }) => {
  await pendingThermostat(page, { platform: 'honeywell' });
  await button(page).click();
  await submit(page).click();
  await page.evaluate(() => window.climateRead.resolve());
  await expect(dialog(page)).toContainText('Requested switch state reported');
  expect(await calls(page)).toEqual([{ domain: 'switch', service: 'turn_on', payload: { entity_id: 'switch.fixture_aux' } }]);
});

for (const change of ['add null', 'remove null', 'reported earlier', 'changed anchor', 'replacement VT']) {
  test(`Lyric repeated target checks during a switch request with ${change}`, async ({ page }) => {
    await setup(page);
    await page.evaluate(change => {
      const entity_id = fixture.config.entity;
      fixture.registry[entity_id].platform = 'lyric';
      fixture.hass.entities[entity_id] = { entity_id };
      if (change === 'remove null') fixture.hass.entities[entity_id].device_id = null;
      fixture.hass.connection.socket = {};
      fixture.behavior = 'pending';
      fixture.refresh();
    }, change);
    await button(page).click();
    await submit(page).click();
    const acknowledge = () => page.evaluate(() => { fixture.pending[0].resolve(); fixture.applySwitch(true); });
    if (change === 'reported earlier') await acknowledge();
    await page.evaluate(change => {
      const id = fixture.config.entity, row = fixture.hass.entities[id];
      const attrs = fixture.hass.states[id].attributes;
      window.lookups = [];
      fixture.hass.callWS = () => new Promise(resolve => window.lookups.push(resolve));
      if (change === 'remove null') delete row.device_id;
      else row.device_id = null;
      attrs.supported_features ^= 2;
      fixture.refresh();
      if (change === 'changed anchor') row.id = 'replacement';
      attrs.supported_features ^= 2;
      fixture.refresh();
    }, change);
    await expect(submit(page)).toBeDisabled();
    await page.evaluate(() => window.lookups[0]({ ...fixture.registry[fixture.config.entity] }));
    await page.evaluate(change => {
      const id = fixture.config.entity;
      window.lookups.at(-1)({ ...fixture.registry[id], platform:change === 'replacement VT' ? 'versatile_thermostat' : 'lyric' });
    }, change);
    if (change !== 'reported earlier') await acknowledge();
    if (['changed anchor', 'replacement VT'].includes(change)) {
      expect(await page.evaluate(() => fixture.cards[0]._coordinator.status.phase)).toBe('uncertain');
    } else {
      await expect(dialog(page).locator('[data-mapped-message]')).toContainText('Requested switch state reported');
    }
    expect(await calls(page)).toEqual([{ domain:'switch', service:'turn_on', payload:{ entity_id:'switch.fixture_aux' } }]);
  });
}

for (const stage of ['pending', 'accepted', 'observed', 'unsubmitted', 'VT', 'unavailable']) {
  test(`Lyric target verification respects ${stage} switch evidence`, async ({ page }) => {
    await setup(page);
    await page.evaluate(() => {
      const id = fixture.config.entity;
      fixture.behavior = 'pending';
      fixture.registry[id].platform = 'lyric';
      fixture.hass.entities[id] = { entity_id: id };
      fixture.hass.connection.socket = {};
      fixture.refresh();
    });
    await button(page).click();
    const message = dialog(page).locator('[data-mapped-message]');
    if (stage !== 'unsubmitted') await submit(page).click();
    if (stage === 'observed' || stage === 'accepted') {
      await page.evaluate(() => fixture.pending[0].resolve());
      if (stage === 'observed') {
        await page.evaluate(() => fixture.applySwitch(true));
        await expect(message).toContainText('Requested switch state reported');
      }
    }
    await page.evaluate(() => {
      const id = fixture.config.entity;
      window.targetReads = [];
      fixture.hass.callWS = () => new Promise(resolve => window.targetReads.push(resolve));
      fixture.hass.states[id].attributes.supported_features = 2;
      fixture.refresh();
    });
    await expect(button(page)).toBeDisabled();
    await expect(submit(page)).toBeDisabled();
    if (stage === 'unavailable') await page.evaluate(() => {
      fixture.hass.states[fixture.config.entity].state = 'unavailable';
      fixture.refresh();
    });
    if (stage === 'accepted') await page.evaluate(() => fixture.applySwitch(true));
    // The first read predates the range listener and cannot restore edits.
    await page.evaluate(() => window.targetReads[0]({ ...fixture.registry[fixture.config.entity] }));
    await expect(button(page)).toBeDisabled();
    await expect(submit(page)).toBeDisabled();
    expect(await page.evaluate(() => window.targetReads.length)).toBe(2);
    await page.evaluate(stage => {
      window.targetReads[1]({ ...fixture.registry[fixture.config.entity], platform: stage === 'VT' ? 'versatile_thermostat' : 'lyric' });
    }, stage);
    if (stage === 'unsubmitted') {
      await expect(submit(page)).toBeDisabled();
      await page.evaluate(() => fixture.cards[0]._submitMapped());
      expect(await calls(page)).toEqual([]);
      return;
    }
    if (stage === 'pending') await page.evaluate(() => { fixture.pending[0].resolve(); fixture.applySwitch(true); });
    if (stage === 'VT' || stage === 'unavailable') {
      await expect.poll(() => page.evaluate(() => fixture.cards[0]._coordinator.status.phase)).toBe('uncertain');
      await expect(button(page)).toBeDisabled();
    } else {
      await expect(message).toContainText('Requested switch state reported');
      await expect.poll(() => page.evaluate(() => fixture.cards[0].model().ready)).toBe(true);
    }
    expect(await calls(page)).toEqual([{ domain: 'switch', service: 'turn_on', payload: { entity_id: 'switch.fixture_aux' } }]);
  });
}

test('Cancel, Escape, editor saves, render and passive reconnect produce no switch or climate writes', async({page}) => {
  await setup(page);
  for(const method of ['cancel','escape']){
    await button(page).click();if(method==='escape')await page.keyboard.press('Escape');else{await dialog(page).locator('[data-mapped-close]').focus();await page.keyboard.press('Enter');}
    await expect(dialog(page)).toHaveCount(0);await expect(button(page)).toBeFocused();
  }
  await editor(page).getByLabel('Card name',{exact:true}).fill('Edited thermostat');await editor(page).getByLabel('Card name',{exact:true}).press('Tab');
  await page.evaluate(()=>{fixture.hass.connected=false;fixture.refresh();fixture.hass.connected=true;fixture.hass.connection.socket={};fixture.refresh();});
  await expect(button(page)).toBeEnabled();expect(await calls(page)).toEqual([]);
});

test('a real device identity change invalidates a device-less confirmation without dispatch or replay', async({page}) => {
  await setup(page); await button(page).click(); await expect(submit(page)).toBeEnabled();
  await page.evaluate(() => { fixture.hass.entities['switch.fixture_aux'].device_id='different-device'; fixture.refresh(); });
  await expect.poll(() => page.evaluate(() => fixture.cards[0]._mappedRegistry.proof.status)).toBe('unavailable');
  await expect(submit(page)).toBeDisabled(); expect(await calls(page)).toEqual([]);
  await page.evaluate(() => { fixture.hass.entities['switch.fixture_aux'].device_id=null; fixture.refresh(); });
  await expect.poll(() => page.evaluate(() => fixture.cards[0]._mappedRegistry.proof.status)).toBe('verified');
  await expect(submit(page)).toBeDisabled(); expect(await calls(page)).toEqual([]);
});

test('card setConfig rejects accessor and inherited enrollment without invoking getters or enabling a row', async({page}) => {
  await setup(page,{schema:1});
  const result=await page.evaluate(()=>{
    let getters=0,refused=0;
    for(const key of ['schema_version','mapped_controls']){
      const raw={...fixture.config,schema_version:2};Object.defineProperty(raw,key,{enumerable:true,get(){getters++;return key==='schema_version'?2:fixture.config.mapped_controls;}});
      try{fixture.cards[0].setConfig(raw);}catch{refused++;}
      fixture.editor.setConfig(raw);
    }
    try{fixture.cards[0].setConfig(Object.assign(Object.create({schema_version:2,mapped_controls:fixture.config.mapped_controls}),{entity:fixture.config.entity}));}catch{refused++;}
    const raw={...fixture.config};delete raw.schema_version;fixture.cards[0].setConfig(raw);
    return {getters,refused,schema:fixture.cards[0].config.schema_version,preserved:fixture.cards[0].config.mapped_controls};
  });
  expect(result.getters).toBe(0);expect(result.refused).toBe(3);expect(result.schema).toBe(1);expect(result.preserved.items).toHaveLength(1);
  await expect(button(page)).toHaveCount(0);expect(await calls(page)).toEqual([]);
});

test('editor cloning and an unrelated edit cannot enroll nested accessor or inherited mapping authority', async({page}) => {
  await setup(page,{schema:1});
  const result=await page.evaluate(()=>{
    let getters=0,rejected=0;
    const paths=[['version'],['enabled'],['items'],['items','0'],['items','0','kind'],['items','0','entity'],['items','0','label'],['items','0','icon']];
    for(const path of paths){
      const raw=structuredClone(fixture.config);raw.schema_version=2;let parent=raw.mapped_controls;for(const key of path.slice(0,-1))parent=parent[key];
      const key=path.at(-1),value=parent[key];Object.defineProperty(parent,key,{enumerable:true,get(){getters++;return value;}});
      try{fixture.cards[0].setConfig(raw);}catch{rejected++;}fixture.editor.setConfig(raw);
    }
    for(const row of [false,true]){
      const raw=structuredClone(fixture.config);raw.schema_version=2;
      Object.setPrototypeOf(row?raw.mapped_controls.items[0]:raw.mapped_controls,{future:true});
      try{fixture.cards[0].setConfig(raw);}catch{rejected++;}fixture.editor.setConfig(raw);
    }
    return {getters,rejected};
  });
  expect(result).toEqual({getters:0,rejected:10});
  await editor(page).getByLabel('Card name',{exact:true}).fill('Ordinary edit after rejected mapping');await editor(page).getByLabel('Card name',{exact:true}).press('Tab');
  expect(await page.evaluate(()=>fixture.config.schema_version)).toBe(1);await expect(button(page)).toHaveCount(0);expect(await calls(page)).toEqual([]);
});

test('unrelated registry events preserve confirmation and pending tracking; selected renames still invalidate', async({page}) => {
  await setup(page);await button(page).click();
  const unrelated=()=>{for(const fn of fixture.registryListeners)fn({data:{action:'update',entity_id:'sensor.unrelated',changes:{name:'New name'}}});};
  await page.evaluate(unrelated);await expect(submit(page)).toBeEnabled();expect(await calls(page)).toEqual([]);
  await page.evaluate(()=>fixture.behavior='pending');await submit(page).click();await page.evaluate(unrelated);
  await expect(dialog(page)).not.toContainText('uncertain');await page.evaluate(()=>{fixture.applySwitch(true);fixture.pending[0].resolve();});
  await expect(dialog(page)).toContainText('Requested switch state reported');expect((await calls(page)).length).toBe(1);
  for(const old of ['switch.fixture_aux','climate.fixture_thermostat']){
    await setup(page);await button(page).click();await page.evaluate(old=>{for(const fn of fixture.registryListeners)fn({data:{action:'update',entity_id:old.split('.')[0]+'.renamed',old_entity_id:old,changes:{entity_id:old}}});},old);
    await expect(submit(page)).toBeDisabled();expect(await calls(page)).toEqual([]);
  }
});

test('meaningful state, session, registry and config changes invalidate confirmation; telemetry refresh does not', async({page}) => {
  for(const change of ['state','socket','user','registry','metadata','unavailable','preview']){
    await setup(page);await button(page).click();
    await page.evaluate(change=>{
      if(change==='state')fixture.applySwitch(true);
      if(change==='socket')fixture.hass.connection.socket={};
      if(change==='user')fixture.hass.user={id:'different-user'};
      if(change==='registry')for(const fn of fixture.registryListeners)fn({data:{entity_id:'switch.fixture_aux',action:'update'}});
      if(change==='metadata')fixture.hass.entities={'switch.fixture_aux':{entity_id:'switch.fixture_aux',platform:'template'}};
      if(change==='unavailable')fixture.hass.states['switch.fixture_aux'].state='unavailable';
      if(change==='preview')fixture.cards[0].preview=true;
      fixture.refresh();
    },change);
    await expect(submit(page)).toBeDisabled();await page.evaluate(()=>fixture.cards[0]._submitMapped());expect(await calls(page)).toEqual([]);
  }
  await setup(page);await button(page).click();
  await page.evaluate(()=>{const id='switch.fixture_aux';fixture.hass.states[id]={...fixture.hass.states[id],last_updated:'2026-01-01T00:00:00.500Z',attributes:{friendly_name:'Refreshed label'}};fixture.hass.states['climate.fixture_thermostat'].attributes.current_temperature=18;fixture.refresh();});
  await expect(submit(page)).toBeEnabled();await submit(page).click();await expect(dialog(page).locator('[data-mapped-message]')).toContainText('reported after');expect((await calls(page)).length).toBe(1);
});

test('a recovered switch explains the invalid confirmation and requires a fresh action', async({page}) => {
  await setup(page);await button(page).click();
  await page.evaluate(()=>{fixture.hass.states['switch.fixture_aux'].state='unavailable';fixture.refresh();});
  await expect(submit(page)).toBeDisabled();await expect(dialog(page)).toContainText('unknown, unavailable or invalid');
  await page.evaluate(()=>fixture.applySwitch(false));
  await expect(dialog(page).locator('[data-mapped-current]')).toHaveText('Switch reports: off');
  await expect(dialog(page).locator('[data-mapped-message]')).toHaveText('This confirmation is no longer valid. Close and reopen the switch control.');
  await expect(submit(page)).toBeDisabled();await page.evaluate(()=>fixture.cards[0]._submitMapped());expect(await calls(page)).toEqual([]);
  await dialog(page).locator('[data-mapped-close]').click();await button(page).click();await expect(submit(page)).toBeEnabled();
  await submit(page).click();await expect(dialog(page)).toContainText('Requested switch state reported');
  expect(await calls(page)).toEqual([{domain:'switch',service:'turn_on',payload:{entity_id:'switch.fixture_aux'}}]);
});

test('recovery does not replace a submitted request outcome or replay it', async({page}) => {
  await setup(page);await page.clock.install();await page.evaluate(()=>fixture.behavior='pending');await button(page).click();await submit(page).click();
  await page.evaluate(()=>{fixture.hass.states['switch.fixture_aux'].state='unavailable';fixture.refresh();});
  await page.clock.fastForward(11000);await page.evaluate(()=>fixture.applySwitch(false));
  await expect(dialog(page)).toContainText('Switch reports: off');
  await expect(dialog(page).locator('[data-mapped-message]')).toHaveText('Switch control is no longer available. Check its current state.');
  await expect(card(page)).toContainText('uncertain');await expect(submit(page)).toBeDisabled();
  await page.evaluate(()=>{fixture.pending[0].resolve();fixture.cards[0]._submitMapped();});
  await expect(submit(page)).toBeDisabled();expect((await calls(page)).length).toBe(1);
});

test('unknown or unsupported optional rows do not disable ordinary climate controls', async({page}) => {
  for(const platform of ['group','template']){await setup(page,{platform});await expect(button(page)).toBeDisabled();await expect(card(page).locator('[data-choice="hvac_mode"]')).toBeEnabled();}
  await setup(page,{vt:true});await expect(button(page)).toBeDisabled();await expect(card(page).locator('[data-mapped-reason]')).toContainText('not supported for VT');
  await setup(page);await page.evaluate(()=>{fixture.hass.states['switch.fixture_aux'].state='unknown';fixture.refresh();});
  await expect(button(page)).toBeDisabled();await expect(button(page)).toContainText('Unknown');await expect(card(page).locator('[data-adjust][data-delta="1"]')).toBeEnabled();
  await page.evaluate(()=>{fixture.configure({...fixture.config,mapped_controls:{version:99,enabled:true,items:[]}});});await expect(card(page).locator('[data-mapped-reason]')).toContainText('version 1');await expect(card(page).locator('[data-choice="hvac_mode"]')).toBeEnabled();expect(await calls(page)).toEqual([]);
});

test('editor refuses inert schema-1 collision, then explicitly enrolls and preserves unknown nested fields', async({page}) => {
  await setup(page,{schema:1});await expect(button(page)).toHaveCount(0);
  await editor(page).getByLabel('Card name',{exact:true}).fill('Unrelated save');await editor(page).getByLabel('Card name',{exact:true}).press('Tab');
  expect(await page.evaluate(()=>fixture.config.schema_version)).toBe(1);await expect(button(page)).toHaveCount(0);
  await editor(page).locator('[data-section="mapped-control"] > summary').click();
  await expect(editor(page).getByRole('button',{name:'Enable selected switch control'})).toHaveCount(0);
  await editor(page).getByRole('button',{name:'Replace saved optional-control section'}).click();
  await editor(page).getByLabel('Switch entity',{exact:true}).selectOption('switch.fixture_aux');
  expect(await page.evaluate(()=>fixture.config.schema_version)).toBe(1);
  await editor(page).getByLabel('Switch label',{exact:true}).fill('Auxiliary heating');
  await editor(page).getByRole('button',{name:'Enable selected switch control'}).click();
  expect(await page.evaluate(()=>fixture.config.schema_version)).toBe(2);await expect(button(page)).toBeEnabled();
  expect(await calls(page)).toEqual([]);
  await setup(page);await editor(page).locator('[data-section="mapped-control"] > summary').click();
  await editor(page).getByLabel('Switch label',{exact:true}).fill('Changed label');await editor(page).getByLabel('Switch label',{exact:true}).press('Tab');
  expect(await page.evaluate(()=>fixture.config.mapped_controls.extra)).toEqual({keep:true});expect(await page.evaluate(()=>fixture.config.mapped_controls.items[0].future)).toBe('keep');
  await editor(page).getByLabel('Enable this switch control',{exact:true}).uncheck();await expect(button(page)).toHaveCount(0);
  await editor(page).getByRole('button',{name:'Remove switch control'}).click();expect(await calls(page)).toEqual([]);
});

test('accepted, uncertain and refused switch outcomes stay separate from reported state and never replay', async({page}) => {
  await setup(page);await page.clock.install();await page.evaluate(()=>fixture.behavior='pending');await button(page).click();await submit(page).click();
  await page.evaluate(()=>{fixture.cards[0]._submitMapped();fixture.cards[0]._request('set_hvac_mode',{hvac_mode:'off'});});
  expect((await calls(page)).length).toBe(1);await page.clock.fastForward(11000);await expect(dialog(page)).toContainText('uncertain');
  await page.evaluate(()=>{fixture.hass.connected=false;fixture.refresh();fixture.hass.connected=true;fixture.hass.connection.socket={};fixture.refresh();fixture.pending[0].resolve();});
  await expect(submit(page)).toBeDisabled();expect((await calls(page)).length).toBe(1);
  await setup(page);await page.evaluate(()=>fixture.behavior='reject');await button(page).click();await submit(page).click();await expect(dialog(page)).toContainText('service call failed');await expect(dialog(page)).not.toContainText('private refusal');
  expect((await calls(page)).length).toBe(1);
});

test('choices wrap at card width and retain keyboard targets, long labels and details-off visibility', async({page},info) => {
  await setup(page,{details:false,label:'Emergency heating with a long but readable descriptive label'});
  for(const width of [390,768,1440]){
    await page.setViewportSize({width,height:1100});
    for(const cardWidth of [237,334,460]){
      await page.evaluate(w=>{document.body.dataset.capture='true';document.documentElement.style.setProperty('--fixture-width',`${w}px`);},cardWidth);
      const geometry=await button(page).evaluate(node=>{const rect=node.getBoundingClientRect(),row=node.closest('.rows');return {width:rect.width,height:rect.height,overflow:row.scrollWidth>row.clientWidth+1};});
      expect(geometry.width).toBeGreaterThanOrEqual(44);expect(geometry.height).toBeGreaterThanOrEqual(44);expect(geometry.overflow).toBe(false);
    }
    await page.screenshot({path:info.outputPath(`optional-${width}.png`),fullPage:true});
  }
  await button(page).focus();await page.keyboard.press('Enter');await expect(dialog(page)).toBeVisible();await page.keyboard.press('Escape');await expect(button(page)).toBeFocused();
  for(const count of [1,0]){
    await page.evaluate(count=>{const a=fixture.hass.states['climate.fixture_thermostat'].attributes;a.supported_features=1;delete a.fan_modes;if(!count)a.hvac_modes=[];fixture.refresh();},count);
    // Existing mode-unknown presentation stays visible when the provider omits modes.
    await expect(button(page)).toBeEnabled();await expect(card(page).locator('.control-choices [data-choice]')).toHaveCount(1);
    if(!count)await expect(card(page).locator('[data-choice="hvac_mode"]')).toBeDisabled();
  }
  expect(await calls(page)).toEqual([]);
});

test('saved configuration rollback removes the new row without an Off command or changing another card', async({page}) => {
  await setup(page);await page.evaluate(()=>{const second=fixture.addCard();second._open=true;second.render();});
  const second=page.locator('thermal-intelligence-beta-card').nth(1).locator('[data-mapped-control]');
  await expect(second).toHaveCount(1);
  await page.evaluate(()=>fixture.cards[0].setConfig({type:'custom:thermal-intelligence-beta-card',entity:'climate.fixture_thermostat',adapter:'auto',schema_version:1}));
  await expect(button(page)).toHaveCount(0);await expect(second).toHaveCount(1);expect(await calls(page)).toEqual([]);
});

test('rejected switch label and icon edits restore the saved value before unrelated edits can export', async({page}) => {
  for (const [label,invalid,key] of [['Switch label','<b>invalid</b>','label'],['Switch icon','https://example.com/icon','icon']]) {
    await setup(page); await editor(page).locator('[data-section="mapped-control"] > summary').click();
    const saved=await page.evaluate(key=>fixture.config.mapped_controls.items[0][key],key);
    const field=editor(page).getByLabel(label,{exact:true});
    await field.fill(invalid); await field.press('Tab');
    await expect(field).toHaveValue(saved);
    await expect(editor(page).locator('.status.error')).toBeVisible();
    await page.evaluate(()=>{fixture.editor._pendingInventory=true;fixture.editor._render({open:'mapped-control'});});
    await expect(field).toHaveValue(saved);
    await editor(page).getByLabel('Card name',{exact:true}).fill('Unrelated name');
    await editor(page).getByLabel('Card name',{exact:true}).press('Tab');
    expect(await page.evaluate(key=>fixture.config.mapped_controls.items[0][key],key)).toBe(saved);
    await expect(field).toHaveValue(saved);
    await field.fill(key==='label'?'Corrected label':'mdi:power'); await field.press('Tab');
    expect(await page.evaluate(key=>fixture.config.mapped_controls.items[0][key],key)).toBe(key==='label'?'Corrected label':'mdi:power');
    expect(await calls(page)).toEqual([]);
  }
});

test('caller mutation cannot retarget or enable the active optional control before setConfig', async({page}) => {
  await setup(page);
  await page.evaluate(()=>{
    fixture.retainedConfig=structuredClone(fixture.config);
    fixture.cards[0].setConfig(fixture.retainedConfig);
    fixture.retainedConfig.mapped_controls.items[0].entity='switch.changed';
    fixture.retainedConfig.mapped_controls.enabled=false;
    fixture.refresh();
  });
  await expect(button(page)).toBeEnabled();
  await button(page).click();await expect(dialog(page)).toContainText('switch.fixture_aux');
  await expect(dialog(page)).not.toContainText('switch.changed');
  await page.evaluate(()=>fixture.cards[0].setConfig(fixture.retainedConfig));
  await expect(button(page)).toHaveCount(0);expect(await calls(page)).toEqual([]);
});

test('switch confirmation never evaluates unrelated configuration getters', async({page}) => {
  await setup(page);
  await page.evaluate(()=>{
    window.mappingGetterReads=0;
    const config=structuredClone(fixture.config);config.mapped_controls.extra={kept:['value']};
    Object.defineProperty(config.mapped_controls.extra,'future',{enumerable:true,get(){window.mappingGetterReads++;return 'not data';}});
    fixture.cards[0].setConfig(config);
  });
  await expect(button(page)).toBeEnabled();await button(page).click();
  await expect(dialog(page)).toBeVisible();await expect(dialog(page)).toContainText('switch.fixture_aux');
  expect(await page.evaluate(()=>window.mappingGetterReads)).toBe(0);
  await page.keyboard.press('Escape');expect(await calls(page)).toEqual([]);
});

test('external switch change removes historical success without claiming no command was sent', async ({page}) => {
  await setup(page); await button(page).click(); await submit(page).click();
  await expect(dialog(page).locator('[data-mapped-message]')).toContainText('Requested switch state reported');
  await page.evaluate(() => fixture.applySwitch(false));
  await expect(dialog(page).locator('[data-mapped-current]')).toContainText('off');
  await expect(dialog(page).locator('[data-mapped-message]')).toHaveText('Check the current reported state before another action.');
  await expect(submit(page)).toBeDisabled();
  expect((await calls(page)).length).toBe(1);
});

for (const device of ['original', 'replacement']) {
  test(`Lyric overview checks the mapped switch anchor against the ${device} device`, async ({ page }) => {
    await setup(page);
    await page.evaluate(() => {
      const id = fixture.config.entity;
      Object.assign(fixture.registry[id], { platform:'lyric', device_id:'original' });
      fixture.hass.states[id].attributes.supported_features = 2;
      fixture.hass.entities[id] = { entity_id:id, id:fixture.registry[id].id };
      fixture.hass.connection.socket = {};
      fixture.refresh();
    });
    await button(page).click();
    await submit(page).click();
    await expect(dialog(page)).toContainText('Requested switch state reported');
    await page.keyboard.press('Escape');
    await page.evaluate(device => { fixture.registry[fixture.config.entity].device_id = device; }, device);
    await card(page).locator('[data-device]').click();
    await expect(card(page).getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    if (device === 'original') {
      await expect(button(page)).toBeEnabled();
      expect(await page.evaluate(() => fixture.cards[0]._coordinator.presentationStatus.phase)).toBe('observed');
    } else {
      await expect(button(page)).toBeDisabled();
      expect(await page.evaluate(() => fixture.cards[0]._coordinator.presentationStatus.phase)).toBe('idle');
      await page.evaluate(() => {
        const c = fixture.cards[0];
        c._openDialog('mapped');
        c._submitMapped();
      });
    }
    expect(await calls(page)).toHaveLength(1);
  });
}
