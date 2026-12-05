/**
 * Prototype bridge to the unmodified Apache-2.0 Vela Core workspace.
 * Load vendor/vela.global.min.js before this module. All interaction, advanced
 * drawings, settings, object tree and keyboard handling belong to Vela itself.
 * Supplied market candles use seconds; Vela's public API uses epoch milliseconds.
 */
import { getChartTheme } from './theme.js';
const VELA_ALIASES = {
  cursor: null, trend: 'trendline', extended: 'extendedline', horizontal: 'hline',
  horizontalRay: 'hray', vertical: 'vline', cross: 'crossline', info: 'infoline',
  angle: 'trendangle', channel: 'parallelchannel', fib: 'fibretracement',
  fibExtension: 'fibextensiontrend', rect: 'box', brush: 'freehand',
};
const velaClone = (value) => value == null ? value : JSON.parse(JSON.stringify(value));
const velaFinite = (value) => value !== null && value !== '' && Number.isFinite(Number(value));
const velaTimeframe = (value = '1H') => {
  const text = String(value);
  const hours = text.match(/^(\d+)H$/i);
  const minutes = text.match(/^(\d+)m$/);
  return hours ? String(Number(hours[1]) * 60) : minutes ? minutes[1] : text;
};
const intervalMillis=value=>{const m=/^(\d+)([mhdw])$/i.exec(String(value));return m?Number(m[1])*({m:60000,h:3600000,d:86400000,w:604800000}[m[2].toLowerCase()]):3600000;};
const velaBars = (bars = []) => [...new Map(bars.filter((bar) => bar && ['time', 'open', 'high', 'low', 'close'].every((key) => velaFinite(bar[key]))).map((bar) => [Number(bar.time), { ...bar, time: Number(bar.time) * 1000 }])).values()].sort((a, b) => a.time - b.time);
const HOST_COMPARE = 'host-calendar-compare';

/** Public native/layer SDK: independent time coordinates, never forward-filled prices. */
export function createCalendarComparisonIndicator() {
  return {
    start(ctx, inputs) { this.ctx=ctx;this.inputs=inputs;this.suspended=false;this.compute(); },
    onBars() { this.compute(); }, onViewport() { this.compute(); },
    setInputs(inputs) { this.inputs=inputs;this.compute(); },
    suspend() { this.suspended=true;this.ctx?.pushData(null); },
    resume() { this.suspended=false;this.compute(); },
    stop() { this.ctx?.pushData(null);this.ctx=null; },
    compute() {
      if(!this.ctx||this.suspended)return;
      const provider=this.ctx.data.providerInstance('live'),status=provider?.comparisonState?.();
      const ticker=String(this.inputs.symbol||'').replace(/^live:/i,'').toLowerCase();
      const series=provider?.comparisonSeries?.(ticker),base=status?.bases.find(item=>String(item.assetId).toLowerCase()===ticker);
      if(!status?.comparable||!series||!base){this.ctx.emit({series:[],priceLines:[]});this.ctx.pushData(null);return;}
      const points=series.bars.filter(bar=>bar.time>=status.visibleRange.from&&bar.time<=status.visibleRange.to).map(bar=>({time:bar.time,value:100*bar.close/base.price}));
      const color=this.inputs.color||'#8b9cff',values=points.map(point=>point.value);
      // These invisible anchors only tell native autoscale the normalized extent.
      // They are not market observations, tooltips or rendered price lines.
      this.ctx.emit({title:series.asset?.symbol||ticker,percentBaseline:'own',priceAxisLabel:false,
        series:[{id:'comparison-basis',title:'归一基准',paneId:'',kind:'line',points:this.ctx.bars().map(bar=>({time:bar.time,value:100})),style:{color:'transparent',width:0},display:{pane:false,priceScale:false,legend:false,dataWindow:false}}],
        priceLines:[Math.min(...values),Math.max(...values)].map((price,index)=>({id:`comparison-extent-${index}`,paneId:'',price,color:'transparent',width:0}))});
      this.ctx.pushData({points,color,width:2,barMs:provider.comparisonBarMs(),reportBase:provider.comparisonReference,isEnabled:()=>provider.comparisonState().comparable&&provider.comparisonScale()==='percent'});
      this.ctx.setStatus('idle');
    },
  };
}

