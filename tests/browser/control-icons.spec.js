// SPDX-License-Identifier: GPL-3.0-only
import {test,expect} from '@playwright/test';

for(const width of [390,768,1440])test(`expanded reading values stay upright at ${width}px`,async({page},info)=>{
  await page.setViewportSize({width,height:1100});await setup(page);
  await card(page).locator('[data-expand]').click();
  await card(page).getByRole('button',{name:'Readings',exact:true}).click();
  const reading=dialog(page).locator('details').filter({has:page.locator('summary').filter({hasText:'Outside temperature'})});
  const value=reading.locator('summary span').first();
  await expect(value).toHaveText('-2 °C');await expect(value).toHaveCSS('transform','none');
  await reading.locator('summary').click();await expect(value).toHaveCSS('transform','none');
  await dialog(page).screenshot({path:info.outputPath(`readings-open-${width}.png`)});
  await page.keyboard.press('Escape');
  await card(page).getByRole('button',{name:'Thermostat overview',exact:true}).click();
  const section=dialog(page).locator('#section-temperatures');
  await section.locator('summary').click();
  await expect(section.locator('summary span')).toHaveCSS('transform','matrix(-1, 0, 0, -1, 0, 0)');
  expect(await page.evaluate(()=>fixture.calls)).toEqual([]);
});

