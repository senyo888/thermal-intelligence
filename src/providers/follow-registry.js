// SPDX-License-Identifier: GPL-3.0-only
const enabled = row => row.disabled_by == null;
const unsubscribeSafely = unsubscribe => {
  try{Promise.resolve(unsubscribe?.()).catch(()=>{});}catch{/* Retired subscriptions cannot restore proof. */}
};
/** VT 12 delegates Follow to a separate integration on the VT device. Names are not identity. */
export function resolveFollowSource(entries, entity) {
  if (!Array.isArray(entries)) return {status:'unavailable'};
  const anchors = entries.filter(row => row.entity_id === entity);
  const anchor = anchors[0];
  if (anchors.length !== 1 || anchor.platform !== 'versatile_thermostat' || !enabled(anchor) || !anchor.device_id) return {status:'unavailable'};
  const climates = entries.filter(row => row.device_id === anchor.device_id && row.platform === 'versatile_thermostat' && row.entity_id?.startsWith('climate.'));
  if (climates.length !== 1) return {status:'ambiguous'};
  const switches = entries.filter(row => row.device_id === anchor.device_id && row.platform === 'vtherm_follow_device_changes'
    && /^switch\.[a-z0-9_]+$/.test(row.entity_id) && (row.translation_key === 'follow_device_changes' || typeof row.unique_id === 'string' && row.unique_id.endsWith('_follow_device_changes')));
  if (switches.length > 1) return {status:'ambiguous'};
  if (!switches.length) return {status:'not_found'};
  if (!enabled(switches[0])) return {status:'disabled'};
  return {status:'verified', anchor:entity, entity:switches[0].entity_id};
}

/** Read-only, session-scoped observation. Subscribe before reading; never reuse old proof. */
export class FollowRegistry {
  constructor(onChange) { this.onChange=onChange; this.generation=0; this.proof={status:'idle'}; }
  sync(hass, entity, active) {
    this.hass=hass;
    const session=[hass?.connection,hass?.connection?.socket,hass?.user?.id,hass?.connected===true,entity,active===true];
    if (this.session?.every((value,index)=>value===session[index])) return this.proof;
    this.stop(); this.session=session; this.entity=entity;
    if (!active || !entity || !session[2] || !session[3]) return this.proof;
    if (typeof hass?.callWS!=='function' || typeof hass?.connection?.subscribeEvents!=='function') return this.proof={status:'unavailable'};
    this._subscribe(session);
    return this.proof;
  }
  _subscribe(session) {
    if(this.session!==session)return;
    this.retryTimer=null;
    const hass=this.hass;
    this.proof={status:'loading'};this.onChange();
    Promise.resolve().then(()=>this.session===session?hass.connection.subscribeEvents(()=>{
      if(this.session===session)this._reload();
    },'entity_registry_updated'):undefined).then(unsubscribe=>{
      if(this.session!==session){unsubscribeSafely(unsubscribe);return;}
      if(typeof unsubscribe!=='function')throw Error('Registry observation unavailable');
      this.unsubscribe=unsubscribe;this.retryDelay=1000;this._reload();
    }).catch(()=>{
      if(this.session!==session)return;
      ++this.generation;this.proof={status:'unavailable'};
      const delay=this.retryDelay;
      this.retryDelay=Math.min(delay*2,30000);
      this.retryTimer=setTimeout(()=>this._subscribe(session),delay);
      this.onChange();
    });
  }
  _reload() {
    const token=++this.generation;
    this.proof={status:'loading'};this.onChange();
    if(!this.unsubscribe)return;
    Promise.resolve().then(()=>this.hass.callWS({type:'config/entity_registry/list'})).then(entries=>{
      if(token!==this.generation)return;
      this.proof=resolveFollowSource(entries,this.entity);this.onChange();
    }).catch(()=>{
      if(token!==this.generation)return;
      this.proof={status:'unavailable'};this.onChange();
    });
  }
  stop() {
    ++this.generation;
    clearTimeout(this.retryTimer);this.retryTimer=null;this.retryDelay=1000;
    unsubscribeSafely(this.unsubscribe);
    this.unsubscribe=null;this.session=null;this.proof={status:'idle'};
  }
}