export function createCalendarComparisonLayer() {
  return {
    mount(canvas) { this.canvas=canvas;this.ctx=canvas.getContext('2d'); },
    render({data,bars,coords,scale,bounds}) {
      const ctx=this.ctx,canvas=this.canvas;if(!ctx||!canvas)return;
      const dpr=coords.dpr||1;ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,canvas.width/dpr,canvas.height/dpr);
      if(!data?.points?.length||data.isEnabled&&!data.isEnabled())return;
      const reference=bars[Math.max(0,Math.floor(coords.visibleLogicalRange().from))];
      if(!reference||!Number.isFinite(reference.close)||reference.close<=0)return;
      data.reportBase?.(reference);
      ctx.save();ctx.beginPath();ctx.rect(0,bounds.top,coords.width,bounds.height);ctx.clip();
      ctx.strokeStyle=data.color;ctx.fillStyle=data.color;ctx.lineWidth=data.width;ctx.lineJoin='round';
      let previous=null;
      for(const point of data.points){
        const x=coords.timeToX(point.time),y=coords.priceToY(reference.close*point.value/100,scale,bounds);
        if(!Number.isFinite(x)||!Number.isFinite(y)){previous=null;continue;}
        // Vela compresses the main market's overnight/weekend gap into one bar
        // spacing. Secondary observations keep their times, but connecting them
        // in that compressed space would produce a misleading vertical spike.
        const compressed=coords.isInCompressedGap?.(point.time)===true;
        if(previous&&!compressed&&!previous.compressed&&x>previous.x&&point.time-previous.time<=data.barMs*1.5){ctx.beginPath();ctx.moveTo(previous.x,previous.y);ctx.lineTo(x,y);ctx.stroke();}
        // Real observations remain visible even when every adjacent session is a gap.
        ctx.beginPath();ctx.arc(x,y,1.5,0,Math.PI*2);ctx.fill();previous={x,y,time:point.time,compressed};
      }
      ctx.restore();
    },
    destroy() { this.canvas=null;this.ctx=null; },
  };
}

function registerCalendarComparison(sdk) {
  if(!sdk.registerNativeIndicator||!sdk.registerRendererLayer)return false;
  if(!sdk.getNativeIndicator?.(HOST_COMPARE)){
    sdk.registerRendererLayer({id:HOST_COMPARE,placement:'above-data',create:createCalendarComparisonLayer});
    sdk.registerNativeIndicator({type:HOST_COMPARE,title:'真实日历比较',paneHint:'price',overlay:true,multiInstance:true,reactsToViewport:true,catalog:false,
      inputsSchema:()=>[{key:'symbol',type:'symbol',defval:'',title:'品种'},{key:'color',type:'color',defval:'#8b9cff',title:'颜色'}],defaultInputs:()=>({symbol:'',color:'#8b9cff'}),create:createCalendarComparisonIndicator});
  }
  return true;
}

