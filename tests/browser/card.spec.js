// SPDX-License-Identifier: GPL-3.0-only
import { test, expect } from '@playwright/test';
const card = page => page.locator('thermal-intelligence-beta-card').first();
const increase = (page,key='temperature') => card(page).locator(`[data-adjust="${key}"][data-delta="1"]`);
const marker = (page,key='temperature') => card(page).locator(`[data-marker="${key}"]`);
const target = (page,key='temperature') => card(page).locator(`[data-value="${key}"]`);
async function expand(page) {
  const toggle=card(page).locator('[data-expand]');
  if(await toggle.getAttribute('aria-expanded')!=='true')await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded','true');
}
async function overview(page) {
  await card(page).locator('[data-device]').click();
  const dialog=card(page).getByRole('dialog');await expect(dialog).toBeVisible();return dialog;
}
async function openSection(dialog,name) {
  const section=dialog.locator(`#section-${name}`);
  if(await section.getAttribute('open')===null)await section.locator('summary').click();
  await expect(section).toHaveAttribute('open','');return section;
}
async function svgPoint(page,x,y) {
  return card(page).locator('.dial > svg').evaluate((svg,{x,y})=>{
    const point=new DOMPoint(x,y).matrixTransform(svg.getScreenCTM());return {x:point.x,y:point.y};
  },{x,y});
}
async function markerCenter(page,key='temperature') {
  const box=await marker(page,key).boundingBox();expect(box).not.toBeNull();
  return {x:box.x+box.width/2,y:box.y+box.height/2};
}
async function pointAtTarget(page,value,min=7,max=30) {
  const angle=(135+270*(value-min)/(max-min))*Math.PI/180;
  return svgPoint(page,100+72*Math.cos(angle),100+72*Math.sin(angle));
}
const editor = page => page.locator('thermal-intelligence-beta-card-editor');

test('delayed fixture observations cannot change a replacement scenario', async({page})=>{
  await page.clock.install();
  await page.evaluate(()=>{
    fixture.reset('standard');
    fixture.hass.callService('climate','set_temperature',{entity_id:'climate.fixture_thermostat',temperature:21.5});
    fixture.reset('fahrenheit');
  });
  await page.clock.runFor(100);
  expect(await page.evaluate(()=>fixture.hass.states['climate.fixture_thermostat'].attributes.temperature)).toBe(70);
  expect(await page.evaluate(()=>fixture.calls)).toEqual([]);
  await page.evaluate(()=>fixture.hass.callService('climate','set_temperature',{entity_id:'climate.fixture_thermostat',temperature:71}));
  await page.clock.runFor(100);
  expect(await page.evaluate(()=>fixture.hass.states['climate.fixture_thermostat'].attributes.temperature)).toBe(71);
  expect(await page.evaluate(()=>fixture.calls.length)).toBe(1);
});

test('inert mapping getters cannot block ordinary dialog snapshots or run on open', async({page},info)=>{
  await page.evaluate(()=>{
    window.mappingGetterReads=0;
    const mapping={version:1,enabled:true,items:[],extra:{nested:['retained']}};
    Object.defineProperty(mapping.extra,'future',{enumerable:true,get(){window.mappingGetterReads++;throw Error('Inert getter must not run');}});
    fixture.cards[0].setConfig({...fixture.config,schema_version:1,mapped_controls:mapping});
  });
  for(const kind of ['overview','humidity','settings']){
    await page.evaluate(kind=>fixture.cards[0]._openDialog(kind),kind);
    await expect(card(page).getByRole('dialog')).toBeVisible();
    expect(await page.evaluate(()=>window.mappingGetterReads)).toBe(0);
    expect(await page.evaluate(()=>fixture.cards[0]._displayDraft.mapped_controls.extra.nested)).toEqual(['retained']);
    if(kind!=='overview'){
      await expect(card(page).locator('[data-export-unavailable]')).toBeVisible();
      await expect(card(page).locator('[data-copy-settings],[data-copy-humidity]')).toBeDisabled();
      if(kind==='settings'){
        if(await card(page).getByRole('dialog').locator('#advanced-export').getAttribute('open')===null)await card(page).getByRole('dialog').locator('#advanced-export > summary').click();
        const embedded=card(page).locator('[data-dialog-editor]');
        await embedded.getByLabel('Card name',{exact:true}).fill('Draft name');
        await embedded.getByLabel('Card name',{exact:true}).press('Tab');
        await expect(card(page).locator('[data-settings-export]')).toHaveValue('');
        await expect(card(page).locator('[data-settings-export]')).toBeDisabled();
        for(const width of [390,768,1440]){
          await page.setViewportSize({width,height:1000});
          await expect(card(page).locator('[data-export-unavailable]')).toBeVisible();
          const fits=await card(page).getByRole('dialog').evaluate(node=>node.scrollWidth<=node.clientWidth+1);
          expect(fits).toBe(true);
          await page.screenshot({path:info.outputPath(`incomplete-export-${width}.png`),fullPage:true});
        }
      } else {
        await page.evaluate(()=>{const input=fixture.cards[0]._dialogHost.shadowRoot.querySelector('[data-humidity-boundary="dry_below"]');input.value='25';input.dispatchEvent(new Event('input'));});
        await expect(card(page).locator('[data-copy-humidity]')).toBeDisabled();
      }
      await page.evaluate(()=>fixture.cards[0]._dialogHost.shadowRoot.querySelector('[data-copy-settings],[data-copy-humidity]').dispatchEvent(new MouseEvent('click')));
    }
    await page.evaluate(()=>{fixture.cards[0]._displayDraft.mapped_controls.extra.nested.push('draft');fixture.cards[0]._closeDialog();});
    expect(await page.evaluate(()=>fixture.cards[0].config.mapped_controls.extra.nested)).toEqual(['retained']);
  }
  expect(await calls(page)).toEqual([]);
  expect(await page.evaluate(()=>window.mappingGetterReads)).toBe(0);
  expect(await page.evaluate(()=>typeof Object.getOwnPropertyDescriptor(fixture.cards[0].config.mapped_controls.extra,'future').get)).toBe('function');
});
const field = (page,name) => editor(page).locator(`[data-field="${name}"]`);
const calls = page => page.evaluate(()=>fixture.calls);
async function reset(page,scenario='standard',config={}) {
  await page.evaluate(({scenario,config})=>fixture.reset(scenario,config),{scenario,config});
  await expect.poll(()=>page.evaluate(()=>fixture.cards[0]._registryStatus)).not.toBe('loading');
}
async function edit(page,name,value) { await field(page,name).fill(value); await field(page,name).press('Tab'); }
test.beforeEach(async({page})=>{page.runtimeErrors=[];page.on('pageerror',error=>page.runtimeErrors.push(error.message));await page.goto('/');await expect(increase(page)).toBeEnabled();});
test.afterEach(async({page})=>{expect(page.runtimeErrors).toEqual([]);});

test('picker, empty setup, editor, reopen and duplicate resource never dispatch',async({page})=>{
  await reset(page,'empty');
  await expect(card(page).getByText(/(?:Choose|Select) a climate entity/).first()).toBeVisible();
  await expect(editor(page).getByText(/No climate entities are available/)).toBeVisible();
  const stub=await page.evaluate(()=>customElements.get('thermal-intelligence-beta-card').getStubConfig({states:{}}));
  expect(stub.entity).toBe('');
  await page.evaluate(async()=>{await import('/dist/thermal-intelligence.js?duplicate');fixture.cards[0].setConfig(fixture.config);fixture.cards[0].hass=fixture.hass;});
  expect(await page.evaluate(()=>window.customCards.filter(row=>row.type==='thermal-intelligence-thermostat').length)).toBe(1);
  expect(await calls(page)).toEqual([]);
});

test('preview property and HA preview host both disable every command',async({page})=>{
  await page.locator('#preview').check();
  await expect(increase(page)).toBeDisabled();
  await page.evaluate(()=>fixture.cards[0]._temperature(23));
  await page.locator('#preview').uncheck();
  await expect(increase(page)).toBeEnabled();
  await page.evaluate(()=>{const host=document.createElement('hui-card-preview');fixture.cards[0].before(host);host.append(fixture.cards[0]);});
  await expect(increase(page)).toBeDisabled();
  await page.evaluate(()=>fixture.cards[0]._request('set_hvac_mode',{hvac_mode:'off'}));
  expect(await calls(page)).toEqual([]);
});

test('intentional target command retains target and distinguishes observation',async({page})=>{
  await page.evaluate(()=>fixture.behavior='accept');
  await increase(page).click();
  expect(await calls(page)).toEqual([{domain:'climate',service:'set_temperature',payload:{temperature:21.5,entity_id:'climate.fixture_thermostat'}}]);
  await expect(card(page).getByRole('status')).toContainText('accepted');
  await expect(card(page).locator('[data-request-status]')).toBeHidden();
  await expect(increase(page)).toBeDisabled();
  await expect(card(page).locator('.targets')).toHaveAttribute('aria-busy','true');
  await expect(card(page).locator('[data-target-edit]')).toHaveText('Pending');
  await page.evaluate(()=>fixture.apply(fixture.calls[0]));
  await expect(card(page).locator('.targets')).toHaveAttribute('aria-busy','false');
  await expect(card(page).locator('[data-target-edit]')).toBeHidden();
  expect(await calls(page)).toHaveLength(1);
  await expect(card(page).getByRole('status')).toContainText('observed');
  await expect(card(page).locator('[data-request-status]')).toBeHidden();
  await expect(card(page).getByRole('status')).toContainText('does not establish physical heating');
  await expect(increase(page)).toBeEnabled();
});

test('presets retain provider service values and never establish ownership',async({page})=>{
  await expand(page);await card(page).locator('[data-preset="frost"]').click();
  expect((await calls(page))[0]).toEqual({domain:'climate',service:'set_preset_mode',payload:{preset_mode:'frost',entity_id:'climate.fixture_thermostat'}});
  const details=await overview(page);
  const ownership=await openSection(details,'control');
  await expect(ownership.locator('.note')).toBeVisible();
  await expect(ownership).toContainText('do not establish ownership');
  await expect(details).not.toContainText('[object Object]');
  await expect(card(page).getByRole('combobox',{name:'Fan',exact:true})).toHaveCount(0);
});

test('live overview refresh preserves the disclosure and keyboard focus being inspected',async({page})=>{
  const details=await overview(page);const provider=await openSection(details,'provider');
  const summary=provider.locator('summary');await summary.focus();await expect(summary).toBeFocused();
  await page.evaluate(()=>{fixture.hass.states['sensor.fixture_humidity'].state='49';fixture.refresh();});
  await expect(provider).toHaveAttribute('open','');await expect(summary).toBeFocused();
  await expect(provider.getByText('Home Assistant climate',{exact:true})).toBeVisible();
  expect(await calls(page)).toEqual([]);
});

test('known VT cannot bypass unready gating with standard configuration',async({page})=>{
  await reset(page,'vt-unready',{adapter:'standard',telemetry:[]});
  await expect(increase(page)).toBeDisabled();
  await expect(card(page)).toContainText('Versatile Thermostat is not ready');
  await page.evaluate(()=>fixture.cards[0]._temperature(23));
  await expect(card(page)).toContainText('Heat requested');
  const details=await overview(page);
  const provider=await openSection(details,'provider');
  await expect(provider).toContainText('VT readiness restrictions remain active');
  const evidence=await openSection(details,'provider-details');
  await expect(evidence.getByText('disabled',{exact:true})).toBeVisible();
  await expect(evidence.getByText('unavailable',{exact:true}).first()).toBeVisible();
  expect(await calls(page)).toEqual([]);
});

test('VT lock icon follows reported state and lock scope without issuing commands',async({page})=>{
  await reset(page,'vt');
  const indicator=card(page).locator('[data-lock-state]');
  await expect(indicator).toHaveCount(0);
  await page.evaluate(()=>{Object.assign(fixture.hass.states['climate.fixture_thermostat'].attributes,{is_lock_configured:true,specific_states:{is_locked:false},lock_manager:{lock_users:true}});fixture.refresh();});
  await expect(indicator).toHaveAttribute('aria-label','VT unlocked');
  await expect(indicator.locator('ha-icon')).toHaveAttribute('icon','mdi:lock-open-variant-outline');
  await expect(increase(page)).toBeEnabled();
  await page.evaluate(()=>{fixture.hass.states['climate.fixture_thermostat'].attributes.specific_states.is_locked=true;fixture.refresh();});
  await expect(indicator).toHaveAttribute('aria-label','VT locked');
  await expect(indicator.locator('ha-icon')).toHaveAttribute('icon','mdi:lock-outline');
  await expect(card(page).locator('[data-request-status]')).toBeHidden();
  await expect(card(page).locator('.condition')).not.toContainText('locked');
  await expect(increase(page)).toBeDisabled();
  await expand(page);
  await expect(card(page).getByRole('combobox',{name:'HVAC mode',exact:true})).toBeDisabled();
  await indicator.click();
  await page.evaluate(()=>{fixture.hass.states['climate.fixture_thermostat'].attributes.lock_manager.lock_users=false;fixture.refresh();});
  await expect(indicator).toHaveAttribute('data-lock-state','locked');
  await expect(increase(page)).toBeEnabled();
  await page.evaluate(()=>{delete fixture.hass.states['climate.fixture_thermostat'].attributes.specific_states.is_locked;fixture.refresh();});
  await expect(indicator).toHaveAttribute('aria-label','VT lock state unknown');
  await expect(increase(page)).toBeDisabled();
  await page.evaluate(()=>{fixture.hass.connected=false;fixture.refresh();});
  await expect(indicator).toHaveAttribute('aria-label','VT lock state unavailable');
  await page.evaluate(()=>{fixture.hass.connected=true;fixture.hass.states['climate.fixture_thermostat'].attributes.specific_states.is_locked=false;fixture.refresh();});
  await expect(indicator).toHaveAttribute('aria-label','VT unlocked');
  await expect(increase(page)).toBeEnabled();
  expect(await calls(page)).toEqual([]);
});

test('window header and focused popup agree through live Open, Closed and unavailable states',async({page})=>{
  await reset(page,'standard',{telemetry:[{kind:'window',entity:'binary_sensor.fixture_window'}]});
  await page.evaluate(()=>{fixture.hass.states['binary_sensor.fixture_window']={state:'on',attributes:{}};fixture.refresh();});
  const button=card(page).getByRole('button',{name:'Window detection: Open',exact:true});
  await expect(button).toBeVisible();
  await expect(button.locator('ha-icon')).toHaveAttribute('icon','mdi:window-open-variant');
  await button.click();
  const dialog=card(page).getByRole('dialog');
  await expect(dialog.getByRole('heading',{name:'Window detection',exact:true})).toBeVisible();
  await expect(dialog.locator('dl > div').filter({hasText:'State'}).locator('dd')).toHaveText('Open');
  await expect(dialog.locator('dt').filter({hasText:'Unit'})).toHaveCount(0);
  await expect(dialog).toContainText('does not enable window protection');
  await page.evaluate(()=>{fixture.hass.states['binary_sensor.fixture_window'].state='off';fixture.refresh();});
  await expect(dialog.locator('dl > div').filter({hasText:'State'}).locator('dd')).toHaveText('Closed');
  await expect(card(page).getByRole('button',{name:'Window detection: Closed',exact:true}).locator('ha-icon')).toHaveAttribute('icon','mdi:window-closed-variant');
  await page.evaluate(()=>{fixture.hass.states['binary_sensor.fixture_window'].state='unavailable';fixture.refresh();});
  await expect(dialog.locator('dl > div').filter({hasText:'State'}).locator('dd')).toHaveText('unavailable');
  await expect(increase(page)).toBeEnabled();
  expect(await calls(page)).toEqual([]);
});

test('VT motion popup exposes input failure and recovers without a command',async({page})=>{
  await reset(page,'vt',{telemetry:[{kind:'motion',entity:'climate.fixture_thermostat',attribute:'motion_manager.motion_state'}]});
  await page.evaluate(()=>{Object.assign(fixture.hass.states['climate.fixture_thermostat'].attributes,{is_motion_configured:true,motion_manager:{motion_state:'on',motion_sensor_entity_id:'binary_sensor.fixture_motion'}});fixture.hass.states['binary_sensor.fixture_motion']={state:'on',attributes:{}};fixture.refresh();});
  await card(page).getByRole('button',{name:'Motion detection: Detected',exact:true}).click();
  const dialog=card(page).getByRole('dialog');
  await expect(dialog).toContainText('while Activity is selected');
  await page.evaluate(()=>{fixture.hass.states['binary_sensor.fixture_motion'].state='unavailable';fixture.refresh();});
  await expect(card(page).getByRole('button',{name:'Motion detection: Unavailable',exact:true})).toBeVisible();
  await expect(dialog).toContainText('retained detector state is not a current observation');
  await expect(increase(page)).toBeEnabled();
  await page.evaluate(()=>{fixture.hass.states['binary_sensor.fixture_motion'].state='off';fixture.hass.states['climate.fixture_thermostat'].attributes.motion_manager.motion_state='off';fixture.refresh();});
  await expect(dialog.locator('dl > div').filter({has:page.locator('dt').getByText('State',{exact:true})}).locator('dd')).toHaveText('Clear');
  expect(await calls(page)).toEqual([]);
});

async function lyricState(page, mode, temperature = null) {
  await page.evaluate(({ mode, temperature }) => {
    const id = fixture.config.entity;
    fixture.hass.entities = { [id]: { entity_id: id, platform: 'lyric' } };
    // Keep the simulated registry API consistent with the Lyric fixture.
    fixture.hass.callWS = async ({ entity_id }) => ({ entity_id, platform: 'lyric' });
    const state = fixture.hass.states[id];
    state.state = mode;
    Object.assign(state.attributes, {
      supported_features: 3, hvac_modes: ['off', 'heat', 'cool', 'heat_cool'], temperature,
      target_temp_low: temperature === null ? 19 : null, target_temp_high: temperature === null ? 24 : null,
      min_temp: 4.5, max_temp: 37,
    });
    fixture.refresh();
  }, { mode, temperature });
}

