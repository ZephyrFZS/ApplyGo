/** Minimal behavioral fixture derived from the deployed UD TreeSelect contract, not copied vendor code. */
export function feishuUdTreePage(options: {duplicate?:boolean; missing?:boolean; rollback?:boolean; existing?:boolean; subset?:boolean; municipality?:boolean} = {}) {
 return `<!doctype html><meta name="applygo-feishu-fixture" content="true"><style>
 .ud__select{width:400px}.ud__select__selector{padding:8px;border:1px solid #aaa}input{min-width:180px}.ud__select__dropdown-hidden{display:none}.ud__select__dropdown{position:absolute;background:white;border:1px solid #aaa}.ud__tree__node{padding:5px}.ud__select__selector__tag{display:inline-block;margin:4px}.ud__select__selector__selectItem{display:block}
 </style><main class="resumeEditForm-wrapper"><section><h2>基本信息</h2>
 ${[['current_city','所在地点',false],['preferred_city_list','期望工作地点',true]].map(([id,label,multi])=>`<div class="ud-formily-item" data-form-field-id="${id}"><div class="ud-formily-item-label">${label}</div><div class="ud__select"><div class="ud__select__selector${multi?' ud__select__selector-multiple':''}"><div class="ud__select__selector__content"><span class="selected"></span><input type="search" role="combobox" class="ud__select__selector__search__input" id="${id}"></div></div></div></div>`).join('')}
 </section></main><script>
 const config=${JSON.stringify(options)};
 const base=[{code:'hz',label:'杭州市'},{code:'sh',label:'上海市'},{code:'bj',label:'北京市'},{code:'nb',label:'宁波市'}];
 window.udCommitted={current_city:config.existing?['nb']:[],preferred_city_list:config.existing?['nb']:config.subset?['hz']:[]};window.udClicks=[];
 // Closed leave portals can stay mounted without a hidden class. They must not be clicked or rebound.
 const stale=document.createElement('div');stale.className='ud__select__dropdown ud-slide-up-leave';stale.innerHTML='<div class="ud__treeSelect__overlay"><div class="ud__tree"><div class="ud__tree__node"><span class="ud__tree__node__label">杭州市</span></div></div></div>';stale.onclick=()=>window.udClicks.push('stale');document.body.append(stale);
 for(const input of document.querySelectorAll('input')){
  const id=input.id,root=input.closest('.ud__select'),selector=root.querySelector('.ud__select__selector'),multi=id==='preferred_city_list';
  let popup=document.createElement('div');popup.className='ud__select__dropdown ud__select__dropdown-hidden';document.body.append(popup);
  const data=config.missing?base.filter(x=>x.code==='hz'):config.duplicate?[...base,{code:'hz2',label:'杭州市'}]:base;
  const selected=()=>window.udCommitted[id];
  const renderSelected=()=>{root.querySelector('.selected').innerHTML=selected().map(code=>'<span class="'+(multi?'ud__select__selector__tag':'ud__select__selector__selectItem')+'">'+base.find(x=>x.code===code)?.label+'</span>').join('')};
  const close=()=>{selector.classList.remove('ud__select__selector-open');popup.className='ud__select__dropdown ud-slide-up-leave'};
  const render=()=>{
   popup.innerHTML='<div class="ud__treeSelect__overlay"><div class="ud__tree"></div></div>';
   const tree=popup.querySelector('.ud__tree');
   for(const item of data.filter(x=>x.label.includes(input.value))){if(config.municipality&&['sh','bj'].includes(item.code)){const parent=document.createElement('div');parent.className='ud__tree__node';parent.innerHTML='<span class="ud__tree__node__indent"></span><span class="ud__tree__node__label">'+item.label+'</span>';parent.onclick=()=>window.udClicks.push('province');tree.append(parent)}const node=document.createElement('div');node.className='ud__tree__node';node.innerHTML=(config.municipality?'<span class="ud__tree__node__indent"></span><span class="ud__tree__node__indent"></span>':'')+(multi?'<span class="ud__tree__node__checkbox"><input type="checkbox" tabindex="-1"></span>':'')+'<span class="ud__tree__node__label">'+item.label+'</span>';node.onclick=()=>{window.udClicks.push(id+':'+item.code);const old=selected();window.udCommitted[id]=multi?(old.includes(item.code)?old.filter(x=>x!==item.code):[...old,item.code]):[item.code];input.value='';renderSelected();render();if(!multi)close()};tree.append(node)}
  };
  const open=()=>{selector.classList.add('ud__select__selector-open');popup.className='ud__select__dropdown ud-slide-up-enter';render()};
  input.onkeydown=e=>{if(e.key==='ArrowDown')open();if(e.key==='Escape')close()};selector.onclick=()=>{selector.classList.contains('ud__select__selector-open')?close():open()};input.oninput=render;
  input.onblur=()=>{close();if(config.rollback)setTimeout(()=>{window.udCommitted[id]=[];renderSelected()},100)};
  renderSelected();
  // A filter string looks like a city but is not a committed value.
  if(!config.existing)input.value='杭州';
 }
 </script>`;
}