export class ChartSurface {
  constructor(container, options = {}) {
    if (!globalThis.Vela?.VelaWorkspace) throw new Error('Vela Core bundle must load before vela-adapter.js.');
    this.container = container;
    this.options = { bars: [], comparisons: [], tool: 'cursor', timeframe: '1H', mode: 'candles', magnet: false, keepDrawing: false, ...options };
    this.destroyed = false;
    this.suppress = true;
    this.initialReady = false;
    this.restoringState = false;
    this.stateTimer = null;
    this.pendingNativeState = options.nativeState || null;
    this.selectedId = null;
    this.selectedIds = [];
    this.visibleBars = null;
    this.pendingDocument = null;
    this.loadToken = 0;
    this.unsubs = [];
    this.comparisonHandles = [];
    this.maHandle = null;
    this.hiddenBefore = new Map();
    this.lockedBefore = new Map();
    this.sources = new Map();
    this.comparisonSupported=registerCalendarComparison(globalThis.Vela);
    this.comparisonHasFramed=false;
    this.comparisonFrame=null;
    this.refreshSources();
    const sourceFor = (ticker) => this.sources.get(String(ticker).toLowerCase());
    const provider = {
      comparisonSeries:sourceFor,
      comparisonState:()=>this.getComparisonStatus(),
      comparisonBarMs:()=>intervalMillis(this.options.timeframe),
      comparisonScale:()=>this.chart.renderer.get('scaleMode'),
      comparisonReference:bar=>{const range=this.chart.getVisibleRange();if(this.comparisonFrame?.time===bar.time&&this.comparisonFrame?.price===bar.close&&JSON.stringify(this.comparisonFrame.range)===JSON.stringify(range))return;this.comparisonFrame={time:bar.time,price:bar.close,range};this.notifyComparison();},
      getBars: async (ticker, timeframe, range = {}) => {
        const item=sourceFor(ticker);
        let data=item?.bars||[];
        if(item&&this.options.loadBars){const response=await this.options.loadBars(item.asset.id,timeframe,range);data=velaBars(response.bars);}

        if (Number.isFinite(range.from)) data = data.filter((bar) => bar.time >= range.from);
        if (Number.isFinite(range.to)) data = data.filter((bar) => bar.time < range.to);
        if (Number.isFinite(range.limit)) data = data.slice(-range.limit);
        return data.map((bar) => ({ ...bar }));
      },
      listSymbols: async () => [...this.sources].map(([ticker, { asset }]) => ({ ticker, description: `${asset?.symbol || ticker}`, type: 'index' })),
      getSymbolInfo: async (ticker) => ({ ticker, description: `${sourceFor(ticker)?.asset?.symbol || ticker}`, timezone: sourceFor(ticker)?.sourceData?.source?.timezone || 'UTC', session: sourceFor(ticker)?.sourceData?.source?.session || undefined, mintick: 10 ** -(sourceFor(ticker)?.asset?.decimals ?? 2), volume: sourceFor(ticker)?.bars?.some(b=>Number.isFinite(b.volume)&&b.volume>0)||false, ohlc: true }),
    };
    this.workspace = new globalThis.Vela.VelaWorkspace(container, {
      layout: false,
      data: this.bars,
      symbol: this.symbol(),
      timeframe: velaTimeframe(this.options.timeframe),
      live: false,
      theme: getChartTheme(),
      locale: 'zh-Hans',
      nativeBackend: 'auto',
      animations: false,
      upColor: getChartTheme().upColor, downColor: getChartTheme().downColor,
      priceStyle: this.options.mode === 'compare' ? 'line' : 'candles',
      volume: true,
      persist: false,
      providers: { live: () => provider },
      drawings: { clearOnSymbolChange: false },
      // Construct once, then hide its host when another outer card is active.
      drawingToolbar: true,
      topbar: this.options.nativeTopbar || { left: ['style', 'indicators'], right: ['undo-redo', 'panels'] },
      // The host labels the actual source, timestamp and delay explicitly.
      statusline: false, watermark: false, bottombar: false,
      layoutMode: 'desktop', autofocus: false, symbolMenuFromKey: false,
      timezone: 'Asia/Taipei',
      timeframes: [velaTimeframe(this.options.timeframe)],
    });
    const chart = this.chart;
    this.analysisTools=globalThis.VelaAnalysis?.installAnalysisData?.(chart,{element:container,source:()=>this.analysisSource(),loadBars:async request=>{
      const response=await this.options.loadBars?.(this.options.asset.id,request.preferredTimeframe,{from:request.from,to:request.to,limit:request.maxBars});
      if(!response)throw new Error('数据源暂不可用');
      return {bars:velaBars(response.bars),barMs:intervalMillis(response.timeframe),timeframe:response.timeframe,sourceLabel:response.source?.name,sourceKey:`${response.source?.id||'unavailable'}:${this.options.asset.id}`,volumeKind:response.source?.volumeKind??'unknown',truncated:response.bars[0]?.time*1000>request.from};
    }});

    for (const event of ['drawing:created', 'drawing:edited', 'drawing:removed', 'drawing:history', 'drawing:groups']) {
      this.unsubs.push(chart.on(event, () => { if (!this.suppress && !this.destroyed) { this.options.onDrawing?.(); this.scheduleStateChange(); } }));
    }
    this.unsubs.push(chart.on('drawing:selected', ({ id, ids }) => {
      this.selectedId = id; this.selectedIds = ids;
      if (!this.suppress) this.notifySelection();
    }));
    this.unsubs.push(chart.on('drawing:tool', ({ type }) => {
      this.options.tool = type || 'cursor';
      if (!this.suppress) this.options.onToolChange?.(type || 'cursor');
    }));
    this.unsubs.push(chart.on('drawing:snap', ({ mode }) => { this.options.magnetMode = mode; if (!this.suppress) this.options.onMagnetChange?.(mode); }));
    this.unsubs.push(chart.on('drawing:stay', ({ on }) => { this.options.keepDrawing = on; if (!this.suppress) this.options.onKeepDrawingChange?.(on); }));
    this.unsubs.push(chart.renderer.onCrosshairMove(({ time }) => {
      const range = chart.getVisibleRange();
      const x = time === null || !range ? null : Math.min(1, Math.max(0, (time - range.from) / (range.to - range.from || 1)));
      this.options.onCrosshair?.(x, { time: time === null ? null : time / 1000 });
    }));
    this.unsubs.push(chart.on('viewport:changed', (range) => { this.comparisonRangeError=null;this.syncComparisonScale();this.options.onViewportChange?.(range);this.notifyComparison(); this.scheduleStateChange(); }));
    this.unsubs.push(this.workspace.on('state:changed', () => this.scheduleStateChange()));
    this.applyDrawingOptions(this.options);
    // A card is shorter than the full terminal. Position native menus against
    // the browser viewport so a four-chart grid cannot crop their tool lists.
    if (typeof MutationObserver !== 'undefined') {
      this.menuObserver = new MutationObserver(() => this.positionMenus());
      this.menuObserver.observe(container, { childList: true, subtree: true });
    }
    this.setToolbarVisible(this.options.nativeToolbar !== false);
    this.readyPromise = chart.ready().then(() => {
      if (this.destroyed) return;
      this.initialReady = true;
      try {
        if (this.pendingNativeState) {
          const nativeState = this.pendingNativeState;
          this.pendingNativeState = null;
          this.restoreNativeState(nativeState);
          if (!nativeState.visibleRange && this.visibleBars !== null) this.setVisibleBars(this.visibleBars);
        } else {
          this.workspace.active.history.silently(() => this.applyStudies());
          if (this.visibleBars !== null) this.setVisibleBars(this.visibleBars);
          else if(this.options.comparisons.length)this.frameComparisons();
        }
        if (this.pendingDocument !== null) { const doc = this.pendingDocument; this.pendingDocument = null; this.setDrawings(doc); }
      } finally {
        // A failed optional study must never permanently disable drawing saves.
        this.suppress = false;
      }
      this.contentTools=globalThis.VelaContent?.installContentTools?.(chart,container.querySelector?.('.vela-cell')||container,{onChange:()=>{this.options.onDrawing?.();this.scheduleStateChange();}});
      this.options.onReady?.(this);
    });
  }