for (const [mode, width] of [['heat', 390], ['cool', 820], ['heat', 1440]]) {
  test(`Lyric ${mode} shows a read-only changeover range at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await lyricState(page, mode);
    await page.evaluate(() => fixture.configure(fixture.config));
    await expect(card(page).locator('.condition')).toContainText(/read.only/i);
    for (const [key, value] of [['target_temp_low', '19°C'], ['target_temp_high', '24°C']]) {
      await expect(target(page, key)).toHaveText(value);
      await expect(marker(page, key)).toBeDisabled();
      await expect(increase(page, key)).toBeDisabled();
      await expect(card(page).locator(`[data-adjust="${key}"][data-delta="-1"]`)).toBeDisabled();
    }
    const dialog = await overview(page);
    await expect(dialog.locator('.health')).toContainText(/read.only/i);
    await expect(dialog.locator('#section-provider')).toContainText(/read.only/i);
    const temps = await openSection(dialog, 'temperatures');
    await expect(temps).toContainText('19 °C');
    await expect(temps).toContainText('24 °C');
    await page.keyboard.press('Escape');
    await page.evaluate(() => {
      fixture.hass.connected = false;
      fixture.refresh();
      fixture.hass.connected = true;
      fixture.hass.connection = { connected: true, socket: {} };
      fixture.refresh();
    });
    await expect(marker(page, 'target_temp_high')).toBeDisabled();
    expect(await calls(page)).toEqual([]);
  });
}

test('Lyric retains its read-only explanation without valve data and rechecks a changed provider', async ({ page }) => {
  await lyricState(page, 'cool');
  await page.evaluate(() => {
    fixture.hass.states['sensor.fixture_valve'].state = 'unavailable';
    fixture.configure(fixture.config);
    fixture.refresh();
  });
  await expect(card(page)).toContainText('TRV unavailable');
  await expect(card(page).locator('.condition')).toContainText(/read.only/i);
  await page.evaluate(() => {
    const id = fixture.config.entity;
    fixture.hass.entities = { [id]: { entity_id: id, platform: 'generic_thermostat' } };
    fixture.refresh();
  });
  await expect(marker(page, 'target_temp_low')).toHaveCount(0);
  await expect(increase(page)).toBeDisabled();
  await page.evaluate(() => {
    fixture.hass.connection = { connected: true, socket: {} };
    fixture.hass.callWS = async ({ entity_id }) => ({ entity_id, platform: 'generic_thermostat' });
    fixture.hass.states[fixture.config.entity].attributes.temperature = 21;
    fixture.refresh();
  });
  await expect(increase(page)).toBeEnabled();
  expect(await calls(page)).toEqual([]);
});

for (const [initial, replacement] of [['lyric', 'generic_thermostat'], ['generic_thermostat', 'lyric']]) {
  for (const adapter of ['auto', 'standard']) {
    test(`Lyric conflict from ${initial} stays blocked through a missing row (${adapter})`, async ({ page }) => {
      await page.clock.install();
      await page.evaluate(({ initial, adapter }) => {
        const id = fixture.config.entity;
        fixture.configure({ ...fixture.config, adapter });
        fixture.hass.connection.socket = {};
        fixture.hass.entities = { [id]: { entity_id: id, platform: initial } };
        fixture.refresh();
        fixture.registryFailure = true;
      }, { initial, adapter });
      await expect(increase(page)).toBeEnabled();
      await marker(page).focus();
      await page.keyboard.down('ArrowUp');
      await expect(marker(page)).toHaveAttribute('aria-valuenow', '21.5');
      await page.evaluate(platform => {
        fixture.hass.entities[fixture.config.entity].platform = platform;
        fixture.refresh();
      }, replacement);
      await page.keyboard.up('ArrowUp');
      await expect(increase(page)).toBeDisabled();
      await page.evaluate(() => { fixture.hass.entities = {}; fixture.refresh(); });
      await expect(increase(page)).toBeDisabled();
      await page.evaluate(async () => {
        const card = fixture.cards[0];
        await card._temperature(22);
        await card._request('set_hvac_mode', { hvac_mode: 'off' });
      });
      expect(await calls(page)).toEqual([]);

      await page.clock.runFor(1000);
      await page.evaluate(platform => {
        fixture.hass.callWS = async ({ entity_id }) => ({ entity_id, platform });
        fixture.refresh();
      }, replacement);
      await expect(increase(page)).toBeEnabled();
      expect(await page.evaluate(() => fixture.cards[0].model().provider.evidence)).toContain(replacement);
      expect(await calls(page)).toEqual([]);
      await increase(page).click();
      expect(await calls(page)).toEqual([{ domain: 'climate', service: 'set_temperature',
        payload: { entity_id: 'climate.fixture_thermostat', temperature: 21.5 } }]);
    });
  }
}

test('Lyric conflict rejects a stale registry response and survives reconnect without fallback', async ({ page }) => {
  await page.evaluate(() => {
    const id = fixture.config.entity;
    fixture.hass.entities = { [id]: { entity_id: id, platform: 'generic_thermostat' } };
    fixture.configure({ ...fixture.config, adapter: 'standard' });
    fixture.hass.callWS = () => new Promise(resolve => { window.finishRegistry = resolve; });
    fixture.hass.entities = { [id]: { entity_id: id, platform: 'lyric' } };
    fixture.refresh();
  });
  await expect(increase(page)).toBeDisabled();
  await page.evaluate(() => {
    const id = fixture.config.entity;
    fixture.hass.entities = {};
    fixture.hass.connection.socket = {};
    fixture.hass.callWS = async () => { throw new Error('Registry unavailable'); };
    fixture.refresh();
    window.finishRegistry({ entity_id: id, platform: 'lyric' });
  });
  await expect(increase(page)).toBeDisabled();
  await page.evaluate(() => {
    const id = fixture.config.entity;
    fixture.hass.entities = { [id]: { entity_id: id, platform: 'lyric' } };
    fixture.hass.connection.socket = {};
    fixture.refresh();
  });
  // The new socket still cannot verify the disputed row while reads fail.
  await expect(increase(page)).toBeDisabled();
  await page.evaluate(() => {
    fixture.hass.connection.socket = {};
    fixture.hass.callWS = async ({ entity_id }) => ({ entity_id, platform: 'lyric' });
    fixture.refresh();
  });
  await expect(increase(page)).toBeEnabled();
  expect(await calls(page)).toEqual([]);
});

test('a Lyric lookup that disagrees with the frontend cannot authorise controls after the row disappears', async ({ page }) => {
  await page.evaluate(() => {
    const id = fixture.config.entity;
    fixture.hass.entities = { [id]: { entity_id: id, platform: 'lyric' } };
    fixture.refresh(); // The registry API still reports generic_thermostat.
  });
  await expect(increase(page)).toBeDisabled();
  await page.evaluate(() => { fixture.hass.entities = {}; fixture.refresh(); });
  await expect(increase(page)).toBeDisabled();
  expect(await calls(page)).toEqual([]);
});

test('a Lyric conflict survives adapter edits without disabling a different thermostat', async ({ page }) => {
  await page.evaluate(() => {
    const id = fixture.config.entity;
    fixture.hass.entities = { [id]: { entity_id: id, platform: 'lyric' } };
    fixture.registryFailure = true;
    fixture.refresh();
  });
  await expect(increase(page)).toBeDisabled();
  await page.evaluate(() => {
    fixture.configure({ ...fixture.config, adapter: 'standard' });
  });
  await expect(increase(page)).toBeDisabled();
  await page.evaluate(() => {
    fixture.hass.entities = {};
    fixture.configure({ ...fixture.config, entity: 'climate.fixture_secondary' });
  });
  await expect(increase(page)).toBeEnabled();
  await page.evaluate(() => fixture.configure({ ...fixture.config, entity: 'climate.fixture_thermostat' }));
  await expect(increase(page)).toBeDisabled();
  expect(await calls(page)).toEqual([]);
});

test('a second Lyric platform change retires an in-flight check without replaying a pending adjustment', async ({ page }) => {
  await page.evaluate(() => { fixture.behavior = 'pending'; });
  await increase(page).click();
  await page.evaluate(() => {
    const id = fixture.config.entity;
    fixture.hass.callWS = () => new Promise(resolve => { window.finishRegistry = resolve; });
    for (const platform of ['lyric', 'generic_thermostat', 'lyric']) {
      fixture.hass.entities = { [id]: { entity_id: id, platform } };
      fixture.refresh();
    }
    fixture.hass.entities = {};
    fixture.refresh();
    fixture.pending[0].resolve();
    window.finishRegistry({ entity_id: id, platform: 'lyric' });
  });
  await expect(increase(page)).toBeDisabled();
  expect(await page.evaluate(() => fixture.cards[0].model().ready)).toBe(false);
  expect(await calls(page)).toHaveLength(1);
});

for (const change of ['removed', 'replaced in place']) {
  test(`an initial read failure cannot verify a generic row that was ${change}`, async ({ page }) => {
    await page.clock.install();
    await page.evaluate(change => {
      const id = fixture.config.entity;
      fixture.hass.callWS = () => new Promise((_, reject) => { window.failRead = reject; });
      fixture.hass.connection.socket = {};
      fixture.refresh();
      fixture.hass.entities = { [id]: { entity_id: id, platform: 'generic_thermostat' } };
      fixture.refresh();
      if (change === 'removed') {
        fixture.hass.entities = {};
        fixture.refresh();
      } else fixture.hass.entities[id].platform = 'lyric';
      window.failRead(new Error('Unavailable'));
    }, change);
    await page.evaluate(() => {
      fixture.hass.entities = {};
      fixture.refresh();
      return fixture.cards[0]._temperature(22);
    });
    expect(await calls(page)).toEqual([]);
    await expect(increase(page)).toBeDisabled();
    await page.clock.runFor(1000);
    await page.evaluate(() => {
      fixture.hass.callWS = async ({ entity_id }) => ({ entity_id, platform: 'lyric' });
      fixture.refresh();
    });
    await expect(increase(page)).toBeEnabled();
    expect(await page.evaluate(() => fixture.cards[0].model().provider.evidence)).toContain('lyric');
    expect(await calls(page)).toEqual([]);
  });
}

for (const scenario of ['failed', 'late', 'reconnect']) {
  test(`Lyric evidence arriving during a ${scenario} lookup prevents generic range commands`, async ({ page }) => {
    await page.clock.install();
    await page.evaluate(scenario => {
      const id = fixture.config.entity;
      if (scenario === 'reconnect') {
        fixture.registryFailure = true;
        fixture.hass.entities = { [id]: { entity_id: id, platform: 'lyric' } };
        fixture.refresh();
      }
      fixture.hass.entities = {};
      fixture.hass.connection.socket = {};
      window.reads = [];
      fixture.hass.callWS = () => new Promise((resolve, reject) => window.reads.push({ resolve, reject }));
      Object.assign(fixture.hass.states[id].attributes, {
        supported_features: 2, temperature: null, target_temp_low: 19, target_temp_high: 24,
      });
      fixture.configure({ ...fixture.config, adapter: scenario === 'failed' ? 'standard' : 'auto' });
      fixture.hass.entities = { [id]: { entity_id: id, platform: 'lyric' } };
      fixture.refresh();
      if (scenario === 'failed') window.reads[0].reject(new Error('Registry unavailable'));
      else {
        fixture.hass.entities = {};
        fixture.refresh();
        window.reads[0].resolve({ entity_id: id, platform: 'generic_thermostat' });
      }
    }, scenario);
    await page.evaluate(() => fixture.cards[0]._temperature(20, 'target_temp_low'));
    expect(await calls(page)).toEqual([]);
    if (scenario === 'failed') {
      await expect(increase(page, 'target_temp_low')).toHaveCount(0);
      expect(await page.evaluate(() => fixture.cards[0].model().provider.evidence)).toContain('lyric');
      return;
    }
    await expect(increase(page, 'target_temp_low')).toBeDisabled();
    expect(await page.evaluate(() => fixture.cards[0].model().ready)).toBe(false);
    // Reconnect requires fresh proof, so removal supersedes its read
    // immediately. A tentative label on first load uses the normal backoff.
    expect(await page.evaluate(() => window.reads.length)).toBe(scenario === 'reconnect' ? 2 : 1);
    await page.clock.runFor(1000);
    await page.evaluate(() => fixture.refresh());
    expect(await page.evaluate(() => window.reads.length)).toBe(2);
    await expect(increase(page, 'target_temp_low')).toBeDisabled();
    await page.evaluate(() => window.reads[1].resolve({
      entity_id: fixture.config.entity, platform: 'generic_thermostat',
    }));
    await expect(increase(page, 'target_temp_low')).toBeEnabled();
    expect(await calls(page)).toEqual([]);
    await increase(page, 'target_temp_low').click();
    expect(await calls(page)).toEqual([{ domain: 'climate', service: 'set_temperature',
      payload: { entity_id: 'climate.fixture_thermostat', target_temp_low: 19.5, target_temp_high: 24 } }]);
  });
}

test('a matching Lyric row alone cannot restore controls after a name edit', async ({ page }) => {
  await lyricState(page, 'heat', 20);
  await expect(increase(page)).toBeEnabled();
  await page.evaluate(() => {
    fixture.hass.callWS = async () => { throw new Error('Offline'); };
    fixture.configure({ ...fixture.config, name: 'Edited' });
    fixture.refresh();
    return fixture.cards[0]._temperature(21);
  });
  expect(await calls(page)).toEqual([]);
  await expect(increase(page)).toBeDisabled();
});

for (const timing of ['before the read', 'during the read', 'after failure']) {
  test(`Lyric edits require fresh proof when a generic row arrives ${timing}`, async ({ page }) => {
    await page.clock.install();
    await lyricState(page, 'heat');
    await expect(card(page).locator('.condition')).toContainText(/read.only/i);
    await page.evaluate(timing => {
      const id = fixture.config.entity;
      fixture.hass.states[id].attributes.supported_features = 2;
      const generic = { [id]: { entity_id: id, platform: 'generic_thermostat' } };
      fixture.hass.entities = timing === 'before the read' ? generic : {};
      fixture.hass.callWS = () => new Promise((_, reject) => { window.rejectLookup = reject; });
      fixture.configure({ ...fixture.config, adapter: 'standard' });
      if (timing === 'during the read') { fixture.hass.entities = generic; fixture.refresh(); }
      window.rejectLookup(new Error('Offline'));
    }, timing);
    await page.evaluate(() => {
      const id = fixture.config.entity;
      fixture.hass.entities = { [id]: { entity_id: id, platform: 'generic_thermostat' } };
      fixture.refresh();
      return fixture.cards[0]._temperature(20, 'target_temp_low');
    });
    expect(await calls(page)).toEqual([]);
    await expect(increase(page, 'target_temp_low')).toBeDisabled();
    await page.clock.runFor(1000);
    await page.evaluate(() => {
      fixture.hass.callWS = async ({ entity_id }) => ({ entity_id, platform: 'generic_thermostat' });
      fixture.refresh();
    });
    await expect(increase(page, 'target_temp_low')).toBeEnabled();
    expect(await calls(page)).toEqual([]);
    await increase(page, 'target_temp_low').click();
    expect(await calls(page)).toEqual([{ domain: 'climate', service: 'set_temperature',
      payload: { entity_id: 'climate.fixture_thermostat', target_temp_low: 19.5, target_temp_high: 24 } }]);
  });
}

for (const interruption of ['edit', 'reattach']) {
  for (const removal of ['before', 'after']) {
    test(`standard range recovers when a provisional Lyric row vanishes ${removal} ${interruption}`, async ({ page }) => {
      await page.evaluate(({ interruption, removal }) => {
        const id = fixture.config.entity;
        Object.assign(fixture.hass.states[id].attributes, {
          supported_features: 2, temperature: null, target_temp_low: 19, target_temp_high: 24,
        });
        window.reads = [];
        fixture.hass.callWS = () => new Promise(resolve => window.reads.push(resolve));
        fixture.hass.connection.socket = {};
        fixture.refresh();
        fixture.hass.entities = { [id]: { entity_id: id, platform: 'lyric' } };
        fixture.refresh();
        if (removal === 'before') { fixture.hass.entities = {}; fixture.refresh(); }
        if (interruption === 'edit') fixture.configure({ ...fixture.config, name: 'Edited' });
        else {
          const card = fixture.cards[0], parent = card.parentNode;
          card.remove();
          parent.append(card);
        }
        if (removal === 'after') { fixture.hass.entities = {}; fixture.refresh(); }
        window.reads[0]({ entity_id: id, platform: 'lyric' });
      }, { interruption, removal });
      await expect(increase(page, 'target_temp_low')).toBeDisabled();
      await page.evaluate(() => window.reads[1]({ entity_id: fixture.config.entity, platform: 'generic_thermostat' }));
      await expect(increase(page, 'target_temp_low')).toBeEnabled();
      expect(await calls(page)).toEqual([]);
      await increase(page, 'target_temp_low').click();
      expect(await calls(page)).toEqual([{ domain: 'climate', service: 'set_temperature',
        payload: { entity_id: 'climate.fixture_thermostat', target_temp_low: 19.5, target_temp_high: 24 } }]);
    });
  }
}

test('a failed lookup after editing a Lyric card cannot relax its target rules', async ({ page }) => {
  await lyricState(page, 'heat', 20);
  await expect(increase(page)).toBeEnabled();
  await page.evaluate(() => {
    fixture.hass.entities = {};
    fixture.hass.callWS = async () => { throw new Error('Registry unavailable'); };
    fixture.configure({ ...fixture.config, adapter: 'standard' });
  });
  await expect(increase(page)).toBeDisabled();
  expect(await calls(page)).toEqual([]);
});

for (const platform of ['generic_thermostat', 'lyric']) {
  for (const guard of ['unready', 'locked']) {
    test(`an in-flight VT reply keeps ${guard} controls blocked after a ${platform} row`, async ({ page }) => {
      await page.evaluate(({ platform, guard }) => {
        const id = fixture.config.entity;
        Object.assign(fixture.hass.states[id].attributes, {
          is_ready: guard === 'locked', is_lock_configured: true,
          specific_states: { is_locked: guard === 'locked' }, lock_manager: { lock_users: true },
        });
        fixture.hass.callWS = () => new Promise(resolve => { window.finishRegistry = resolve; });
        fixture.configure({ ...fixture.config, adapter: 'standard' });
        fixture.hass.entities = { [id]: { entity_id: id, platform } };
        fixture.refresh();
      }, { platform, guard });
      await expect(increase(page)).toBeDisabled();
      await page.evaluate(() => window.finishRegistry({ entity_id: fixture.config.entity, platform: 'versatile_thermostat' }));
      await expect(increase(page)).toBeDisabled();
      expect(await page.evaluate(() => fixture.cards[0].model().provider.kind)).toBe('vtherm');
      await page.evaluate(async () => {
        const card = fixture.cards[0];
        await card._temperature(22);
        await card._request('set_hvac_mode', { hvac_mode: 'off' });
        fixture.hass.entities[fixture.config.entity].platform = 'versatile_thermostat';
        fixture.refresh();
      });
      await expect(increase(page)).toBeDisabled();
      expect(await calls(page)).toEqual([]);
    });
  }
}

test('new VT evidence retires an already verified generic thermostat before dispatch', async ({ page }) => {
  await page.evaluate(() => {
    const id = fixture.config.entity;
    fixture.hass.states[id].attributes.is_ready = false;
    fixture.hass.entities = { [id]: { entity_id: id, platform: 'versatile_thermostat' } };
    return fixture.cards[0]._temperature(22);
  });
  expect(await calls(page)).toEqual([]);
  await page.evaluate(() => fixture.refresh());
  await expect(increase(page)).toBeDisabled();
  await page.evaluate(() => {
    fixture.hass.entities = {};
    fixture.refresh();
    return fixture.cards[0]._temperature(22);
  });
  await expect(increase(page)).toBeDisabled();
  expect(await calls(page)).toEqual([]);
});

for (const reset of ['configuration', 'reattach', 'in-place edit', 'in-place reattach']) {
  test(`${reset} cannot promote a generic display row during a pending VT lookup`, async ({ page }) => {
    await page.evaluate(reset => {
      const id = fixture.config.entity;
      fixture.hass.states[id].attributes.is_ready = false;
      window.reads = [];
      fixture.hass.callWS = () => new Promise(resolve => window.reads.push(resolve));
      fixture.hass.connection.socket = {};
      fixture.refresh();
      fixture.hass.entities = { [id]: { entity_id: id, platform: 'generic_thermostat' } };
      if (!reset.startsWith('in-place')) fixture.refresh();
      if (!reset.endsWith('reattach')) fixture.configure({ ...fixture.config, name: 'Edited' });
      else {
        const card = fixture.cards[0], parent = card.parentNode;
        card.remove();
        parent.append(card);
      }
      window.reads[0]({ entity_id: id, platform: 'generic_thermostat' });
    }, reset);
    await expect(increase(page)).toBeDisabled();
    await page.evaluate(() => {
      const id = fixture.config.entity;
      fixture.hass.entities = {};
      fixture.refresh();
      window.reads[1]({ entity_id: id, platform: 'versatile_thermostat' });
    });
    await expect(increase(page)).toBeDisabled();
    await page.evaluate(() => fixture.cards[0]._temperature(22));
    expect(await calls(page)).toEqual([]);
    expect(await page.evaluate(() => fixture.cards[0].model().provider.kind)).toBe('vtherm');
    await page.evaluate(() => {
      fixture.hass.states[fixture.config.entity].attributes.is_ready = true;
      fixture.refresh();
    });
    await expect(increase(page)).toBeEnabled();
    expect(await calls(page)).toEqual([]);
    await increase(page).click();
    expect(await calls(page)).toHaveLength(1);
  });
}

for (const outcome of ['late generic', 'failed']) {
  test(`a VT row changed in place survives a ${outcome} lookup and later omission`, async ({ page }) => {
    await page.evaluate(outcome => {
      const id = fixture.config.entity;
      fixture.hass.states[id].attributes.is_ready = false;
      fixture.hass.callWS = () => new Promise((resolve, reject) => { window.lookup = { resolve, reject }; });
      fixture.hass.connection.socket = {};
      fixture.refresh();
      fixture.hass.entities = { [id]: { entity_id: id, platform: 'generic_thermostat' } };
      fixture.refresh();
      fixture.hass.entities[id].platform = 'versatile_thermostat';
      if (outcome === 'failed') window.lookup.reject(new Error('Registry unavailable'));
      else window.lookup.resolve({ entity_id: id, platform: 'generic_thermostat' });
    }, outcome);
    await page.evaluate(() => { fixture.hass.entities = {}; fixture.refresh(); });
    await expect(increase(page)).toBeDisabled();
    expect(await page.evaluate(() => fixture.cards[0].model().provider.kind)).toBe('vtherm');
    expect(await calls(page)).toEqual([]);
  });
}

for (const [prior, adapter] of [['pending', 'auto'], ['observed', 'auto'], ['pending', 'standard'], ['observed', 'standard']]) {
  test(`a ready VT replacement cannot inherit ${prior} feedback from ${adapter}`, async ({ page }) => {
    if (adapter === 'standard') {
      await page.evaluate(() => {
        fixture.registryFailure = true;
        fixture.configure({ ...fixture.config, adapter: 'standard' });
      });
      await expect(increase(page)).toBeEnabled();
    }
    await page.evaluate(prior => { fixture.behavior = prior === 'pending' ? 'pending' : 'observe'; }, prior);
    await increase(page).click();
    const phase = () => page.evaluate(() => fixture.cards[0]._coordinator.presentationStatus.phase);
    await expect.poll(phase).toBe(prior);
    await page.evaluate(prior => {
      const id = fixture.config.entity;
      fixture.hass.entities = { [id]: { entity_id: id, platform: 'versatile_thermostat' } };
      fixture.hass.states[id].attributes.is_ready = true;
      fixture.apply(fixture.calls[0]);
      if (prior === 'pending') fixture.pending[0].resolve();
    }, prior);
    await expect(increase(page)).toBeEnabled();
    expect(['pending', 'observed']).not.toContain(await phase());
    expect(await calls(page)).toHaveLength(1);
  });
}

test('a VT row received during a lookup retains readiness restrictions after a late generic reply', async ({ page }) => {
  await page.evaluate(() => {
    const id = fixture.config.entity;
    fixture.hass.states[id].attributes.is_ready = false;
    fixture.hass.callWS = () => new Promise(resolve => { window.finishRegistry = resolve; });
    fixture.hass.connection.socket = {};
    fixture.refresh();
    fixture.hass.entities = { [id]: { entity_id: id, platform: 'versatile_thermostat' } };
    fixture.refresh();
    window.finishRegistry({ entity_id: id, platform: 'generic_thermostat' });
  });
  await expect(increase(page)).toBeDisabled();
  expect(await page.evaluate(() => fixture.cards[0].model().provider.kind)).toBe('vtherm');
  expect(await calls(page)).toEqual([]);
});

for (const mode of ['heat', 'cool']) {
  test(`verified Lyric in ${mode} rechecks an omitted platform before a standard range edit`, async ({ page }) => {
    await lyricState(page, mode, 20);
    await expect(increase(page)).toBeEnabled();
    await marker(page).focus();
    await page.keyboard.down('ArrowUp');
    await page.evaluate(() => {
      const id = fixture.config.entity;
      window.reads = [];
      fixture.hass.callWS = () => new Promise(resolve => window.reads.push(resolve));
      delete fixture.hass.entities[id].platform;
      Object.assign(fixture.hass.states[id].attributes, {
        supported_features: 2, temperature: null, target_temp_low: 19, target_temp_high: 24,
      });
      fixture.refresh();
      fixture.refresh();
    });
    await page.keyboard.up('ArrowUp');
    expect(await page.evaluate(() => window.reads.length)).toBe(1);
    await page.evaluate(() => fixture.cards[0]._temperature(20, 'target_temp_low'));
    expect(await calls(page)).toEqual([]);
    await page.evaluate(() => window.reads[0]({ entity_id: fixture.config.entity, platform: 'generic_thermostat' }));
    await expect(increase(page, 'target_temp_low')).toBeEnabled();
    expect(await calls(page)).toEqual([]);
    await increase(page, 'target_temp_low').click();
    expect(await calls(page)).toEqual([{ domain: 'climate', service: 'set_temperature',
      payload: { entity_id: 'climate.fixture_thermostat', target_temp_low: 19.5, target_temp_high: 24 } }]);
  });
}

test('a partial Lyric row is rechecked on changed target support, not telemetry or repeated renders', async ({ page }) => {
  await lyricState(page, 'cool', 20);
  await page.evaluate(() => {
    const id = fixture.config.entity;
    window.reads = 0;
    fixture.hass.callWS = async ({ entity_id }) => ({ entity_id, platform: ++window.reads === 1 ? 'lyric' : 'generic_thermostat' });
    fixture.hass.entities = { [id]: { entity_id: id } };
    fixture.refresh();
  });
  await expect(increase(page)).toBeEnabled();
  await page.evaluate(() => {
    const id = fixture.config.entity;
    for (let i = 0; i < 5; i++) {
      fixture.hass.entities[id] = { entity_id: id };
      fixture.hass.states[id].attributes.current_temperature = 18 + i;
      fixture.refresh();
    }
  });
  expect(await page.evaluate(() => window.reads)).toBe(1);
  await page.evaluate(() => {
    Object.assign(fixture.hass.states[fixture.config.entity].attributes, {
      supported_features: 2, temperature: null, target_temp_low: 19, target_temp_high: 24,
    });
    fixture.refresh();
  });
  await expect(increase(page, 'target_temp_high')).toBeEnabled();
  expect(await page.evaluate(() => window.reads)).toBe(2);
  expect(await calls(page)).toEqual([]);
});

for (const scenario of [
  'late acknowledgement', 'early acknowledgement', 'late state', 'acknowledged during lookup',
  'different device', 'different provider', 'changed row', 'failed read', 'unavailable', 'reconnect', 'timeout',
  'wrong state entity', 'stale report', 'contradictory report', 'late VT', 'late unavailability',
  'late session change', 'late identifier change', 'conflicting timestamps during lookup',
  'restored platform', 'restored during lookup', 'restored in place', 'different restored row', 'vanished row',
  'restored with verified device', 'conflicting restored device', 'different restored targets',
  'later target change', 'in-place target change', 'later target and device change', 'later unsupported mode',
]) {
  test(`Lyric target check during a mode request with ${scenario}`, async ({ page }) => {
    await page.clock.install();
    await page.evaluate(() => {
      const id = fixture.config.entity;
      fixture.hass.entities = { [id]: { entity_id: id, config_entry_id: 'first' } };
      fixture.hass.connection.socket = {};
      fixture.behavior = 'pending';
      window.verifiedLyric = { entity_id: id, platform: 'lyric', device_id: 'one', config_entry_id: 'first' };
      fixture.hass.callWS = async () => ({ ...window.verifiedLyric });
      fixture.refresh();
    });
    await expand(page);
    const selector = card(page).locator('[data-choice="hvac_mode"]');
    await selector.selectOption('off');
    const phase = () => page.evaluate(() => fixture.cards[0]._coordinator.status.phase);
    if (scenario === 'early acknowledgement') await page.evaluate(() => fixture.pending[0].resolve());
    await page.evaluate(scenario => {
      fixture.hass.callWS = () => new Promise((resolve, reject) => { window.lookup = { resolve, reject }; });
      fixture.hass.states[fixture.config.entity].attributes.supported_features |= 2;
      if (scenario === 'late state') fixture.refresh();
      else fixture.apply(fixture.calls[0]);
    }, scenario);
    await expect(selector).toBeDisabled();
    expect(await phase()).toBe(scenario === 'early acknowledgement' ? 'accepted' : 'pending');
    if (scenario === 'acknowledged during lookup') {
      await page.evaluate(() => fixture.pending[0].resolve());
      expect(await phase()).toBe('accepted');
    }
    if (scenario === 'timeout') await page.clock.runFor(10001);
    await page.evaluate(scenario => {
      const id = fixture.config.entity;
      const reply = { ...window.verifiedLyric };
      if (scenario === 'restored during lookup') fixture.hass.entities[id].platform = 'lyric';
      if (scenario === 'different device') reply.device_id = 'two';
      if (scenario === 'different provider') reply.platform = 'generic_thermostat';
      if (scenario === 'changed row') fixture.hass.entities[id].config_entry_id = 'other';
      if (scenario === 'unavailable') fixture.hass.states[id].state = 'unavailable';
      if (scenario === 'conflicting timestamps during lookup') {
        const off = fixture.hass.states[id];
        fixture.hass.states[id] = { ...off, state: 'heat' };
        fixture.refresh();
        fixture.hass.states[id] = off;
      }
      if (scenario === 'reconnect') fixture.hass.connection.socket = {};
      fixture.refresh();
      // The shared state can change in place before a registry promise resolves.
      const current = fixture.hass.states[id];
      if (scenario === 'wrong state entity') fixture.hass.states[id] = { ...current, entity_id: 'climate.other' };
      if (scenario === 'stale report') fixture.hass.states[id] = { ...current, last_updated: '2000-01-01T00:00:00Z' };
      if (scenario === 'failed read') window.lookup.reject(new Error('Unavailable'));
      else window.lookup.resolve(reply);
    }, scenario);
    if (scenario === 'late state') await page.evaluate(() => fixture.apply(fixture.calls[0]));
    await page.evaluate(scenario => {
      const id = fixture.config.entity;
      if (scenario === 'contradictory report') {
        fixture.hass.states[id] = { ...fixture.hass.states[id], state: 'heat' };
        fixture.refresh();
      }
      if (scenario.includes('restored device') || scenario === 'restored with verified device' || scenario === 'different restored targets') {
        fixture.hass.entities[id] = { ...window.verifiedLyric };
        if (scenario === 'conflicting restored device') fixture.hass.entities[id].device_id = 'other';
        if (scenario === 'different restored targets') fixture.hass.states[id].attributes.supported_features ^= 2;
        fixture.refresh();
      }
      if (['later target change', 'in-place target change', 'later target and device change', 'later unsupported mode'].includes(scenario)) {
        fixture.hass.entities[id] = { ...window.verifiedLyric };
        fixture.refresh();
        const attrs = fixture.hass.states[id].attributes;
        attrs.supported_features ^= 2;
        if (scenario === 'later target and device change') fixture.hass.entities[id].device_id = 'other';
        if (scenario === 'later unsupported mode') attrs.hvac_modes = ['heat', 'cool'];
        if (scenario !== 'in-place target change') fixture.refresh();
      }
      if (scenario === 'restored platform' || scenario === 'restored in place' || scenario === 'different restored row') {
        fixture.hass.entities[id].platform = 'lyric';
        if (scenario === 'different restored row') fixture.hass.entities[id].config_entry_id = 'other';
        if (scenario !== 'restored in place') fixture.refresh();
      }
      if (scenario === 'vanished row') delete fixture.hass.entities[id];
      if (scenario === 'late session change') fixture.hass.connection.socket = {};
      if (scenario === 'late identifier change') fixture.hass.entities[id].config_entry_id = 'other';
      if (scenario === 'late VT') fixture.hass.entities[id].platform = 'versatile_thermostat';
      if (scenario === 'late unavailability') fixture.hass.states[id].state = 'unavailable';
      fixture.pending[0].resolve();
    }, scenario);
    const verified = ['early acknowledgement', 'late acknowledgement', 'acknowledged during lookup', 'late state',
      'restored platform', 'restored during lookup', 'restored in place', 'restored with verified device',
      'different restored targets', 'later target change', 'in-place target change'].includes(scenario);
    expect(await phase()).toBe(verified ? 'observed' : 'uncertain');
    if (verified) await expect(card(page).getByRole('status')).toContainText('Setting observed');
    expect(await calls(page)).toEqual([{ domain:'climate', service:'set_hvac_mode', payload:{ entity_id:'climate.fixture_thermostat', hvac_mode:'off' } }]);
    if (scenario === 'early acknowledgement') {
      await page.evaluate(() => {
        const id = fixture.config.entity;
        fixture.hass.entities[id] = { ...window.verifiedLyric, config_entry_id:'other' };
        fixture.refresh();
      });
      expect(await page.evaluate(() => fixture.cards[0]._coordinator.presentationStatus.phase)).toBe('idle');
    }
    if (scenario === 'restored platform') {
      await selector.selectOption('heat');
      await page.evaluate(() => {
        fixture.hass.states[fixture.config.entity].attributes.supported_features ^= 2;
        fixture.apply(fixture.calls[1]);
        fixture.pending[1].resolve();
      });
      expect(await phase()).toBe('observed');
      expect((await calls(page)).map(call => call.payload.hvac_mode)).toEqual(['off', 'heat']);
    }
  });
}

for (const mode of ['heat', 'cool', 'heat_cool']) {
  for (const scenario of ['ack first', 'report first', 'recheck', 'other preset', 'different target', 'different device']) {
    test(`Lyric hold during temperature confirmation in ${mode} (${scenario})`, async ({ page }) => {
      await page.clock.install();
      await page.evaluate(({ mode, scenario }) => {
        if (mode === 'heat_cool') fixture.reset('range');
        const id = fixture.config.entity, h = fixture.hass, state = h.states[id];
        state.state = mode;
        state.attributes.hvac_modes = ['heat', 'cool', 'heat_cool', 'off'];
        state.attributes.preset_modes = ['NoHold', 'TemporaryHold', 'PermanentHold'];
        state.attributes.preset_mode = 'NoHold';
        if (mode === 'heat_cool') state.attributes.temperature = null;
        window.row = { entity_id: id, id: 'thermostat', platform: 'lyric', device_id: 'device' };
        h.entities = { [id]: scenario === 'recheck' ? { entity_id: id, id: 'thermostat' } : { ...window.row } };
        h.connection.socket = {};
        h.callWS = async () => ({ ...window.row });
        fixture.behavior = 'pending';
        fixture.refresh();
      }, { mode, scenario });
      await increase(page, mode === 'heat_cool' ? 'target_temp_low' : 'temperature').click();
      const phase = () => page.evaluate(() => fixture.cards[0]._coordinator.status.phase);
      const acknowledge = () => page.evaluate(() => fixture.pending[0].resolve());
      if (scenario === 'ack first') await acknowledge();
      await page.evaluate(({ scenario, mode }) => {
        const id = fixture.config.entity, h = fixture.hass;
        if (scenario === 'recheck') {
          h.callWS = () => new Promise(resolve => { window.prove = () => resolve({ ...window.row }); });
          h.states[id].attributes.supported_features ^= mode === 'heat_cool' ? 1 : 2;
        }
        if (scenario === 'different device') h.entities[id].device_id = 'replacement';
        const payload = { ...fixture.calls[0].payload, preset_mode: scenario === 'other preset' ? 'PermanentHold' : 'TemporaryHold' };
        if (scenario === 'different target') payload[mode === 'heat_cool' ? 'target_temp_high' : 'temperature'] = 23;
        fixture.apply({ payload });
      }, { scenario, mode });
      if (scenario !== 'ack first') {
        expect(await phase()).not.toBe('observed');
        await acknowledge();
      }
      if (scenario === 'recheck') {
        expect(await phase()).toBe('accepted');
        await page.evaluate(() => window.prove());
      }
      if (scenario === 'different target') await page.clock.fastForward(10001);
      const matches = ['ack first', 'report first', 'recheck'].includes(scenario);
      expect(await phase()).toBe(matches ? 'observed' : 'uncertain');
      const values = mode === 'heat_cool' ? { target_temp_low:19.5, target_temp_high:24 } : { temperature:21.5 };
      expect(await calls(page)).toEqual([{ domain:'climate', service:'set_temperature', payload:{ entity_id:'climate.fixture_thermostat', ...values } }]);
    });
  }
}

for (const scenario of [
  'early acknowledgement', 'late acknowledgement', 'late report', 'cool', 'Fahrenheit', 'range', 'second check',
  'mode change', 'changed preset', 'lost single target', 'changed unit', 'changed step', 'changed limits',
  'late unit change', 'other device', 'other provider', 'missing report', 'reconnect', 'expired', 'contradiction',
]) {
  test(`Lyric target check during a temperature request with ${scenario}`, async ({ page }) => {
    await page.clock.install();
    await page.evaluate(scenario => {
      if (scenario === 'Fahrenheit') fixture.reset('fahrenheit');
      const entity_id = fixture.config.entity, state = fixture.hass.states[entity_id];
      if (scenario === 'cool') state.state = 'cool';
      if (scenario === 'range') {
        state.state = 'heat_cool';
        Object.assign(state.attributes, { temperature:null, target_temp_low:19, target_temp_high:24, supported_features:2 });
      }
      fixture.hass.entities = { [entity_id]: { entity_id, id:'thermostat' } };
      fixture.hass.connection.socket = {};
      window.lyric = { entity_id, id:'thermostat', platform:'lyric', device_id:'device' };
      fixture.hass.callWS = async () => ({ ...window.lyric });
      fixture.behavior = 'pending';
      fixture.refresh();
    }, scenario);
    const adjust = increase(page, scenario === 'range' ? 'target_temp_low' : 'temperature');
    await adjust.click();
    const phase = () => page.evaluate(() => fixture.cards[0]._coordinator.status.phase);
    const acknowledge = () => page.evaluate(() => fixture.pending[0].resolve());
    if (scenario === 'early acknowledgement') await acknowledge();
    await page.evaluate(scenario => {
      const state = fixture.hass.states[fixture.config.entity], attrs = state.attributes;
      window.lookups = [];
      fixture.hass.callWS = () => new Promise(resolve => window.lookups.push(resolve));
      attrs.supported_features ^= scenario === 'range' ? 1 : 2;
      if (scenario === 'changed unit') fixture.hass.config.unit_system.temperature = '°F';
      if (scenario === 'changed limits') attrs.max_temp++;
      if (scenario === 'changed step') attrs.target_temp_step = 0.25;
      if (scenario === 'mode change') state.state = 'cool';
      if (scenario === 'changed preset') attrs.preset_mode = 'eco';
      if (scenario === 'lost single target') attrs.supported_features = 2;
      if (scenario === 'second check') { fixture.refresh(); attrs.supported_features ^= 2; }
      if (['late report', 'missing report'].includes(scenario)) fixture.refresh();
      else fixture.apply(fixture.calls[0]);
    }, scenario);
    if (scenario === 'lost single target') await expect(adjust).toHaveCount(0);
    else await expect(adjust).toBeDisabled();
    expect(await phase()).not.toBe('observed');
    if (scenario === 'expired') await page.clock.fastForward(10001);
    await page.evaluate(scenario => {
      if (scenario === 'reconnect') { fixture.hass.connection.socket = {}; fixture.refresh(); }
      const reply = { ...window.lyric };
      if (scenario === 'other device') reply.device_id = 'another';
      if (scenario === 'other provider') reply.platform = 'generic_thermostat';
      window.lookups[0](reply);
    }, scenario);
    if (scenario === 'second check') {
      await expect(adjust).toBeDisabled();
      await page.evaluate(() => window.lookups[1]({ ...window.lyric }));
    }
    await page.evaluate(scenario => {
      if (scenario === 'late report') fixture.apply(fixture.calls[0]);
      if (scenario === 'late unit change') fixture.hass.config.unit_system.temperature = '°F';
      if (scenario === 'contradiction') fixture.apply({ payload:{entity_id:fixture.config.entity, temperature:19} });
    }, scenario);
    if (scenario !== 'early acknowledgement') await acknowledge();
    if (['missing report', 'contradiction'].includes(scenario)) await page.clock.fastForward(10001);
    const valid = ['early acknowledgement', 'late acknowledgement', 'late report', 'cool', 'Fahrenheit', 'range', 'second check'].includes(scenario);
    expect(await phase()).toBe(valid ? 'observed' : 'uncertain');
    const values = scenario === 'range' ? { target_temp_low:19.5, target_temp_high:24 } : { temperature:scenario === 'Fahrenheit' ? 71 : 21.5 };
    expect(await calls(page)).toEqual([{ domain:'climate', service:'set_temperature', payload:{ entity_id:'climate.fixture_thermostat', ...values } }]);
  });
}

for (const change of ['none', 'same timestamp', 'untimed match', 'untimed contradiction', 'wrong entity',
  'unit', 'connection', 'user', 'disconnected']) {
  test(`Lyric late acknowledgement on a complete row after ${change}`, async ({ page }) => {
    await page.evaluate(change => {
      const entity_id = fixture.config.entity;
      fixture.hass.entities = { [entity_id]: { entity_id, platform: 'lyric', device_id: 'original' } };
      fixture.hass.connection.socket = {};
      if (change.startsWith('untimed')) {
        delete fixture.hass.states[entity_id].last_updated;
        delete fixture.hass.states[entity_id].last_changed;
      }
      fixture.behavior = 'pending';
      fixture.refresh();
    }, change);
    await increase(page).click();
    await page.evaluate(change => {
      const id = fixture.config.entity, states = fixture.hass.states;
      if (change.startsWith('untimed')) {
        states[id] = { ...states[id], attributes: { ...states[id].attributes, temperature: 21.5 } };
        fixture.refresh();
      } else fixture.apply(fixture.calls[0]);
      const report = fixture.hass.states[id];
      if (change === 'same timestamp') {
        fixture.hass.states[id] = { ...report, attributes: { ...report.attributes, temperature: 19 } };
        fixture.refresh();
      }
      if (change === 'untimed contradiction') report.attributes.temperature = 19;
      if (change === 'wrong entity') report.entity_id = 'climate.other';
      if (change === 'unit') fixture.hass.config.unit_system.temperature = '°F';
      if (change === 'connection') fixture.hass.connection = { socket: {} };
      if (change === 'user') fixture.hass.user = { id: 'other' };
      if (change === 'disconnected') fixture.hass.connected = false;
      fixture.pending[0].resolve();
    }, change);
    const expected = ['none', 'untimed match'].includes(change) ? 'observed' : 'uncertain';
    expect(await page.evaluate(() => fixture.cards[0]._coordinator.status.phase)).toBe(expected);
    expect(await calls(page)).toHaveLength(1);
  });
}

async function cachedLyric(page, { device = true, untimed = false } = {}) {
  await page.evaluate(({ device, untimed }) => {
    const entity_id = fixture.config.entity;
    const row = { entity_id, platform: 'lyric', config_entry_id: 'entry' };
    if (device) row.device_id = 'first';
    if (untimed) {
      delete fixture.hass.states[entity_id].last_updated;
      delete fixture.hass.states[entity_id].last_changed;
    }
    // Mount with the frontend row already present, before any registry lookup.
    fixture.cards.pop().remove();
    fixture.hass.entities = { [entity_id]: row };
    fixture.behavior = 'pending';
    window.reads = [];
    fixture.hass.callWS = () => new Promise((resolve, reject) => window.reads.push({ resolve, reject }));
    fixture.addCard();
  }, { device, untimed });
  await expect(increase(page)).toBeEnabled();
  expect(await page.evaluate(() => window.reads.length)).toBe(0);
}

async function lyricRegistryRow(page, shape, adapter = 'auto') {
  await page.evaluate(({ shape, adapter }) => {
    const entity_id = fixture.config.entity;
    const row = { entity_id };
    if (shape !== 'partial') row.platform = 'lyric';
    if (shape === 'null') row.device_id = null;
    if (shape === 'identified') row.device_id = 'first';
    fixture.cards.pop().remove();
    fixture.hass.entities = shape === 'uncached' ? {} : { [entity_id]: row };
    fixture.behavior = 'pending';
    fixture.config = { ...fixture.config, adapter };
    fixture.hass.callWS = async () => ({ ...row, platform: 'lyric' });
    fixture.addCard();
  }, { shape, adapter });
  await expect(increase(page)).toBeEnabled();
  await page.evaluate(() => {
    window.reads = [];
    fixture.hass.callWS = () => new Promise((resolve, reject) => window.reads.push({ resolve, reject }));
  });
}

for (const shape of ['complete', 'partial', 'null', 'identified', 'uncached']) {
  for (const order of ['early acknowledgement', 'late acknowledgement']) {
    test(`Lyric registry row removal with ${shape} row and ${order}`, async ({ page }) => {
      await lyricRegistryRow(page, shape, order === 'early acknowledgement' ? 'auto' : 'standard');
      await increase(page).click();
      if (order === 'early acknowledgement') await page.evaluate(() => fixture.pending[0].resolve());
      await page.evaluate(() => {
        delete fixture.hass.entities[fixture.config.entity];
        fixture.apply(fixture.calls[0]);
      });
      if (order === 'late acknowledgement') await page.evaluate(() => fixture.pending[0].resolve());
      const phase = () => page.evaluate(() => fixture.cards[0]._coordinator.status.phase);
      const removed = shape !== 'uncached';
      expect(await phase()).toBe(removed ? 'uncertain' : 'observed');
      expect(await page.evaluate(() => window.reads.length)).toBe(removed ? 1 : 0);
      if (removed) {
        await expect(increase(page)).toBeDisabled();
        await page.evaluate(() => {
          fixture.refresh();
          window.reads[0].resolve({ entity_id: fixture.config.entity, platform: 'lyric' });
        });
        await expect(increase(page)).toBeEnabled();
        expect(await phase()).toBe('uncertain');
        await page.evaluate(() => fixture.refresh());
        expect(await page.evaluate(() => window.reads.length)).toBe(1);
      }
      expect(await calls(page)).toEqual([{ domain: 'climate', service: 'set_temperature',
        payload: { entity_id: 'climate.fixture_thermostat', temperature: 21.5 } }]);
    });
  }
}

for (const scenario of ['mode', 'preset', 'rejection', 'whole cache', 'returned row', 'late row', 'failed lookup', 'unready VT']) {
  test(`Lyric registry row removal before the next refresh with ${scenario}`, async ({ page }) => {
    await lyricRegistryRow(page, scenario === 'late row' ? 'uncached' : 'complete', 'standard');
    if (scenario === 'late row') await page.evaluate(() => {
      const entity_id = fixture.config.entity;
      fixture.hass.entities[entity_id] = { entity_id, platform: 'lyric' };
      fixture.refresh();
    });
    if (scenario === 'mode' || scenario === 'preset') {
      await expand(page);
      if (scenario === 'mode') await card(page).locator('[data-choice="hvac_mode"]').selectOption('off');
      else await card(page).locator('[data-preset="eco"]').click();
    } else await increase(page).click();
    await page.evaluate(scenario => {
      fixture.apply(fixture.calls[0]);
      if (scenario === 'whole cache') delete fixture.hass.entities;
      else delete fixture.hass.entities[fixture.config.entity];
      if (scenario === 'rejection') fixture.pending[0].reject(Error('Unavailable'));
      else fixture.pending[0].resolve();
    }, scenario);
    expect(await page.evaluate(() => fixture.cards[0]._coordinator.status.phase)).toBe('uncertain');
    expect(await page.evaluate(() => window.reads.length)).toBe(1);
    await page.evaluate(scenario => {
      const entity_id = fixture.config.entity;
      if (scenario === 'returned row') fixture.hass.entities[entity_id] = { entity_id, platform: 'lyric' };
      fixture.refresh();
    }, scenario);
    await expect(increase(page)).toBeDisabled();
    await page.evaluate(scenario => {
      if (scenario === 'failed lookup') window.reads[0].reject(Error('Unavailable'));
      else window.reads[0].resolve({ entity_id: fixture.config.entity,
        platform: scenario === 'unready VT' ? 'versatile_thermostat' : 'lyric' });
    }, scenario);
    if (['failed lookup', 'unready VT'].includes(scenario)) await expect(increase(page)).toBeDisabled();
    else if (scenario !== 'mode') await expect(increase(page)).toBeEnabled();
    expect(await page.evaluate(() => fixture.cards[0]._coordinator.status.phase)).toBe('uncertain');
    expect(await calls(page)).toHaveLength(1);
  });
}

for (const scenario of ['refresh', 'in place', 'returns during lookup']) {
  test(`Lyric registry row removal supersedes an earlier label check on ${scenario}`, async ({ page }) => {
    await lyricRegistryRow(page, 'complete');
    await increase(page).click();
    await page.evaluate(scenario => {
      const id = fixture.config.entity;
      delete fixture.hass.entities[id].platform;
      fixture.apply(fixture.calls[0]);
      delete fixture.hass.entities[id];
      if (scenario !== 'in place') fixture.refresh();
      if (scenario === 'returns during lookup') {
        fixture.hass.entities[id] = { entity_id: id, platform: 'lyric' };
        fixture.refresh();
      }
      window.reads[0].resolve({ entity_id: id, platform: 'lyric' });
    }, scenario);
    expect(await page.evaluate(() => window.reads.length)).toBe(2);
    await expect(increase(page)).toBeDisabled();
    await page.evaluate(() => {
      window.reads[1].resolve({ entity_id: fixture.config.entity, platform: 'lyric' });
      fixture.pending[0].resolve();
    });
    await expect(increase(page)).toBeEnabled();
    expect(await page.evaluate(() => fixture.cards[0]._coordinator.status.phase)).toBe('uncertain');
    expect(await calls(page)).toHaveLength(1);
  });
}

for (const start of ['complete', 'uncached']) {
  for (const response of ['accepted', 'rejected', 'accepted after timeout', 'rejected after timeout',
    'accepted with delayed timer', 'rejected with delayed timer']) {
    for (const restored of ['partial', 'complete']) {
      test(`Lyric registry row removal at service settlement (${response}, ${start} to ${restored})`, async ({ page }) => {
        await page.clock.install();
        await lyricRegistryRow(page, start, restored === 'partial' ? 'auto' : 'standard');
        await increase(page).click();
        // The registry read has a separate deadline, three seconds later.
        await page.clock.runFor(3000);
        await page.evaluate(() => {
          const entity_id = fixture.config.entity;
          fixture.hass.entities[entity_id] = { entity_id };
          fixture.apply(fixture.calls[0]);
        });
        if (response.endsWith('timeout')) await page.clock.fastForward(7100);
        await page.evaluate(async ({ response, restored }) => {
          const entity_id = fixture.config.entity, rows = fixture.hass.entities;
          if (response.endsWith('delayed timer')) {
            const now = Date.now();
            Date.now = () => now + 7100;
          }
          // Only the service callback sees the missing row. It must retire
          // the outstanding read even if the same entry immediately returns.
          delete rows[entity_id];
          if (response.startsWith('accepted')) fixture.pending[0].resolve();
          else fixture.pending[0].reject(Error('Unavailable'));
          await Promise.resolve();
          rows[entity_id] = { entity_id };
          if (restored === 'complete') rows[entity_id].platform = 'lyric';
          fixture.refresh();
          window.reads[0].resolve({ entity_id, platform: 'lyric' });
        }, { response, restored });
        expect(await page.evaluate(() => window.reads.length)).toBe(2);
        await expect(increase(page)).toBeDisabled();
        expect(await page.evaluate(() => fixture.cards[0]._coordinator.status.phase)).toBe('uncertain');
        await page.evaluate(() => window.reads[1].resolve({ entity_id: fixture.config.entity, platform: 'lyric' }));
        await expect(increase(page)).toBeEnabled();
        expect(await page.evaluate(() => fixture.cards[0]._coordinator.status.phase)).toBe('uncertain');
        expect(await calls(page)).toHaveLength(1);
      });
    }
  }
}

for (const scenario of ['first lookup', 'row returns then disappears', 'in-place removal']) {
  test(`Lyric registry row removal invalidates a pending identity reply on ${scenario}`, async ({ page }) => {
    await lyricRegistryRow(page, 'complete');
    await page.evaluate(scenario => {
      const entity_id = fixture.config.entity;
      if (scenario === 'row returns then disappears') {
        delete fixture.hass.entities[entity_id];
        fixture.refresh();
        fixture.hass.entities[entity_id] = { entity_id, platform: 'lyric' };
        fixture.refresh();
      } else {
        fixture.cards.pop().remove();
        fixture.hass.entities[entity_id] = { entity_id };
        fixture.addCard();
      }
      delete fixture.hass.entities[entity_id];
      if (scenario !== 'in-place removal') fixture.refresh();
      window.reads[0].resolve({ entity_id, platform: 'lyric' });
    }, scenario);
    expect(await page.evaluate(() => window.reads.length)).toBe(2);
    await expect(increase(page)).toBeDisabled();
    await page.evaluate(() => window.reads[1].resolve({ entity_id: fixture.config.entity, platform: 'lyric' }));
    await expect(increase(page)).toBeEnabled();
    expect(await calls(page)).toEqual([]);
  });
}

async function lastLyricRemovalRead(page) {
  await page.clock.install();
  await lyricRegistryRow(page, 'complete');
  await page.evaluate(() => {
    delete fixture.hass.entities[fixture.config.entity];
    fixture.refresh();
  });
  for (const index of [0, 1]) {
    await page.evaluate(index => window.reads[index].reject(Error('Unavailable')), index);
    await page.clock.runFor((index + 1) * 1000);
    await page.evaluate(() => fixture.refresh());
  }
}

for (const restored of ['stays', 'disappears again']) {
  test(`Lyric registry row removal preserves the last retry when a returning partial row ${restored}`, async ({ page }) => {
    await lastLyricRemovalRead(page);
    await page.evaluate(restored => {
      const entity_id = fixture.config.entity;
      fixture.hass.entities[entity_id] = { entity_id };
      fixture.refresh();
      if (restored === 'disappears again') {
        delete fixture.hass.entities[entity_id];
        fixture.refresh();
      }
      window.reads[2].resolve({ entity_id, platform: 'lyric' });
    }, restored);
    await expect(increase(page)).toBeDisabled();
    expect(await page.evaluate(() => window.reads.length)).toBe(4);
    await page.evaluate(() => window.reads[3].resolve({ entity_id: fixture.config.entity, platform: 'lyric' }));
    await expect(increase(page)).toBeEnabled();
    expect(await calls(page)).toEqual([]);
  });
}

for (const outcome of ['rejection', 'timeout', 'in-place removal', 'row restored']) {
  test(`Lyric registry row removal preserves the last retry after losing a full row (${outcome})`, async ({ page }) => {
    await lastLyricRemovalRead(page);
    await page.evaluate(outcome => {
      const entity_id = fixture.config.entity;
      const row = { entity_id, platform: 'lyric' };
      fixture.hass.entities[entity_id] = row;
      fixture.refresh();
      delete fixture.hass.entities[entity_id];
      if (outcome !== 'in-place removal') fixture.refresh();
      if (outcome === 'row restored') {
        fixture.hass.entities[entity_id] = row;
        fixture.refresh();
      }
      if (outcome !== 'timeout') window.reads[2].reject(Error('Stale read'));
    }, outcome);
    if (outcome === 'timeout') {
      await page.clock.fastForward(10100);
      await page.evaluate(() => window.reads[2].resolve({ entity_id: fixture.config.entity, platform: 'lyric' }));
    }
    expect(await page.evaluate(() => window.reads.length)).toBe(4);
    await expect(increase(page)).toBeDisabled();
    await page.evaluate(() => window.reads[3].resolve({ entity_id: fixture.config.entity, platform: 'lyric' }));
    await expect(increase(page)).toBeEnabled();
    expect(await calls(page)).toEqual([]);
  });
}

for (const change of ['device change', 'card edit']) {
  for (const outcome of ['reply', 'rejection', 'timeout']) {
    test(`Lyric registry row removal during a required recheck after a ${change} (${outcome})`, async ({ page }) => {
      await page.clock.install();
      await lyricRegistryRow(page, 'complete', change === 'card edit' ? 'standard' : 'auto');
      await page.evaluate(change => {
        const id = fixture.config.entity;
        if (change === 'card edit') fixture.configure({ ...fixture.config, name: 'Edited' });
        else {
          fixture.hass.entities[id].device_id = 'replacement';
          fixture.refresh();
        }
        window.returningRow = { ...fixture.hass.entities[id] };
        delete fixture.hass.entities[id];
        fixture.refresh();
        window.reads[0].reject(Error('Superseded'));
      }, change);
      expect(await page.evaluate(() => window.reads.length)).toBe(2);
      await page.evaluate(outcome => {
        const id = fixture.config.entity;
        fixture.hass.entities[id] = window.returningRow;
        fixture.refresh();
        delete fixture.hass.entities[id];
        fixture.refresh();
        if (outcome === 'reply') window.reads[1].resolve(window.returningRow);
        if (outcome === 'rejection') window.reads[1].reject(Error('Stale read'));
      }, outcome);
      if (outcome === 'timeout') await page.clock.fastForward(10100);
      await expect(increase(page)).toBeDisabled();
      expect(await page.evaluate(() => window.reads.length)).toBe(3);
      await page.evaluate(() => window.reads[2].resolve(window.returningRow));
      await expect(increase(page)).toBeEnabled();
      expect(await calls(page)).toEqual([]);
    });
  }
}

test('Lyric registry row removal keeps controls paused after three failures until reconnect and fresh proof', async ({ page }) => {
  await lastLyricRemovalRead(page);
  await page.evaluate(() => window.reads[2].reject(Error('Unavailable')));
  await page.clock.fastForward(5100);
  await page.evaluate(() => fixture.refresh());
  expect(await page.evaluate(() => window.reads.length)).toBe(3);
  await expect(increase(page)).toBeDisabled();
  await page.evaluate(() => {
    fixture.hass.connected = false;
    fixture.refresh();
    fixture.hass.connected = true;
    fixture.refresh();
  });
  expect(await page.evaluate(() => window.reads.length)).toBe(4);
  await expect(increase(page)).toBeDisabled();
  await page.evaluate(() => window.reads[3].resolve({ entity_id: fixture.config.entity, platform: 'lyric' }));
  await expect(increase(page)).toBeEnabled();
  expect(await calls(page)).toEqual([]);
});

test('Lyric registry row removal cancels an unfinished adjustment without replay', async ({ page }) => {
  await lyricRegistryRow(page, 'complete', 'standard');
  await marker(page).focus();
  await page.keyboard.down('ArrowUp');
  await page.evaluate(() => {
    delete fixture.hass.entities[fixture.config.entity];
    fixture.refresh();
  });
  await expect(increase(page)).toBeDisabled();
  await page.evaluate(() => window.reads[0].resolve({ entity_id: fixture.config.entity, platform: 'lyric' }));
  await expect(increase(page)).toBeEnabled();
  await page.keyboard.up('ArrowUp');
  await expect(target(page)).toHaveText('21°C');
  expect(await calls(page)).toEqual([]);
});

for (const scenario of ['early acknowledgement', 'late acknowledgement', 'before refresh', 'partial row',
  'failed read', 'conflicting reply', 'incomplete reply', 'still absent']) {
  test(`Lyric cached row first device ID with ${scenario}`, async ({ page }) => {
    await cachedLyric(page, { device: false });
    await increase(page).click();
    if (scenario === 'early acknowledgement') await page.evaluate(() => fixture.pending[0].resolve());
    await page.evaluate(scenario => {
      const row = fixture.hass.entities[fixture.config.entity];
      if (scenario === 'before refresh') fixture.apply(fixture.calls[0]);
      row.device_id = scenario === 'still absent' ? null : 'new';
      if (scenario === 'partial row') delete row.platform;
      if (scenario !== 'before refresh') fixture.apply(fixture.calls[0]);
    }, scenario);
    if (scenario !== 'early acknowledgement') await page.evaluate(() => fixture.pending[0].resolve());
    const phase = () => page.evaluate(() => fixture.cards[0]._coordinator.status.phase);
    if (scenario === 'still absent') {
      expect(await phase()).toBe('observed');
      expect(await page.evaluate(() => window.reads.length)).toBe(0);
    } else {
      expect(await phase()).toBe('uncertain');
      if (scenario === 'before refresh') await page.evaluate(() => fixture.refresh());
      await expect(increase(page)).toBeDisabled();
      expect(await page.evaluate(() => window.reads.length)).toBe(1);
      await page.evaluate(scenario => {
        if (scenario === 'failed read') window.reads[0].reject(Error('Unavailable'));
        else {
          const reply = { ...fixture.hass.entities[fixture.config.entity], platform: 'lyric' };
          if (scenario === 'conflicting reply') reply.device_id = 'other';
          if (scenario === 'incomplete reply') delete reply.device_id;
          window.reads[0].resolve(reply);
        }
      }, scenario);
      if (['failed read', 'conflicting reply', 'incomplete reply'].includes(scenario)) {
        await expect(increase(page)).toBeDisabled();
      } else await expect(increase(page)).toBeEnabled();
      expect(await phase()).toBe('uncertain');
    }
    expect(await calls(page)).toHaveLength(1);
  });
}

for (const scenario of ['early acknowledgement', 'late acknowledgement', 'mode', 'label restored',
  'different device', 'changed entry', 'new identifier', 'lookup failure', 'expired', 'changed session']) {
  test(`Lyric first platform omission during a request with ${scenario}`, async ({ page }) => {
    await page.clock.install();
    await cachedLyric(page);
    const mode = scenario === 'mode';
    if (mode) {
      await expand(page);
      await card(page).locator('[data-choice="hvac_mode"]').selectOption('off');
    } else await increase(page).click();
    const phase = () => page.evaluate(() => fixture.cards[0]._coordinator.status.phase);
    if (scenario === 'early acknowledgement') await page.evaluate(() => fixture.pending[0].resolve());
    if (scenario === 'expired') await page.clock.runFor(5000);
    await page.evaluate(() => {
      const row = fixture.hass.entities[fixture.config.entity];
      delete row.platform;
      fixture.refresh();
      fixture.apply(fixture.calls[0]);
    });
    expect(await phase()).toBe(scenario === 'early acknowledgement' ? 'accepted' : 'pending');
    await expect(increase(page)).toBeDisabled();
    if (scenario === 'expired') await page.clock.runFor(5001);
    await page.evaluate(scenario => {
      const row = fixture.hass.entities[fixture.config.entity];
      const reply = { ...row, platform: 'lyric' };
      if (scenario === 'label restored') row.platform = 'lyric';
      if (scenario === 'changed entry') row.config_entry_id = 'other';
      if (scenario === 'new identifier') reply.unique_id = 'new';
      if (scenario === 'different device') reply.device_id = 'other';
      if (scenario === 'changed session') fixture.hass.connection.socket = {};
      fixture.refresh();
      if (scenario === 'lookup failure') window.reads[0].reject(Error('Unavailable'));
      else window.reads[0].resolve(reply);
    }, scenario);
    if (scenario !== 'early acknowledgement') await page.evaluate(() => fixture.pending[0].resolve());
    const confirmed = ['early acknowledgement', 'late acknowledgement', 'mode', 'label restored'].includes(scenario);
    expect(await phase()).toBe(confirmed ? 'observed' : 'uncertain');
    if ((confirmed && !mode) || scenario === 'new identifier') await expect(increase(page)).toBeEnabled();
    expect(await calls(page)).toEqual([{ domain: 'climate', service: mode ? 'set_hvac_mode' : 'set_temperature',
      payload: { entity_id: 'climate.fixture_thermostat', ...(mode ? { hvac_mode: 'off' } : { temperature: 21.5 }) } }]);
  });
}

for (const scenario of ['temperature', 'mode', 'untimed', 'verified device appears', 'replacement reply']) {
  test(`Lyric registry mutation before acknowledgement with ${scenario}`, async ({ page }) => {
    const partial = scenario === 'verified device appears';
    if (partial) {
      await page.evaluate(() => {
        const entity_id = fixture.config.entity;
        const row = { entity_id, config_entry_id: 'entry' };
        fixture.hass.entities = { [entity_id]: row };
        fixture.hass.connection.socket = {};
        fixture.hass.callWS = async () => ({ ...row, platform: 'lyric', device_id: 'first' });
        fixture.behavior = 'pending';
        fixture.refresh();
      });
      await expect(increase(page)).toBeEnabled();
      await page.evaluate(() => {
        window.reads = [];
        fixture.hass.callWS = () => new Promise(resolve => window.reads.push({ resolve }));
      });
    } else await cachedLyric(page, { untimed: scenario === 'untimed' });
    if (scenario === 'mode') {
      await expand(page);
      await card(page).locator('[data-choice="hvac_mode"]').selectOption('off');
    } else await increase(page).click();
    await page.evaluate(scenario => {
      const id = fixture.config.entity, row = fixture.hass.entities[id];
      if (scenario === 'untimed') {
        const state = fixture.hass.states[id];
        fixture.hass.states[id] = { ...state, attributes: { ...state.attributes, temperature: 21.5 } };
        fixture.refresh();
      } else fixture.apply(fixture.calls[0]);
      if (scenario === 'verified device appears') row.device_id = 'first';
      else delete row.platform;
      // No hass assignment between the row mutation and acknowledgement.
      fixture.pending[0].resolve();
    }, scenario);
    const phase = () => page.evaluate(() => fixture.cards[0]._coordinator.status.phase);
    expect(await phase()).toBe('accepted');
    await expect(increase(page)).toBeDisabled();
    await page.evaluate(scenario => {
      fixture.refresh();
      window.reads[0].resolve({ ...fixture.hass.entities[fixture.config.entity], platform: 'lyric',
        device_id: scenario === 'replacement reply' ? 'other' : 'first' });
    }, scenario);
    expect(await phase()).toBe(scenario === 'replacement reply' ? 'uncertain' : 'observed');
    expect(await page.evaluate(() => window.reads.length)).toBe(1);
    expect(await calls(page)).toHaveLength(1);
  });
}

for (const recovery of ['same object', 'new snapshot', 'silent change', 'reused baseline']) {
  test(`Lyric in-place contradiction clears pending feedback before ${recovery}`, async ({ page }) => {
    await cachedLyric(page, { untimed: true });
    await increase(page).click();
    const status = card(page).locator('[role="status"][data-phase]');
    await expect(status).toHaveAttribute('data-phase', 'pending');
    const waiting = await status.textContent();
    await page.evaluate(() => {
      const id = fixture.config.entity, state = fixture.hass.states[id];
      window.originalState = state;
      fixture.hass.states[id] = { ...state, attributes: { ...state.attributes, temperature: 21.5 } };
      fixture.refresh();
    });
    await expect(status).not.toHaveText(waiting);
    await page.evaluate(() => {
      fixture.hass.states[fixture.config.entity].attributes.temperature = 19;
      fixture.refresh();
    });
    await expect(status).toHaveText(waiting, { timeout: 2000 });
    await page.evaluate(recovery => {
      const id = fixture.config.entity, report = fixture.hass.states[id];
      report.attributes.temperature = 21.5;
      if (recovery === 'new snapshot') fixture.hass.states[id] = { ...report };
      if (recovery === 'reused baseline') {
        window.originalState.attributes.temperature = 21.5;
        fixture.hass.states[id] = window.originalState;
      }
      if (recovery !== 'silent change') fixture.refresh();
      fixture.cards[0].render();
    }, recovery);
    if (recovery !== 'new snapshot') await expect(status).toHaveText(waiting);
    await page.evaluate(() => fixture.pending[0].resolve());
    await expect(status).toHaveAttribute('data-phase', recovery === 'new snapshot' ? 'observed' : 'accepted');
    expect(await calls(page)).toHaveLength(1);
  });
}

for (const scenario of ['same device', 'changed device', 'early acknowledgement', 'report before change',
  'in-place before acknowledgement', 'partial before acknowledgement', 'lost device', 'changed entry',
  'new row', 'lookup failure', 'changed twice']) {
  test(`Lyric complete row during a Heat adjustment with ${scenario}`, async ({ page }) => {
    await page.evaluate(() => {
      const entity_id = fixture.config.entity;
      window.original = { entity_id, platform: 'lyric', device_id: 'first', config_entry_id: 'entry', id: 'row' };
      fixture.hass.entities = { [entity_id]: { ...window.original } };
      fixture.hass.connection.socket = {};
      fixture.behavior = 'pending';
      fixture.refresh();
      window.reads = [];
      fixture.hass.callWS = () => new Promise((resolve, reject) => window.reads.push({ resolve, reject }));
    });
    await increase(page).click();
    const phase = () => page.evaluate(() => fixture.cards[0]._coordinator.status.phase);
    if (scenario === 'early acknowledgement') await page.evaluate(() => fixture.pending[0].resolve());
    await page.evaluate(scenario => {
      const id = fixture.config.entity, row = fixture.hass.entities[id];
      const reported = scenario === 'report before change' || scenario.endsWith('before acknowledgement');
      if (reported) fixture.apply(fixture.calls[0]);
      if (scenario === 'same device') fixture.hass.entities[id] = { ...row, name: 'Updated' };
      else if (scenario === 'changed entry') row.config_entry_id = 'replacement';
      else if (scenario === 'new row') fixture.hass.entities[id] = { ...row, id: 'other' };
      else if (scenario === 'lost device') delete row.device_id;
      else row.device_id = 'second';
      if (scenario === 'partial before acknowledgement') delete row.platform;
      if (!reported) fixture.apply(fixture.calls[0]);
      else if (scenario === 'report before change') fixture.refresh();
    }, scenario);
    if (scenario !== 'early acknowledgement') await page.evaluate(() => fixture.pending[0].resolve());
    expect(await phase()).toBe(scenario === 'same device' ? 'observed' : 'uncertain');
    if (scenario.endsWith('before acknowledgement')) await page.evaluate(() => {
      fixture.cards[0]._temperature(23);
      fixture.refresh();
    });
    if (scenario !== 'same device') {
      await expect(increase(page)).toBeDisabled();
      await page.evaluate(scenario => {
        const row = fixture.hass.entities[fixture.config.entity];
        if (scenario === 'changed twice') {
          row.device_id = 'third';
          fixture.refresh();
          window.reads[0].resolve({ ...row, device_id: 'second' });
        } else if (scenario === 'lookup failure') window.reads[0].reject(Error('Unavailable'));
        else window.reads[0].resolve({ ...row, platform: 'lyric' });
      }, scenario);
      if (scenario === 'changed twice') {
        await expect(increase(page)).toBeDisabled();
        await page.evaluate(() => window.reads[1].resolve({ ...fixture.hass.entities[fixture.config.entity] }));
      }
      if (scenario === 'lookup failure') await expect(increase(page)).toBeDisabled();
      else await expect(increase(page)).toBeEnabled();
      expect(await phase()).toBe('uncertain');
    } else expect(await page.evaluate(() => window.reads.length)).toBe(0);
    expect(await calls(page)).toEqual([{ domain: 'climate', service: 'set_temperature',
      payload: { entity_id: 'climate.fixture_thermostat', temperature: 21.5 } }]);
  });
}

for (const scenario of ['early acknowledgement', 'late acknowledgement', 'mode', 'reused state',
  'replacement', 'late change', 'new session', 'deadline']) {
  test(`Lyric timestamp-free report during registry verification with ${scenario}`, async ({ page }) => {
    await page.clock.install();
    await page.evaluate(() => {
      const entity_id = fixture.config.entity;
      const state = fixture.hass.states[entity_id];
      delete state.last_updated;
      delete state.last_changed;
      fixture.hass.connection.socket = {};
      fixture.hass.entities = { [entity_id]: { entity_id, id: 'row' } };
      window.lyric = { entity_id, platform: 'lyric', id: 'row', device_id: 'first' };
      fixture.hass.callWS = async () => ({ ...window.lyric });
      fixture.behavior = 'pending';
      fixture.refresh();
    });
    const mode = scenario === 'mode';
    if (mode) {
      await expand(page);
      await card(page).locator('[data-choice="hvac_mode"]').selectOption('off');
    } else await increase(page).click();
    const phase = () => page.evaluate(() => fixture.cards[0]._coordinator.status.phase);
    const early = scenario === 'early acknowledgement';
    if (early) await page.evaluate(() => fixture.pending[0].resolve());
    await page.evaluate(scenario => {
      const id = fixture.config.entity, state = fixture.hass.states[id];
      fixture.hass.callWS = () => new Promise(resolve => { window.prove = resolve; });
      const next = scenario === 'reused state' ? state : { ...state, attributes: { ...state.attributes } };
      next.attributes.supported_features |= 2;
      if (scenario === 'mode') next.state = 'off';
      else next.attributes.temperature = 21.5;
      fixture.hass.states[id] = next;
      fixture.refresh();
    }, scenario);
    expect(await phase()).toBe(early ? 'accepted' : 'pending');
    if (scenario === 'deadline') await page.clock.fastForward(10001);
    await page.evaluate(scenario => {
      if (scenario === 'new session') { fixture.hass.connection.socket = {}; fixture.refresh(); }
      window.prove({ ...window.lyric, device_id: scenario === 'replacement' ? 'second' : 'first' });
    }, scenario);
    if (!early) await page.evaluate(scenario => {
      if (scenario === 'late change') fixture.hass.states[fixture.config.entity].attributes.temperature = 20;
      fixture.pending[0].resolve();
    }, scenario);
    if (scenario === 'reused state') await page.clock.fastForward(10001);
    const valid = ['early acknowledgement', 'late acknowledgement', 'mode'].includes(scenario);
    expect(await phase()).toBe(valid ? 'observed' : 'uncertain');
    expect(await calls(page)).toEqual([{ domain: 'climate', service: mode ? 'set_hvac_mode' : 'set_temperature',
      payload: { entity_id: 'climate.fixture_thermostat', ...(mode ? { hvac_mode: 'off' } : { temperature: 21.5 }) } }]);
  });
}

for (const scenario of ['added null', 'removed null', 'repeated changes', 'restored label',
  'absent in reply', 'new device', 'missing real device', 'changed entry']) {
  test(`Lyric absent device ID during temperature confirmation with ${scenario}`, async ({ page }) => {
    await page.evaluate(scenario => {
      const entity_id = fixture.config.entity;
      const row = { entity_id, config_entry_id: 'first' };
      if (scenario === 'removed null') row.device_id = null;
      if (scenario === 'missing real device') row.device_id = 'real';
      fixture.hass.entities = { [entity_id]: row };
      window.lyric = { ...row, platform: 'lyric', device_id: row.device_id ?? null };
      fixture.hass.callWS = async () => ({ ...window.lyric });
      fixture.hass.connection.socket = {};
      fixture.behavior = 'pending';
      fixture.refresh();
    }, scenario);
    await increase(page).click();
    const phase = () => page.evaluate(() => fixture.cards[0]._coordinator.status.phase);
    await page.evaluate(scenario => {
      const id = fixture.config.entity, row = fixture.hass.entities[id];
      window.reads = [];
      fixture.hass.callWS = () => new Promise(resolve => window.reads.push(resolve));
      if (Object.hasOwn(row, 'device_id')) delete row.device_id;
      else row.device_id = null;
      if (scenario === 'new device') row.device_id = 'new';
      if (scenario === 'changed entry') delete row.config_entry_id;
      fixture.hass.states[id].attributes.supported_features |= 2;
      fixture.apply(fixture.calls[0]);
      if (scenario === 'repeated changes') {
        delete row.device_id;
        fixture.hass.states[id].attributes.supported_features ^= 2;
        fixture.refresh();
      }
    }, scenario);
    await expect(increase(page)).toBeDisabled();
    if (scenario === 'repeated changes') await page.evaluate(() => window.reads[0]({ ...window.lyric }));
    await page.evaluate(scenario => {
      const reply = { ...window.lyric };
      if (scenario === 'absent in reply') delete reply.device_id;
      window.reads[scenario === 'repeated changes' ? 1 : 0](reply);
    }, scenario);
    await page.evaluate(scenario => {
      if (scenario === 'restored label') {
        fixture.hass.entities[fixture.config.entity] = { ...window.lyric };
        delete fixture.hass.entities[fixture.config.entity].device_id;
        fixture.refresh();
      }
      fixture.pending[0].resolve();
    }, scenario);
    const changed = ['new device', 'missing real device', 'changed entry'].includes(scenario);
    expect(await phase()).toBe(changed ? 'uncertain' : 'observed');
    expect(await calls(page)).toEqual([{ domain: 'climate', service: 'set_temperature',
      payload: { entity_id: 'climate.fixture_thermostat', temperature: 21.5 } }]);
  });
}

async function partialLyricRange(page, mode) {
  await lyricState(page, mode);
  await page.evaluate(() => {
    const id = fixture.config.entity;
    fixture.hass.states[id].attributes.supported_features = 2;
    fixture.hass.entities[id] = { entity_id: id };
    fixture.refresh();
  });
  await expect.poll(() => page.evaluate(() => fixture.cards[0]._identity?.platform)).toBe('lyric');
  expect(await page.evaluate(() => fixture.cards[0].model().canSet)).toBe(false);
}

for (const mode of ['heat', 'cool']) {
  test(`Lyric range-only replacement in ${mode} can be rechecked from the overview without registry events`, async ({ page }) => {
    await partialLyricRange(page, mode);
    await page.evaluate(() => {
      window.reads = 0;
      fixture.hass.callWS = async ({ entity_id }) => { window.reads++; return { entity_id, platform: 'generic_thermostat' }; };
      fixture.refresh();
    });
    expect(await page.evaluate(() => window.reads)).toBe(0);
    const dialog = await overview(page);
    await dialog.press('Escape');
    await expect(increase(page, 'target_temp_low')).toBeEnabled();
    expect(await page.evaluate(() => window.reads)).toBe(1);
    expect(await calls(page)).toEqual([]);
    await increase(page, 'target_temp_low').click();
    expect(await calls(page)).toEqual([{ domain:'climate', service:'set_temperature',
      payload:{ entity_id:'climate.fixture_thermostat', target_temp_low:19.5, target_temp_high:24 } }]);
  });
}

for (const scenario of ['label', 'burst', 'early report', 'provider change', 'device change',
  'rename', 'remove', 'failed lookup', 'new session', 'timeout']) {
  test(`Lyric range registry update during a mode request with ${scenario}`, async ({ page }) => {
    await page.clock.install();
    await page.evaluate(() => {
      const entity_id = fixture.config.entity;
      fixture.hass.connection.socket = {};
      fixture.hass.connection.subscribeEvents = async listener => { window.notifyRegistry = listener; return () => {}; };
      fixture.hass.entities = { [entity_id]: { entity_id, id: 'row' } };
      window.lyric = { entity_id, id: 'row', platform: 'lyric', device_id: 'original' };
      fixture.hass.callWS = async () => ({ ...window.lyric });
      Object.assign(fixture.hass.states[entity_id].attributes,
        { supported_features: 2, temperature: null, target_temp_low: 19, target_temp_high: 24 });
      fixture.behavior = 'pending';
      fixture.refresh();
    });
    await expand(page);
    const selector = card(page).locator('[data-choice="hvac_mode"]');
    await selector.selectOption('off');
    const phase = () => page.evaluate(() => fixture.cards[0]._coordinator.status.phase);
    if (scenario === 'timeout') await page.clock.fastForward(8000);
    await page.evaluate(scenario => {
      const entity_id = fixture.config.entity;
      window.reads = [];
      fixture.hass.callWS = () => new Promise((resolve, reject) => window.reads.push({ resolve, reject }));
      const data = { action: 'update', entity_id, changes: { name: 'Old label' } };
      if (scenario === 'rename') data.old_entity_id = 'climate.replaced';
      if (scenario === 'remove') data.action = 'remove';
      window.notifyRegistry({ data });
      if (scenario === 'burst') window.notifyRegistry({ data });
      if (scenario !== 'label') {
        fixture.apply(fixture.calls[0]);
        fixture.pending[0].resolve();
      }
    }, scenario);
    await expect(selector).toBeDisabled();
    expect(await phase()).not.toBe('observed');
    if (scenario === 'burst') {
      await page.evaluate(() => window.reads[0].resolve({ ...window.lyric, platform: 'generic_thermostat' }));
      expect(await phase()).toBe('accepted');
      await expect(selector).toBeDisabled();
    }
    if (scenario === 'timeout') await page.clock.fastForward(2100);
    await page.evaluate(scenario => {
      if (scenario === 'new session') { fixture.hass.connection.socket = {}; fixture.refresh(); }
      const reply = { ...window.lyric };
      if (scenario === 'provider change') reply.platform = 'generic_thermostat';
      if (scenario === 'device change') reply.device_id = 'another';
      const read = window.reads[scenario === 'burst' ? 1 : 0];
      if (scenario === 'failed lookup') read.reject(Error('Unavailable'));
      else read.resolve(reply);
    }, scenario);
    if (scenario === 'label') await page.evaluate(() => {
      fixture.apply(fixture.calls[0]);
      fixture.pending[0].resolve();
    });
    expect(await phase()).toBe(['label', 'burst', 'early report'].includes(scenario) ? 'observed' : 'uncertain');
    expect(await calls(page)).toEqual([{ domain: 'climate', service: 'set_hvac_mode',
      payload: { entity_id: 'climate.fixture_thermostat', hvac_mode: 'off' } }]);
  });
}

for (const scenario of ['on time', 'expired reply', 'expired rejection', 'label update', 'superseded']) {
  test(`Lyric registry deadline with a delayed browser timer and ${scenario}`, async ({ page }) => {
    const range = ['label update', 'superseded'].includes(scenario);
    if (range) {
      await page.evaluate(() => {
        fixture.hass.connection.subscribeEvents = async listener => { window.notifyRegistry = listener; return () => {}; };
      });
      await partialLyricRange(page, 'heat');
    }
    await page.evaluate(({ range, scenario }) => {
      // Move the clock without firing the timer, as in a suspended tab.
      const start = Date.now();
      Date.now = () => start;
      const entity_id = fixture.config.entity;
      window.reads = [];
      fixture.hass.callWS = () => new Promise((resolve, reject) => window.reads.push({ resolve, reject }));
      const reply = { entity_id, platform: 'generic_thermostat' };
      if (range) {
        const event = { data: { action: 'update', entity_id, changes: { name: 'Label' } } };
        window.notifyRegistry(event);
        if (scenario === 'superseded') window.notifyRegistry(event);
      } else {
        fixture.hass.connection.socket = {};
        fixture.hass.entities = {};
        fixture.configure({ ...fixture.config, adapter: 'standard' });
        fixture.hass.entities[entity_id] = reply;
        fixture.refresh();
      }
      Date.now = () => start + (scenario === 'on time' ? 9999 : 10000);
      if (scenario === 'expired rejection') window.reads[0].reject(Error('Late failure'));
      else window.reads[0].resolve(reply);
    }, { range, scenario });
    const adjust = increase(page, range ? 'target_temp_low' : 'temperature');
    if (scenario === 'on time') await expect(adjust).toBeEnabled();
    else {
      await expect(adjust).toBeDisabled();
      await page.evaluate(() => fixture.cards[0]._temperature(22));
      if (scenario === 'superseded') {
        await page.evaluate(() => window.reads[1].resolve({ entity_id: fixture.config.entity, platform: 'generic_thermostat' }));
        await expect(adjust).toBeEnabled();
      }
    }
    expect(await calls(page)).toEqual([]);
  });
}

for (const mode of ['heat', 'cool']) {
  for (const replacement of ['lyric', 'generic_thermostat']) {
    test(`Lyric initial subscription gap in ${mode} closes on ${replacement}`, async ({ page }) => {
      await page.evaluate(mode => {
        fixture.cards.pop().remove();
        const id = fixture.config.entity, h = fixture.hass;
        h.states[id].state = mode;
        Object.assign(h.states[id].attributes, { supported_features: 2, temperature: null,
          hvac_modes: ['heat', 'cool', 'off', 'heat_cool'], target_temp_low: 19, target_temp_high: 24 });
        h.entities = { [id]: { entity_id: id } };
        window.provider = 'generic_thermostat';
        window.activeReads = [];
        h.connection.subscribeEvents = () => new Promise(resolve => {
          window.activate = () => { window.active = true; resolve(() => {}); };
        });
        h.callWS = async ({ entity_id }) => {
          if (window.active) window.activeReads.push(window.provider);
          return { entity_id, platform: window.provider };
        };
        fixture.addCard({ ...fixture.config, adapter: mode === 'heat' ? 'standard' : 'auto' });
      }, mode);
      const pending = await page.evaluate(replacement => {
        const writable = fixture.cards[0].model().canSet;
        window.provider = replacement;
        window.activate();
        return writable;
      }, replacement);
      const enabled = replacement !== 'lyric';
      expect(await page.evaluate(() => {
        for (let i = 0; i < 5; i++) fixture.refresh();
        return [window.activeReads, fixture.cards[0].model().canSet];
      })).toEqual([[replacement], enabled]);
      expect(pending).toBe(false);
      expect(await calls(page)).toEqual([]);
      const low = increase(page, 'target_temp_low');
      if (enabled) {
        await low.click();
        expect(await calls(page)).toEqual([{ domain: 'climate', service: 'set_temperature',
          payload: { entity_id: 'climate.fixture_thermostat', target_temp_low: 19.5, target_temp_high: 24 } }]);
      } else {
        await expect(card(page).locator('[data-adjust]')).toHaveCount(0);
        await page.evaluate(() => fixture.cards[0]._temperature(19.5, 'target_temp_low'));
        expect(await calls(page)).toEqual([]);
      }
    });
  }
}

for (const reply of ['generic_thermostat', 'rejected']) {
  test(`Lyric initial subscription gap supersedes an unfinished read (${reply})`, async ({ page }) => {
    await page.evaluate(() => {
      const h = fixture.hass, id = fixture.config.entity;
      h.connection.socket = {};
      h.entities = { [id]: { entity_id: id } };
      Object.assign(h.states[id].attributes, { supported_features: 2, temperature: null,
        target_temp_low: 19, target_temp_high: 24 });
      h.connection.subscribeEvents = async () => () => {};
      window.gapReads = [];
      h.callWS = () => new Promise((resolve, reject) => window.gapReads.push({ resolve, reject }));
      fixture.refresh();
    });
    expect(await page.evaluate(() => window.gapReads.length)).toBe(1);
    await page.evaluate(reply => {
      const first = window.gapReads[0];
      if (reply === 'rejected') first.reject(Error('Old read'));
      else first.resolve({ entity_id: fixture.config.entity, platform: reply });
    }, reply);
    expect(await page.evaluate(() => [window.gapReads.length, fixture.cards[0].model().canSet])).toEqual([2, false]);
    await page.evaluate(() => window.gapReads[1].resolve({ entity_id: fixture.config.entity, platform: 'lyric' }));
    await expect(card(page).locator('[data-adjust]')).toHaveCount(0);
    expect(await calls(page)).toEqual([]);
  });
}

test('Lyric initial subscription gap preserves a dispatched mode only through fresh proof', async ({ page }) => {
  await page.evaluate(() => {
    fixture.hass.connection.subscribeEvents = () => new Promise(resolve => {
      window.activate = () => resolve(() => {});
    });
  });
  await partialLyricRange(page, 'heat');
  await page.evaluate(() => {
    fixture.behavior = 'pending';
    fixture.cards[0]._request('set_hvac_mode', { hvac_mode: 'off' });
  });
  await page.waitForFunction(() => fixture.pending.length === 1);
  await page.evaluate(() => {
    fixture.hass.callWS = () => new Promise(resolve => { window.completeCheck = resolve; });
    window.activate();
  });
  await page.evaluate(() => { fixture.apply(fixture.calls[0]); fixture.pending[0].resolve(); });
  const phase = () => page.evaluate(() => fixture.cards[0]._coordinator.status.phase);
  expect(await phase()).toBe('accepted');
  await page.evaluate(() => window.completeCheck({ entity_id: fixture.config.entity, platform: 'lyric' }));
  expect(await phase()).toBe('observed');
  expect(await calls(page)).toHaveLength(1);
});

const retryRange = page => card(page).getByRole('button', { name: 'Retry verification' });

async function exhaustRangeWatch(page, failure = 'rejection', provider = 'generic_thermostat') {
  await page.clock.install();
  await page.evaluate(({ failure, provider }) => {
    const h = fixture.hass, id = fixture.config.entity;
    h.connection.socket = {};
    h.entities = { [id]: { entity_id: id } };
    Object.assign(h.states[id].attributes, { supported_features: 2, temperature: null,
      target_temp_low: 19, target_temp_high: 24 });
    window.reads = 0;
    window.listeners = [];
    window.stops = 0;
    h.callWS = async () => {
      window.reads++;
      return { entity_id: id, platform: provider };
    };
    h.connection.subscribeEvents = async fn => {
      const index = window.listeners.push({ fn }) - 1;
      if (index < 3 && failure === 'rejection') throw Error('No listener');
      return new Promise((resolve, reject) => Object.assign(window.listeners[index], { resolve, reject }));
    };
    fixture.refresh();
  }, { failure, provider });
  for (let i = 0; i < 3; i++) {
    if (i) await page.evaluate(() => fixture.refresh());
    if (failure === 'timeout') await page.clock.fastForward(10001);
    if (i < 2) await expect(retryRange(page)).toHaveCount(0);
  }
  expect(await page.evaluate(() => window.listeners.length)).toBe(3);
}

for (const failure of ['rejection', 'timeout']) {
  test(`range verification retry after ${failure} waits for a listener and a new registry read`, async ({ page }) => {
    await exhaustRangeWatch(page, failure);
    const retry = retryRange(page), low = increase(page, 'target_temp_low');
    await expect(retry).toBeEnabled();
    await page.clock.fastForward(60000);
    await page.evaluate(() => {
      for (let i = 0; i < 5; i++) fixture.refresh();
      fixture.hass.callWS = () => new Promise(resolve => { window.verify = resolve; });
    });
    await expect(low).toBeDisabled();
    await retry.press('Enter');
    await expect(retry).toBeFocused();
    await expect(retry).toBeDisabled();
    await page.evaluate(() => {
      fixture.cards[0].shadowRoot.querySelector('[data-retry-range]').click();
      fixture.refresh();
      fixture.cards[0]._temperature(19.5, 'target_temp_low');
    });
    expect(await page.evaluate(() => [window.listeners.length, !!window.verify])).toEqual([4, false]);
    await expect(low).toBeDisabled();
    await page.evaluate(() => window.listeners[3].resolve(() => {}));
    await expect.poll(() => page.evaluate(() => !!window.verify)).toBe(true);
    await expect(low).toBeDisabled();
    await expect(card(page).locator('[data-device]')).toBeFocused();
    await page.evaluate(() => window.verify({ entity_id: fixture.config.entity, platform: 'generic_thermostat' }));
    await expect(low).toBeEnabled();
    await expect(retry).toHaveCount(0);
    expect(await calls(page)).toEqual([]);
    await low.click();
    expect(await calls(page)).toEqual([{ domain:'climate', service:'set_temperature',
      payload:{ entity_id: 'climate.fixture_thermostat', target_temp_low: 19.5, target_temp_high: 24 } }]);
  });
}

test('range verification retry keeps the paused caption clear of both limits on a narrow card', async ({ page }) => {
  await page.goto('/?capture=1&width=237');
  await expect(increase(page)).toBeEnabled();
  await exhaustRangeWatch(page);
  await expect(retryRange(page)).toBeVisible();
  const layout = await card(page).evaluate(host => {
    const root = host.shadowRoot;
    const caption = root.querySelector('.condition').getBoundingClientRect();
    const labels = [...root.querySelectorAll('.range-targets .target > small')];
    const retry = root.querySelector('[data-retry-range]');
    return { gaps: labels.map(label => label.getBoundingClientRect().top - caption.bottom),
      height: retry.getBoundingClientRect().height, overflow: retry.parentElement.scrollWidth - retry.parentElement.clientWidth };
  });
  expect(layout.gaps).toHaveLength(2);
  expect(Math.min(...layout.gaps)).toBeGreaterThanOrEqual(4);
  expect(layout.height).toBeGreaterThanOrEqual(44);
  expect(layout.overflow).toBe(0);
  expect(await calls(page)).toEqual([]);
});

test('range verification retry never refills the automatic budget or accepts a late listener', async ({ page }) => {
  await exhaustRangeWatch(page);
  const retry = retryRange(page);
  await retry.click();
  await page.clock.fastForward(10001);
  await expect(retry).toBeEnabled();
  await page.evaluate(() => { for (let i = 0; i < 6; i++) fixture.refresh(); });
  expect(await page.evaluate(() => window.listeners.length)).toBe(4);
  await retry.click();
  await page.evaluate(() => {
    window.listeners[3].resolve(() => window.stops++);
    window.listeners[3].fn({ data: { action: 'update', entity_id: fixture.config.entity } });
    window.listeners[4].reject(Error('Offline'));
  });
  await expect(retry).toBeEnabled();
  expect(await page.evaluate(() => [window.stops, window.reads])).toEqual([1, 1]);
  await expect(increase(page, 'target_temp_low')).toBeDisabled();
  await retry.click();
  await page.evaluate(() => window.listeners[5].resolve(() => {}));
  await expect(increase(page, 'target_temp_low')).toBeEnabled();
  expect(await calls(page)).toEqual([]);
});

test('range verification retry discards a superseded read after a Lyric replacement', async ({ page }) => {
  await exhaustRangeWatch(page);
  await retryRange(page).click();
  await page.evaluate(() => {
    window.pending = [];
    fixture.hass.callWS = () => new Promise(resolve => window.pending.push(resolve));
    window.listeners[3].resolve(() => {});
  });
  await expect.poll(() => page.evaluate(() => window.pending.length)).toBe(1);
  await page.evaluate(() => {
    const entity_id = fixture.config.entity;
    window.listeners[3].fn({ data: { action: 'update', entity_id } });
    window.pending[0]({ entity_id, platform: 'generic_thermostat' });
  });
  await expect.poll(() => page.evaluate(() => window.pending.length)).toBe(2);
  await expect(increase(page, 'target_temp_low')).toBeDisabled();
  await page.evaluate(() => window.pending[1]({ entity_id: fixture.config.entity, platform: 'lyric' }));
  await expect.poll(() => page.evaluate(() => fixture.cards[0]._identity?.platform)).toBe('lyric');
  await expect(increase(page, 'target_temp_low')).toHaveCount(0);
  // This Lyric row advertises only the range flag in Heat. Neither endpoint is writable.
  expect(await page.evaluate(() => fixture.cards[0].model().canSet)).toBe(false);
  await page.evaluate(() => fixture.cards[0]._temperature(19.5, 'target_temp_low'));
  await expect(retryRange(page)).toHaveCount(0);
  expect(await calls(page)).toEqual([]);
});

test('range verification retry stays guarded when subscription support disappears', async ({ page }) => {
  await exhaustRangeWatch(page);
  const retry = retryRange(page);
  await retry.evaluate(button => {
    const connection = fixture.hass.connection;
    window.subscribe = connection.subscribeEvents;
    delete connection.subscribeEvents;
    fixture.refresh();
    button.click();
  });
  await expect(retry).toHaveCount(0);
  await expect(increase(page, 'target_temp_low')).toBeDisabled();
  await page.evaluate(() => {
    fixture.hass.connection.subscribeEvents = window.subscribe;
    fixture.refresh();
  });
  await expect(retry).toBeEnabled();
  expect(await page.evaluate(() => window.listeners.length)).toBe(3);
  expect(await calls(page)).toEqual([]);
});

test('range verification retry cannot use an expired identity read or replay a blocked edit', async ({ page }) => {
  await exhaustRangeWatch(page);
  await retryRange(page).click();
  await page.evaluate(() => {
    fixture.hass.callWS = () => new Promise(resolve => { window.verify = resolve; });
    window.listeners[3].resolve(() => {});
  });
  await expect.poll(() => page.evaluate(() => !!window.verify)).toBe(true);
  await page.clock.fastForward(10001);
  await page.evaluate(() => {
    window.verify({ entity_id: fixture.config.entity, platform: 'generic_thermostat' });
    fixture.cards[0]._temperature(19.5, 'target_temp_low');
  });
  await expect(increase(page, 'target_temp_low')).toBeDisabled();
  await expect(retryRange(page)).toHaveCount(0);
  await page.clock.fastForward(1001);
  await page.evaluate(() => {
    fixture.hass.callWS = async ({ entity_id }) => ({ entity_id, platform: 'generic_thermostat' });
    fixture.refresh();
  });
  await expect(increase(page, 'target_temp_low')).toBeEnabled();
  expect(await page.evaluate(() => window.listeners.length)).toBe(4);
  expect(await calls(page)).toEqual([]);
});

test('range verification retry ignores activation after a socket swap before the next dashboard update', async ({ page }) => {
  await exhaustRangeWatch(page);
  await retryRange(page).click();
  await page.evaluate(() => {
    fixture.hass.connection.socket = {};
    window.listeners[3].resolve(() => window.stops++);
  });
  expect(await page.evaluate(() => fixture.cards[0].model().canSet)).toBe(false);
  expect(await page.evaluate(() => [window.stops, window.reads])).toEqual([1, 1]);
  await page.evaluate(() => fixture.refresh());
  await expect(increase(page, 'target_temp_low')).toBeDisabled();
  await page.evaluate(() => window.listeners[4].resolve(() => {}));
  await expect(increase(page, 'target_temp_low')).toBeEnabled();
  expect(await calls(page)).toEqual([]);
});

test('range verification retry rejects stale clicks, preview and a retired session', async ({ page }) => {
  await exhaustRangeWatch(page);
  const retry = retryRange(page);
  await retry.evaluate(button => {
    fixture.cards[0].preview = true;
    button.click();
  });
  await expect(retry).toHaveCount(0);
  await page.evaluate(() => { fixture.cards[0].preview = false; });
  await retry.evaluate(button => {
    fixture.hass.connection.socket = {};
    button.click();
  });
  expect(await page.evaluate(() => window.listeners.length)).toBe(3);
  await page.evaluate(() => fixture.refresh());
  await expect(retry).toHaveCount(0);
  await page.evaluate(() => {
    fixture.hass.connection.socket = {};
    fixture.refresh();
    window.listeners[3].resolve(() => window.stops++);
  });
  await expect(increase(page, 'target_temp_low')).toBeDisabled();
  expect(await page.evaluate(() => [window.listeners.length, window.stops])).toEqual([5, 1]);
  await page.evaluate(() => window.listeners[4].resolve(() => {}));
  await expect(increase(page, 'target_temp_low')).toBeEnabled();
  expect(await calls(page)).toEqual([]);
});

for (const provider of ['lyric', 'versatile_thermostat']) {
  test(`range verification retry is absent for verified ${provider}`, async ({ page }) => {
    await exhaustRangeWatch(page, 'rejection', provider);
    await expect.poll(() => page.evaluate(() => fixture.cards[0]._identity?.platform)).toBe(provider);
    await expect(retryRange(page)).toHaveCount(0);
    expect(await calls(page)).toEqual([]);
  });
}

test('range verification retry when the integration returns during a subscription outage waits for fresh proof', async ({ page }) => {
  await exhaustRangeWatch(page);
  const retry = retryRange(page), low = increase(page, 'target_temp_low');
  await expect(retry).toBeEnabled();
  await page.evaluate(() => {
    fixture.hass.entities[fixture.config.entity].platform = 'generic_thermostat';
    fixture.refresh();
  });
  await expect(low).toBeDisabled();
  await expect(retry).toBeEnabled();
  await retry.click();
  await page.evaluate(() => window.listeners[3].resolve(() => window.stops++));
  await expect(low).toBeEnabled();
  expect(await page.evaluate(() => [window.reads, window.stops])).toEqual([2, 1]);
  expect(await calls(page)).toEqual([]);
});

for (const phase of ['before retry', 'during read']) {
  for (const change of ['identifier', 'platform', 'removed row', 'target support']) {
    test(`range verification retry when the integration returns retires old proof on changed ${change} ${phase}`, async ({ page }) => {
      await exhaustRangeWatch(page);
      await page.evaluate(() => {
        const h = fixture.hass, id = fixture.config.entity;
        h.entities[id].platform = 'generic_thermostat';
        window.freshReads = [];
        h.callWS = () => new Promise(resolve => window.freshReads.push(resolve));
        fixture.refresh();
      });
      const retry = retryRange(page);
      await expect(retry).toBeEnabled();
      if (phase === 'during read') {
        await retry.click();
        await page.evaluate(() => window.listeners[3].resolve(() => window.stops++));
        await expect.poll(() => page.evaluate(() => window.freshReads.length)).toBe(1);
      }
      await page.evaluate(change => {
        const h = fixture.hass, id = fixture.config.entity;
        const initial = { ...h.entities[id] };
        if (change === 'identifier') h.entities[id].device_id = 'other';
        if (change === 'platform') h.entities[id].platform = 'other';
        if (change === 'removed row') delete h.entities[id];
        if (change === 'target support') h.states[id].attributes.supported_features = 3;
        fixture.refresh();
        h.entities[id] = { ...initial };
        h.states[id].attributes.supported_features = 2;
        fixture.refresh();
        if (window.listeners.length > 3) window.freshReads[0](initial);
      }, change);
      await expect(retry).toHaveCount(0);
      await expect(increase(page, 'target_temp_low')).toBeDisabled();
      await page.evaluate(() => fixture.cards[0]._temperature(19.5, 'target_temp_low'));
      expect(await calls(page)).toEqual([]);
    });
  }
}

async function loseRangePlatform(page, change) {
  await page.clock.install();
  await page.evaluate(change => {
    fixture.reset('standard');
    const h = fixture.hass, id = fixture.config.entity;
    h.connection.socket = {};
    const row = { entity_id: id, platform: 'generic_thermostat', id: 'row', device_id: 'device',
      unique_id: 'unit', config_entry_id: 'entry' };
    h.entities = { [id]: { ...row } };
    Object.assign(h.states[id].attributes, { supported_features: change === 'target support' ? 3 : 2,
      temperature: null, target_temp_low: 19, target_temp_high: 24 });
    window.source = row;
    h.callWS = async () => ({ ...row });
    fixture.configure({ ...fixture.config, adapter: change === 'auto' ? 'auto' : 'standard' });
    fixture.refresh();
  }, change);
  await expect.poll(() => page.evaluate(() => fixture.cards[0]._identity?.registryRead)).toBe(true);
  await page.evaluate(change => {
    const h = fixture.hass, id = fixture.config.entity;
    window.rangeReads = 0;
    window.subscriptions = 0;
    h.connection.subscribeEvents = async () => {
      window.subscriptions++;
      if (change === 'listener failure' && window.subscriptions === 1) throw Error('offline');
      if (change === 'both' && window.subscriptions <= 3) throw Error('offline');
      return () => {};
    };
    h.callWS = async () => { window.rangeReads++; throw Error('offline'); };
    if (change === 'copy') h.entities[id] = { ...h.entities[id] };
    if (change === 'session') h.connection.socket = {};
    if (change === 'target support') h.states[id].attributes.supported_features = 2;
    if (['id','device_id','config_entry_id','unique_id'].includes(change)) h.entities[id][change] = 'replacement';
    delete h.entities[id].platform;
    fixture.refresh();
  }, change);
  for (const ms of [1100, 2100, 4100, 5100]) {
    await page.clock.fastForward(ms);
    await page.evaluate(() => fixture.refresh());
  }
  await page.evaluate(() => {
    fixture.hass.callWS = async () => { window.rangeReads++; return { ...window.source }; };
    for (let i = 0; i < 5; i++) fixture.refresh();
  });
}

for (const change of ['standard', 'auto', 'copy', 'both']) {
  test(`range verification retry when the same integration returns (${change})`, async ({ page }) => {
    await loseRangePlatform(page, change);
    const retry = retryRange(page), low = increase(page, 'target_temp_low');
    await expect(retry).toBeEnabled();
    await page.evaluate(copy => {
      const h = fixture.hass, id = fixture.config.entity;
      if (copy) h.entities[id] = { ...window.source };
      else h.entities[id].platform = window.source.platform;
      h.callWS = () => new Promise(resolve => { window.rangeReads++; window.finishRead = resolve; });
      fixture.refresh();
    }, change === 'copy');
    await page.clock.fastForward(60000);
    await page.evaluate(() => { for (let i = 0; i < 5; i++) fixture.refresh(); });
    const counts = () => page.evaluate(() => [window.rangeReads, window.subscriptions]);
    const listeners = change === 'both' ? 3 : 1;
    expect(await counts()).toEqual([3, listeners]);
    await expect(low).toBeDisabled();
    await expect(retry).toBeEnabled();
    if (change === 'both') {
      await retry.click();
      await expect(retry).toBeEnabled();
      expect(await counts()).toEqual([3, 4]);
    }
    await retry.press('Enter');
    await expect(retry).toBeDisabled();
    await expect(low).toBeDisabled();
    await retry.evaluate(button => button.click());
    expect(await counts()).toEqual([4, change === 'both' ? 4 : 1]);
    await page.evaluate(() => window.finishRead({ ...window.source }));
    await expect(low).toBeEnabled();
    await expect(retry).toHaveCount(0);
    expect(await calls(page)).toEqual([]);
    await low.click();
    expect(await calls(page)).toEqual([{ domain:'climate', service:'set_temperature',
      payload:{ entity_id:'climate.fixture_thermostat', target_temp_low:19.5, target_temp_high:24 } }]);
  });
}

for (const field of ['platform', 'device_id', 'session', 'target support']) {
  test(`range verification retry when the integration returns rejects changed ${field}`, async ({ page }) => {
    await loseRangePlatform(page, 'standard');
    await retryRange(page).evaluate((button, field) => {
      const h = fixture.hass, id = fixture.config.entity;
      h.entities[id] = { ...window.source };
      if (field === 'session') h.connection.socket = {};
      else if (field === 'target support') h.states[id].attributes.supported_features = 3;
      else h.entities[id][field] = 'other';
      button.click();
    }, field);
    expect(await page.evaluate(() => window.rangeReads)).toBe(3);
    await page.evaluate(() => {
      fixture.hass.callWS = () => new Promise(() => {});
      fixture.refresh();
    });
    await expect(retryRange(page)).toHaveCount(0);
    expect(await page.evaluate(() => fixture.cards[0].model().canSet)).toBe(false);
    expect(await calls(page)).toEqual([]);
  });
}

test('range verification retry when the integration returns rejects stale target support before the next refresh', async ({ page }) => {
  await loseRangePlatform(page, 'standard');
  await page.evaluate(() => {
    const h = fixture.hass;
    h.entities[fixture.config.entity].platform = window.source.platform;
    h.callWS = () => new Promise(resolve => { window.finishRead = resolve; });
    fixture.refresh();
  });
  await retryRange(page).click();
  await page.evaluate(() => {
    fixture.hass.states[fixture.config.entity].attributes.supported_features = 3;
    window.finishRead({ ...window.source });
  });
  expect(await page.evaluate(() => fixture.cards[0].model().canSet)).toBe(false);
  expect(await calls(page)).toEqual([]);
});

for (const change of ['in place','copy','auto','listener failure']) {
  test(`range verification retry after loss of just the platform label (${change})`, async ({page}) => {
    await loseRangePlatform(page, change);
    const retry = retryRange(page), low = increase(page, 'target_temp_low');
    await expect(low).toBeDisabled();
    await expect(retry).toBeEnabled();
    const counts = () => page.evaluate(() => [window.rangeReads, window.subscriptions]);
    const [reads, subscriptions] = await counts();
    await retry.press('Enter');
    await expect(low).toBeEnabled();
    expect(await counts()).toEqual([reads + 1, subscriptions]);
    await expect(retry).toHaveCount(0);
    expect(await calls(page)).toEqual([]);
    await low.click();
    expect(await calls(page)).toEqual([{ domain:'climate', service:'set_temperature',
      payload:{ entity_id:'climate.fixture_thermostat', target_temp_low:19.5, target_temp_high:24 } }]);
  });
}

test('range verification retry after platform loss recovers listener and read separately', async ({page}) => {
  await loseRangePlatform(page, 'both');
  const retry = retryRange(page), low = increase(page, 'target_temp_low');
  const counts = () => page.evaluate(() => [window.rangeReads, window.subscriptions]);
  expect(await counts()).toEqual([3, 3]);
  await expect(low).toBeDisabled();
  await retry.click();
  await expect(retry).toBeEnabled();
  expect(await counts()).toEqual([3, 4]);
  await expect(low).toBeDisabled();
  await retry.click();
  await expect(low).toBeEnabled();
  expect(await counts()).toEqual([4, 4]);
  expect(await calls(page)).toEqual([]);
});

for (const change of ['id','device_id','config_entry_id','unique_id','session','target support']) {
  test(`range verification retry does not transfer label recovery across a change of ${change}`, async ({page}) => {
    await loseRangePlatform(page, change);
    await expect(retryRange(page)).toHaveCount(0);
    await expect(increase(page, 'target_temp_low')).toBeDisabled();
    expect(await calls(page)).toEqual([]);
  });
}

// A verified read can complete before notification setup. The independent
// check after activation has a separate three-read budget.
async function exhaustRangeReads(page, { timeout = false, manual = false, provider = 'generic_thermostat' } = {}) {
  if (manual) {
    await exhaustRangeWatch(page);
    await retryRange(page).click();
  } else {
    await page.clock.install();
    await page.evaluate(platform => {
      const h = fixture.hass, id = fixture.config.entity;
      h.connection.socket = {};
      h.entities = { [id]: { entity_id: id, device_id: 'original' } };
      Object.assign(h.states[id].attributes, { supported_features: 2, temperature: null,
        target_temp_low: 19, target_temp_high: 24 });
      window.listeners = [];
      h.connection.subscribeEvents = fn => new Promise(resolve => window.listeners.push({ fn, resolve }));
      h.callWS = async () => ({ entity_id: id, device_id: 'original', platform });
      fixture.refresh();
    }, provider);
    await expect.poll(() => page.evaluate(() => fixture.cards[0]._identity?.platform)).toBe(provider);
  }
  await page.evaluate(timeout => {
    window.checks = [];
    fixture.hass.callWS = () => new Promise((resolve, reject) => {
      window.checks.push({ resolve, reject });
      if (!timeout && window.checks.length <= 3) reject(Error('Registry offline'));
    });
    const listener = window.listeners.at(-1);
    window.notifyRegistry = () => listener.fn({ data: { action: 'update', entity_id: fixture.config.entity } });
    listener.resolve(() => {});
  }, timeout);
  for (let i = 0; i < 3; i++) {
    if (i) {
      await page.clock.fastForward(i * 1000 + 1);
      await page.evaluate(() => fixture.refresh());
    }
    if (timeout) await page.clock.fastForward(10001);
    if (i < 2) await expect(retryRange(page)).toHaveCount(0);
  }
  expect(await page.evaluate(() => window.checks.length)).toBe(3);
}

test('range verification retry when the integration returns supersedes pending reads and keeps the budget', async ({ page }) => {
  await exhaustRangeReads(page);
  const retry = retryRange(page), low = increase(page, 'target_temp_low');
  await retry.click();
  await page.evaluate(() => {
    const row = fixture.hass.entities[fixture.config.entity];
    row.platform = 'generic_thermostat';
    fixture.refresh();
    window.checks[3].resolve({ ...row });
  });
  await expect(retry).toBeEnabled();
  await expect(low).toBeDisabled();
  await retry.click();
  await page.evaluate(() => {
    window.notifyRegistry();
    window.checks[4].resolve({ ...fixture.hass.entities[fixture.config.entity] });
  });
  await expect(retry).toBeEnabled();
  await expect(low).toBeDisabled();
  await retry.click();
  await page.clock.fastForward(10001);
  await page.evaluate(() => {
    window.checks[5].resolve({ ...fixture.hass.entities[fixture.config.entity] });
    for (let i = 0; i < 4; i++) fixture.refresh();
  });
  await expect(retry).toBeEnabled();
  await expect(low).toBeDisabled();
  expect(await page.evaluate(() => window.checks.length)).toBe(6);
  await retry.click();
  await page.evaluate(() => window.checks[6].resolve({ ...fixture.hass.entities[fixture.config.entity] }));
  await expect(low).toBeEnabled();
  await page.evaluate(() => window.notifyRegistry());
  await expect(low).toBeEnabled();
  expect(await page.evaluate(() => window.checks.length)).toBe(7);
  expect(await calls(page)).toEqual([]);
});

for (const timeout of [false, true]) {
  test(`range verification retry reads once after three ${timeout ? 'timeouts' : 'rejections'} with an active listener`, async ({ page }) => {
    await exhaustRangeReads(page, { timeout, manual: timeout });
    const retry = retryRange(page), low = increase(page, 'target_temp_low');
    await expect(retry).toBeEnabled();
    await page.clock.fastForward(60000);
    await page.evaluate(() => {
      for (let i = 0; i < 5; i++) { fixture.refresh(); window.notifyRegistry(); }
    });
    expect(await page.evaluate(() => window.checks.length)).toBe(3);
    await retry.press('Enter');
    await expect(retry).toBeFocused();
    await expect(retry).toBeDisabled();
    await retry.evaluate(button => button.click());
    await page.evaluate(() => {
      window.checks[0].resolve({ entity_id: fixture.config.entity, platform: 'generic_thermostat' });
      fixture.refresh();
      fixture.cards[0]._temperature(19.5, 'target_temp_low');
    });
    await expect(low).toBeDisabled();
    expect(await page.evaluate(() => [window.checks.length, window.listeners.length])).toEqual([4, timeout ? 4 : 1]);
    await page.evaluate(() => window.checks[3].resolve({
      entity_id: fixture.config.entity, platform: 'generic_thermostat', device_id: 'original',
    }));
    await expect(low).toBeEnabled();
    await expect(retry).toHaveCount(0);
    await expect(card(page).locator('[data-device]')).toBeFocused();
    expect(await calls(page)).toEqual([]);
    await low.click();
    expect(await calls(page)).toEqual([{ domain:'climate', service:'set_temperature',
      payload:{ entity_id:'climate.fixture_thermostat', target_temp_low:19.5, target_temp_high:24 } }]);
  });
}

test('range verification retry retires late, superseded and conflicting reads without refilling the budget', async ({ page }) => {
  await exhaustRangeReads(page);
  const retry = retryRange(page), low = increase(page, 'target_temp_low');
  await retry.click();
  await page.clock.fastForward(10001);
  await expect(retry).toBeEnabled();
  await retry.click();
  await page.evaluate(() => {
    const reply = { entity_id: fixture.config.entity, platform: 'generic_thermostat', device_id: 'original' };
    window.checks[3].resolve(reply);
    window.notifyRegistry();
    window.checks[4].resolve(reply);
  });
  await expect(low).toBeDisabled();
  await expect(retry).toBeEnabled();
  await retry.click();
  await page.evaluate(() => window.checks[5].resolve({
    entity_id: fixture.config.entity, platform: 'generic_thermostat', device_id: 'other',
  }));
  await expect(retry).toBeEnabled();
  await page.clock.fastForward(60000);
  await page.evaluate(() => { fixture.refresh(); window.notifyRegistry(); });
  expect(await page.evaluate(() => window.checks.length)).toBe(6);
  await expect(low).toBeDisabled();
  await retry.click();
  await page.evaluate(() => window.checks[6].resolve({
    entity_id: fixture.config.entity, platform: 'lyric', device_id: 'original',
  }));
  await expect.poll(() => page.evaluate(() => fixture.cards[0]._identity?.platform)).toBe('lyric');
  await expect(retry).toHaveCount(0);
  expect(await page.evaluate(() => fixture.cards[0].model().canSet)).toBe(false);
  expect(await calls(page)).toEqual([]);
});

test('range verification retry keeps a rejected read bounded and respects a replacement VT', async ({ page }) => {
  await exhaustRangeReads(page);
  const retry = retryRange(page);
  await retry.click();
  await page.evaluate(() => window.checks[3].reject(Error('Still offline')));
  await expect(retry).toBeEnabled();
  await page.clock.fastForward(60000);
  await page.evaluate(() => { fixture.refresh(); window.notifyRegistry(); });
  expect(await page.evaluate(() => window.checks.length)).toBe(4);
  await retry.click();
  await page.evaluate(() => window.checks[4].resolve({
    entity_id: fixture.config.entity, platform: 'versatile_thermostat', device_id: 'original',
  }));
  await expect.poll(() => page.evaluate(() => fixture.cards[0]._identity?.platform)).toBe('versatile_thermostat');
  await expect(retry).toHaveCount(0);
  expect(await page.evaluate(() => fixture.cards[0].model().canSet)).toBe(false);
  expect(await calls(page)).toEqual([]);
});

test('range verification retry ignores stale actions across edits, registry changes and reconnect', async ({ page }) => {
  await exhaustRangeReads(page);
  const retry = retryRange(page);
  await retry.evaluate(button => { fixture.cards[0].editMode = true; button.click(); });
  await expect(retry).toHaveCount(0);
  await page.evaluate(() => { fixture.cards[0].editMode = false; });
  await retry.evaluate(button => { window.notifyRegistry(); button.click(); });
  await retry.evaluate(button => { fixture.hass.connection.socket = {}; button.click(); });
  expect(await page.evaluate(() => window.checks.length)).toBe(3);
  await page.evaluate(() => fixture.refresh());
  await expect(retry).toHaveCount(0);
  await expect(increase(page, 'target_temp_low')).toBeDisabled();
  expect(await calls(page)).toEqual([]);
});

test('range verification retry never transfers a manual read to a replacement row', async ({ page }) => {
  await exhaustRangeReads(page);
  await retryRange(page).click();
  await page.evaluate(() => {
    const entity_id = fixture.config.entity;
    fixture.hass.entities[entity_id].device_id = 'replacement';
    fixture.refresh();
    window.checks[3].resolve({ entity_id, platform: 'generic_thermostat', device_id: 'original' });
  });
  await expect(retryRange(page)).toHaveCount(0);
  await expect(increase(page, 'target_temp_low')).toBeDisabled();
  expect(await page.evaluate(() => window.checks.length)).toBe(4);
  expect(await calls(page)).toEqual([]);
});

test('range verification retry does not offer the standard read path to Lyric', async ({ page }) => {
  await exhaustRangeReads(page, { provider: 'lyric' });
  await expect(retryRange(page)).toHaveCount(0);
  expect(await page.evaluate(() => fixture.cards[0].model().canSet)).toBe(false);
  expect(await calls(page)).toEqual([]);
});

for (const listenerFails of [false, true]) {
  test(`range verification retry requires a prior verified thermostat when listener setup ${listenerFails ? 'fails' : 'succeeds'}`, async ({ page }) => {
    await page.clock.install();
    await page.evaluate(listenerFails => {
      const h = fixture.hass, id = fixture.config.entity;
      h.connection.socket = {};
      h.entities = { [id]: { entity_id: id } };
      Object.assign(h.states[id].attributes, { supported_features: 2, temperature: null,
        target_temp_low: 19, target_temp_high: 24 });
      h.callWS = async () => { throw Error('Registry offline'); };
      h.connection.subscribeEvents = async () => {
        if (listenerFails) throw Error('No listener');
        return () => {};
      };
      fixture.refresh();
    }, listenerFails);
    for (let i = 0; i < 4; i++) {
      await page.clock.fastForward(5000);
      await page.evaluate(() => fixture.refresh());
    }
    await expect(retryRange(page)).toHaveCount(0);
    await expect(increase(page, 'target_temp_low')).toBeDisabled();
    await page.evaluate(() => {
      fixture.hass.connection.socket = {};
      fixture.hass.connection.subscribeEvents = async () => () => {};
      fixture.hass.callWS = async ({ entity_id }) => ({ entity_id, platform: 'generic_thermostat' });
      fixture.refresh();
    });
    await expect(increase(page, 'target_temp_low')).toBeEnabled();
    expect(await calls(page)).toEqual([]);
  });
}

test('Lyric initial subscription gap blocks a stale Standard pair after a rejected subscription', async ({ page }) => {
  await page.evaluate(() => {
    const h = fixture.hass, id = fixture.config.entity;
    h.connection.socket = {};
    h.entities = { [id]: { entity_id: id } };
    h.connection.subscribeEvents = async () => { throw Error('No listener'); };
    Object.assign(h.states[id].attributes, { supported_features: 2, temperature: null,
      target_temp_low: 19, target_temp_high: 24 });
    fixture.refresh();
  });
  await expect(increase(page, 'target_temp_low')).toBeDisabled();
  await page.evaluate(() => {
    fixture.cards[0]._temperature(19.5, 'target_temp_low');
    fixture.hass.connection.subscribeEvents = async () => () => {};
    fixture.refresh();
  });
  await expect(increase(page, 'target_temp_low')).toBeEnabled();
  expect(await calls(page)).toEqual([]);
});

for (const failure of ['rejection', 'invalid unsubscribe']) {
  test(`Lyric range subscription recovery after ${failure} catches missed and subsequent changes`, async ({ page }) => {
    await page.evaluate(failure => {
      window.subscriptions = 0;
      fixture.hass.connection.subscribeEvents = async listener => {
        if (++window.subscriptions === 1) {
          if (failure === 'rejection') throw Error('Subscription unavailable');
          return null;
        }
        window.notifyRegistry = listener;
        return () => { window.stopped = true; };
      };
    }, failure);
    await partialLyricRange(page, 'heat');
    expect(await page.evaluate(() => window.subscriptions)).toBe(1);
    await page.evaluate(() => {
      fixture.hass.callWS = async ({ entity_id }) => ({ entity_id, platform: 'generic_thermostat' });
      for (let i = 0; i < 5; i++) fixture.refresh();
    });
    expect(await page.evaluate(() => window.subscriptions)).toBe(2);
    await expect.poll(() => page.evaluate(() => fixture.cards[0].model().canSet)).toBe(true);
    await page.evaluate(() => {
      fixture.hass.callWS = async ({ entity_id }) => ({ entity_id, platform: 'lyric' });
      window.notifyRegistry({ data: { action: 'update', entity_id: fixture.config.entity } });
    });
    await expect.poll(() => page.evaluate(() => fixture.cards[0]._identity?.platform)).toBe('lyric');
    expect(await page.evaluate(() => fixture.cards[0].model().canSet)).toBe(false);
    await page.evaluate(() => fixture.cards[0].remove());
    expect(await page.evaluate(() => window.stopped)).toBe(true);
    expect(await calls(page)).toEqual([]);
  });
}

for (const outcome of ['late resolution', 'late rejection', 'delayed timer', 'Lyric replacement']) {
  test(`Lyric range listener deadline protects the next watch after ${outcome}`, async ({ page }) => {
    await page.clock.install();
    await page.evaluate(() => {
      const h = fixture.hass, id = fixture.config.entity;
      h.connection.socket = {};
      h.entities = { [id]: { entity_id: id } };
      Object.assign(h.states[id].attributes, { supported_features: 2, temperature: null,
        target_temp_low: 19, target_temp_high: 24 });
      window.reads = 0;
      h.callWS = async () => ({ entity_id: id, platform: ++window.reads === 1 ? 'generic_thermostat' : window.provider });
      window.listeners = [];
      window.stops = 0;
      h.connection.subscribeEvents = fn => new Promise((resolve, reject) => {
        window.listeners.push({ fn, resolve, reject });
      });
      fixture.refresh();
    });
    await expect(increase(page, 'target_temp_low')).toBeDisabled();
    if (outcome === 'delayed timer') await page.evaluate(() => {
      const now = Date.now();
      Date.now = () => now + 10000;
      window.listeners[0].resolve(() => { window.stops++; });
    });
    else await page.clock.fastForward(10001);
    await page.evaluate(() => { for (let n = 0; n < 5; n++) fixture.refresh(); });
    expect(await page.evaluate(() => window.listeners.length)).toBe(2);
    await expect(increase(page, 'target_temp_low')).toBeDisabled();
    await page.evaluate(outcome => {
      window.provider = outcome === 'Lyric replacement' ? 'lyric' : 'generic_thermostat';
      window.listeners[1].resolve(() => { window.stops++; });
    }, outcome);
    await page.evaluate(outcome => {
      const old = window.listeners[0];
      if (outcome === 'late rejection') old.reject(Error('Retired'));
      else if (outcome !== 'delayed timer') old.resolve(() => { window.stops++; });
      old.fn({ data: { action: 'remove', entity_id: fixture.config.entity } });
      fixture.refresh();
    }, outcome);
    expect(await page.evaluate(() => [window.stops, window.reads, fixture.cards[0].model().canSet]))
      .toEqual([outcome === 'late rejection' ? 0 : 1, 2, outcome !== 'Lyric replacement']);
    expect(await calls(page)).toEqual([]);
  });
}

test('Lyric range listener deadlines stop after three attempts until a new session', async ({ page }) => {
  await page.clock.install();
  await page.evaluate(() => {
    window.attempts = 0;
    fixture.hass.connection.subscribeEvents = () => {
      window.attempts++;
      return new Promise(() => {});
    };
  });
  await partialLyricRange(page, 'cool');
  for (let i = 0; i < 5; i++) {
    await page.clock.fastForward(10001);
    await page.evaluate(() => fixture.refresh());
  }
  expect(await page.evaluate(() => window.attempts)).toBe(3);
  await page.evaluate(() => { fixture.hass.connection.socket = {}; fixture.refresh(); });
  expect(await page.evaluate(() => window.attempts)).toBe(4);
  expect(await calls(page)).toEqual([]);
});

test('Lyric range subscription recovery bounds repeated failures and resets after reconnect', async ({ page }) => {
  await page.evaluate(() => {
    window.attempts = 0;
    fixture.hass.connection.subscribeEvents = async () => { window.attempts++; throw Error('Unavailable'); };
  });
  await partialLyricRange(page, 'cool');
  for (let i = 0; i < 6; i++) await page.evaluate(() => fixture.refresh());
  expect(await page.evaluate(() => window.attempts)).toBe(3);
  await page.evaluate(() => {
    fixture.hass.connection.socket = {};
    fixture.hass.connection.subscribeEvents = async () => { window.attempts++; return () => {}; };
    fixture.refresh();
  });
  await page.evaluate(() => fixture.refresh());
  expect(await page.evaluate(() => window.attempts)).toBe(4);
  expect(await calls(page)).toEqual([]);
});

for (const late of ['success', 'failure']) {
  test(`Lyric range subscription recovery ignores a retired subscription's late ${late}`, async ({ page }) => {
    await page.evaluate(() => {
      window.subscriptions = 0;
      window.retiredStops = 0;
      fixture.hass.connection.subscribeEvents = async listener => {
        if (++window.subscriptions === 1) return new Promise((resolve, reject) => {
          window.retired = { listener, resolve, reject };
        });
        window.currentListener = listener;
        return () => { window.currentStopped = true; };
      };
    });
    await partialLyricRange(page, 'heat');
    await page.evaluate(() => { fixture.hass.connection.socket = {}; fixture.refresh(); });
    await page.evaluate(late => {
      if (late === 'failure') window.retired.reject(Error('Late rejection'));
      else window.retired.resolve(() => { window.retiredStops++; });
    }, late);
    await page.evaluate(() => {
      fixture.refresh();
      fixture.hass.callWS = async ({ entity_id }) => ({ entity_id, platform: 'generic_thermostat' });
      window.retired.listener({ data: { action: 'remove', entity_id: fixture.config.entity } });
    });
    expect(await page.evaluate(() => [window.subscriptions, window.retiredStops, !!window.currentStopped,
      fixture.cards[0].model().canSet])).toEqual([2, late === 'success' ? 1 : 0, false, false]);
    await page.evaluate(() => window.currentListener({ data: { action: 'update', entity_id: fixture.config.entity } }));
    await expect.poll(() => page.evaluate(() => fixture.cards[0].model().canSet)).toBe(true);
    expect(await calls(page)).toEqual([]);
  });
}

