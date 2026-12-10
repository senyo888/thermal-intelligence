// SPDX-License-Identifier: GPL-3.0-only
import {test,expect} from '@playwright/test';
const card=page=>page.locator('thermal-intelligence-beta-card').first();
const editor=page=>page.locator('#editor thermal-intelligence-beta-card-editor');
async function setup(page) {
  await page.goto('/');
  await page.evaluate(()=>{
    fixture.reset('vt',{telemetry:[],vt_telemetry:['follow'],status_panels:[{id:'cutoff',label:'Warm-room cutoff',icon:'mdi:thermometer-high',source:{entity:'sensor.fixture_protection',attribute:'limiting',max_age_seconds:60},states:[{value:true,label:'Limiting',tone:'warning'},{value:false,label:'Not limiting'}],future:{keep:true},details:[{label:'Reason',entity:'sensor.fixture_protection',attribute:'reason'},{label:'Threshold',entity:'sensor.fixture_protection',attribute:'threshold',kind:'temperature',unit:'°C'}]}]});
    fixture.hass.states[fixture.config.entity].attributes.configuration={type:'over_climate',temperature_unit:'°C'};
    fixture.hass.states['sensor.fixture_protection']={state:'ok',attributes:{limiting:true,reason:'Above threshold',threshold:22},last_updated:new Date().toISOString()};
    fixture.hass.states['switch.fixture_follow']={state:'on',attributes:{}};
    window.followEntries=[{entity_id:fixture.config.entity,platform:'versatile_thermostat',device_id:'example-vt'},{entity_id:'switch.fixture_follow',platform:'vtherm_follow_device_changes',device_id:'example-vt',translation_key:'follow_device_changes'}];
    window.registryListeners=new Set();
    fixture.hass.connection.subscribeEvents=async callback=>{registryListeners.add(callback);return()=>registryListeners.delete(callback);};
    fixture.hass.callWS=async message=>{fixture.registryCalls.push(message);return message.type==='config/entity_registry/list'?structuredClone(followEntries):followEntries.find(row=>row.entity_id===message.entity_id);};
    fixture.configure(fixture.config);fixture.refresh();
  });
  await expect(card(page).getByRole('button',{name:'Follow device changes: On',exact:true})).toBeVisible();
}
test.beforeEach(async({page})=>{page.errors=[];page.on('pageerror',error=>page.errors.push(error.message));});
test.afterEach(async({page})=>{expect(page.errors).toEqual([]);expect(await page.evaluate(()=>fixture.calls)).toEqual([]);});