for(const scenario of ['standard','range'])for(const report of ['matching','later contrary','equal-time contrary'])test(`manual history checks current ${scenario} targets after ${report} pre-ack reports`,async({page})=>{
  await setup(page,scenario);
  await page.evaluate(()=>{
    fixture.behavior='pending';
    const id=fixture.config.entity;
    fixture.hass.states[id]={...fixture.hass.states[id],last_updated:'2026-11-18T10:00:00.001000Z'};
    fixture.refresh();
  });
  const key=scenario==='range'?'target_temp_low':'temperature';
  await card(page).locator(`[data-adjust="${key}"][data-delta="1"]`).click();
  const hand=card(page).locator('[data-header-telemetry] .action-mark');
  await expect(hand).toHaveCount(0);
  await page.evaluate(({report,scenario})=>{
    const {entity_id,...values}=fixture.calls[0].payload;
    const update=(attributes,stamp)=>{
      const old=fixture.hass.states[entity_id];
      fixture.hass.states={...fixture.hass.states,[entity_id]:{...old,attributes:{...old.attributes,...attributes},last_updated:stamp}};
      fixture.refresh();
    };
    update(values,'2026-11-18T10:00:00.002100Z');
    if(report!=='matching') {
      const contraryKey=scenario==='range'?'target_temp_high':'temperature';
      update({...values,[contraryKey]:values[contraryKey]+0.5},report==='later contrary'?'2026-11-18T10:00:00.002200Z':'2026-11-18T10:00:00.002100Z');
    }
    fixture.pending[0].resolve();
  },{report,scenario});
  await expect.poll(()=>page.evaluate(()=>fixture.cards[0]._coordinator.status.phase)).toBe(report==='later contrary'?'accepted':'observed');
  if(report==='matching')await expect(hand).toBeVisible();else {
    await expect(hand).toHaveCount(0);
    expect(await page.evaluate(()=>fixture.cards[0]._manualFeedback)).toBeNull();
  }
  expect(await page.evaluate(()=>fixture.calls.length)).toBe(1);
});
const card=page=>page.locator('thermal-intelligence-beta-card').first();
const dialog=page=>card(page).getByRole('dialog');
async function setup(page,scenario='vt') {
  await page.goto('/');await page.evaluate(scenario=>{
    fixture.reset(scenario,{vt_telemetry:scenario==='vt'?['external_temperature','auto_start_stop']:[]});
    const attrs=fixture.hass.states[fixture.config.entity].attributes;
    Object.assign(attrs,{preset_modes:['none','frost','eco','comfort','boost'],preset_mode:'comfort',configuration:{type:'over_climate',temperature_unit:'°C',have_valve_regulation:false},specific_states:{ext_current_temperature:-2,last_ext_temperature_datetime:'2026-11-17T10:00:00Z'},is_auto_start_stop_configured:true,auto_start_stop_manager:{auto_start_stop_enable:false,is_auto_stop_detected:false},is_lock_configured:false});
    window.nativeDetails=[];fixture.cards[0].addEventListener('hass-more-info',event=>nativeDetails.push(event.detail));
    fixture.refresh();
  },scenario);
  await expect.poll(()=>page.evaluate(()=>fixture.cards[0]._registryStatus)).toBe('verified');
}
test.beforeEach(async({page})=>{page.errors=[];page.on('pageerror',error=>page.errors.push(error.message));});
test.afterEach(async({page})=>expect(page.errors).toEqual([]));
test('provider preset indicator changes only with provider state and keeps House and schedule distinct',async({page})=>{
  await setup(page);await page.evaluate(()=>{
    Object.assign(fixture.hass.states,{'sensor.example_owner':{state:'Manual',attributes:{climate_entity:fixture.config.entity,intent_ready:true}},'sensor.example_policy':{state:'Eco',attributes:{}},'schedule.example':{state:'on',attributes:{}}});
    fixture.configure({...fixture.config,control_source:{entity:'sensor.example_owner',climate_attribute:'climate_entity',ready_attribute:'intent_ready'},house_preset:{entity:'sensor.example_policy'},schedule:{entity:'schedule.example'}});fixture.refresh();
  });
  const header=card(page).locator('[data-header-telemetry]');
  const combined=header.locator('[data-telemetry-key="control:summary"]');
  await expect(combined).toHaveAccessibleName('Control source: Manual; Thermostat preset: Comfort');
  await expect(header.locator('[data-telemetry-key^="control:"]')).toHaveCount(1);
  await expect(header.locator('[data-telemetry-key^="preset:"]')).toHaveCount(0);
  await combined.click();await expect(dialog(page)).toContainText('House preset');await expect(dialog(page)).toContainText('Eco');await expect(dialog(page)).toContainText('Schedule');await page.keyboard.press('Escape');
  await page.evaluate(()=>{fixture.hass.states['sensor.example_owner'].attributes.intent_ready=false;fixture.hass.states[fixture.config.entity].attributes.preset_mode='none';fixture.refresh();});
  await expect(combined).toHaveAccessibleName('Control source: Unknown');await expect(combined.locator('.preset-mark')).toHaveCount(0);
  await expect(combined.locator('.header-glyph > ha-icon')).toHaveCSS('filter','none');
  expect(await page.evaluate(()=>fixture.calls)).toEqual([]);
});
test('manual hand requires observation and retires on contrary preset without revival',async({page},info)=>{
  await setup(page,'standard');await page.evaluate(()=>{fixture.behavior='pending';});
  const hand=card(page).locator('[data-header-telemetry] [data-telemetry-key="control:summary"]').filter({has:page.locator('.action-mark')});
  await expect(hand).toHaveCount(0);await card(page).getByRole('button',{name:'Increase temperature',exact:true}).click();await expect(hand).toHaveCount(0);
  await page.evaluate(()=>fixture.pending[0].resolve());await expect(hand).toHaveCount(0);
  await page.evaluate(()=>fixture.apply(fixture.calls[0]));await expect(hand).toBeVisible();await expect(hand).toHaveAccessibleName(/^Last confirmed card action: Manual adjustment; Control source: Unknown/);
  await expect(hand.locator('.header-glyph > ha-icon').first()).toHaveCSS('filter','none');
  await expect(hand.locator('.action-mark')).toHaveAttribute('data-fixture-icon-known','true');await hand.screenshot({path:info.outputPath('manual-last-action.png')});
  await page.evaluate(()=>{fixture.hass.states[fixture.config.entity].attributes.preset_mode='eco';fixture.refresh();});await expect(hand).toHaveCount(0);
  await page.evaluate(()=>{fixture.hass.states[fixture.config.entity].attributes.preset_mode='comfort';fixture.refresh();});await expect(hand).toHaveCount(0);
  expect(await page.evaluate(()=>fixture.calls.length)).toBe(1);
});
test('header states use icons, retain accessible details, and distinguish inactive from unknown',async({page})=>{
  await setup(page);
  await page.evaluate(()=>{
    fixture.configure({...fixture.config,vt_telemetry:['external_temperature','auto_start_stop','window']});
    Object.assign(fixture.hass.states[fixture.config.entity].attributes,{is_window_configured:true,window_manager:{window_state:'on'}});fixture.refresh();
  });
  const header=card(page).locator('[data-header-telemetry]');
  await expect(header.locator('[data-telemetry-key="control:summary"]')).toHaveText('');
  await expect(header.locator('[data-telemetry-key="control:summary"]')).toHaveAccessibleName('Control source: Unknown');
  await expect(header.locator('[data-telemetry-key="control:provider"]')).toHaveCount(0);
  await expect(header.locator('[data-telemetry-key="vt:auto_start_stop"]')).toHaveText('');
  await expect(header.locator('[data-telemetry-key="vt:external_temperature"]')).toHaveText('-2 °C');
  const windowIcon=header.locator('[data-telemetry-key="vt:window"]');
  await expect(windowIcon).toHaveText('');await expect(windowIcon).toHaveAttribute('title','Window detection: Open');
  await expect(windowIcon.locator('.header-glyph>ha-icon').first()).toHaveCSS('color','rgb(239, 184, 107)');
  await windowIcon.click();await expect(dialog(page)).toContainText('Window detection');await expect(dialog(page)).toContainText('Open');await page.keyboard.press('Escape');
  await page.evaluate(()=>{fixture.hass.states[fixture.config.entity].attributes.window_manager.window_state='off';fixture.refresh();});
  await expect(windowIcon).toHaveAccessibleName('Window detection: Closed');await expect(windowIcon.locator('.header-glyph>ha-icon').first()).toHaveAttribute('icon','mdi:window-closed-variant');
  await expect(windowIcon.locator('.header-glyph>ha-icon').first()).toHaveCSS('color','rgb(169, 184, 203)');await expect(windowIcon.locator('.state-mark')).toHaveCount(0);
  await page.evaluate(()=>{fixture.hass.states[fixture.config.entity].attributes.window_manager.window_state='unknown';fixture.refresh();});
  await expect(windowIcon).toHaveAccessibleName('Window detection: Unknown');await expect(windowIcon.locator('.state-mark')).toHaveCount(1);
  await page.evaluate(()=>{fixture.hass.states[fixture.config.entity].attributes.window_manager.window_state='bad';fixture.refresh();});await expect(windowIcon).toHaveAccessibleName('Window detection: Invalid');await expect(windowIcon.locator('.state-mark')).toHaveAttribute('data-fixture-icon-known','true');
  expect(await page.evaluate(()=>fixture.calls)).toEqual([]);
});
test('hybrid control slot follows explicit sources and its shared visibility setting',async({page},info)=>{
  await setup(page);
  await page.evaluate(()=>{
    fixture.hass.states['sensor.owner']={state:'House',attributes:{}};fixture.hass.states['sensor.policy']={state:'Boost',attributes:{}};
    fixture.configure({...fixture.config,control_source:{entity:'sensor.owner'},house_preset:{entity:'sensor.policy'}});fixture.refresh();
  });
  const summary=card(page).locator('[data-telemetry-key="control:summary"]');
  await expect(summary).toHaveAccessibleName('Control source: House; House policy: Boost');await expect(summary.locator('.preset-mark')).toHaveAttribute('icon','mdi:fire');await expect(summary).toHaveText('');
  const rear = summary.locator('.header-glyph > :first-child');
  const preset = summary.locator('.preset-mark');
  await expect(rear).toHaveCSS('filter', /drop-shadow/);
  await expect(preset).toHaveCSS('filter', 'none');
  await summary.click();await dialog(page).getByRole('button',{name:'Preset temperatures',exact:true}).click();await expect(dialog(page)).toHaveAttribute('data-view','presets');await page.keyboard.press('Escape');
  for(const source of ['VT','Manual','Policy','Schedule']){
    await page.evaluate(source=>{fixture.hass.states['sensor.owner'].state=source;fixture.refresh();},source);
    await expect(summary).toHaveAccessibleName(`Control source: ${source}; Thermostat preset: Comfort`);await expect(summary.locator('.preset-mark')).toHaveAttribute('icon','mdi:sofa');
    await expect(rear).toHaveCSS('filter', /drop-shadow/);
    await expect(preset).toHaveCSS('filter', 'none');
    await summary.screenshot({path:info.outputPath(`hybrid-${source}.png`)});
  }
  await card(page).locator('[data-expand]').click();await card(page).getByRole('button',{name:'Top row icon settings',exact:true}).click();
  await dialog(page).getByRole('checkbox',{name:'Show Combined control indicator',exact:true}).uncheck();
  await expect(dialog(page).getByLabel('Draft top row preview').getByRole('img',{name:/Control source:/})).toHaveCount(0);
  await page.evaluate(()=>fixture.cards[0].setConfig(fixture.cards[0]._iconSettings.draft));await expect(summary).toHaveCount(0);
  expect(await page.evaluate(()=>fixture.calls)).toEqual([]);
});
test('native auto start/stop navigation verifies registry identity and never calls a service',async({page})=>{
  await setupFeature(page,{config_entry_id:'example-entry'});await page.evaluate(()=>{
    const base={platform:'versatile_thermostat',device_id:'example-device',config_entry_id:'example-entry',disabled_by:null,hidden_by:null};
    const registry=[{...base,entity_id:fixture.config.entity},{...base,entity_id:'switch.renamed_feature',unique_id:'Example_enable_auto_start_stop'}];
    const original=fixture.hass.callWS;fixture.hass.callWS=async message=>message.type==='config/entity_registry/list'?registry:original(message);
    fixture.hass.states['switch.renamed_feature']={entity_id:'switch.renamed_feature',state:'off',attributes:{}};fixture.refresh();
  });
  await card(page).locator('[data-header-telemetry] [data-telemetry-key="vt:auto_start_stop"]').click();await expect(dialog(page)).toContainText('Disabled');
  await dialog(page).getByRole('button',{name:'Open VT auto start/stop controls'}).click();
  await expect.poll(()=>page.evaluate(()=>nativeDetails)).toEqual([{entityId:'switch.renamed_feature'}]);expect(await page.evaluate(()=>fixture.calls)).toEqual([]);
});
test('late feature registry reply cannot open controls after target or session changes',async({page})=>{
  await setupFeature(page);await page.evaluate(()=>{fixture.hass.callWS=message=>message.type==='config/entity_registry/list'?new Promise(resolve=>{window.finishFeatureLookup=resolve;}):Promise.resolve({entity_id:message.entity_id,platform:'versatile_thermostat'});fixture.refresh();});
  await card(page).locator('[data-header-telemetry] [data-telemetry-key="vt:auto_start_stop"]').click();await dialog(page).getByRole('button',{name:'Open VT auto start/stop controls'}).click();
  await page.evaluate(()=>{fixture.configure({...fixture.config,entity:'climate.fixture_secondary'});finishFeatureLookup([]);});
  await expect(dialog(page)).toHaveCount(0);expect(await page.evaluate(()=>nativeDetails)).toEqual([]);expect(await page.evaluate(()=>fixture.calls)).toEqual([]);
});
test('hidden readings remain reachable and disclosure focus survives new observations',async({page})=>{
  await setup(page);await card(page).locator('[data-expand]').click();await card(page).getByRole('button',{name:'Readings',exact:true}).click();
  const summary=dialog(page).locator('summary').filter({hasText:'VT outside temperature'});await summary.click();await summary.focus();
  await page.evaluate(()=>{fixture.hass.states[fixture.config.entity].attributes.specific_states.ext_current_temperature=-3;fixture.refresh();});
  await expect(summary).toBeFocused();await expect(summary.locator('..')).toHaveAttribute('open','');await expect(summary).toContainText('-3 °C');
  expect(await page.evaluate(()=>fixture.calls)).toEqual([]);
});
test('circled P and optional ownership mappings survive native editor round trips without control writes',async({page})=>{
  await setup(page,'standard');
  const editor=page.locator('#editor thermal-intelligence-beta-card-editor');
  await editor.locator('[data-section="control-sources"] > summary').click();
  await editor.getByLabel('Control source entity',{exact:true}).fill('sensor.owner');await editor.getByLabel('Control source entity',{exact:true}).press('Tab');
  await editor.getByLabel('Control source thermostat attribute',{exact:true}).fill('climate_entity');await editor.getByLabel('Control source thermostat attribute',{exact:true}).press('Tab');
  await editor.getByLabel('Control source readiness attribute',{exact:true}).fill('intent_ready');await editor.getByLabel('Control source readiness attribute',{exact:true}).press('Tab');
  expect(await page.evaluate(()=>fixture.config.control_source)).toEqual({entity:'sensor.owner',climate_attribute:'climate_entity',ready_attribute:'intent_ready'});
  await page.evaluate(()=>{fixture.hass.states['sensor.owner']={state:'Policy',attributes:{climate_entity:fixture.config.entity,intent_ready:true}};fixture.refresh();});await expect(card(page).locator('.policy-monogram')).toHaveText('P');
  await page.evaluate(()=>fixture.editor.setConfig(fixture.config));await expect(editor.getByLabel('Control source readiness attribute',{exact:true})).toHaveValue('intent_ready');
  const age=editor.getByLabel('Control source maximum age (seconds)',{exact:true});await age.fill('60');await age.press('Tab');
  expect(await page.evaluate(()=>fixture.config.control_source.max_age_seconds)).toBe(60);await age.fill('');await age.press('Tab');
  expect(await page.evaluate(()=>fixture.config.control_source)).toEqual({entity:'sensor.owner',climate_attribute:'climate_entity',ready_attribute:'intent_ready'});
  expect(await page.evaluate(()=>fixture.calls)).toEqual([]);
});
test('closing a pending feature lookup allows a fresh explicit lookup and ignores the old result',async({page})=>{
  await setupFeature(page);await page.evaluate(()=>{window.featureLookups=[];const original=fixture.hass.callWS;fixture.hass.callWS=message=>message.type==='config/entity_registry/list'?new Promise(resolve=>featureLookups.push(resolve)):original(message);fixture.refresh();});
  const icon=card(page).locator('[data-header-telemetry] [data-telemetry-key="vt:auto_start_stop"]');
  await icon.click();await dialog(page).getByRole('button',{name:'Open VT auto start/stop controls'}).click();await page.keyboard.press('Escape');
  await icon.click();await dialog(page).getByRole('button',{name:'Open VT auto start/stop controls'}).click();
  expect(await page.evaluate(()=>featureLookups.length)).toBe(2);
  await page.evaluate(()=>{featureLookups[0]([]);featureLookups[1]([]);});await expect(dialog(page)).toContainText('could not be verified');
  expect(await page.evaluate(()=>nativeDetails)).toEqual([]);expect(await page.evaluate(()=>fixture.calls)).toEqual([]);
});
for(const reason of ['preview','readiness','feature'])test(`feature lookup is retired after a temporary ${reason} loss`,async({page})=>{
  await setupFeature(page);await page.evaluate(()=>{fixture.hass.callWS=message=>message.type==='config/entity_registry/list'?new Promise(resolve=>{window.finishFeatureLookup=resolve;}):Promise.resolve({entity_id:message.entity_id,platform:'versatile_thermostat'});fixture.refresh();});
  await card(page).locator('[data-header-telemetry] [data-telemetry-key="vt:auto_start_stop"]').click();await dialog(page).getByRole('button',{name:'Open VT auto start/stop controls'}).click();
  await page.evaluate(reason=>{
    const c=fixture.cards[0],a=fixture.hass.states[fixture.config.entity].attributes;
    if(reason==='preview'){c.preview=true;c.preview=false;}
    else {const key=reason==='readiness'?'is_ready':'is_auto_start_stop_configured';a[key]=false;fixture.refresh();a[key]=true;fixture.refresh();}
    const base={platform:'versatile_thermostat',device_id:'device',config_entry_id:'entry'};
    fixture.hass.states['switch.feature']={entity_id:'switch.feature',state:'off',attributes:{}};
    finishFeatureLookup([{...base,entity_id:fixture.config.entity},{...base,entity_id:'switch.feature',unique_id:'Example_enable_auto_start_stop'}]);
  },reason);
  await expect(dialog(page)).toHaveAttribute('data-view','telemetry');expect(await page.evaluate(()=>nativeDetails)).toEqual([]);expect(await page.evaluate(()=>fixture.calls)).toEqual([]);
});
for(const scenario of ['standard','vt'])for(const width of [390,768,1440])test(`${scenario} expanded layout at ${width}px keeps order and compact accessible controls`,async({page},info)=>{
  await page.setViewportSize({width,height:1100});await setup(page,scenario);
  await page.evaluate(()=>{document.body.dataset.capture='true';document.documentElement.style.setProperty('--fixture-width','334px');});
  await card(page).locator('[data-expand]').click();
  const measurements=await card(page).evaluate(node=>{
    const root=node.shadowRoot,rect=selector=>{const r=root.querySelector(selector).getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,right:r.right};};
    return {presets:rect('.presets'),mode:rect('.control-choices'),pair:rect('.settings-pair'),left:rect('.settings-pair [data-presets]'),right:rect('[data-icon-settings]'),tools:rect('.utility-actions'),fit:root.querySelector('ha-card').scrollWidth<=root.querySelector('ha-card').clientWidth+1};
  });
  expect(measurements.mode.y).toBeGreaterThan(measurements.presets.y);expect(measurements.pair.y).toBeGreaterThan(measurements.mode.y);expect(measurements.left.y).toBe(measurements.right.y);expect(measurements.right.x).toBeGreaterThan(measurements.left.x);expect(measurements.fit).toBe(true);
  await expect(card(page).locator('.utility-actions button')).toHaveCount(3);
  await card(page).screenshot({path:info.outputPath(`expanded-${scenario}-${width}.png`)});
  await card(page).getByRole('button',{name:'Top row icon settings',exact:true}).click();await expect(dialog(page).getByRole('group',{name:'Presets and control source'})).toBeVisible();
  expect(await page.evaluate(()=>fixture.calls)).toEqual([]);
});

 test('narrow cards use the compact layout with every utility still inside the card',async({page},info)=>{
  await setup(page);await page.evaluate(()=>{document.body.dataset.capture='true';document.documentElement.style.setProperty('--fixture-width','250px');});
  await card(page).locator('[data-expand]').click();
  const geometry=await card(page).evaluate(node=>{const root=node.shadowRoot,outer=root.querySelector('ha-card'),pair=root.querySelector('.settings-pair button');return {direction:getComputedStyle(pair).flexDirection,fit:outer.scrollWidth<=outer.clientWidth+1,targets:[...root.querySelectorAll('.settings-pair button,.utility-actions button')].every(button=>button.getBoundingClientRect().height>=44)};});
  expect(geometry).toEqual({direction:'column',fit:true,targets:true});await card(page).screenshot({path:info.outputPath('narrow-expanded.png')});expect(await page.evaluate(()=>fixture.calls)).toEqual([]);
});