test('Lyric range-only registry events retire stale reads, ignore unrelated updates and stop on detach', async ({ page }) => {
  await page.evaluate(() => {
    fixture.hass.connection.subscribeEvents = async (listener, type) => {
      if (type !== 'entity_registry_updated') throw Error('Unexpected subscription');
      window.notifyRegistry = listener;
      return () => { window.stopped = true; };
    };
  });
  await partialLyricRange(page, 'heat');
  await page.evaluate(() => {
    const entity_id = fixture.config.entity;
    window.lookups = [];
    fixture.hass.callWS = () => new Promise(resolve => window.lookups.push(resolve));
    window.notifyRegistry({ data: { action:'update', entity_id:'sensor.unrelated' } });
    fixture.hass.states[entity_id].attributes.current_temperature++;
    fixture.refresh();
  });
  expect(await page.evaluate(() => window.lookups.length)).toBe(0);
  await page.evaluate(() => {
    const entity_id = fixture.config.entity;
    window.notifyRegistry({ data: { action:'remove', entity_id } });
    window.notifyRegistry({ data: { action:'create', entity_id } });
    window.lookups[0]({ entity_id, platform:'generic_thermostat' });
  });
  expect(await page.evaluate(() => fixture.cards[0].model().canSet)).toBe(false);
  await page.evaluate(() => window.lookups[1]({ entity_id:fixture.config.entity, platform:'generic_thermostat' }));
  await expect(increase(page,'target_temp_low')).toBeEnabled();
  await page.evaluate(() => {
    fixture.cards[0].remove();
    window.notifyRegistry({ data: { action:'update', entity_id:fixture.config.entity } });
  });
  expect(await page.evaluate(() => [window.stopped,window.lookups.length])).toEqual([true,2]);
  expect(await calls(page)).toEqual([]);
});