  analysisSource(){const data=this.options.sourceData;return {key:`${data?.source?.id||'unavailable'}:${this.options.asset?.id}`,label:data?.source?.name||'未连接',timeframe:this.options.timeframe,barMs:intervalMillis(this.options.timeframe),volumeKind:data?.source?.volumeKind??'unknown',timeZone:data?.source?.timezone,session:data?.source?.session,sessionFormat:data?.source?.sessionFormat,sessionDays:data?.source?.sessionDays};}
  get chart() { return this.workspace.chart; }
  symbol(asset = this.options.asset) { return `live:${asset?.id || asset?.symbol || 'ASSET'}`; }
  refreshSources() {
    this.bars = velaBars(this.options.bars);
    this.sources.clear();
    this.sources.set(this.symbol().slice(5).toLowerCase(), { asset: this.options.asset, bars: this.bars, sourceData:this.options.sourceData });
    for (const item of this.options.comparisons || []) this.sources.set(this.symbol(item.asset).slice(5).toLowerCase(), { asset: item.asset, bars: velaBars(item.bars), sourceData:item.sourceData });
  }

  getComparisonStatus() {
    const items=[{asset:this.options.asset,bars:this.bars},...(this.options.comparisons||[]).map(item=>this.sources.get(this.symbol(item.asset).slice(5).toLowerCase()))].filter(Boolean);
    const active=items.length>1,missing=items.filter(item=>!item.bars.length).map(item=>item.asset?.id);
    const common=missing.length?null:{from:Math.max(...items.map(item=>item.bars[0]?.time??Infinity)),to:Math.min(...items.map(item=>item.bars.at(-1)?.time??-Infinity))};
    const commonRange=common&&common.from<common.to?common:null;
    const visibleRange=this.chart?.getVisibleRange()||commonRange;
    const bases=items.map(item=>{const visible=visibleRange?item.bars.filter(bar=>bar.time>=visibleRange.from&&bar.time<=visibleRange.to):[];const first=visible[0];return {assetId:item.asset?.id,symbol:item.asset?.symbol,time:first?.time??null,price:first?.close??null,count:visible.length,coverage:item.bars.length?{from:item.bars[0].time,to:item.bars.at(-1).time}:null};});
    const frame=this.comparisonFrame;if(frame&&JSON.stringify(frame.range)===JSON.stringify(visibleRange)&&bases[0])Object.assign(bases[0],{time:frame.time,price:frame.price});
    let reason=!active?'not-active':!this.comparisonSupported?'comparison-renderer-unavailable':missing.length?'missing-history':!commonRange?'no-common-range':this.comparisonRangeError||(!visibleRange||visibleRange.from<commonRange.from||visibleRange.to>commonRange.to?'outside-common-range':bases.some(base=>!base.count)?'no-observations-in-view':bases.some(base=>!Number.isFinite(base.price)||base.price<=0)?'invalid-baseline':null);
    return {active,comparable:active&&!reason,reason,commonRange,visibleRange,bases,missing,clipped:Boolean(this.comparisonClipped),timeline:'primary-market-calendar',timeAxisNote:'主图交易时间轴；主图休市区间压缩，其它市场观测仅显示真实点',gapPolicy:'no-forward-fill'};
  }
  notifyComparison(){const status=this.getComparisonStatus(),key=JSON.stringify(status);if(key!==this.lastComparisonStatus){this.lastComparisonStatus=key;this.options.onComparisonChange?.(status);}return status;}
  syncComparisonScale(){const status=this.getComparisonStatus();this.chart.renderer.set('scaleMode',status.active?(status.comparable?'percent':'price'):(this.options.mode==='compare'?'percent':'price'));return status;}
  frameComparisons(requested){
    const status=this.getComparisonStatus();if(!status.active)return false;
    const common=status.commonRange;
    if(!common){this.syncComparisonScale();this.notifyComparison();return false;}
    const target=requested||common,from=Math.max(target.from,common.from),to=Math.min(target.to,common.to);
    const visible=this.bars.filter(bar=>bar.time>=from&&bar.time<=to);
    if(visible.length<2){this.comparisonRangeError='requested-range-unavailable';this.syncComparisonScale();this.notifyComparison();return false;}
    const range={from:visible[0].time,to:visible.at(-1).time};
    this.comparisonClipped=Boolean(requested&&(range.from!==requested.from||range.to!==requested.to));
    this.comparisonHasFramed=true;this.comparisonFrame=null;this.comparisonRangeError=null;this.chart.setVisibleRange(range);this.syncComparisonScale();this.notifyComparison();return true;
  }

