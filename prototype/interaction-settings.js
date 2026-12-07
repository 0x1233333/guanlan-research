export const INTERACTION_KEY='research.terminal.interaction.v1';
export const INTERACTION_DEFAULTS=Object.freeze({zoomStep:11.6,zoomAnchor:'cursor',smoothZoom:true,marketCategories:'tabs'});
export function normalizeInteraction(value){
  const n=Number(value?.zoomStep);
  return {zoomStep:Number.isFinite(n)&&n>=5&&n<=25?Math.round(n*10)/10:11.6,zoomAnchor:value?.zoomAnchor==='right'?'right':'cursor',smoothZoom:value?.smoothZoom!==false,marketCategories:value?.marketCategories==='list'?'list':'tabs'};
}
export function readInteraction(storage=globalThis.localStorage){try{return normalizeInteraction(JSON.parse(storage?.getItem(INTERACTION_KEY)||'null'));}catch{return {...INTERACTION_DEFAULTS};}}
export const zoomCoefficient=step=>Math.log1p(normalizeInteraction({zoomStep:step}).zoomStep/100)/100;
export function applyChartInteraction(chart,settings=readInteraction()){
  const s=normalizeInteraction(settings),renderer=chart?.renderer;
  renderer?.set?.('zoomAnchor',s.zoomAnchor);renderer?.set?.('animZoom',s.smoothZoom);
  const input=renderer?.renderer?.input;if(input)input.guanlanWheelZoomK=zoomCoefficient(s.zoomStep);
}
export function mountInteractionSettings(container,{onChange,storage=globalThis.localStorage}={}){
  let current=readInteraction(storage);
  container.innerHTML=`<div class="settings-form"><label for="zoom-step">滚轮缩放幅度 <output id="zoom-step-value"></output><input id="zoom-step" type="range" min="5" max="25" step="0.1" /></label><p class="settings-hint">按标准滚轮增量计算，数值越大缩放越快；触控板按滑动量连续变化。最大蜡烛间距仍限制为 48px。</p><label>缩放锚点<select id="zoom-anchor"><option value="cursor">鼠标位置</option><option value="right">图表右侧</option></select></label><label><input id="smooth-zoom" type="checkbox" /> 平滑缩放动画</label><label>市场分类显示<select id="market-category-display"><option value="tabs">标签</option><option value="list">下拉列表</option></select></label><p class="settings-hint">列表模式通过市场列表标题切换分类。设置立即生效并保存在此浏览器，不改变分类或品种内容。</p><button type="button" class="secondary-button" id="reset-interaction">恢复默认交互设置</button><p id="interaction-status" role="status"></p></div>`;
  const find=s=>container.querySelector(s),render=()=>{find('#zoom-step').value=current.zoomStep;find('#zoom-step-value').textContent=`${current.zoomStep}%`;find('#zoom-anchor').value=current.zoomAnchor;find('#smooth-zoom').checked=current.smoothZoom;find('#market-category-display').value=current.marketCategories;};
  const save=next=>{try{const value=normalizeInteraction(next);storage.setItem(INTERACTION_KEY,JSON.stringify(value));current=value;onChange?.(current);find('#interaction-status').textContent='已保存';}catch{find('#interaction-status').textContent='设置保存失败，请检查浏览器存储权限';}render();};
  find('#zoom-step').oninput=e=>save({...current,zoomStep:e.target.value});
  find('#zoom-anchor').onchange=e=>save({...current,zoomAnchor:e.target.value});
  find('#smooth-zoom').onchange=e=>save({...current,smoothZoom:e.target.checked});
  find('#market-category-display').onchange=e=>save({...current,marketCategories:e.target.value});
  find('#reset-interaction').onclick=()=>save(INTERACTION_DEFAULTS);render();
}