for (const adapter of ['auto', 'standard']) {
  for (const platform of [null, 'generic_thermostat', 'lyric']) {
    test(`Lyric registry timeout cannot verify ${platform ?? 'a missing row'} under ${adapter}`, async ({ page }) => {
      await page.clock.install();
      await page.evaluate(({ adapter, platform }) => {
        const entity_id = fixture.config.entity;
        fixture.hass.connection.socket = {};
        fixture.hass.entities = {};
        fixture.hass.states[entity_id].attributes.is_ready = false;
        window.reads = [];
        fixture.hass.callWS = () => new Promise(resolve => window.reads.push(resolve));
        fixture.configure({ ...fixture.config, adapter });
        if (platform) fixture.hass.entities[entity_id] = { entity_id, platform };
        fixture.refresh();
      }, { adapter, platform });
      await page.clock.fastForward(10100);
      await page.evaluate(() => fixture.cards[0]._temperature(22));
      expect(await calls(page)).toEqual([]);
      await expect(increase(page)).toBeDisabled();
      await page.evaluate(() => {
        window.reads[0]({ entity_id:fixture.config.entity, platform:'generic_thermostat' });
        fixture.refresh();
      });
      await expect(increase(page)).toBeDisabled();
      await page.clock.fastForward(1100);
      await page.evaluate(() => {
        const entity_id = fixture.config.entity;
        fixture.hass.entities = { [entity_id]: { entity_id, platform:'versatile_thermostat' } };
        fixture.refresh();
        window.reads[1]({ entity_id, platform:'versatile_thermostat' });
      });
      expect(await page.evaluate(() => fixture.cards[0].model().provider.kind)).toBe('vtherm');
      await expect(increase(page)).toBeDisabled();
      await page.evaluate(() => { fixture.hass.states[fixture.config.entity].attributes.is_ready = true; fixture.refresh(); });
      await expect(increase(page)).toBeEnabled();
      expect(await calls(page)).toEqual([]);
    });
  }
}