for(const width of [390,768,1440])test(`preset captions sit above their readings and control source leads at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:1080});await setup(page);
  await page.evaluate(()=>{
    Object.assign(fixture.hass.states[fixture.config.entity].attributes,{preset_temperatures:{frost_temp:7,eco_temp:17,comfort_temp:21,boost_temp:23}});
    fixture.hass.states['sensor.owner']={state:'House',attributes:{}};
    fixture.hass.states['sensor.policy']={state:'Comfort',attributes:{}};
    fixture.configure({...fixture.config,control_source:{entity:'sensor.owner'},house_preset:{entity:'sensor.policy'},
      features:[{entity:'sensor.policy',label:'Linked reading',preset:'comfort'}]});
    fixture.refresh();
  });
  const header=card(page).locator('[data-header-telemetry] button').first();
  await expect(header).toHaveAccessibleName('Control source: House; House policy: Comfort');
  await card(page).locator('[data-expand]').click();
  const frost=card(page).locator('[data-preset="frost"]');
  for(const chosen of ['comfort','frost']){
    await page.evaluate(chosen=>{fixture.hass.states[fixture.config.entity].attributes.preset_mode=chosen;fixture.refresh();},chosen);
    await expect(frost).toHaveAttribute('aria-pressed',String(chosen==='frost'));
    await expect(frost.locator('.preset-temperature')).toHaveText('7°C');
    const layout=await frost.evaluate(button=>{
      const rect=selector=>button.querySelector(selector).getBoundingClientRect();
      const label=rect('.preset-label'),value=rect('.preset-temperature');
      return {offset:(label.left+label.width/2)-(value.left+value.width/2),gap:value.top-label.bottom};
    });
    expect(Math.abs(layout.offset)).toBeLessThan(1);expect(layout.gap).toBeGreaterThanOrEqual(0);
  }
  await card(page).getByRole('button',{name:'Top row icon settings',exact:true}).click();
  const groups=dialog(page).locator('[data-icon-options] legend');
  await expect(groups).toHaveText(['Presets and control source','Primary icons','VT readings']);
  await expect(dialog(page).getByRole('group',{name:'Presets and control source'}).getByText('Linked reading',{exact:true})).toHaveCount(1);
  await expect(dialog(page).getByLabel('Draft top row preview').getByRole('img').first()).toHaveAccessibleName('Control source: House; House policy: Comfort');
  expect(await page.evaluate(()=>fixture.calls)).toEqual([]);
});

test('plugin navigation checks current availability and registry identity again on every click',async({page})=>{
  await setupFeature(page,{config_entry_id:'room'});
  await page.evaluate(()=>{
    const entity=fixture.config.entity,target='switch.reused_control';
    const anchor={entity_id:entity,device_id:'device',platform:'versatile_thermostat',unique_id:'room',config_entry_id:'room'};
    const sw={entity_id:target,device_id:'device',platform:'vtherm_auto_start_stop',unique_id:'room_auto_start_stop_enable',
      config_entry_id:'global',translation_key:'auto_start_stop_enable'};
    fixture.hass.callWS=async()=>[anchor,sw];
    fixture.hass.states[target]={entity_id:target,state:'unavailable',attributes:{}};
    fixture.refresh();
  });
  await card(page).locator('[data-header-telemetry] [data-telemetry-key="vt:auto_start_stop"]').click();
  const open=dialog(page).getByRole('button',{name:'Open VT auto start/stop controls'});
  await open.click();await expect(dialog(page)).toContainText('could not be verified');
  await page.evaluate(()=>{
    fixture.hass.states['switch.reused_control'].state='off';
    fixture.hass.entities={
      [fixture.config.entity]:{entity_id:fixture.config.entity,platform:'versatile_thermostat',device_id:'device'},
      'switch.reused_control':{entity_id:'switch.reused_control',platform:'template'},
    };
    fixture.refresh();
  });
  await open.click();await expect(dialog(page)).toContainText('could not be verified');
  expect(await page.evaluate(()=>nativeDetails)).toEqual([]);
  await page.evaluate(()=>{
    fixture.hass.entities['switch.reused_control'].platform='vtherm_auto_start_stop';
    fixture.hass.states['switch.reused_control'].attributes.restored=true;
    fixture.refresh();
  });
  await open.click();await expect(dialog(page)).toContainText('could not be verified');
  await page.evaluate(()=>{delete fixture.hass.states['switch.reused_control'].attributes.restored;fixture.refresh();});
  await open.press('Enter');
  await expect.poll(()=>page.evaluate(()=>nativeDetails)).toEqual([{entityId:'switch.reused_control'}]);
  expect(await page.evaluate(()=>fixture.calls)).toEqual([]);
});

test('a replacement VT device cannot inherit a pending native control lookup',async({page})=>{
  await setupFeature(page,{config_entry_id:'original'});
  await page.evaluate(()=>{
    const entity=fixture.config.entity;
    fixture.hass.entities={[entity]:{entity_id:entity,device_id:'original',platform:'versatile_thermostat'}};
    fixture.hass.callWS=()=>new Promise(resolve=>{window.completeLookup=resolve;});
    fixture.refresh();
  });
  await card(page).locator('[data-header-telemetry] [data-telemetry-key="vt:auto_start_stop"]').click();
  await dialog(page).getByRole('button',{name:'Open VT auto start/stop controls'}).click();
  await page.evaluate(()=>{
    const entity=fixture.config.entity,target='switch.new_control';
    const anchor={entity_id:entity,device_id:'replacement',platform:'versatile_thermostat',unique_id:'new',config_entry_id:'new'};
    const sw={entity_id:target,device_id:'replacement',platform:'vtherm_auto_start_stop',unique_id:'new_auto_start_stop_enable',
      config_entry_id:'global',translation_key:'auto_start_stop_enable'};
    fixture.hass.entities={[entity]:anchor,[target]:sw};
    fixture.hass.states[target]={entity_id:target,state:'off',attributes:{}};
    fixture.refresh();
    completeLookup([anchor,sw]);
  });
  await expect(dialog(page)).toContainText('could not be verified');
  expect(await page.evaluate(()=>nativeDetails)).toEqual([]);
  expect(await page.evaluate(()=>fixture.calls)).toEqual([]);
});

// Simulate the initial single-entry read independently of later display rows
// and the full registry list requested by a native control click.
async function setupFeature(page, ids = {config_entry_id:'entry'}) {
  await setup(page);
  await page.evaluate(ids=>{
    const read=fixture.hass.callWS.bind(fixture.hass);
    fixture.hass.callWS=async message=>{
      const row=await read(message);
      return message.type==='config/entity_registry/get' ? {...row,...ids} : row;
    };
    fixture.configure(fixture.config);
  },ids);
  await expect.poll(()=>page.evaluate(()=>fixture.cards[0]._registryStatus)).toBe('verified');
}

for (const change of ['unchanged','new device','same device','in place','before refresh','temporary replacement','missing row']) {
  test(`native VT lookup with a partial display row and ${change}`,async({page})=>{
    await setupFeature(page,{id:'row',device_id:'first',unique_id:'room',config_entry_id:'room'});
    await page.evaluate(change=>{
      const entity=fixture.config.entity;
      const row={entity_id:entity,platform:'versatile_thermostat'};
      if(change==='same device')row.device_id='first';
      fixture.hass.entities={[entity]:row};
      fixture.hass.callWS=()=>new Promise(resolve=>{window.finishFeatureLookup=resolve;});
      fixture.refresh();
    },change);
    await card(page).locator('[data-header-telemetry] [data-telemetry-key="vt:auto_start_stop"]').click();
    await dialog(page).getByRole('button',{name:'Open VT auto start/stop controls'}).click();
    await page.evaluate(change=>{
      const entity=fixture.config.entity;
      const original=['unchanged','temporary replacement','missing row'].includes(change);
      const room=original?'room':'replacement';
      const device=original||change==='same device'?'first':'second';
      const climate={entity_id:entity,platform:'versatile_thermostat',device_id:device,unique_id:room,config_entry_id:room};
      const sw={entity_id:'switch.feature',platform:'vtherm_auto_start_stop',device_id:device,
        unique_id:room+'_auto_start_stop_enable',config_entry_id:'global',translation_key:'auto_start_stop_enable'};
      if(change==='in place')Object.assign(fixture.hass.entities[entity],climate);
      else if(change==='temporary replacement'||change==='missing row'){
        if(change==='missing row')delete fixture.hass.entities[entity];
        else fixture.hass.entities[entity]={...climate,config_entry_id:'other'};
        fixture.refresh();
      }
      if(change!=='in place')fixture.hass.entities[entity]=climate;
      fixture.hass.entities[sw.entity_id]=sw;
      fixture.hass.states[sw.entity_id]={entity_id:sw.entity_id,state:'off',attributes:{}};
      if(change!=='before refresh')fixture.refresh();
      finishFeatureLookup([climate,sw]);
    },change);
    if(change==='unchanged')await expect.poll(()=>page.evaluate(()=>nativeDetails)).toEqual([{entityId:'switch.feature'}]);
    else {
      await expect(dialog(page)).toContainText('could not be verified');
      expect(await page.evaluate(()=>nativeDetails)).toEqual([]);
    }
    expect(await page.evaluate(()=>fixture.calls)).toEqual([]);
  });
}

test('a device alone cannot authorize a native VT switch handoff',async({page})=>{
  await setupFeature(page,{device_id:'device'});
  await page.evaluate(()=>{
    const climate={entity_id:fixture.config.entity,platform:'versatile_thermostat',device_id:'device',unique_id:'new',config_entry_id:'new'};
    const sw={entity_id:'switch.other',platform:'vtherm_auto_start_stop',device_id:'device',config_entry_id:'global',
      unique_id:'new_auto_start_stop_enable',translation_key:'auto_start_stop_enable'};
    fixture.hass.callWS=async()=>[climate,sw];
    fixture.hass.states[sw.entity_id]={entity_id:sw.entity_id,state:'off',attributes:{}};
    fixture.refresh();
  });
  await card(page).locator('[data-header-telemetry] [data-telemetry-key="vt:auto_start_stop"]').click();
  await dialog(page).getByRole('button',{name:'Open VT auto start/stop controls'}).click();
  await expect(dialog(page)).toContainText('could not be verified');
  expect(await page.evaluate(()=>nativeDetails)).toEqual([]);
  expect(await page.evaluate(()=>fixture.calls)).toEqual([]);
});

for (const endpoint of ['get', 'list']) {
  for (const outcome of ['stalled', 'late reply', 'late rejection']) {
    test(`VT navigation deadline for registry ${endpoint} (${outcome})`, async ({page}) => {
      await page.clock.install();
      await setupFeature(page, { id: 'row0', device_id: 'device0', config_entry_id: 'room0', unique_id: 'room0' });
      await page.evaluate(endpoint => {
        const entity_id = fixture.config.entity;
        const climate = { entity_id, platform: 'versatile_thermostat', id: 'row1',
          device_id: 'device1', config_entry_id: 'room1', unique_id: 'room1' };
        const sw = { entity_id:'switch.auto_1', platform:'vtherm_auto_start_stop', device_id:'device1',
          config_entry_id:'global', unique_id:'room1_auto_start_stop_enable', translation_key:'auto_start_stop_enable' };
        fixture.hass.entities = { [entity_id]: climate, [sw.entity_id]: sw };
        fixture.hass.states[sw.entity_id] = { entity_id:sw.entity_id, state:'off', attributes:{} };
        window.requests = [];
        window.lookups = [];
        fixture.hass.callWS = async message => {
          const operation = message.type.split('/').at(-1);
          window.requests.push(operation);
          const result = operation === 'get' ? climate : [climate, sw];
          if (operation !== endpoint) return result;
          return new Promise((resolve, reject) => {
            window.lookups.push({ finish: () => resolve(result), fail: () => reject(Error('offline')) });
          });
        };
        fixture.refresh();
      }, endpoint);
      const open = dialog(page).getByRole('button', { name:'Open VT auto start/stop controls' });
      const status = dialog(page).locator('[data-vt-feature-status]');
      await card(page).locator('[data-header-telemetry] [data-telemetry-key="vt:auto_start_stop"]').click();
      await open.click();
      await expect(status).toContainText('Finding');
      await open.click();
      expect(await page.evaluate(() => window.lookups.length)).toBe(1);
      if (outcome === 'late reply') {
        // A background tab can deliver a reply before its delayed timer.
        await page.evaluate(() => { const now = Date.now(); Date.now = () => now + 10001; window.lookups[0].finish(); });
      } else {
        await page.clock.fastForward(10001);
      }
      await expect(status).toContainText('No controls were opened');
      expect(await page.evaluate(() => window.requests)).toEqual(endpoint === 'get' ? ['get'] : ['get','list']);
      await open.press('Enter');
      expect(await page.evaluate(() => window.lookups.length)).toBe(2);
      if (outcome === 'stalled') await page.evaluate(() => window.lookups[0].finish());
      if (outcome === 'late rejection') await page.evaluate(() => window.lookups[0].fail());
      await expect(status).toContainText('Finding');
      expect(await page.evaluate(() => nativeDetails)).toEqual([]);
      await page.evaluate(() => window.lookups[1].finish());
      await expect.poll(() => page.evaluate(() => nativeDetails)).toEqual([{ entityId: 'switch.auto_1' }]);
      expect(await page.evaluate(() => fixture.calls)).toEqual([]);
    });
  }
}

for (const scenario of ['omitted platform','explicit conflict','same device','new device','old reply pending','stale registry','missing proof','changed after proof','device only','changed again']) {
  test(`native VT controls verify a fresh click without reconnecting: ${scenario}`,async({page})=>{
    await setupFeature(page,{id:'row0',device_id:'device0',config_entry_id:'room0',unique_id:'room0'});
    await page.evaluate(scenario=>{
      const entity=fixture.config.entity;
      window.showRoom=index=>{
        const device_id=scenario==='same device'?'device0':'device'+index;
        const room='room'+index,platform='versatile_thermostat';
        const anchor={entity_id:entity,device_id,platform,config_entry_id:room,unique_id:room,id:'row'+index};
        const sw={entity_id:'switch.auto_'+index,device_id,platform:'vtherm_auto_start_stop',
          config_entry_id:'global',unique_id:room+'_auto_start_stop_enable',translation_key:'auto_start_stop_enable'};
        const display={entity_id:entity,platform,device_id,config_entry_id:room};
        if(scenario==='omitted platform')delete display.platform;
        if(scenario==='explicit conflict')display.platform='template';
        if(index&&scenario==='device only')delete display.config_entry_id;
        fixture.hass.entities={[entity]:display,[sw.entity_id]:sw};
        fixture.hass.states[sw.entity_id]={entity_id:sw.entity_id,state:'off',attributes:{}};
        window.currentRows=[anchor,sw];
        fixture.refresh();
      };
      window.reads=[];
      fixture.hass.callWS=async message=>{
        reads.push(message.type);
        if(message.type==='config/entity_registry/get'){
          if(scenario==='stale registry')return original[0];
          if(scenario==='missing proof')return {...currentRows[0],config_entry_id:undefined};
          return currentRows[0];
        }
        if(message.type!=='config/entity_registry/list')throw Error(message.type);
        if(!['omitted platform','explicit conflict'].includes(scenario)&&!window.finishOld){
          return new Promise(resolve=>{window.finishOld=()=>resolve(currentRows);});
        }
        if(scenario==='changed again'){
          const rows=currentRows;
          showRoom(2);
          return rows;
        }
        if(scenario==='changed after proof')return [{...currentRows[0],id:'other'},currentRows[1]];
        return currentRows;
      };
      showRoom(0);
      window.original=currentRows;
    },scenario);
    const icon=card(page).locator('[data-header-telemetry] [data-telemetry-key="vt:auto_start_stop"]');
    const open=dialog(page).getByRole('button',{name:'Open VT auto start/stop controls'});
    await icon.click();await open.click();
    if(!['omitted platform','explicit conflict'].includes(scenario)){
      await page.evaluate(scenario=>{
        showRoom(1);
        if(scenario!=='old reply pending')finishOld();
      },scenario);
      await expect(dialog(page)).toContainText('could not be verified');
      expect(await page.evaluate(()=>nativeDetails)).toEqual([]);
      await page.keyboard.press('Escape');await icon.click();await open.press('Enter');
    }
    const allowed=['omitted platform','same device','new device','old reply pending'].includes(scenario);
    if(allowed){
      const target=scenario==='omitted platform'?'switch.auto_0':'switch.auto_1';
      await expect.poll(()=>page.evaluate(()=>nativeDetails)).toEqual([{entityId:target}]);
      if(scenario==='old reply pending')await page.evaluate(()=>finishOld());
      expect(await page.evaluate(()=>nativeDetails)).toEqual([{entityId:target}]);
      expect(await page.evaluate(()=>reads)).toEqual(scenario==='omitted platform'
        ? ['config/entity_registry/list']
        : ['config/entity_registry/list','config/entity_registry/get','config/entity_registry/list']);
    }else{
      await expect(dialog(page)).toContainText('could not be verified');
      expect(await page.evaluate(()=>nativeDetails)).toEqual([]);
    }
    expect(await page.evaluate(()=>fixture.calls)).toEqual([]);
  });
}