test('status panel shows reasons and supporting evidence; expiry updates an open panel',async({page})=>{
  await setup(page);await card(page).getByRole('button',{name:'Warm-room cutoff: Limiting',exact:true}).click();
  const dialog=card(page).getByRole('dialog');await expect(dialog).toContainText('Above threshold');await expect(dialog).toContainText('22 °C');
  await expect(dialog).toContainText('TI does not apply protection');
  await page.evaluate(()=>{fixture.hass.states['sensor.fixture_protection'].attributes.threshold=null;fixture.refresh();});
  await expect(dialog.getByRole('region',{name:'Threshold',exact:true})).toContainText('Unknown');
  await page.evaluate(()=>{fixture.hass.states['sensor.fixture_protection'].last_updated=new Date(Date.now()-59000).toISOString();fixture.refresh();});
  await expect(card(page).getByRole('button',{name:'Warm-room cutoff: Stale',exact:true})).toBeVisible({timeout:5000});
  await expect(dialog).toContainText('Older than the configured maximum age');
});
test('Follow invalidates on plugin removal and recovers through a fresh session without services',async({page})=>{
  await setup(page);
  await page.evaluate(()=>{followEntries.pop();for(const listener of registryListeners)listener({data:{action:'remove',entity_id:'switch.fixture_follow'}});});
  await expect(card(page).getByRole('button',{name:/Follow underlying target: Unknown/})).toBeVisible();
  await card(page).getByRole('button',{name:/Follow underlying target: Unknown/}).click();
  await expect(card(page).getByRole('dialog')).toContainText('No matching plugin switch');
  await expect(card(page).getByRole('dialog')).toContainText('No verified source');
  await expect(card(page).getByRole('dialog')).not.toContainText('vtherm_over_climate.follow_underlying_temp_change');
  await expect(card(page).getByRole('button',{name:'Open source details',exact:true})).toHaveCount(0);
  await page.evaluate(()=>{followEntries.push({entity_id:'switch.fixture_follow',platform:'vtherm_follow_device_changes',device_id:'example-vt',unique_id:'new_follow_device_changes'});fixture.hass.connection.socket={};fixture.hass.states['switch.fixture_follow'].state='off';fixture.refresh();});
  await expect(card(page).getByRole('button',{name:'Follow device changes: Off',exact:true})).toBeVisible();
  expect(await page.evaluate(()=>fixture.registryCalls.every(call=>['config/entity_registry/list','config/entity_registry/get'].includes(call.type)))).toBe(true);
});
test('hidden enabled Follow switches remain readable',async({page})=>{
  await setup(page);
  await page.evaluate(()=>{for(const row of followEntries){row.hidden_by='user';row.disabled_by=null;}for(const listener of registryListeners)listener({data:{action:'update'}});});
  await expect(card(page).getByRole('button',{name:'Follow device changes: On',exact:true})).toBeVisible();
  await card(page).getByRole('button',{name:'Follow device changes: On',exact:true}).click();
  await expect(card(page).getByRole('dialog')).toContainText('switch.fixture_follow');
});
test('Follow recovers from subscription failure without recreating the card or session',async({page})=>{
  await setup(page);
  await page.evaluate(()=>{
    window.followSubscriptionsDenied=true;
    fixture.hass.connection.subscribeEvents=async callback=>{
      if(followSubscriptionsDenied)throw Error('temporary subscription failure');
      registryListeners.add(callback);return()=>registryListeners.delete(callback);
    };
    fixture.hass.connection.socket={};window.followRecoverySocket=fixture.hass.connection.socket;
    fixture.refresh();
  });
  await expect(card(page).getByRole('button',{name:/Follow underlying target: Unknown/})).toBeVisible();
  await page.evaluate(()=>{window.followSubscriptionsDenied=false;});
  await expect(card(page).getByRole('button',{name:'Follow device changes: On',exact:true})).toBeVisible({timeout:5000});
  expect(await page.evaluate(()=>fixture.hass.connection.socket===followRecoverySocket)).toBe(true);
});

