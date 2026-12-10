// SPDX-License-Identifier: GPL-3.0-only
import {STATUS_KINDS,STATUS_TONES} from '../model/status-panel-config.js';
const node=(tag,cls,text)=>{const value=document.createElement(tag);value.className=cls??'';if(text!==undefined)value.textContent=text;return value;};

/** Explicit entity/attribute mappings. Editing emits configuration, never services. */
export function statusPanelsEditor(editor, states) {
  const section=editor._details('status-panels','Status panels');
  section.append(node('p','hint','Optional top-row icons with supporting readings, such as a cutoff state, reason and thresholds. Map existing reported evidence; TI does not run protection or timers.'));
  const list=node('datalist');list.id='ti-status-entities';
  for(const id of Object.keys(states).sort()){const option=node('option');option.value=id;option.label=states[id]?.attributes?.friendly_name??id;list.append(option);}
  section.append(list);
  const panels=editor._draft.status_panels??[];
  const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
  if(!Array.isArray(panels)||panels.some(panel=>!record(panel)||!record(panel.source)||panel.states!==undefined&&(!Array.isArray(panel.states)||panel.states.some(row=>!record(row)))||panel.details!==undefined&&(!Array.isArray(panel.details)||panel.details.some(detail=>!record(detail)||detail.states!==undefined&&(!Array.isArray(detail.states)||detail.states.some(row=>!record(row))))))) {
    section.append(node('p','hint','Correct the malformed status panel structure in YAML to edit these fields. The original draft is preserved.'));
    return section;
  }
  const change=(path,value,rerender=false)=>editor._change(path,value,{rerender,open:'status-panels'});
  const current=path=>path.reduce((value,key)=>value?.[key],editor._draft);
  const currentRows=path=>current(path)??[];
  const field=(parent,label,path,value,options={},required=false)=>parent.append(editor._field(label,path.join('.'),value,{
    ...options,onChange:next=>change(path,next===''&&!required?undefined:next,options.rerender===true),
  }));
  const remove=(parent,label,path,rows,index)=>parent.append(editor._button(label,'remove-status-item',()=>{
    // Removed and shifted rows must not inherit an earlier row's uncommitted input.
    const prefix=`${path.join('.')}.`;
    for(const key of editor._buffers.keys()){
      if(key.startsWith(prefix)&&Number(key.slice(prefix.length).split('.')[0])>=index)editor._buffers.delete(key);
    }
    change(path,currentRows(path).filter((_,i)=>i!==index),true);
  },{row:path.join('.')}));
  function labels(parent,path,rows=[]) {
    const group=node('details');group.dataset.section=path.join('.');group.open=editor._sections.get(group.dataset.section)??false;group.append(node('summary','','Status labels'));
    group.append(node('p','hint','Match exact reported values. Unknown, unavailable and stale readings keep their status. Unrecognised values show Unknown. Without labels, the reported value is shown.'));
    rows.forEach((row,index)=>{
      const base=[...path,index],grid=node('div','grid');
      const type=typeof row.value;
      grid.append(editor._field('Value type',[...base,'value-type'].join('.'),type,{options:[['string','Text'],['boolean','Boolean'],['number','Number']],onChange:value=>change([...base,'value'],value==='boolean'?true:value==='number'?0:String(current([...base,'value'])),true)}));
      if(type==='boolean') grid.append(editor._field('Reported value',[...base,'value'].join('.'),String(row.value),{options:[['true','true'],['false','false']],onChange:value=>change([...base,'value'],value==='true')}));
      else field(grid,'Reported value',[...base,'value'],row.value,{type:type==='number'?'number':'text'},true);
      field(grid,'Display label',[...base,'label'],row.label,{},true);
      field(grid,'Explanation',[...base,'description'],row.description);
      field(grid,'Icon tone',[...base,'tone'],row.tone??'neutral',{options:STATUS_TONES.map(value=>[value,value])});
      remove(grid,'Remove label',path,rows,index);group.append(grid);
    });
    group.append(editor._button('Add status label','add-status-label',()=>{
      const rows=currentRows(path);
      let n=1;while(rows.some(row=>row.value===`state_${n}`))n++;
      change(path,[...rows,{value:`state_${n}`,label:`State ${n}`,tone:'neutral'}],true);
    },{disabled:rows.length>=32,row:path.join('.')}));
    parent.append(group);
  }
  function source(parent,path,row,title) {
    const grid=node('div','grid');
    field(grid,`${title} entity`,[...path,'entity'],row.entity,{list:list.id,help:'Search by entity ID or name, then select the exact source.'},true);
    field(grid,`${title} attribute`,[...path,'attribute'],row.attribute,{help:'Leave blank for entity state. Nested attributes use dots.'});
    field(grid,`${title} reading kind`,[...path,'kind'],row.kind??'custom',{options:STATUS_KINDS.map(value=>[value,value])});
    field(grid,`${title} unit`,[...path,'unit'],row.unit,{help:'For an attribute with no unit metadata. No unit conversion is applied.'});
    field(grid,`${title} unit attribute`,[...path,'unit_attribute'],row.unit_attribute,{help:'Optional live unit path for a typed measurement attribute.'});
    field(grid,`${title} maximum age (seconds)`,[...path,'max_age_seconds'],row.max_age_seconds,{type:'number',help:'Use only a reporting interval defined by the source. Old readings become stale.'});
    field(grid,`${title} thermostat identity attribute`,[...path,'climate_attribute'],row.climate_attribute,{help:'Optional guard: this attribute must equal the selected climate entity.'});
    field(grid,`${title} ready attribute`,[...path,'ready_attribute'],row.ready_attribute,{help:'Optional guard: this attribute must be boolean true. It does not enable thermostat controls.'});
    parent.append(grid);
  }
  panels.forEach((panel,index)=>{
    const base=['status_panels',index],box=node('div','status-panel-row');
    box.append(node('h3','',panel.label));
    field(box,'Panel label',[...base,'label'],panel.label,{},true);
    field(box,'Panel icon',[...base,'icon'],panel.icon??'mdi:information-outline');
    field(box,'Panel explanation',[...base,'description'],panel.description);
    source(box,[...base,'source'],panel.source,'Status source');
    labels(box,[...base,'states'],panel.states);
    const details=panel.details??[];
    details.forEach((detail,position)=>{
      const path=[...base,'details',position],item=node('details');item.dataset.section=path.join('.');item.open=editor._sections.get(item.dataset.section)??false;item.append(node('summary','',detail.label));
      field(item,'Reading label',[...path,'label'],detail.label,{},true);
      source(item,path,detail,'Supporting reading');labels(item,[...path,'states'],detail.states);
      remove(item,'Remove supporting reading',[...base,'details'],details,position);box.append(item);
    });
    box.append(editor._button('Add supporting reading','add-status-detail',()=>{
      const details=currentRows([...base,'details']);change([...base,'details'],[...details,{label:`Reading ${details.length+1}`,entity:'',kind:'custom'}],true);
    },{disabled:details.length>=12,row:String(index)}));
    remove(box,'Remove panel',['status_panels'],panels,index);section.append(box);
  });
  section.append(editor._button('Add status panel','add-status-panel',()=>{
    const panels=currentRows(['status_panels']);
    const retainedKeys=['hidden','order'].flatMap(key=>Array.isArray(editor._draft.header_icons?.[key])?editor._draft.header_icons[key]:[]);
    let n=1;while(panels.some(panel=>panel.id===`status_${n}`)||retainedKeys.includes(`status:status_${n}`))n++;
    change(['status_panels'],[...panels,{id:`status_${n}`,label:`Status ${n}`,icon:'mdi:information-outline',source:{entity:'',kind:'custom'},details:[]}],true);
  },{disabled:panels.length>=16}));
  return section;
}
