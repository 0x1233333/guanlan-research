export const INTERACTION_KEY='research.terminal.interaction.v1';
export const INTERACTION_DEFAULTS=Object.freeze({zoomStep:11.6,zoomAnchor:'cursor',smoothZoom:true,panInertia:false,priceScaleAnimation:false,priceChangeAnimation:false,progressiveDrawing:false,marketCategories:'tabs'});
const ANIMATION_FEATURES={smoothZoom:'animZoom',panInertia:'animPan',priceScaleAnimation:'animAutoscale',priceChangeAnimation:'animLiveBar',progressiveDrawing:'intro'};
const listeners=new Set();
export function normalizeInteraction(value){
  const n=Number(value?.zoomStep);
  return {zoomStep:Number.isFinite(n)&&n>=5&&n<=25?Math.round(n*10)/10:11.6,zoomAnchor:value?.zoomAnchor==='right'?'right':'cursor',smoothZoom:value?.smoothZoom!==false,panInertia:value?.panInertia===true,priceScaleAnimation:value?.priceScaleAnimation===true,priceChangeAnimation:value?.priceChangeAnimation===true,progressiveDrawing:value?.progressiveDrawing===true,marketCategories:value?.marketCategories==='list'?'list':'tabs'};
}
export function readInteraction(storage=globalThis.localStorage){try{return normalizeInteraction(JSON.parse(storage?.getItem(INTERACTION_KEY)||'null'));}catch{return {...INTERACTION_DEFAULTS};}}
export function saveInteraction(value,storage=globalThis.localStorage){
  const settings=normalizeInteraction(value);storage?.setItem(INTERACTION_KEY,JSON.stringify(settings));
  for(const listener of listeners)if(listener.storage===storage)listener.apply(settings);
  return settings;
}
export function animationOptions(settings=readInteraction()){
  const s=normalizeInteraction(settings);return {zoom:s.smoothZoom,pan:s.panInertia,autoscale:s.priceScaleAnimation,liveBar:s.priceChangeAnimation,intro:s.progressiveDrawing};
}
export function withGlobalAnimations(config={},settings=readInteraction()){
  const a=animationOptions(settings);
  return {...config,animations:{...config.animations,zoom:a.zoom,pan:a.pan,autoscale:a.autoscale,intro:a.intro},priceScale:{...config.priceScale,animateLastPrice:a.liveBar}};
}
// Seed once from the first restored chart, retaining existing global zoom preferences.
export function initializeAnimationSettings(saved,storage=globalThis.localStorage){
  let raw;try{raw=JSON.parse(storage?.getItem(INTERACTION_KEY)||'null');}catch{}
  const config=(saved?.workspace||saved)?.charts?.[0]?.rendererConfig;
  const legacy={smoothZoom:config?.animations?.zoom,panInertia:config?.animations?.pan,priceScaleAnimation:config?.animations?.autoscale,priceChangeAnimation:config?.priceScale?.animateLastPrice,progressiveDrawing:config?.animations?.intro};
  const next={...readInteraction(storage)};
  for(const key of Object.keys(ANIMATION_FEATURES))if(typeof raw?.[key]!=='boolean'&&typeof legacy[key]==='boolean')next[key]=legacy[key];
  if(Object.values(legacy).some(value=>typeof value==='boolean')&&(!raw||Object.keys(ANIMATION_FEATURES).some(key=>typeof raw[key]!=='boolean')))try{saveInteraction(next,storage);}catch{}
  return next;
}
export const zoomCoefficient=step=>Math.log1p(normalizeInteraction({zoomStep:step}).zoomStep/100)/100;
const enabled=value=>value!==false&&value!==0&&value!=null;
export function applyChartInteraction(chart,settings=readInteraction()){
  const s=normalizeInteraction(settings),renderer=chart?.renderer;
  if(renderer?.get?.('zoomAnchor')!==s.zoomAnchor)renderer?.set?.('zoomAnchor',s.zoomAnchor);
  for(const [key,feature] of Object.entries(ANIMATION_FEATURES)){
    if(enabled(renderer?.get?.(feature))!==s[key])renderer?.set?.(feature,feature==='intro'?(s[key]?'settle':false):s[key]);
  }
  const input=renderer?.renderer?.input;if(input)input.guanlanWheelZoomK=zoomCoefficient(s.zoomStep);
}
export function bindChartInteraction(chart,{storage=globalThis.localStorage,shouldCapture=()=>true,onError=()=>{}}={}){
  let applying=false;
  const read=()=>Object.fromEntries(Object.entries(ANIMATION_FEATURES).map(([key,feature])=>[key,enabled(chart.renderer.get(feature))]));
  let previous=read();
  const apply=settings=>{applying=true;try{applyChartInteraction(chart,settings);previous=read();}finally{applying=false;}};
  const listener={storage,apply};listeners.add(listener);
  const unsubscribe=chart.renderer.onConfigChanged?.(()=>{
    const next=read(),patch={};
    for(const key of Object.keys(next))if(next[key]!==previous[key])patch[key]=next[key];
    previous=next;
    if(applying||!shouldCapture()||!Object.keys(patch).length)return;
    try{saveInteraction({...readInteraction(storage),...patch},storage);}catch{onError('动画设置保存失败，请检查浏览器存储权限');}
  });
  const onStorage=event=>{if((event.key===INTERACTION_KEY||event.key===null)&&(!event.storageArea||event.storageArea===storage))apply(readInteraction(storage));};
  globalThis.addEventListener?.('storage',onStorage);apply(readInteraction(storage));
  return {apply:()=>apply(readInteraction(storage)),destroy(){listeners.delete(listener);unsubscribe?.();globalThis.removeEventListener?.('storage',onStorage);}};
}
export function mountInteractionSettings(container,{onChange,storage=globalThis.localStorage}={}){
  let current=readInteraction(storage);
  container.innerHTML=`<div class="settings-form"><label for="zoom-step">滚轮缩放幅度 <output id="zoom-step-value"></output><input id="zoom-step" type="range" min="5" max="25" step="0.1" /></label><p class="settings-hint">按标准滚轮增量计算，数值越大缩放越快；触控板按滑动量连续变化。最大蜡烛间距仍限制为 48px。</p><label>缩放锚点<select id="zoom-anchor"><option value="cursor">鼠标位置</option><option value="right">图表右侧</option></select></label><label><input id="smooth-zoom" type="checkbox" /> 平滑缩放动画</label><label><input id="pan-inertia" type="checkbox" /> 平移惯性</label><label><input id="price-scale-animation" type="checkbox" /> 价格坐标动画</label><label><input id="price-change-animation" type="checkbox" /> 价格变动动画</label><label><input id="progressive-drawing" type="checkbox" /> 加载时逐步绘制</label><p class="settings-hint">动画设置对本浏览器的所有品种和图表生效，与图表设置中的动画选项同步。</p><label>市场分类显示<select id="market-category-display"><option value="tabs">标签</option><option value="list">下拉列表</option></select></label><p class="settings-hint">列表模式通过市场列表标题切换分类。设置立即生效并保存在此浏览器，不改变分类或品种内容。</p><button type="button" class="secondary-button" id="reset-interaction">恢复默认交互设置</button><p id="interaction-status" role="status"></p></div>`;
  const animationInputs={'smooth-zoom':'smoothZoom','pan-inertia':'panInertia','price-scale-animation':'priceScaleAnimation','price-change-animation':'priceChangeAnimation','progressive-drawing':'progressiveDrawing'};
  const find=s=>container.querySelector(s),render=()=>{find('#zoom-step').value=current.zoomStep;find('#zoom-step-value').textContent=`${current.zoomStep}%`;find('#zoom-anchor').value=current.zoomAnchor;for(const [id,key] of Object.entries(animationInputs))find('#'+id).checked=current[key];find('#market-category-display').value=current.marketCategories;};
  const save=next=>{try{current=saveInteraction(next,storage);onChange?.(current);find('#interaction-status').textContent='已保存';}catch{find('#interaction-status').textContent='设置保存失败，请检查浏览器存储权限';}render();};
  find('#zoom-step').oninput=e=>save({...readInteraction(storage),zoomStep:e.target.value});
  find('#zoom-anchor').onchange=e=>save({...readInteraction(storage),zoomAnchor:e.target.value});
  for(const [id,key] of Object.entries(animationInputs))find('#'+id).onchange=e=>save({...readInteraction(storage),[key]:e.target.checked});
  find('#market-category-display').onchange=e=>save({...readInteraction(storage),marketCategories:e.target.value});
  find('#reset-interaction').onclick=()=>save(INTERACTION_DEFAULTS);render();
  const listener={storage,apply:settings=>{current=settings;render();}};listeners.add(listener);
  const onStorage=event=>{if((event.key===INTERACTION_KEY||event.key===null)&&(!event.storageArea||event.storageArea===storage))listener.apply(readInteraction(storage));};
  globalThis.addEventListener?.('storage',onStorage);
  return {destroy(){listeners.delete(listener);globalThis.removeEventListener?.('storage',onStorage);}};
}