for (const [features, outcome] of [
  [2, 'reply'], [2, 'rejection'], [2, 'timeout'], [2, 'in-place label'], [2, 'unready VT'],
  [2, 'third failure'], [2, 'label removed'], [2, 'platform changed'],
  [1, 'rejection'], [1, 'in-place label'], [3, 'timeout'], [3, 'unready VT'],
]) {
  test(`Lyric platform-only change during the last registry attempt with ${outcome} (features ${features})`, async ({ page }) => {
    await page.clock.install();
    await partialLyricRange(page, 'heat');
    await page.evaluate(({ features, outcome }) => {
      const entity_id = fixture.config.entity;
      Object.assign(fixture.hass.states[entity_id].attributes, {
        supported_features:features, temperature:features === 2 ? null : 20,
      });
      window.reads = [];
      fixture.hass.entities[entity_id].id = 'same';
      if (['label removed','platform changed'].includes(outcome)) fixture.hass.entities[entity_id].platform = 'lyric';
      fixture.hass.connection.socket = {};
      fixture.hass.callWS = () => new Promise((resolve, reject) => window.reads.push({resolve, reject}));
      fixture.refresh();
    }, { features, outcome });
    for (const [index, delay] of [[0, 1100], [1, 2100]]) {
      await page.evaluate(i => window.reads[i].reject(Error('Offline')), index);
      await page.clock.fastForward(delay);
      await page.evaluate(() => fixture.refresh());
    }
    await page.evaluate(outcome => {
      const entity_id = fixture.config.entity;
      fixture.hass.entities[entity_id].platform = outcome === 'unready VT' ? 'versatile_thermostat' : 'lyric';
      if (outcome === 'label removed') delete fixture.hass.entities[entity_id].platform;
      if (outcome === 'platform changed') fixture.hass.entities[entity_id].platform = 'generic_thermostat';
      if (outcome !== 'in-place label') {
        fixture.refresh();
        fixture.refresh();
      }
      if (outcome === 'rejection') window.reads[2].reject(Error('Stale read'));
      else if (outcome !== 'timeout') window.reads[2].resolve({ entity_id, id:'same', platform:'lyric' });
    }, outcome);
    if (outcome === 'timeout') await page.clock.fastForward(10100);
    expect(await page.evaluate(() => window.reads.length)).toBe(4);
    expect(await page.evaluate(() => fixture.cards[0].model().ready)).toBe(false);
    await page.evaluate(outcome => {
      const entity_id = fixture.config.entity;
      if (outcome === 'third failure') window.reads[3].reject(Error('Offline'));
      else window.reads[3].resolve({ platform:'lyric', ...fixture.hass.entities[entity_id] });
    }, outcome);
    await page.clock.fastForward(5100);
    await page.evaluate(() => fixture.refresh());
    expect(await page.evaluate(() => window.reads.length)).toBe(4);
    expect(await page.evaluate(() => fixture.cards[0].model().ready)).toBe(!['third failure', 'unready VT'].includes(outcome));
    expect(await calls(page)).toEqual([]);
  });
}