  update(options = {}) {
    if (this.destroyed) return;
    const previous = this.options;
    const composition=values=>JSON.stringify((values||[]).map(item=>[this.symbol(item.asset),item.sourceData?.source?.id,item.sourceData?.source?.symbol]).sort());
    const comparisonsChanged=options.comparisons!==undefined&&composition(options.comparisons)!==composition(previous.comparisons);
    if(comparisonsChanged)this.comparisonHasFramed=false;
    const marketChanged = options.bars !== undefined && options.bars !== previous.bars || options.asset && this.symbol(options.asset) !== this.symbol(previous.asset) || options.timeframe !== undefined && options.timeframe !== previous.timeframe;
    const studiesChanged = marketChanged || options.comparisons !== undefined || options.showMA !== undefined || options.mode !== undefined;
    this.options = { ...previous, ...options };
    if (marketChanged || options.comparisons !== undefined) this.refreshSources();
    this.applyDrawingOptions(options);
    if (options.nativeToolbar !== undefined) this.setToolbarVisible(options.nativeToolbar);
    if (options.mode !== undefined) this.chart.renderer.set('priceStyle', this.options.mode === 'compare' ? 'line' : 'candles');
    if (marketChanged) {
      const identityChanged=options.asset&&this.symbol(options.asset)!==this.symbol(previous.asset)||options.timeframe!==undefined&&options.timeframe!==previous.timeframe;
      const range=this.chart.getVisibleRange(),hadData=previous.bars?.length>0;
      if(identityChanged)this.cancelDrawing();
      const token=++this.loadToken;
      this.readyPromise=this.chart.setMarket({symbol:this.symbol(),timeframe:velaTimeframe(this.options.timeframe),data:this.bars}).then(()=>{
        if(this.destroyed||token!==this.loadToken)return;
        this.applyStudies();
        if(this.options.comparisons.length&&(!this.comparisonHasFramed||comparisonsChanged||identityChanged))this.frameComparisons();
        else if(!identityChanged&&hadData&&range)this.chart.setVisibleRange(range);
        else this.setVisibleBars(this.visibleBars||'all');
        this.syncComparisonScale();this.notifyComparison();
      });
    } else if(studiesChanged){this.applyStudies();if(this.options.comparisons.length&&(!this.comparisonHasFramed||comparisonsChanged))this.frameComparisons();this.syncComparisonScale();this.notifyComparison();}
  }

  applyDrawingOptions(patch) {
    const drawings = this.chart.drawings;
    if (patch.tool !== undefined) {
      this.analysisTools?.prepare();
      const tool = Object.hasOwn(VELA_ALIASES, patch.tool) ? VELA_ALIASES[patch.tool] : patch.tool;
      if (patch.tool === 'measure' || patch.tool === 'eraser') drawings.setMode(patch.tool);
      else if (drawings.getTool() !== tool || drawings.getMode() !== null) { drawings.setMode(null); drawings.setTool(tool || null); }
    }
    if (patch.magnetMode !== undefined || patch.magnet !== undefined) drawings.setSnapMode(this.options.magnetMode || (this.options.magnet ? 'strong' : 'off'));
    if (patch.keepDrawing !== undefined) drawings.setStayMode(Boolean(patch.keepDrawing));
    if (patch.drawingStyle) {
      const type = drawings.getTool();
      if (type) {
        const defaults = drawings.toolDefaults();
        drawings.setToolDefaults({ ...defaults, [type]: { ...defaults[type], style: this.nativeStyle(patch.drawingStyle) } });
      }
    }
    if (patch.hideDrawings !== undefined) this.setAllFlag('visible', !patch.hideDrawings, this.hiddenBefore);
    if (patch.lockDrawings !== undefined) this.setAllFlag('locked', Boolean(patch.lockDrawings), this.lockedBefore);
  }

