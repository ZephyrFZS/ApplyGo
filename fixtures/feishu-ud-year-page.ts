/** Behavioral contract from the captured UD year panel (2026-12-01); no vendor code. */
export function feishuUdYearPage(mode: 'normal' | 'paged' | 'rollback' | 'disabled' | 'existing' = 'normal') {
  return `<!doctype html><meta name="applygo-feishu-fixture" content="true"><style>
.ud__picker{width:350px}input{padding:12px}.ud__picker-date-panel{position:absolute;background:white;border:1px solid #aaa;padding:10px}.ud__picker-year-panel-cell{display:inline-block;padding:8px}
</style><main class="resumeEditForm-wrapper"><section><h2>获奖</h2><div class="ud-formily-item"><div class="ud-formily-item-label">获奖时间</div><div class="ud__picker"><div class="ud__picker-dateInput ud__picker-inputWrapper"><div class="ud__picker-inputWrapper-inner"><input class="ud__picker-input ud__native-input" placeholder="YYYY" value="${mode === 'existing' ? '2024' : ''}"></div></div></div></div></section></main><script>
const mode=${JSON.stringify(mode)},input=document.querySelector('input'),shell=document.querySelector('.ud__picker-inputWrapper');let start=mode==='paged'?2040:2020,panel;window.yearClicks=[];
function close(){panel?.remove();panel=null}
function render(){if(!panel)return;panel.innerHTML='<div class="ud__picker-panel-header"><div class="ud__picker-panel-header-inner"><span class="ud__picker-panel-header-btn">'+start+' - '+(start+19)+'年</span><button class="ud__picker-panel-header-icon"><svg data-icon="LeftBoldOutlined"></svg></button><button class="ud__picker-panel-header-icon"><svg data-icon="RightBoldOutlined"></svg></button></div></div><div class="ud__picker-panel-body ud__picker-year-panel"></div>';
panel.querySelectorAll('button').forEach((b,i)=>b.onclick=()=>{start+=i?20:-20;render()});
for(let y=start;y<start+20;y++){let c=document.createElement('div');c.className='ud__picker__cell ud__picker-year-panel-cell'+(mode==='disabled'&&y===2025?' ud__picker__cell-disabled':'');c.innerHTML='<div class="ud__picker__cell__inner"><div class="ud__picker__cell-interactive-area">'+y+'</div></div>';c.onclick=()=>{window.yearClicks.push(y);if(c.className.includes('disabled'))return;input.value=String(y);close()};panel.querySelector('.ud__picker-year-panel').append(c)}}
shell.onmousedown=e=>{e.preventDefault();if(!panel){panel=document.createElement('div');panel.className='ud__picker-date-panel';document.body.append(panel);render()}};
document.body.addEventListener('mousedown',e=>{if(!shell.contains(e.target)&&!panel?.contains(e.target)){close();if(mode==='rollback')input.value=''}});input.onkeydown=e=>{if(e.key==='Escape'){close();if(mode==='rollback')input.value=''}};
</script>`;
}