test('Lyric registry burst outlives a hung read and ignores its late response', async ({ page }) => {
  await page.clock.install();
  await page.evaluate(() => {
    fixture.hass.connection.subscribeEvents = async fn => { window.notifyRegistry = fn; return () => {}; };
  });
  await partialLyricRange(page, 'heat');
  await page.evaluate(() => {
    window.lookups = [];
    fixture.hass.callWS = () => new Promise(resolve => window.lookups.push(resolve));
    window.changed = () => window.notifyRegistry({ data:{ action:'update', entity_id:fixture.config.entity } });
    window.changed();
  });
  await page.clock.fastForward(8000);
  await page.evaluate(() => { window.changed(); window.changed(); });
  expect(await page.evaluate(() => window.lookups.length)).toBe(1);
  await page.clock.fastForward(2100);
  expect(await page.evaluate(() => window.lookups.length)).toBe(2);
  expect(await page.evaluate(() => fixture.cards[0].model().ready)).toBe(false);
  await page.evaluate(() => window.lookups[1]({ entity_id:fixture.config.entity, platform:'generic_thermostat' }));
  await expect(increase(page, 'target_temp_low')).toBeEnabled();
  await page.evaluate(() => window.lookups[0]({ entity_id:fixture.config.entity, platform:'lyric' }));
  await page.clock.fastForward(20000);
  await expect(increase(page, 'target_temp_low')).toBeEnabled();
  expect(await page.evaluate(() => window.lookups.length)).toBe(2);
  expect(await calls(page)).toEqual([]);
});

test('Lyric unanswered reads stay bounded and cannot verify a replacement after reconnect', async ({ page }) => {
  await page.clock.install();
  await partialLyricRange(page, 'cool');
  await page.evaluate(() => {
    window.lookups = [];
    fixture.hass.callWS = () => new Promise(resolve => window.lookups.push(resolve));
    fixture.hass.entities[fixture.config.entity].device_id = 'replacement';
    fixture.refresh();
  });
  for (const delay of [1100, 2100, 4100]) {
    await page.clock.fastForward(10100);
    await page.clock.fastForward(delay);
    await page.evaluate(() => fixture.refresh());
  }
  expect(await page.evaluate(() => window.lookups.length)).toBe(3);
  await page.evaluate(() => {
    fixture.hass.connection.socket = {};
    fixture.refresh();
    for (const resolve of window.lookups.slice(0, 3)) resolve({ entity_id:fixture.config.entity, platform:'generic_thermostat' });
  });
  expect(await page.evaluate(() => fixture.cards[0].model().ready)).toBe(false);
  await page.evaluate(() => window.lookups[3]({ entity_id:fixture.config.entity, platform:'lyric', device_id:'replacement' }));
  expect(await page.evaluate(() => fixture.cards[0].model().ready)).toBe(true);
  await expect(increase(page, 'target_temp_low')).toHaveCount(0);
  expect(await calls(page)).toEqual([]);
});

for (const transition of ['label restored', 'label omitted', 'label present']) {
  for (const completion of ['late reply', 'timeout']) {
    test(`Lyric verifies the new device after a ${completion} with the ${transition}`, async ({ page }) => {
      await page.clock.install();
      await lyricState(page, 'heat', 20);
      await page.evaluate(transition => {
        const entity_id = fixture.config.entity;
        const row = { entity_id, device_id:'original' };
        if (transition !== 'label restored') row.platform = 'lyric';
        fixture.hass.entities = { [entity_id]:row };
        window.reads = [];
        fixture.hass.callWS = () => new Promise(resolve => window.reads.push(resolve));
        fixture.hass.connection.socket = {};
        fixture.refresh();
        row.device_id = 'replacement';
        if (transition === 'label omitted') delete row.platform;
        else row.platform = 'lyric';
        fixture.refresh();
      }, transition);
      const reply = (index, device_id) => page.evaluate(({ index, device_id }) => {
        window.reads[index]({ entity_id:fixture.config.entity, platform:'lyric', device_id });
      }, { index, device_id });
      expect(await page.evaluate(() => window.reads.length)).toBe(1);
      if (completion === 'timeout') await page.clock.fastForward(10100);
      else await reply(0, 'original');
      expect(await page.evaluate(() => window.reads.length)).toBe(2);
      await expect(increase(page)).toBeDisabled();
      await reply(1, 'replacement');
      await expect(increase(page)).toBeEnabled();
      if (completion === 'timeout') await reply(0, 'original');
      expect(await page.evaluate(() => fixture.cards[0]._identity.device_id)).toBe('replacement');
      expect(await calls(page)).toEqual([]);
    });
  }
}

for (const signal of ['frontend update', 'in-place change']) {
  test(`Lyric retires successful reads for earlier IDs without using retries on ${signal}`, async ({ page }) => {
    await partialLyricRange(page, 'heat');
    await page.evaluate(() => {
      const entity_id = fixture.config.entity;
      window.lookups = [];
      fixture.hass.callWS = () => new Promise(resolve => {
        const snapshot = { ...fixture.hass.entities[entity_id], platform:'generic_thermostat' };
        window.lookups.push(() => resolve(snapshot));
      });
      fixture.hass.entities[entity_id].device_id = 'device-0';
      fixture.refresh();
    });
    for (let i = 0; i < 4; i++) {
      await page.evaluate(({ i, signal }) => {
        fixture.hass.entities[fixture.config.entity].device_id = 'device-' + (i + 1);
        if (signal === 'frontend update') fixture.refresh();
        window.lookups[i]();
      }, { i, signal });
      expect(await page.evaluate(() => window.lookups.length)).toBe(i + 2);
      expect(await page.evaluate(() => fixture.cards[0].model().ready)).toBe(false);
    }
    await page.evaluate(() => window.lookups.at(-1)());
    await expect(increase(page, 'target_temp_low')).toBeEnabled();
    expect(await calls(page)).toEqual([]);
    await increase(page, 'target_temp_low').click();
    expect(await calls(page)).toEqual([{ domain:'climate', service:'set_temperature',
      payload:{ entity_id:'climate.fixture_thermostat', target_temp_low:19.5, target_temp_high:24 } }]);
  });
}

for (const first of ['stale reply', 'stale failure']) {
  test(`Lyric range notification burst recovers after a ${first} without spending the failure budget`, async ({ page }) => {
    await page.evaluate(() => {
      fixture.hass.connection.subscribeEvents = async fn => { window.notifyRegistry = fn; return () => {}; };
    });
    await partialLyricRange(page, 'cool');
    const count = () => page.evaluate(() => window.pendingReads.length);
    await page.evaluate(() => {
      const event = { data: { action: 'update', entity_id:fixture.config.entity } };
      window.pendingReads = [];
      window.retiredListener = window.notifyRegistry;
      fixture.hass.callWS = () => new Promise((resolve, reject) => window.pendingReads.push({resolve, reject}));
      for (let i = 0; i < 6; i++) window.notifyRegistry(event);
    });
    expect(await count()).toBe(1);
    await page.evaluate(first => {
      const read = window.pendingReads[0];
      if (first === 'stale reply') read.resolve({ entity_id:fixture.config.entity, platform:'generic_thermostat' });
      else read.reject(new Error('Old read failed'));
    }, first);
    expect(await count()).toBe(2);
    expect(await page.evaluate(() => fixture.cards[0].model().ready)).toBe(false);
    await page.evaluate(() => window.pendingReads[1].resolve({ entity_id:fixture.config.entity, platform:'lyric' }));
    expect(await page.evaluate(() => fixture.cards[0].model().choices.some(row => row.service === 'set_hvac_mode' && row.enabled))).toBe(true);
    await page.evaluate(() => {
      fixture.hass.connection.socket = {};
      fixture.refresh();
      window.retiredListener({ data: { action:'update', entity_id:fixture.config.entity } });
    });
    expect(await count()).toBe(3);
    expect(await calls(page)).toEqual([]);
  });
}

test('Lyric notification bursts do not reset the limit after three real read failures', async ({ page }) => {
  await page.clock.install();
  await page.evaluate(() => {
    fixture.hass.connection.subscribeEvents = async fn => { window.notifyRegistry = fn; return () => {}; };
  });
  await partialLyricRange(page, 'heat');
  await page.evaluate(() => {
    window.readCount = 0;
    fixture.hass.callWS = async () => { window.readCount++; throw Error('No registry response'); };
  });
  for (const delay of [0, 1010, 2010, 4010]) {
    if (delay) await page.clock.runFor(delay);
    await page.evaluate(() => window.notifyRegistry({ data:{action:'update', entity_id:fixture.config.entity} }));
  }
  expect(await page.evaluate(() => [window.readCount, fixture.cards[0].model().ready])).toEqual([3,false]);
  expect(await calls(page)).toEqual([]);
});

for (const result of ['same thermostat', 'different device', 'timeout', 'new session']) {
  test(`Lyric consecutive target updates while changing mode with ${result}`, async ({ page }) => {
    await page.clock.install();
    await page.evaluate(() => {
      const entity_id = fixture.config.entity;
      fixture.hass.entities = { [entity_id]: { entity_id, id:'original' } };
      fixture.hass.connection.socket = {};
      fixture.behavior = 'pending';
      window.lyric = { entity_id, id:'original', platform:'lyric', device_id:'first' };
      fixture.hass.callWS = async () => ({ ...window.lyric });
      fixture.refresh();
    });
    await expand(page);
    const selector = card(page).locator('[data-choice="hvac_mode"]');
    await selector.selectOption('off');
    await page.evaluate(() => {
      const state = fixture.hass.states[fixture.config.entity];
      window.proofs = [];
      fixture.hass.callWS = () => new Promise(resolve => window.proofs.push(resolve));
      for (const features of [3, 1, 3, 1]) {
        state.attributes.supported_features = features;
        fixture.refresh();
      }
      fixture.apply(fixture.calls[0]);
      fixture.pending[0].resolve();
    });
    await expect(selector).toBeDisabled();
    const status = () => page.evaluate(() => fixture.cards[0]._coordinator.status.phase);
    expect(await status()).toBe('accepted');
    if (result === 'timeout') await page.clock.runFor(10001);
    await page.evaluate(result => {
      if (result === 'new session') { fixture.hass.connection.socket = {}; fixture.refresh(); }
      window.proofs[0]({ ...window.lyric });
    }, result);
    expect(await page.evaluate(() => window.proofs.length)).toBe(2);
    expect(await status()).not.toBe('observed');
    await page.evaluate(result => window.proofs[1]({ ...window.lyric, device_id:result === 'different device' ? 'second' : 'first' }), result);
    expect(await status()).toBe(result === 'same thermostat' ? 'observed' : 'uncertain');
    expect(await calls(page)).toHaveLength(1);
  });
}

for (const change of ['remove event', 'row disappeared', 'range support lost']) {
  test(`Lyric range lookup cannot restore controls after ${change}`, async ({ page }) => {
    await page.evaluate(() => {
      fixture.hass.connection.subscribeEvents = async fn => { window.notifyRegistry = fn; return () => {}; };
    });
    await partialLyricRange(page, 'heat');
    await page.evaluate(change => {
      const entity_id = fixture.config.entity;
      const row = fixture.hass.entities[entity_id];
      const attrs = fixture.hass.states[entity_id].attributes;
      window.reads = [];
      fixture.hass.callWS = () => new Promise(resolve => window.reads.push(resolve));
      window.notifyRegistry({ data: { action:'update', entity_id } });
      if (change === 'range support lost') attrs.supported_features = 1;
      else delete fixture.hass.entities[entity_id];
      if (change === 'remove event') window.notifyRegistry({ data: { action:'remove', entity_id } });
      else fixture.refresh();
      attrs.supported_features = 2;
      fixture.hass.entities[entity_id] = row;
      fixture.refresh();
      window.reads[0]({ entity_id, platform:'generic_thermostat' });
    }, change);
    await page.evaluate(() => fixture.cards[0]._temperature(20, 'target_temp_low'));
    expect(await calls(page)).toEqual([]);
    expect(await page.evaluate(() => fixture.cards[0].model().canSet)).toBe(false);
  });
}

test('Lyric range-only overview keeps an observed mode on a matching registry response', async ({ page }) => {
  await partialLyricRange(page, 'heat');
  await expand(page);
  const selector = card(page).locator('[data-choice="hvac_mode"]');
  await selector.selectOption('cool');
  const status = () => page.evaluate(() => fixture.cards[0]._coordinator.presentationStatus.phase);
  await expect.poll(status).toBe('observed');
  const dialog = await overview(page);
  expect(await status()).toBe('observed');
  await expect(dialog).toContainText('Setting observed');
  expect(await calls(page)).toHaveLength(1);
});