  applyStudies() {
    if (this.destroyed) return;
    for (const handle of this.comparisonHandles) handle.remove();
    this.comparisonHandles = [];
    for (const item of this.comparisonSupported?this.options.comparisons || []:[]) {
      this.comparisonHandles.push(this.chart.addNativeIndicator(HOST_COMPARE, { inputs: { symbol: this.symbol(item.asset), color: item.asset?.color || '#8b9cff' } }));
    }
    this.syncComparisonScale();
    if (this.options.showMA && !this.maHandle) this.maHandle = this.chart.addNativeIndicator('sma', { inputs: { length: 20, source: 'Close', color: '#d7b275' } });
    if (!this.options.showMA && this.maHandle) { this.maHandle.remove(); this.maHandle = null; }
  }

  positionMenus() {
    for (const menu of this.container.querySelectorAll?.('.vela-dtb-flyout') || []) {
      const host = menu.parentElement;
      const anchor = host.querySelector('.vela-open') || host;
      const r = anchor.getBoundingClientRect(), h = host.getBoundingClientRect();
      const width = menu.offsetWidth || 260;
      const maxHeight = Math.min(520, window.innerHeight - 16);
      const height = Math.min(menu.scrollHeight + 2, maxHeight);
      Object.assign(menu.style, { position: 'fixed', zIndex: '100', left: `${Math.max(8, Math.min(h.right + 6, window.innerWidth - width - 8))}px`, top: `${Math.max(8, Math.min(r.top, window.innerHeight - height - 8))}px`, maxHeight: `${maxHeight}px` });
    }
  }
  resize() { if (!this.destroyed) { this.workspace.resize(); this.positionMenus?.(); } }
  setToolbarVisible(visible) {
    this.options.nativeToolbar = Boolean(visible);
    // Vela 0.11 has no runtime setter for the workspace's shared toolbar. Its
    // documented headless showToolbar() targets per-cell chrome instead. Hide
    // the workspace host (verified class in the pinned distribution) without
    // touching private library fields or recreating charts / their state.
    const host = this.container.querySelector('.vela-ws-toolbar');
    if (host) { host.style.display = visible ? '' : 'none'; host.setAttribute('aria-hidden', String(!visible)); }
    if (!visible) { this.cancelDrawing(); this.chart.drawings.select(null); }
    this.resize();
  }
  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.menuObserver?.disconnect();
    this.contentTools?.destroy();this.analysisTools?.dispose();clearTimeout(this.alertEditTimer);
    clearTimeout(this.stateTimer);
    for (const unsubscribe of this.unsubs) unsubscribe();
    this.workspace.destroy();
  }
  ready() { return this.readyPromise; }
  scheduleStateChange() {
    if (this.destroyed || this.suppress || this.restoringState || !this.initialReady) return;
    clearTimeout(this.stateTimer);
    this.stateTimer = setTimeout(() => this.flushState({ notify: true }), 180);
  }
  flushState({ notify = false } = {}) {
    clearTimeout(this.stateTimer);
    this.stateTimer = null;
    if (!this.destroyed && this.initialReady && !this.restoringState) {
      const snapshot = this.getNativeState();
      this.options.onStateChange?.(snapshot, { notify });
      return snapshot;
    }
  }
  getNativeState() {
    // A fast outer layout switch may dispose this card before its first paint.
    // Keep the document waiting for restore instead of overwriting it with boot state.
    if (!this.initialReady && this.pendingNativeState) return velaClone(this.pendingNativeState);
    return {
      version: 1,
      engine: 'vela-core',
      workspace: this.workspace.getState(),
      visibleRange: this.chart.getVisibleRange(),
      hostInputs: { comparisons: (this.options.comparisons || []).map((item) => this.symbol(item.asset)), showMA: Boolean(this.options.showMA) },
    };
  }
  setNativeState(state) {
    if (!state || this.destroyed) return this.readyPromise;
    if (!this.initialReady) this.pendingNativeState = velaClone(state);
    else this.restoreNativeState(state);
    return this.readyPromise;
  }
  restoreNativeState(saved) {
    const rebound=this.analysisTools?this.analysisTools.rebindDocument(saved):saved;
    const state = rebound.workspace || rebound;
    if (!state || !Array.isArray(state.charts) || !state.charts.length) return;
    const current = this.workspace.getState();
    const cell = current.charts[0];
    if (!cell) return;
    const previousSuppression = this.suppress;
    this.suppress = true;
    this.restoringState = true;
    try {
      // Keep the outer card's identity/data authoritative and guarantee an
      // in-place restore, preserving all subscribed chart references.
      this.workspace.applyState({ ...velaClone(state), layout: current.layout, activeCellId: cell.id, charts: [{ ...velaClone(state.charts[0]), id: cell.id, symbol: this.symbol(), provider: 'live', timeframe: velaTimeframe(this.options.timeframe), bars: cell.bars }] });
      const handles = this.chart.indicators();
      const desiredComparisons = (this.options.comparisons || []).map((item) => this.symbol(item.asset));
      const previousComparisons = saved.hostInputs?.comparisons || desiredComparisons;
      const compareSymbols = new Set([...previousComparisons, ...desiredComparisons].map((symbol) => symbol.toLowerCase()));
      this.comparisonHandles = handles.filter((handle) => [HOST_COMPARE,'compare'].includes(handle.nativeType) && compareSymbols.has(String(handle.inputValues().symbol).toLowerCase()));
      this.maHandle = handles.find((handle) => handle.nativeType === 'sma' && Number(handle.inputValues().length) === 20 && handle.inputValues().color === '#d7b275') || null;
      if (this.comparisonHandles.some(handle=>handle.nativeType==='compare')||saved.hostInputs && (JSON.stringify(previousComparisons) !== JSON.stringify(desiredComparisons) || saved.hostInputs.showMA !== Boolean(this.options.showMA))) {
        this.workspace.active.history.silently(() => this.applyStudies());
      }
      const range = saved.visibleRange;
      if (range && Number.isFinite(range.from) && Number.isFinite(range.to) && range.from < range.to) {
        if(!this.options.comparisons.length)this.chart.setVisibleRange(range);
        else if(!this.frameComparisons(range))this.frameComparisons();
      } else if(this.options.comparisons.length)this.frameComparisons();
      this.applyTheme();this.syncComparisonScale();this.notifyComparison();
      this.options.magnetMode = this.chart.drawings.getSnapMode();
      this.options.keepDrawing = this.chart.drawings.getStayMode();
    } finally {
      this.suppress = previousSuppression;
      this.restoringState = false;
    }
  }
  applyTheme() {
    if(this.destroyed)return;
    const theme=getChartTheme();
    this.workspace.setTheme?.(theme);
    this.chart.renderer.applyConfig?.({layout:{background:theme.background,textColor:theme.textColor},grid:{vertLines:{color:theme.gridColor},horzLines:{color:theme.gridColor}},candles:{upColor:theme.upColor,downColor:theme.downColor}});
  }
  setVisibleBars(count = 'all') {
    if (count !== 'all' && (!Number.isFinite(Number(count)) || Number(count) < 1)) return;
    this.visibleBars = count;
    if (!this.bars.length) return;
    const first=count==='all'?0:Math.max(0,this.bars.length-Math.round(Number(count)));
    const range={from:this.bars[first].time,to:this.bars.at(-1).time};
    if(this.options.comparisons.length){this.frameComparisons(range);return;}
    if(count==='all')this.chart.setVisibleRangePreset('ALL');else this.chart.setVisibleRange(range);
  }
  resetView() { this.chart.renderer.set('autoScale', true); this.setVisibleBars(100); }
  cancelDrawing() { this.chart.drawings.setTool(null); this.chart.drawings.setMode(null); }
  clearDrawings() { this.chart.drawings.clear(); }
  undo() { this.workspace.active.history.undo(); }
  redo() { this.workspace.active.history.redo(); }
  canUndo() { return this.workspace.active.history.canUndo; }
  canRedo() { return this.workspace.active.history.canRedo; }
  setCrosshairTime(time) {
    const millis = velaFinite(time) ? Number(time) * 1000 : null;
    const range = this.chart.getVisibleRange();
    this.chart.renderer.setExternalCrosshair(millis !== null && range && millis >= range.from && millis <= range.to ? millis : null);
  }
  setCrosshair(x) {
    const range = this.chart.getVisibleRange();
    this.setCrosshairTime(x === null || !range ? null : (range.from + Number(x) * (range.to - range.from)) / 1000);
  }

  getDrawings() { return this.chart.drawings.toJSON(); }
  getDrawingList() { return this.chart.drawings.all(); }
  setDrawings(value) {
    if(this.analysisTools)value=this.analysisTools.rebindDocument(value);
    const previous = this.suppress;
    this.suppress = true;
    if (value?.version === 1 && Array.isArray(value.drawings)) this.chart.drawings.fromJSON(value);
    else if (Array.isArray(value) && value.some((item) => Array.isArray(item.anchors))) this.chart.drawings.fromJSON({ version: 1, drawings: value });
    else {
      this.chart.drawings.fromJSON({ version: 1, drawings: [] });
      for (const item of Array.isArray(value) ? value : []) {
        if (!Array.isArray(item?.points)) continue;
        const type = VELA_ALIASES[item.type] || item.type;
        const init = { anchors: item.points.map((point) => ({ time: Number(point.time) * 1000, price: Number(point.price) })).filter((point) => Number.isFinite(point.time) && Number.isFinite(point.price)), style: this.nativeStyle(item.style), locked: Boolean(item.locked), visible: !item.hidden, props: { name: item.name || '' } };
        if (item.text) init.text = { value: String(item.text), size: 'normal', hAlign: 'left', vAlign: 'center' };
        if (init.anchors.length) this.chart.drawings.add(type === 'measure' ? 'infoline' : type, init);
      }
      const migrated = this.chart.drawings.toJSON();
      this.chart.drawings.fromJSON(migrated);
    }
    this.suppress = previous;
  }
  getSelectedDrawing() { return this.chart.drawings.all().find((drawing) => drawing.id === this.selectedId) || null; }
  selectDrawing(id) { this.chart.drawings.select(id); return this.getSelectedDrawing(); }
  notifySelection() {
    const drawing = this.getSelectedDrawing();
    this.options.onSelection?.(drawing);
    if (this.options.onSelect !== this.options.onSelection) this.options.onSelect?.(drawing);
  }
  updateDrawing(id, patch) {
    const native = { ...patch };
    if (patch.style) native.style = this.nativeStyle({ ...this.getDrawingList().find((drawing) => drawing.id === id)?.style, ...patch.style });
    if (patch.hidden !== undefined) { native.visible = !patch.hidden; delete native.hidden; }
    if (patch.points) { native.anchors = patch.points.map((point) => ({ time: Number(point.time) * 1000, price: Number(point.price) })); delete native.points; }
    if (typeof patch.text === 'string') native.text = { value: patch.text, size: 'normal', hAlign: 'left', vAlign: 'center' };
    if (patch.name !== undefined) { native.props = { ...this.getDrawingList().find((drawing) => drawing.id === id)?.props, name: String(patch.name) }; delete native.name; }
    this.chart.drawings.update(id, native);
    return true;
  }
  deleteDrawing(id = this.selectedId) { if (id) this.chart.drawings.remove(id); }
  duplicateDrawing(id = this.selectedId) { if (id) this.chart.drawings.clone(id); return this.selectedId; }
  toggleDrawingLock(id = this.selectedId) { const item = this.getDrawingList().find((drawing) => drawing.id === id); if (item) this.chart.drawings.lock(id, !item.locked); }
  toggleDrawingHidden(id = this.selectedId) { const item = this.getDrawingList().find((drawing) => drawing.id === id); if (item) this.chart.drawings.show(id, !item.visible); }
  openDrawingSettings(id = this.selectedId) { if (id) this.chart.drawings.openSettings(id); }
  openObjectTree(open = true) { this.workspace.context().togglePanel('objects', open); }
  getToolCatalog() { return globalThis.Vela.drawingTypes(this.chart.i18n); }
  nativeStyle(style = {}) {
    return { lineColor: style.color || style.lineColor || '#8b9cff', lineWidth: style.lineWidth || 1.5, lineStyle: style.lineStyle || 'solid', fillColor: style.color || style.fillColor || '#8b9cff', fillOpacity: style.fillOpacity ?? .08 };
  }
  setAllFlag(key, enabled, before) {
    const restrictive = key === 'visible' ? !enabled : enabled;
    const entries = this.getDrawingList();
    if (restrictive) {
      for (const item of entries) if (!before.has(item.id)) before.set(item.id, item[key]);
      this.chart.drawings.updateMany(entries.map((item) => ({ id: item.id, patch: { [key]: enabled } })));
    } else if (before.size) {
      this.chart.drawings.updateMany(entries.filter((item) => before.has(item.id)).map((item) => ({ id: item.id, patch: { [key]: before.get(item.id) } })));
      before.clear();
    }
  }
}