for(const kind of ['panel','supporting reading','panel label','supporting label'])test(`removing a ${kind} cannot transfer an invalid number buffer to its successor`,async({page})=>{
  await setup(page);
  const paths=await page.evaluate(kind=>{
    const config=structuredClone(fixture.config),panel=config.status_panels[0];
    const labels=[{value:1,label:'One'},{value:2,label:'Two'}];
    let field,collection,survivor;
    if(kind==='panel'){
      panel.source.max_age_seconds=10;
      config.status_panels.push({...structuredClone(panel),id:'second',label:'Second panel',source:{...panel.source,max_age_seconds:300}});
      field='status_panels.0.source.max_age_seconds';collection='status_panels';survivor=300;
    }else if(kind==='supporting reading'){
      panel.details[0].max_age_seconds=10;panel.details[1].max_age_seconds=300;
      field='status_panels.0.details.0.max_age_seconds';collection='status_panels.0.details';survivor=300;
    }else if(kind==='panel label'){
      panel.states=labels;field='status_panels.0.states.0.value';collection='status_panels.0.states';survivor=2;
    }else{
      panel.details[0].states=labels;field='status_panels.0.details.0.states.0.value';collection='status_panels.0.details.0.states';survivor=2;
    }
    fixture.configure(config);fixture.editor.setConfig(config);
    for(const section of fixture.editor.shadowRoot.querySelectorAll('details'))section.open=true;
    return {field,collection,survivor};
  },kind);
  const e=editor(page),input=e.locator(`[data-field="${paths.field}"]`);
  await input.fill('');await input.press('e');await input.press('Tab');
  expect(await input.evaluate(node=>node.validity.badInput)).toBe(true);
  await e.locator(`[data-action="remove-status-item"][data-row="${paths.collection}"]`).first().click();
  await expect(e.locator(`[data-field="${paths.field}"]`)).toHaveValue(String(paths.survivor));
  expect(await page.evaluate(field=>field.split('.').reduce((value,key)=>value?.[key],fixture.config),paths.field)).toBe(paths.survivor);
  expect(await page.evaluate(()=>fixture.config.status_panels[0].future)).toEqual({keep:true});
});
test('visual editor creates and edits panels while preserving unknown fields and other cards',async({page})=>{
  await setup(page);await page.evaluate(()=>fixture.addCard(structuredClone(fixture.config)));
  const e=editor(page);await e.locator('details[data-section="sources"] > summary').click();
  await e.locator('details[data-section="status-panels"] > summary').click();
  await e.getByLabel('Panel label',{exact:true}).fill('Room protection');await e.getByLabel('Panel label',{exact:true}).press('Tab');
  await expect(card(page).getByRole('button',{name:'Room protection: Limiting',exact:true})).toBeVisible();
  expect(await page.evaluate(()=>fixture.cards[1].config.status_panels[0].label)).toBe('Warm-room cutoff');
  expect(await page.evaluate(()=>fixture.config.status_panels[0].future)).toEqual({keep:true});
  await e.getByRole('button',{name:'Add status panel',exact:true}).click();
  expect(await page.evaluate(()=>fixture.config.status_panels.map(panel=>panel.id))).toEqual(['cutoff','status_1']);
  expect(await page.evaluate(()=>fixture.config.status_panels[0].label)).toBe('Room protection');
  expect(await page.evaluate(()=>fixture.config.status_panels[0].future)).toEqual({keep:true});
  await e.getByRole('button',{name:'Add supporting reading',exact:true}).last().click();
  expect(await page.evaluate(()=>fixture.config.status_panels[1].details)).toEqual([{label:'Reading 1',entity:'',kind:'custom'}]);
  await e.getByRole('button',{name:'Remove panel',exact:true}).last().click();
  await e.getByLabel('Status source ready attribute',{exact:true}).fill('report_ready');await e.getByLabel('Status source ready attribute',{exact:true}).press('Tab');
  await e.locator('details[data-section="status_panels.0.details.0"] > summary').click();
  await e.getByLabel('Reading label',{exact:true}).first().fill('Explanation');await e.getByLabel('Reading label',{exact:true}).first().press('Tab');
  await e.getByRole('button',{name:'Add supporting reading',exact:true}).click();
  expect(await page.evaluate(()=>fixture.config.status_panels[0].details[0].label)).toBe('Explanation');
  expect(await page.evaluate(()=>fixture.config.status_panels[0].source.ready_attribute)).toBe('report_ready');
  await e.locator('details[data-section="status_panels.0.states"] > summary').click();
  await e.getByLabel('Display label',{exact:true}).first().fill('Holding output');await e.getByLabel('Display label',{exact:true}).first().press('Tab');
  await e.locator('details[data-section="status_panels.0.states"]').getByRole('button',{name:'Add status label',exact:true}).click();
  expect(await page.evaluate(()=>fixture.config.status_panels[0].states[0].label)).toBe('Holding output');
  await e.getByLabel('Display label',{exact:true}).first().fill('Still limiting');await e.getByLabel('Display label',{exact:true}).first().press('Tab');
  await e.getByRole('button',{name:'Remove label',exact:true}).last().click();
  expect(await page.evaluate(()=>fixture.config.status_panels[0].states[0].label)).toBe('Still limiting');
  await e.getByLabel('Reading label',{exact:true}).first().fill('Latest explanation');await e.getByLabel('Reading label',{exact:true}).first().press('Tab');
  await e.locator('details[data-section="status_panels.0.details.2"] > summary').click();
  await e.locator('details[data-section="status_panels.0.details.2"]').getByRole('button',{name:'Remove supporting reading',exact:true}).click();
  expect(await page.evaluate(()=>fixture.config.status_panels[0].details[0].label)).toBe('Latest explanation');
});
test('malformed panel YAML remains editable without emitting or discarding configuration',async({page})=>{
  await setup(page);
  for(const status_panels of ['bad',[{id:'bad',label:'Bad',source:null}],[{id:'bad',label:'Bad',source:{entity:''},states:'bad'}]]){
    await page.evaluate(status_panels=>{fixture.events=[];fixture.editor.setConfig({...fixture.config,status_panels});},status_panels);
    await expect(editor(page).getByRole('alert')).toBeVisible();
    expect(await page.evaluate(()=>fixture.events)).toEqual([]);
    expect(await page.evaluate(()=>fixture.editor._draft.status_panels)).toEqual(status_panels);
  }
  await page.evaluate(()=>fixture.editor.setConfig(fixture.config));await expect(editor(page).getByRole('alert')).toBeHidden();
});
test('new panel IDs do not inherit retained visibility or ordering from removed panels',async({page})=>{
  await setup(page);
  await page.evaluate(()=>{fixture.editor.setConfig({...fixture.config,status_panels:[],header_icons:{hidden:['status:status_1'],order:['status:status_2'],future:{keep:true}}});});
  const e=editor(page);await e.locator('details[data-section="sources"] > summary').click();await e.locator('details[data-section="status-panels"] > summary').click();
  await e.getByRole('button',{name:'Add status panel',exact:true}).click();
  expect(await page.evaluate(()=>fixture.config.status_panels[0].id)).toBe('status_3');
  await expect(card(page).getByRole('button',{name:'Status 3: Disabled',exact:true})).toBeVisible();
  expect(await page.evaluate(()=>fixture.config.header_icons)).toEqual({hidden:['status:status_1'],order:['status:status_2'],future:{keep:true}});
});
test('status expiry and Follow registry invalidation update icons during a captured dial draft',async({page})=>{
  await page.clock.install({time:new Date('2026-12-01T12:00:00Z')});await page.clock.pauseAt(new Date('2026-12-01T12:00:01Z'));await setup(page);
  await page.evaluate(()=>{fixture.configure({...fixture.config,status_panels:fixture.config.status_panels.map(panel=>({...panel,source:{...panel.source,max_age_seconds:1}}))});fixture.refresh();});
  const marker=card(page).locator('[data-marker="temperature"]');await expect(marker).toBeEnabled();
  const box=await marker.boundingBox();await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+box.width/2+12,box.y+box.height/2+6,{steps:3});
  const before=await card(page).evaluate(host=>{window.heldStatus={marker:host.shadowRoot.querySelector('[data-marker]'),icon:host.shadowRoot.querySelector('[data-telemetry-key="status:cutoff"]')};return {value:host._draft,pointer:host._drag?.pointer};});
  expect(before.pointer).toEqual(expect.any(Number));await page.clock.runFor(1100);
  await expect(card(page).getByRole('button',{name:'Warm-room cutoff: Stale',exact:true})).toBeVisible();
  await page.evaluate(()=>{followEntries.pop();for(const callback of registryListeners)callback({data:{action:'remove',entity_id:'switch.fixture_follow'}});});
  await expect(card(page).getByRole('button',{name:/Follow underlying target: Unknown/})).toBeVisible();
  expect(await card(page).evaluate(host=>({sameMarker:heldStatus.marker===host.shadowRoot.querySelector('[data-marker]'),sameIcon:heldStatus.icon===host.shadowRoot.querySelector('[data-telemetry-key="status:cutoff"]'),value:host._draft,pointer:host._drag?.pointer,captured:heldStatus.marker.hasPointerCapture(host._drag?.pointer)}))).toEqual({sameMarker:true,sameIcon:true,value:before.value,pointer:before.pointer,captured:true});
  await page.keyboard.press('Escape');await page.mouse.up();
});
for(const [name,width] of [['phone',390],['tablet',768],['desktop',1440]])test(`status panel layout at ${name} width`,async({page})=>{
  await page.setViewportSize({width,height:1000});await setup(page);
  await card(page).getByRole('button',{name:'Warm-room cutoff: Limiting',exact:true}).click();
  const dialog=card(page).getByRole('dialog');await expect(dialog).toBeVisible();
  const bounds=await dialog.boundingBox();expect(bounds.x).toBeGreaterThanOrEqual(0);expect(bounds.x+bounds.width).toBeLessThanOrEqual(width);
  expect(await dialog.evaluate(node=>node.scrollWidth<=node.clientWidth+1)).toBe(true);
  await page.screenshot({path:test.info().outputPath(`status-panel-${name}.png`)});
});