for (const replacement of ['lyric', 'versatile_thermostat']) {
  for (const gap of ['removed row', 'restored platform', 'target support']) {
    test(`Lyric range recovery cannot grant an edit to a subsequent ${replacement} after ${gap}`, async ({ page }) => {
      await partialLyricRange(page, 'heat');
      await page.evaluate(() => {
        fixture.hass.callWS = async ({ entity_id }) => ({ entity_id, platform:'generic_thermostat' });
      });
      const dialog = await overview(page);
      await dialog.press('Escape');
      await expect(increase(page,'target_temp_low')).toBeEnabled();
      await page.evaluate(async ({ replacement, gap }) => {
        const entity_id = fixture.config.entity;
        const attrs = fixture.hass.states[entity_id].attributes;
        if (gap === 'removed row') delete fixture.hass.entities[entity_id];
        if (gap === 'restored platform') fixture.hass.entities[entity_id].platform = 'generic_thermostat';
        if (gap === 'target support') attrs.supported_features = 1;
        fixture.refresh();
        await Promise.resolve();
        fixture.hass.callWS = async () => ({ entity_id, platform:replacement });
        attrs.supported_features = 2;
        if (gap !== 'target support') fixture.hass.entities[entity_id] = { entity_id, id:'new' };
        await fixture.cards[0]._temperature(20,'target_temp_low');
        fixture.refresh();
      },{replacement,gap});
      await page.evaluate(() => fixture.cards[0]._temperature(20,'target_temp_low'));
      expect(await calls(page)).toEqual([]);
      expect(await page.evaluate(() => fixture.cards[0].model().canSet)).toBe(false);
    });
  }
}

for (const command of ['temperature', 'mode']) {
  for (const report of ['newer match', 'newer in place', 'older match', 'newer conflict', 'equal conflict']) {
    test(`Lyric acknowledgement reconciles reports before the next hass update (${command}, ${report})`, async ({ page }) => {
      await lyricState(page, 'heat', 20);
      await page.evaluate(command => {
        fixture.behavior = 'pending';
        const c = fixture.cards[0];
        if (command === 'temperature') c._temperature(22);
        else c._request('set_hvac_mode', { hvac_mode: 'off' });
      }, command);
      await page.waitForFunction(() => fixture.pending.length === 1);
      await page.evaluate(() => fixture.apply(fixture.calls[0]));
      const phase = () => page.evaluate(() => fixture.cards[0]._coordinator.presentationStatus.phase);
      expect(await phase()).toBe('pending');
      await page.evaluate(({ report, command }) => {
        const id = fixture.config.entity, state = fixture.hass.states[id];
        const next = report === 'newer in place' ? state : structuredClone(state);
        const delta = report === 'older match' ? -1000 : report === 'equal conflict' ? 0 : 1000;
        next.last_updated = new Date(Date.parse(state.last_updated) + delta).toISOString();
        if (report.endsWith('conflict')) {
          if (command === 'temperature') next.attributes.temperature = 19;
          else next.state = 'heat';
        }
        fixture.hass.states[id] = next;
        fixture.pending[0].resolve();
      }, { command, report });
      const expected = ['newer match', 'newer in place'].includes(report) ? 'observed' : 'uncertain';
      expect(await phase()).toBe(expected);
      await page.evaluate(() => fixture.refresh());
      expect(await phase()).toBe(expected);
      expect(await calls(page)).toHaveLength(1);
    });
  }
}

test('an omitted Lyric platform blocks explicit fallback on failed, mismatched and stale reads', async ({ page }) => {
  await page.clock.install();
  await lyricState(page, 'heat', 20);
  await page.evaluate(() => fixture.configure({ ...fixture.config, adapter: 'standard' }));
  await expect(increase(page)).toBeEnabled();
  await page.evaluate(() => {
    const id = fixture.config.entity;
    window.reads = 0;
    fixture.hass.callWS = async () => {
      if (++window.reads === 1) throw new Error('Offline');
      if (window.reads === 2) return { entity_id: 'climate.other', platform: 'generic_thermostat' };
      return new Promise(resolve => { window.finishRead = resolve; });
    };
    fixture.hass.entities = { [id]: { entity_id: id, id: 'first' } };
    fixture.refresh();
  });
  for (const delay of [0, 1000, 2000]) {
    await page.clock.runFor(delay);
    await page.evaluate(() => { fixture.refresh(); return fixture.cards[0]._temperature(22); });
    expect(await calls(page)).toEqual([]);
    await expect(increase(page)).toBeDisabled();
  }
  await page.evaluate(() => {
    const id = fixture.config.entity;
    fixture.hass.entities[id].id = 'second';
    window.finishRead({ entity_id: id, platform: 'generic_thermostat' });
  });
  // The reply for the previous ID cannot authorise the new one. Only a
  // third genuine failure on the fresh read can exhaust the retry limit.
  await expect(increase(page)).toBeDisabled();
  expect(await page.evaluate(() => window.reads)).toBe(4);
  await page.evaluate(() => window.finishRead({ entity_id:fixture.config.entity, platform:'generic_thermostat', id:'first' }));
  await page.clock.runFor(10000);
  await page.evaluate(() => { fixture.refresh(); return fixture.cards[0]._temperature(22); });
  await expect(increase(page)).toBeDisabled();
  expect(await page.evaluate(() => window.reads)).toBe(4);
  expect(await calls(page)).toEqual([]);
});

for (const locked of [false, true]) {
  test(`an omitted Lyric platform cannot bypass a fresh ${locked ? 'locked' : 'unready'} VT response`, async ({ page }) => {
    await lyricState(page, 'heat', 20);
    await page.evaluate(locked => {
      const id = fixture.config.entity;
      Object.assign(fixture.hass.states[id].attributes, {
        is_ready: locked, is_lock_configured: true, specific_states: { is_locked: locked },
      });
      fixture.hass.entities = { [id]: { entity_id: id } };
      fixture.hass.callWS = async ({ entity_id }) => ({ entity_id, platform: 'versatile_thermostat' });
      fixture.refresh();
    }, locked);
    expect(await page.evaluate(() => fixture.cards[0].model().provider.kind)).toBe('vtherm');
    await expect(increase(page)).toBeDisabled();
    await page.evaluate(() => fixture.cards[0]._temperature(21));
    expect(await calls(page)).toEqual([]);
  });
}

for (const change of [
  'different reply ID', 'changed back', 'removed after change', 'arrived during lookup',
  'completed in place', 'completed and removed', 'completed with a different ID',
]) {
  test(`a stale Lyric replacement read cannot grant range edits (${change})`, async ({ page }) => {
    await page.clock.install();
    await lyricState(page, 'heat', 20);
    await page.evaluate(change => {
      const entity_id = fixture.config.entity;
      Object.assign(fixture.hass.states[entity_id].attributes, {
        supported_features: 2, temperature: null, target_temp_low: 19, target_temp_high: 24,
      });
      window.reads = [];
      fixture.hass.callWS = () => new Promise(resolve => window.reads.push(resolve));
      const show = id => {
        fixture.hass.entities = id ? { [entity_id]: { entity_id, id } } : {};
        fixture.refresh();
      };
      if (change === 'arrived during lookup') {
        show(null);
        fixture.configure({ ...fixture.config, adapter: 'standard' });
        show('second');
      } else {
        show('first');
        if (change.startsWith('completed')) {
          Object.assign(fixture.hass.entities[entity_id], { id: 'second', platform: 'generic_thermostat' });
          if (change !== 'completed in place') fixture.refresh();
          if (change === 'completed and removed') show(null);
        } else if (change !== 'different reply ID') {
          show('second');
          show(change === 'changed back' ? 'first' : null);
        }
      }
      window.reads[0]({ entity_id, platform: 'generic_thermostat', id: change === 'different reply ID' ? 'other' : 'first' });
    }, change);
    await page.evaluate(() => fixture.cards[0]._temperature(20, 'target_temp_low'));
    expect(await calls(page)).toEqual([]);
    await expect(increase(page, 'target_temp_low')).toBeDisabled();
    if (change === 'arrived during lookup') {
      // Removal starts a read before the adapter edit starts its own.
      // Neither reply can verify the row that arrived after both reads.
      expect(await page.evaluate(() => window.reads.length)).toBe(2);
      await page.evaluate(() => window.reads[1]({ entity_id: fixture.config.entity,
        platform: 'generic_thermostat', id: 'first' }));
      await expect(increase(page, 'target_temp_low')).toBeDisabled();
    }
    await page.clock.runFor(1000);
    await page.evaluate(() => {
      fixture.refresh();
    });
    expect(await page.evaluate(() => window.reads.length)).toBe(change === 'arrived during lookup' ? 3 : 2);
    await page.evaluate(() => {
      const entity_id = fixture.config.entity;
      window.reads.at(-1)({ entity_id, id:fixture.hass.entities[entity_id]?.id ?? 'second', platform:'generic_thermostat' });
    });
    await expect(increase(page, 'target_temp_low')).toBeEnabled();
    expect(await calls(page)).toEqual([]);
  });
}

test('confirmed Lyric changeover remains read-only through repeated platform omissions', async ({ page }) => {
  await lyricState(page, 'heat');
  const reads = await page.evaluate(async () => {
    const entity_id = fixture.config.entity;
    let reads = 0;
    fixture.hass.callWS = async () => {
      reads++;
      return { entity_id, platform: 'lyric', device_id: null };
    };
    for (const complete of [false, false, true, false, false]) {
      fixture.hass.entities[entity_id] = complete ? { entity_id, platform: 'lyric' } : { entity_id, device_id: undefined };
      fixture.refresh();
      await Promise.resolve();
    }
    return reads;
  });
  expect(reads).toBe(2);
  await expect(card(page).locator('.condition')).toContainText(/read.only/i);
  await expect(increase(page, 'target_temp_low')).toBeDisabled();
  await page.evaluate(() => fixture.cards[0]._temperature(20, 'target_temp_low'));
  expect(await calls(page)).toEqual([]);
});

test('a partial Lyric row needs a fresh matching read and cannot contradict it by omission', async ({ page }) => {
  await page.clock.install();
  await page.evaluate(() => {
    const id = fixture.config.entity;
    fixture.hass.entities = { [id]: { entity_id: id, platform: 'lyric' } };
    fixture.registryFailure = true;
    fixture.refresh();
  });
  await expect(increase(page)).toBeDisabled();
  await page.clock.runFor(1000);
  await page.evaluate(() => {
    const id = fixture.config.entity;
    fixture.hass.entities = { [id]: { entity_id: id } };
    fixture.registryFailure = false;
    fixture.refresh(); // The lookup still returns the old generic platform.
  });
  await expect(increase(page)).toBeDisabled();
  await page.clock.runFor(2000);
  await page.evaluate(() => {
    fixture.hass.callWS = async ({ entity_id }) => ({ entity_id, platform: 'lyric' });
    fixture.refresh();
  });
  await expect(increase(page)).toBeEnabled();
  expect(await page.evaluate(() => fixture.cards[0].model().provider.evidence)).toContain('lyric');
  expect(await calls(page)).toEqual([]);
});

test('Lyric verification stops after three failed reads and gets a fresh budget on reconnect', async ({ page }) => {
  await page.clock.install();
  await page.evaluate(() => {
    const id = fixture.config.entity;
    fixture.registryCalls = [];
    fixture.registryFailure = true;
    fixture.hass.entities = { [id]: { entity_id: id, platform: 'lyric' } };
    fixture.refresh();
  });
  const reads = () => page.evaluate(() => fixture.registryCalls.filter(m => m.type === 'config/entity_registry/get').length);
  for (const delay of [1000, 2000, 10000]) {
    await page.clock.runFor(delay);
    await page.evaluate(() => fixture.refresh());
  }
  expect(await reads()).toBe(3);
  await expect(increase(page)).toBeDisabled();
  await page.evaluate(() => {
    fixture.hass.entities = {};
    fixture.hass.connection.socket = {};
    fixture.registryFailure = false;
    fixture.refresh();
  });
  await expect(increase(page)).toBeEnabled();
  expect(await reads()).toBe(4);
  expect(await calls(page)).toEqual([]);
});

test('Lyric changeover cancels an unfinished target, then editable Auto sends both endpoints once', async ({ page }) => {
  await lyricState(page, 'heat', 20);
  await page.evaluate(() => fixture.configure(fixture.config));
  await marker(page).focus();
  await page.keyboard.down('ArrowUp');
  await expect(marker(page)).toHaveAttribute('aria-valuenow', '20.5');
  await lyricState(page, 'heat');
  await page.keyboard.up('ArrowUp');
  await expect(marker(page, 'target_temp_low')).toBeDisabled();
  await lyricState(page, 'heat_cool');
  await expect(increase(page, 'target_temp_low')).toBeEnabled();
  expect(await calls(page)).toEqual([]);
  await increase(page, 'target_temp_low').click();
  await expect(increase(page, 'target_temp_low')).toBeEnabled();
  expect(await calls(page)).toEqual([{ domain: 'climate', service: 'set_temperature',
    payload: { entity_id: 'climate.fixture_thermostat', target_temp_low: 19.5, target_temp_high: 24 } }]);
});

test('Fahrenheit and dual range preserve units and the other endpoint',async({page})=>{
  await reset(page,'fahrenheit');await increase(page).click();
  expect((await calls(page))[0].payload.temperature).toBe(71);
  await reset(page,'range');await increase(page,'target_temp_low').click();
  expect((await calls(page))[0].payload).toEqual({target_temp_low:19.5,target_temp_high:24,entity_id:'climate.fixture_thermostat'});
  await expect(increase(page,'target_temp_low')).toBeEnabled();await expand(page);
  await card(page).getByRole('combobox',{name:'Horizontal swing',exact:true}).selectOption('horizontal');
  expect((await calls(page))[1].service).toBe('set_swing_horizontal_mode');
});

test('Fahrenheit home keeps VT presets, trend, and a Celsius outdoor reading in their reported units', async ({page}) => {
  await page.evaluate(() => {
    fixture.reset('vt', {
      trend_entity:'sensor.room_slope',
      telemetry:[{kind:'temperature', entity:'sensor.outdoors', label:'Outside'}],
    });
    fixture.hass.config.unit_system.temperature = '°F';
    Object.assign(fixture.hass.states[fixture.config.entity].attributes, {
      current_temperature:68.5, temperature:70, min_temp:45, max_temp:90, target_temp_step:1,
      configuration:{type:'over_climate', temperature_unit:'°F'}, preset_temperatures:{frost_temp:45},
    });
    fixture.hass.states['sensor.room_slope'] = {state:'1.8', attributes:{unit_of_measurement:'°F/h'}};
    fixture.hass.states['sensor.outdoors'] = {state:'8', attributes:{unit_of_measurement:'°C'}};
    fixture.refresh();
  });
  await expect(card(page).locator('[data-current-value]')).toHaveText('68.5');
  await expect(card(page).locator('.dial .unit')).toHaveText('°F');
  await expect(marker(page)).toHaveAttribute('aria-valuetext', '70°F');
  await expect(card(page).locator('.trend')).toContainText('Rising');
  await expect(card(page).locator('.trend')).toContainText('°F/h');
  await expect(card(page).locator('[data-header-telemetry]')).toContainText('8 °C');
  await expand(page);
  await expect(card(page).locator('[data-preset="frost"] .preset-temperature')).toHaveText('45°F');
  expect(await calls(page)).toEqual([]);
  await increase(page).click();
  expect((await calls(page)).map(call => call.payload)).toEqual([{entity_id:'climate.fixture_thermostat', temperature:71}]);
});

test('invalid numeric data disables temperature independently of supported mode',async({page})=>{
  await page.evaluate(()=>{fixture.hass.states['climate.fixture_thermostat'].attributes.target_temp_step=0;fixture.refresh();});
  await expect(increase(page)).toBeDisabled();await expand(page);
  await expect(card(page).getByRole('combobox',{name:'HVAC mode',exact:true})).toBeEnabled();
  await card(page).getByRole('combobox',{name:'HVAC mode',exact:true}).selectOption('off');
  expect((await calls(page))[0].service).toBe('set_hvac_mode');
});

test('unrelated HA updates preserve a mode selector, while availability changes still gate it',async({page})=>{
  await expand(page);
  const mode=card(page).getByRole('combobox',{name:'HVAC mode',exact:true});
  await mode.focus();
  await mode.evaluate(node=>{window.retainedModeSelector=node;});
  for(let update=0;update<3;update++) {
    await page.evaluate(()=>{
      fixture.hass.states['climate.fixture_secondary'].attributes.current_temperature+=0.1;
      fixture.refresh();
    });
    expect(await mode.evaluate(node=>node===window.retainedModeSelector)).toBe(true);
    await expect(mode).toBeFocused();
  }
  expect(await calls(page)).toEqual([]);
  await page.evaluate(()=>{fixture.hass.states['climate.fixture_thermostat'].state='unavailable';fixture.refresh();});
  await expect(mode).toBeDisabled();
  await page.evaluate(()=>fixture.cards[0]._request('set_hvac_mode',{hvac_mode:'heat'}));
  expect(await calls(page)).toEqual([]);
});

test('a cancelled marker draft restores the reported target without a service call',async({page})=>{
  const dial=marker(page);await dial.focus();
  await page.keyboard.down('ArrowUp');
  await expect(target(page)).toHaveText('21.5°C');
  await page.keyboard.press('Escape');await page.keyboard.up('ArrowUp');
  await expect(target(page)).toHaveText('21°C');
  await expect(dial).toHaveAttribute('aria-valuenow','21');
  expect(await calls(page)).toEqual([]);
});

test('keyboard draft commits once on release and cancels on concurrent state change',async({page})=>{
  const dial=marker(page);await dial.focus();await page.keyboard.down('ArrowUp');
  expect(await calls(page)).toEqual([]);
  await page.keyboard.up('ArrowUp');await expect.poll(async()=> (await calls(page)).length).toBe(1);
  await expect(increase(page)).toBeEnabled();await dial.focus();await page.keyboard.down('ArrowUp');
  await page.evaluate(()=>{fixture.hass.states['climate.fixture_thermostat'].attributes.temperature=25;fixture.refresh();});
  await page.keyboard.up('ArrowUp');expect((await calls(page)).length).toBe(1);
  await expect(card(page).getByRole('status')).toHaveCount(1);
  await expect(card(page).getByRole('status')).toHaveText('Thermostat context changed. The draft was cancelled.');
});

for(const change of ['user','socket','connection','unit','mode']) test(`keyboard draft cancels when ${change} changes`,async({page})=>{
  const dial=marker(page);await dial.focus();await page.keyboard.down('ArrowUp');
  await page.evaluate(change=>{
    if(change==='user')fixture.hass.user={id:'different-synthetic-user'};
    if(change==='socket')fixture.hass.connection.socket={};
    if(change==='connection')fixture.hass.connection={connected:true,socket:{}};
    if(change==='unit')fixture.hass.config.unit_system.temperature='°F';
    if(change==='mode')fixture.hass.states['climate.fixture_thermostat'].state='off';
    fixture.refresh();
  },change);
  await page.keyboard.up('ArrowUp');expect(await calls(page)).toEqual([]);
});

test('holding a key across a session change cannot start a new command draft',async({page})=>{
  const dial=marker(page);await dial.focus();await page.keyboard.down('ArrowUp');
  await page.evaluate(()=>{fixture.hass.user={id:'second-user'};fixture.refresh();});
  await expect(increase(page)).toBeEnabled();await page.keyboard.down('ArrowUp');await page.keyboard.up('ArrowUp');
  expect(await calls(page)).toEqual([]);
  await dial.focus();await page.keyboard.press('ArrowUp');expect((await calls(page)).length).toBe(1);
});

test('source dial keeps its geometry, glass details, central current and lower target',async({page})=>{
  const svg=card(page).locator('.dial > svg');
  await expect(svg).toHaveAttribute('viewBox','10 0 180 184');
  await expect(svg.locator('g.diamond')).toHaveCount(21);
  await expect(svg.locator('g.diamond > path')).toHaveCount(42);
  await expect(svg.locator('g.diamond > circle')).toHaveCount(21);
  await expect(svg.locator('radialGradient#arc-glass')).toHaveCount(1);
  await expect(svg.locator('radialGradient#pearl')).toHaveCount(1);
  await expect(svg.locator('circle[r="57"][fill="url(#dome)"]')).toHaveCount(1);
  const current=svg.locator('[data-current-value]');
  await expect(current).toHaveAttribute('x','100');await expect(current).toHaveAttribute('y','103');
  await expect(current).toHaveText('19.8');await expect(target(page)).toHaveText('21°C');
  const readingBox=await current.boundingBox(),targetBox=await target(page).boundingBox();
  expect(targetBox.y).toBeGreaterThan(readingBox.y+readingBox.height);
  await expect(card(page).locator('.targets [data-target-value]')).toHaveCount(1);
  await expect(marker(page)).toHaveAttribute('role','slider');
  await expect(card(page).locator('[data-expand]')).toHaveAttribute('aria-expanded','false');
  await expect(card(page).locator('[data-preset="frost"]')).toBeHidden();
  expect(await calls(page)).toEqual([]);
});

test('source centre opens native details without acting as a target gesture',async({page})=>{
  await page.evaluate(()=>{window.nativeDetails=[];fixture.cards[0].addEventListener('hass-more-info',event=>window.nativeDetails.push(event.detail));});
  await card(page).locator('.centre[data-details]').click();
  expect(await page.evaluate(()=>window.nativeDetails)).toEqual([{entityId:'climate.fixture_thermostat'}]);
  expect(await calls(page)).toEqual([]);expect(await page.evaluate(()=>fixture.cards[0]._draftContext)).toBeFalsy();
});

test('LED hold cancellation and the 600ms device gesture never issue heating commands',async({page})=>{
  await page.clock.install({time:new Date('2026-10-25T12:00:00Z')});await page.clock.pauseAt(new Date('2026-10-25T12:00:01Z'));
  await page.evaluate(()=>{
    fixture.hass.entities={'climate.fixture_thermostat':{entity_id:'climate.fixture_thermostat',platform:'generic_thermostat',device_id:'synthetic-device-123'}};
    fixture.configure({...fixture.config});fixture.refresh();window.deviceNavigations=0;
    window.addEventListener('location-changed',()=>window.deviceNavigations++);
  });
  const led=card(page).locator('[data-device]');
  await led.click();await expect(card(page).getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');await expect(led).toBeFocused();
  const box=await led.boundingBox(),point={x:box.x+box.width/2,y:box.y+box.height/2};
  await page.mouse.move(point.x,point.y);await page.mouse.down();await page.mouse.move(point.x+11,point.y);
  await page.clock.fastForward(601);await page.mouse.up();
  expect(await page.evaluate(()=>window.deviceNavigations)).toBe(0);
  await page.keyboard.press('Escape');
  await page.mouse.move(point.x,point.y);await page.mouse.down();
  await led.dispatchEvent('pointercancel',{pointerId:1,isPrimary:true,button:0});
  await page.clock.fastForward(601);await page.mouse.up();
  expect(await page.evaluate(()=>window.deviceNavigations)).toBe(0);
  await page.keyboard.press('Escape');
  await page.mouse.move(point.x,point.y);await page.mouse.down();
  await page.clock.fastForward(599);expect(await page.evaluate(()=>window.deviceNavigations)).toBe(0);
  await page.clock.fastForward(1);await expect(page).toHaveURL(/\/config\/devices\/device\/synthetic-device-123$/);
  await page.mouse.up();expect(await page.evaluate(()=>window.deviceNavigations)).toBe(1);
  await expect(card(page).getByRole('dialog')).toHaveCount(0);expect(await calls(page)).toEqual([]);
});

test('LED Shift+Enter uses verified device identity and falls back to native entity details',async({page})=>{
  await page.evaluate(()=>{
    fixture.hass.entities={'climate.fixture_thermostat':{entity_id:'climate.fixture_thermostat',platform:'generic_thermostat',device_id:'synthetic-device-456'}};
    fixture.configure({...fixture.config});fixture.refresh();window.deviceNavigations=0;window.nativeDeviceDetails=[];
    window.addEventListener('location-changed',()=>window.deviceNavigations++);
    fixture.cards[0].addEventListener('hass-more-info',event=>window.nativeDeviceDetails.push(event.detail));
  });
  const led=card(page).locator('[data-device]');await led.focus();await page.keyboard.press('Shift+Enter');
  await expect(page).toHaveURL(/\/config\/devices\/device\/synthetic-device-456$/);
  expect(await page.evaluate(()=>window.deviceNavigations)).toBe(1);
  expect(await page.evaluate(()=>window.nativeDeviceDetails)).toEqual([]);
  await page.evaluate(()=>{
    history.replaceState(null,'','/');
    fixture.hass.entities={'climate.fixture_thermostat':{entity_id:'climate.fixture_thermostat',platform:'generic_thermostat'}};
    fixture.configure({...fixture.config});fixture.refresh();
  });
  await led.focus();await page.keyboard.press('Shift+Enter');
  expect(await page.evaluate(()=>window.nativeDeviceDetails)).toEqual([{entityId:'climate.fixture_thermostat'}]);
  expect(await page.evaluate(()=>window.deviceNavigations)).toBe(1);
  await expect(card(page).getByRole('dialog')).toHaveCount(0);expect(await calls(page)).toEqual([]);
});

test('marker pickup retains its exact target even away from the pearl centre',async({page})=>{
  const box=await marker(page).boundingBox();
  const picked={x:box.x+box.width*.75,y:box.y+box.height*.35};
  const centre=await svgPoint(page,100,100);
  await page.mouse.move(picked.x,picked.y);await page.mouse.down();
  await expect(marker(page)).toHaveAttribute('aria-valuenow','21');await expect(target(page)).toHaveText('21°C');
  expect(await calls(page)).toEqual([]);
  const dx=picked.x-centre.x,dy=picked.y-centre.y,scale=(Math.hypot(dx,dy)+10)/Math.hypot(dx,dy);
  await page.mouse.move(centre.x+dx*scale,centre.y+dy*scale,{steps:3});
  await expect(marker(page)).toHaveAttribute('aria-valuenow','21');await expect(target(page)).toHaveText('21°C');
  expect(await calls(page)).toEqual([]);await page.mouse.up();expect(await calls(page)).toEqual([]);
});

test('marker tap has no effect, angular drag commits the exact target once, lost capture cancels',async({page})=>{
  await marker(page).click();expect(await calls(page)).toEqual([]);
  let from=await markerCenter(page),to=await pointAtTarget(page,23);
  await page.mouse.move(from.x,from.y);await page.mouse.down();await page.mouse.move(to.x,to.y,{steps:5});
  await expect(marker(page)).toHaveAttribute('aria-valuenow','23');expect(await calls(page)).toEqual([]);
  await page.mouse.up();await expect.poll(async()=> (await calls(page)).length).toBe(1);
  expect((await calls(page))[0]).toEqual({domain:'climate',service:'set_temperature',payload:{temperature:23,entity_id:'climate.fixture_thermostat'}});
  await expect(increase(page)).toBeEnabled();
  from=await markerCenter(page);to=await pointAtTarget(page,24);
  await page.mouse.move(from.x,from.y);await page.mouse.down();await page.mouse.move(to.x,to.y,{steps:3});
  await page.evaluate(()=>{const c=fixture.cards[0];c.shadowRoot.querySelector('[data-marker="temperature"]').releasePointerCapture(c._drag.pointer);});
  await page.mouse.up();expect(await page.evaluate(()=>fixture.cards[0]._draftContext)).toBeNull();
  expect((await calls(page)).length).toBe(1);await expect(target(page)).toHaveText('23°C');
});

test('range dial exposes both markers and each gesture preserves the other endpoint',async({page})=>{
  await reset(page,'range');
  await expect(card(page).locator('[data-marker]')).toHaveCount(2);
  await expect(marker(page,'target_temp_low')).toHaveAttribute('aria-valuenow','19');
  await expect(marker(page,'target_temp_high')).toHaveAttribute('aria-valuenow','24');
  await expect(card(page).locator('[data-marker-visual]')).toHaveCount(2);
  let from=await markerCenter(page,'target_temp_low'),to=await pointAtTarget(page,20);
  await page.mouse.move(from.x,from.y);await page.mouse.down();await page.mouse.move(to.x,to.y,{steps:4});
  await expect(marker(page,'target_temp_low')).toHaveAttribute('aria-valuenow','20');
  await expect(marker(page,'target_temp_high')).toHaveAttribute('aria-valuenow','24');expect(await calls(page)).toEqual([]);
  await page.mouse.up();await expect(increase(page,'target_temp_low')).toBeEnabled();
  expect((await calls(page))[0].payload).toEqual({target_temp_low:20,target_temp_high:24,entity_id:'climate.fixture_thermostat'});
  await marker(page,'target_temp_high').focus();await page.keyboard.press('ArrowUp');
  expect((await calls(page))[1].payload).toEqual({target_temp_low:20,target_temp_high:24.5,entity_id:'climate.fixture_thermostat'});
});

test('registry lookup retries after same-connection reconnect',async({page})=>{
  await page.evaluate(()=>{fixture.hass.connected=false;fixture.configure({...fixture.config,name:'Reconnecting'});fixture.refresh();});
  await expect(increase(page)).toBeDisabled();
  await page.evaluate(()=>{fixture.hass.connected=true;fixture.refresh();});
  await expect(increase(page)).toBeEnabled();expect(await calls(page)).toEqual([]);
});

test('failed registry lookup on a new session cannot reuse standard evidence',async({page})=>{
  await page.evaluate(()=>{fixture.registryFailure=true;fixture.hass.connection={connected:true,socket:{}};fixture.refresh();});
  await expect(increase(page)).toBeDisabled();
  const details=await overview(page);const provider=await openSection(details,'provider');await expect(provider.getByText('Provider unverified',{exact:true})).toBeVisible();await page.keyboard.press('Escape');
  await page.evaluate(()=>fixture.cards[0]._temperature(23));expect(await calls(page)).toEqual([]);
});

test('a rejected request stays with the thermostat that received it', async ({page}) => {
  const health = card(page).locator('[data-device]');
  const notice = card(page).locator('[data-request-status]');
  await page.evaluate(() => fixture.behavior = 'reject');
  await increase(page).click();
  await expect(health).toHaveAttribute('data-health', 'amber');
  await expect(notice).toContainText('service call failed');

  await page.evaluate(() => fixture.configure({...fixture.config, entity:'climate.fixture_secondary'}));
  await expect(card(page)).toContainText('Second example thermostat');
  await expect(health).toHaveAttribute('data-health', 'green');
  await expect(notice).toBeHidden();
  await expect(increase(page)).toBeEnabled();
  const dialog = await overview(page);
  await expect(dialog).not.toContainText('service call failed');
  await page.keyboard.press('Escape');
  await page.evaluate(() => fixture.configure({...fixture.config, entity:'climate.fixture_thermostat'}));
  await expect(health).toHaveAttribute('data-health', 'green');
  expect((await calls(page)).map(call => call.payload.entity_id)).toEqual(['climate.fixture_thermostat']);
});

test('pending target change and reconnect never retarget or replay',async({page})=>{
  await expect(card(page).getByRole('status')).toHaveCount(1);
  await expect(card(page).getByRole('status')).toHaveText('Target reported by thermostat.');
  await page.evaluate(()=>fixture.behavior='pending');await increase(page).click();
  await expect(card(page).getByRole('status')).toHaveCount(1);
  await expect(card(page).getByRole('status')).toHaveText('Requesting the selected setting…');
  await page.evaluate(()=>{fixture.configure({...fixture.config,entity:'climate.fixture_secondary'});fixture.hass.connected=false;fixture.refresh();fixture.hass.connected=true;fixture.refresh();});
  await expect(increase(page)).toBeDisabled();
  const health = card(page).locator('[data-device]');
  await expect(health).toHaveAttribute('title', 'Waiting for an earlier request from this card to finish.');
  await expect(card(page).locator('[data-request-status]')).toBeHidden();
  await page.evaluate(()=>fixture.configure({...fixture.config,entity:'climate.fixture_thermostat'}));
  await expect(increase(page)).toBeDisabled();
  await expect(health).toHaveAttribute('title', 'Waiting for an earlier request from this card to finish.');
  await page.evaluate(()=>fixture.configure({...fixture.config,entity:'climate.fixture_secondary'}));
  await page.evaluate(()=>fixture.pending[0].resolve());
  await expect(increase(page)).toBeEnabled();
  await expect(card(page).locator('[data-device]')).toHaveAttribute('data-health','green');
  await expect(card(page).locator('[data-request-status]')).toBeHidden();
  expect((await calls(page)).length).toBe(1);expect((await calls(page))[0].payload.entity_id).toBe('climate.fixture_thermostat');
});

test('visual editor preserves unknown fields and changes only its card',async({page})=>{
  await reset(page,'standard',{theme:'dark',future:{enabled:true},telemetry:[{kind:'humidity',entity:'sensor.fixture_humidity',future:'retained'}]});
  await page.evaluate(()=>fixture.addCard(fixture.config));
  await edit(page,'name','Review thermostat');await field(page,'background').selectOption('plum');
  await field(page,'show_activity').uncheck();await field(page,'show_details').uncheck();
  await expect(card(page)).toContainText('Review thermostat');
  await expect(page.locator('thermal-intelligence-beta-card').nth(1)).not.toContainText('Review thermostat');
  await editor(page).locator('[data-section="sources"] > summary').click();
  await editor(page).locator('[data-section="telemetry"] > summary').click();
  await edit(page,'telemetry.0.label','Room humidity');await editor(page).locator('[data-action="add-telemetry"]').click();
  await edit(page,'telemetry.1.entity','sensor.fixture_valve');await field(page,'telemetry.1.kind').selectOption('valve');
  await edit(page,'telemetry.1.attribute','position');await edit(page,'telemetry.1.unit','%');await edit(page,'telemetry.1.max_age_seconds','60');
  await editor(page).locator('[data-action="move-telemetry-up"][data-row="1"]').click();
  await editor(page).locator('[data-section="humidity"] > summary').click();
  const count=await page.evaluate(()=>fixture.events.length);await edit(page,'humidity_bands.dry_below','40');
  expect(await page.evaluate(()=>fixture.events.length)).toBe(count);
  await edit(page,'humidity_bands.dry_below','30');await edit(page,'humidity_bands.good_min','42');
  await edit(page,'humidity_bands.good_max','62');await edit(page,'humidity_bands.wet_above','72');
  await editor(page).locator('[data-section="advanced"] > summary').click();await edit(page,'step','0.25');
  const saved=await page.evaluate(()=>fixture.config);
  expect(saved.background).toBe('plum');expect(saved.theme).toBe('dark');expect(saved.future).toEqual({enabled:true});expect(saved.telemetry[1].future).toBe('retained');expect(saved.humidity_bands).toEqual({dry_below:30,good_min:42,good_max:62,wet_above:72});expect(saved.step).toBe(.25);
  await page.evaluate(()=>{fixture.editor.setConfig(fixture.config);fixture.cards[0].setConfig(fixture.config);fixture.refresh();});
  expect(await calls(page)).toEqual([]);
});

test('typing then clicking an editor action commits without losing the click',async({page})=>{
  await editor(page).locator('[data-section="sources"] > summary').click();
  await editor(page).locator('[data-section="telemetry"] > summary').click();
  await field(page,'telemetry.0.label').fill('Typed label');
  await editor(page).locator('[data-action="add-telemetry"]').click();
  expect(await page.evaluate(()=>fixture.config.telemetry.length)).toBe(3);
  expect(await page.evaluate(()=>fixture.config.telemetry[0].label)).toBe('Typed label');
  await field(page,'name').fill('A name');
  await page.evaluate(()=>{window.savedInput=fixture.editor.shadowRoot.querySelector('[data-field="name"]');fixture.refresh();});
  expect(await page.evaluate(()=>window.savedInput===fixture.editor.shadowRoot.querySelector('[data-field="name"]'))).toBe(true);
  expect(await calls(page)).toEqual([]);
});

test('source settings dialog retains a local draft without changing dashboard configuration',async({page})=>{
  const before=await page.evaluate(()=>({dashboard:structuredClone(fixture.config),card:structuredClone(fixture.cards[0].config)}));
  await expand(page);await card(page).locator('[data-icon-settings]').click();await card(page).getByRole('button',{name:'Advanced configuration and export',exact:true}).click();
  const dialog=card(page).getByRole('dialog');await expect(dialog).toHaveAttribute('data-view','settings');
  if(await dialog.locator('#advanced-export').getAttribute('open')===null)await dialog.locator('#advanced-export > summary').click();
  await expect(dialog.locator('.scope')).toContainText('does not save dashboard configuration');
  const nested=dialog.locator('[data-dialog-editor]'),name=nested.locator('[data-field="name"]');
  await name.fill('Unsaved source settings');await name.press('Tab');
  await page.evaluate(()=>{const c=fixture.cards[0];window.settingsInput=c._dialogHost.shadowRoot.querySelector('[data-dialog-editor]').shadowRoot.querySelector('[data-field="name"]');fixture.hass.states['sensor.fixture_humidity'].state='49';fixture.refresh();});
  await expect(name).toHaveValue('Unsaved source settings');
  expect(await page.evaluate(()=>window.settingsInput===fixture.cards[0]._dialogHost.shadowRoot.querySelector('[data-dialog-editor]').shadowRoot.querySelector('[data-field="name"]'))).toBe(true);
  const draft=JSON.parse(await dialog.locator('[data-settings-export]').inputValue());expect(draft.name).toBe('Unsaved source settings');
  expect(await page.evaluate(()=>({dashboard:fixture.config,card:fixture.cards[0].config}))).toEqual(before);
  expect(await calls(page)).toEqual([]);
  await dialog.locator('[data-dialog-close]').first().click();
  await card(page).locator('[data-icon-settings]').click();await card(page).getByRole('button',{name:'Advanced configuration and export',exact:true}).click();
  await expect(card(page).getByRole('dialog').locator('[data-dialog-editor] [data-field="name"]')).toHaveValue(before.dashboard.name||'');
  expect(await calls(page)).toEqual([]);
});

test('optional telemetry failure and freshness do not block climate controls',async({page})=>{
  await page.clock.install({time:new Date('2026-10-25T10:00:00Z')});
  await page.clock.pauseAt(new Date('2026-10-25T10:00:01Z'));
  await reset(page,'standard',{humidity_bands:{low:40,high:60},telemetry:[{kind:'humidity',entity:'sensor.fixture_humidity',max_age_seconds:.2},{kind:'power',entity:'sensor.missing',unit:'W'}]});
  await page.evaluate(()=>{fixture.hass.states['sensor.fixture_humidity'].last_updated=new Date(Date.now()-50).toISOString();fixture.refresh();});
  const humidity=card(page).locator('.header-telemetry [data-telemetry-topic="humidity"]');
  const power=card(page).getByRole('button',{name:'Power: Unavailable',exact:true});
  await expect(humidity).toContainText('48 %');await expect(power).toContainText('Unavailable');
  await humidity.click();
  const humidityDialog=card(page).getByRole('dialog');
  await expect(humidityDialog).toHaveAttribute('data-view','humidity');
  await expect(humidityDialog.locator('.preview')).toContainText('48 % · Within legacy display band');
  await expect(humidityDialog).toContainText('original lower and upper values are retained');
  await expect(humidityDialog.locator('input[type="number"]')).toHaveCount(2);
  await expect(humidityDialog.locator('input[type="range"]')).toHaveCount(0);
  await expect(humidityDialog.locator('.scope')).toContainText('visual guides only');
  await expect(humidityDialog.locator('.scope')).toContainText('do not control heating, humidifiers or dehumidifiers');
  await expect(humidityDialog).toHaveAttribute('data-reading-status','available');
  await expect(humidityDialog.locator('dl > div').filter({hasText:'Selected reading (raw)'}).locator('dd')).toHaveText('48 %');
  await page.clock.fastForward(201);
  await expect(humidity).toContainText('Stale');
  await expect(humidityDialog.locator('dl > div').filter({hasText:'Reading status'}).locator('dd')).toHaveText('stale');
  await expect(humidityDialog.locator('.preview')).toContainText('Unavailable');
  await page.keyboard.press('Escape');
  await power.click();
  const powerDialog=card(page).getByRole('dialog');await expect(powerDialog).toHaveAttribute('data-view','telemetry');
  await expect(powerDialog).toContainText('Configured source is unavailable');
  await expect(powerDialog.locator('dl > div').filter({hasText:'Status'}).locator('dd')).toHaveText('unavailable');
  await page.keyboard.press('Escape');
  await expect(increase(page)).toBeEnabled();expect(await calls(page)).toEqual([]);
});

test('explicit valve observation keeps TRV state distinct from thermostat heat request',async({page})=>{
  await reset(page,'vt');
  await expect(card(page).locator('[data-status-overview]')).toHaveText('TRV Closed · 0%');
  const details=await overview(page);await openSection(details,'activity');
  await expect(details.locator('.summary')).toContainText('Reported valve opening');
  await expect(details.locator('.summary')).toContainText('does not establish boiler heating or heat delivery');
  await expect(details.locator('#section-activity')).toContainText('sensor.fixture_valve');
  await page.keyboard.press('Escape');
  await page.evaluate(()=>{fixture.hass.states['sensor.fixture_valve'].state='55';fixture.refresh();});
  await expect(card(page).locator('[data-status-overview]')).toHaveText('TRV Open · 55%');
  expect(await calls(page)).toEqual([]);
});

test('provider text is escaped and fine numeric increments stay visible',async({page})=>{
  await page.evaluate(()=>{const attrs=fixture.hass.states['climate.fixture_thermostat'].attributes;attrs.friendly_name='<img src=x onerror="window.injected=1">';attrs.temperature=21.001;attrs.target_temp_step=.001;fixture.refresh();});
  await expect(target(page)).toHaveText('21.001°C');
  await expect(card(page).locator('img')).toHaveCount(0);expect(await page.evaluate(()=>window.injected)).toBeUndefined();
  await increase(page).click();expect((await calls(page))[0].payload.temperature).toBeCloseTo(21.002,6);
});

test('unsettled timeout keeps controls guarded and overview uncertainty after late acknowledgement',async({page})=>{
  await page.clock.install();await page.evaluate(()=>fixture.behavior='pending');await increase(page).click();
  const health=card(page).getByRole('button',{name:'Thermostat overview',exact:true});
  await expect(health).toHaveAttribute('title','A control request is pending.');
  await page.clock.fastForward(10001);
  await expect(card(page).getByRole('status')).toHaveCount(1);
  await expect(card(page).getByRole('status')).toHaveAttribute('data-phase','uncertain');
  await expect(health).toHaveAttribute('title','The previous request outcome is uncertain. Open for details.');
  await expect(increase(page)).toBeDisabled();
  await page.evaluate(()=>fixture.pending[0].resolve());
  await expect(increase(page)).toBeEnabled();
  await expect(health).toHaveAttribute('title','The previous request outcome is uncertain. Open for details.');
  expect((await calls(page)).length).toBe(1);
});

test('real browser timer expiry and rejection preserve uncertainty without replay',async({page})=>{
  await page.clock.install();await page.evaluate(()=>fixture.behavior='accept');await increase(page).click();
  await expect(card(page).getByRole('status')).toContainText('accepted');
  await expect(card(page).locator('[data-request-status]')).toBeHidden();
  await page.clock.fastForward(10001);
  await expect(card(page).getByRole('status')).toHaveCount(1);
  await expect(card(page).getByRole('status')).toContainText('not observed before timeout');
  await page.evaluate(()=>{fixture.hass.connected=false;fixture.refresh();fixture.hass.connected=true;fixture.refresh();});
  expect((await calls(page)).length).toBe(1);
  await page.evaluate(()=>fixture.behavior='reject');await increase(page).click();
  await expect(card(page).locator('[data-request-status]')).toContainText('effect is unknown');
  expect((await calls(page)).length).toBe(2);
});

test('VT internal regulated target retains provider units and evidence',async({page})=>{
  await reset(page,'vt');
  await page.evaluate(()=>{const a=fixture.hass.states['climate.fixture_thermostat'].attributes;a.configuration={type:'over_climate',temperature_unit:'°C'};a.vtherm_over_climate={is_regulated:true,regulation:{auto_regulation_mode:'Light',regulated_target_temperature:22.5}};fixture.refresh();});
  const details=await overview(page);
  const evidence=await openSection(details,'provider-details');
  await expect(evidence.getByText(/22\.5 °C/)).toBeVisible();
  await expect(evidence.getByText(/this is not a measured temperature/)).toBeVisible();
  expect(await calls(page)).toEqual([]);
});

for(const width of [390,820,1440]) test(`responsive layout and keyboard at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:1000});await page.emulateMedia({reducedMotion:'reduce'});
  await reset(page,'standard',{name:'A long provider thermostat name with enough detail to wrap safely across narrow screens'});
  await expect(increase(page)).toBeVisible();await expect(editor(page)).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  await marker(page).focus();await page.keyboard.press('ArrowUp');
  expect((await calls(page)).length).toBe(1);
});

test('current degradation replaces completed success consistently on card and overview', async ({page}) => {
  await increase(page).click();
  await expect(card(page).getByRole('status')).toContainText('Setting observed');
  await expect(card(page).locator('[data-request-status]')).toBeHidden();
  const details = await overview(page);
  await expect(details.locator('[data-dialog-status]').first()).toContainText('Setting observed');
  await page.evaluate(() => { fixture.hass.connected=false; fixture.refresh(); });
  await expect(card(page).locator('[data-request-status]')).toContainText('disconnected');
  await expect(details.locator('[data-dialog-status]').first()).toContainText('disconnected');
  await expect(details).not.toContainText('Setting observed');
  await page.evaluate(() => { fixture.hass.connected=true; fixture.refresh(); });
  await expect(card(page).locator('[data-request-status]')).toHaveText('');
  await expect(details.locator('[data-dialog-status]')).toHaveCount(0);
  expect((await calls(page)).length).toBe(1);
});

async function pauseNoticeClock(page) {
  const now=await page.evaluate(() => Date.now());
  await page.clock.install({time:now});
  // Pause real-time advancement so runner latency cannot consume the final 100 ms.
  await page.clock.pauseAt(now+60000);
}

test('failed notice expires after ten seconds without clearing the LED or repeating on updates', async ({page}) => {
  await pauseNoticeClock(page); await page.evaluate(() => fixture.behavior='reject'); await increase(page).click();
  const notice=card(page).locator('[data-request-status]'), health=card(page).locator('[data-device]');
  await expect(notice).toBeVisible(); await expect(notice).toContainText('effect is unknown');
  await expect(health).toHaveAttribute('data-health','amber');
  await page.clock.runFor(5000); await page.evaluate(() => fixture.refresh());
  await page.clock.runFor(4900); await expect(notice).toBeVisible();
  await increase(page).focus(); await page.clock.runFor(100);
  await expect(notice).toBeHidden(); await expect(increase(page)).toBeFocused();
  await page.evaluate(() => fixture.refresh()); await page.clock.runFor(20000);
  await expect(notice).toBeHidden(); await expect(health).toHaveAttribute('data-health','amber');
  await expect(health).toHaveAttribute('title','The previous request failed. Open for details.');
  const details=await overview(page); await expect(details.locator('[data-dialog-status]').first()).toContainText('effect is unknown');
  expect((await calls(page)).length).toBe(1);
});

test('new identical failures have independent notice windows and a successful request clears the warning', async ({page}) => {
  await pauseNoticeClock(page); await page.evaluate(() => fixture.behavior='reject'); await increase(page).click();
  const notice=card(page).locator('[data-request-status]');
  await page.clock.runFor(10000); await expect(notice).toBeHidden();
  await increase(page).click(); await expect(notice).toBeVisible();
  await page.clock.runFor(9900); await expect(notice).toBeVisible();
  await page.clock.runFor(100); await expect(notice).toBeHidden();
  await page.evaluate(() => fixture.behavior='observe'); await increase(page).click(); await page.clock.runFor(100);
  await expect(card(page).getByRole('status')).toContainText('observed');
  await expect(notice).toBeHidden(); await expect(card(page).locator('[data-device]')).toHaveAttribute('data-health','green');
  expect((await calls(page)).length).toBe(3);
});

test('notice expiry cannot release unresolved transport, replay it or revive after reattachment', async ({page}) => {
  await pauseNoticeClock(page); await page.evaluate(() => fixture.behavior='pending'); await increase(page).click();
  const notice=card(page).locator('[data-request-status]'), health=card(page).locator('[data-device]');
  await expect(notice).toBeHidden(); await page.clock.runFor(10000); await expect(notice).toBeVisible();
  await page.clock.runFor(10000); await expect(notice).toBeHidden(); await expect(increase(page)).toBeDisabled();
  await expect(health).toHaveAttribute('data-health','amber');
  await page.evaluate(() => fixture.pending[0].resolve()); await expect(increase(page)).toBeEnabled();
  await expect(notice).toBeHidden(); await expect(health).toHaveAttribute('data-health','amber');
  await page.evaluate(() => { const c=fixture.cards[0], parent=c.parentElement; c.remove(); parent.append(c); });
  await expect(notice).toBeHidden(); await page.clock.runFor(20000); await expect(notice).toBeHidden();
  expect((await calls(page)).length).toBe(1);
});

test('unavailable notice expires while red LED and disabled controls remain, with recovery quiet', async ({page}) => {
  await pauseNoticeClock(page); await page.evaluate(() => { fixture.hass.connected=false; fixture.refresh(); });
  const notice=card(page).locator('[data-request-status]'), health=card(page).locator('[data-device]');
  await expect(notice).toContainText('disconnected'); await expect(health).toHaveAttribute('data-health','red');
  await page.clock.runFor(10000); await expect(notice).toBeHidden(); await expect(increase(page)).toBeDisabled();
  await page.evaluate(() => fixture.refresh()); await expect(notice).toBeHidden(); await expect(health).toHaveAttribute('data-health','red');
  await page.evaluate(() => { fixture.hass.connected=true; fixture.refresh(); });
  await expect(increase(page)).toBeEnabled(); await expect(notice).toBeHidden();
  expect(await calls(page)).toEqual([]);
});

test('each card owns its own notice window', async ({page}) => {
  await pauseNoticeClock(page); await page.evaluate(() => { fixture.addCard({...fixture.config,entity:'climate.fixture_secondary'}); fixture.behavior='reject'; });
  const second=page.locator('thermal-intelligence-beta-card').nth(1);
  await increase(page).click(); await page.clock.runFor(5000);
  await second.locator('[data-adjust="temperature"][data-delta="1"]').click();
  await page.clock.runFor(5000);
  await expect(card(page).locator('[data-request-status]')).toBeHidden();
  await expect(second.locator('[data-request-status]')).toBeVisible();
  await page.clock.runFor(5000); await expect(second.locator('[data-request-status]')).toBeHidden();
  await expect(card(page).locator('[data-device]')).toHaveAttribute('data-health','amber');
  await expect(second.locator('[data-device]')).toHaveAttribute('data-health','amber');
  expect((await calls(page)).map(call=>call.payload.entity_id)).toEqual(['climate.fixture_thermostat','climate.fixture_secondary']);
});

test('repeated identical invalid range actions each show a full notice without dispatch', async ({page}) => {
  await pauseNoticeClock(page); await reset(page,'range');
  await page.evaluate(() => { Object.assign(fixture.hass.states[fixture.config.entity].attributes,{target_temp_low:21,target_temp_high:21}); fixture.refresh(); });
  const plus=increase(page,'target_temp_low'), notice=card(page).locator('[data-request-status]');
  await plus.click(); await expect(notice).toBeVisible(); const message=await notice.textContent(); expect(message).not.toBe('');
  await page.clock.runFor(5000); await plus.click(); await expect(notice).toHaveText(message); await expect(notice).toBeVisible();
  await page.clock.runFor(9900); await expect(notice).toBeVisible();
  await page.clock.runFor(100); await expect(notice).toBeHidden();
  await plus.click(); await expect(notice).toBeVisible(); await expect(notice).toHaveText(message);
  expect(await calls(page)).toEqual([]);
});

test('notice expiry and subsequent telemetry refresh preserve the focused native selector', async ({page}) => {
  await pauseNoticeClock(page); await page.evaluate(() => fixture.behavior='reject'); await increase(page).click(); await expand(page);
  const choice=card(page).locator('[data-choice="hvac_mode"]'); await choice.focus();
  await choice.evaluate(node => { window.noticeFocusedChoice=node; });
  await page.clock.runFor(10000); await page.evaluate(() => fixture.refresh());
  await expect(card(page).locator('[data-request-status]')).toBeHidden();
  await expect(choice).toBeFocused(); expect(await choice.evaluate(node=>node===window.noticeFocusedChoice)).toBe(true);
  expect((await calls(page)).length).toBe(1);
});

for (const [scenario, mode, back, value] of [
  ['vt', 'fan_only', 'heat', 21.5],
  ['fahrenheit', 'dry', 'cool', 71],
]) test(`${scenario} cancels a stale drag across ${mode} and requires fresh input in ${back}`, async ({page}) => {
  await reset(page, scenario);
  await page.evaluate(back => {
    const s=fixture.hass.states[fixture.config.entity];
    s.attributes.hvac_modes=['heat','cool','fan_only','dry'];
    s.state=back; fixture.refresh();
  },back);
  const from=await markerCenter(page),to=await pointAtTarget(page,value+2,scenario==='vt'?7:45,scenario==='vt'?30:90);
  await page.mouse.move(from.x,from.y);await page.mouse.down();await page.mouse.move(to.x,to.y,{steps:4});
  await expect(marker(page)).toHaveAttribute('aria-valuenow',String(value+2));
  await page.evaluate(({mode,back})=>{
    for(const state of [mode,back]) {
      fixture.hass.states[fixture.config.entity].state=state;fixture.refresh();
    }
  },{mode,back});
  await page.mouse.up();
  expect(await calls(page)).toEqual([]);
  await increase(page).click();
  expect(await calls(page)).toEqual([{domain:'climate',service:'set_temperature',payload:{entity_id:'climate.fixture_thermostat',temperature:value}}]);
});

test('a preset change cancels an unsubmitted keyboard adjustment even if the target is unchanged',async({page})=>{
  await reset(page,'vt');
  await marker(page).focus();await page.keyboard.down('ArrowUp');
  await expect(marker(page)).toHaveAttribute('aria-valuenow','21.5');
  await page.evaluate(()=>{fixture.hass.states[fixture.config.entity].attributes.preset_mode='eco';fixture.refresh();});
  await page.keyboard.up('ArrowUp');
  expect(await calls(page)).toEqual([]);
  await expect(marker(page)).toHaveAttribute('aria-valuenow','21');
});

for (const [mode,back] of [['fan_only','heat'],['dry','cool']]) test(`VT keeps the reported target in ${mode} separate from a previous request`,async({page})=>{
  await reset(page,'vt');
  await page.evaluate(back=>{
    const s=fixture.hass.states[fixture.config.entity];
    s.attributes.hvac_modes=['heat','cool','fan_only','dry'];s.state=back;
    fixture.behavior='pending';fixture.refresh();
  },back);
  await increase(page).click();
  await page.evaluate(mode=>{
    const {entity_id,temperature}=fixture.calls[0].payload;
    fixture.apply({payload:{entity_id,hvac_mode:mode,temperature}});
  },mode);
  await expect(increase(page)).toBeDisabled();
  await page.evaluate(()=>{fixture.pending[0].resolve();fixture.behavior='observe';});
  await expect(increase(page)).toBeEnabled();
  await expect(target(page)).toHaveText('21.5°C');
  expect(await page.evaluate(()=>fixture.cards[0]._coordinator.status.phase)).toBe('uncertain');
  await expect(card(page).locator('[data-header-telemetry] .action-mark')).toHaveCount(0);
  await increase(page).click();
  await expect(target(page)).toHaveText('22°C');
  await expect(card(page).getByRole('status')).toContainText('Thermostat target observed');
  await expand(page);
  await card(page).locator('[data-choice="hvac_mode"]').selectOption(back);
  await expect(increase(page)).toBeEnabled();
  await card(page).locator('[data-preset="eco"]').click();
  await expect(increase(page)).toBeEnabled();
  expect(await calls(page)).toEqual([
    ['set_temperature',{temperature:21.5}],['set_temperature',{temperature:22}],
    ['set_hvac_mode',{hvac_mode:back}],['set_preset_mode',{preset_mode:'eco'}],
  ].map(([service,data])=>({domain:'climate',service,payload:{entity_id:'climate.fixture_thermostat',...data}})));
});
