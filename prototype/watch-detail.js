// Quote ticks update fields in place. In particular, never recreate an image
// just because another market received a quote (cached images still decode).
const mounted = new WeakMap();
export function updateWatchDetailCard(host, value, makeIcon) {
  let refs = mounted.get(host);
  if (!refs || !host.contains(refs.code)) {
    host.innerHTML = `<div class="watch-detail-head"><div class="watch-detail-title"><span data-detail-icon></span><strong class="watch-detail-code"></strong><span class="watch-detail-mini-price"></span><span class="watch-detail-mini-chg"></span></div><div class="watch-detail-tools"><button type="button" class="watch-mini-btn" data-move-asset aria-label="移动到其他分组"><svg viewBox="0 0 24 24"><path d="M16 3l4 4-4 4M20 7H4M8 21l-4-4 4-4M4 17h16"/></svg></button><button type="button" class="watch-mini-btn" data-card-compare title="叠加比较" aria-label="叠加比较"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button><button type="button" class="watch-mini-btn" data-toggle-detail="1"><svg viewBox="0 0 24 24"><path/></svg></button></div></div><div class="watch-detail-sub"><span class="watch-detail-name"></span><span class="watch-detail-ex"></span></div><div class="watch-detail-meta"></div><div class="watch-detail-price-row"><span class="watch-detail-price"></span><span class="watch-detail-ccy"></span></div><div class="watch-detail-change-row"><span data-detail-delta></span><span data-detail-percent></span></div><div class="watch-detail-status"><span class="status-dot"></span><span data-detail-status></span></div><div class="watch-detail-stats"><div><span>成交量</span><b data-detail-volume></b></div><div><span data-detail-range-label></span><b data-detail-range></b></div><div><span>开盘</span><b data-detail-open></b></div><div><span>昨收</span><b data-detail-previous></b></div></div>`;
    const find = selector => host.querySelector(selector);
    refs = {
      icon:find('[data-detail-icon]'), code:find('.watch-detail-code'),
      miniPrice:find('.watch-detail-mini-price'), miniChange:find('.watch-detail-mini-chg'),
      move:find('[data-move-asset]'), compare:find('[data-card-compare]'), toggle:find('[data-toggle-detail]'),
      togglePath:find('[data-toggle-detail] path'), name:find('.watch-detail-name'), exchange:find('.watch-detail-ex'),
      meta:find('.watch-detail-meta'), price:find('.watch-detail-price'), currency:find('.watch-detail-ccy'),
      change:find('.watch-detail-change-row'), delta:find('[data-detail-delta]'), percent:find('[data-detail-percent]'),
      status:find('[data-detail-status]'), dot:find('.status-dot'), volume:find('[data-detail-volume]'),
      rangeLabel:find('[data-detail-range-label]'), range:find('[data-detail-range]'), open:find('[data-detail-open]'), previous:find('[data-detail-previous]'),
      body:[...host.children].slice(1),
    };
    mounted.set(host, refs);
  }
  const text = (node, value) => { if (node.textContent !== value) node.textContent = value; };
  const attr = (node, name, value) => { value=String(value);if(node.getAttribute(name)!==value)node.setAttribute(name,value); };
  const hide = (node, hidden) => { if(node.hidden!==hidden)node.hidden=hidden; };
  if (refs.iconKey !== value.iconKey) {
    const template=host.ownerDocument.createElement('template');template.innerHTML=makeIcon();
    const icon=template.content.firstElementChild;icon.dataset.detailIcon='';
    refs.icon.replaceWith(icon);refs.icon=icon;refs.iconKey=value.iconKey;
  }
  host.classList.toggle('collapsed', value.collapsed);
  for(const node of refs.body)hide(node,value.collapsed);
  hide(refs.miniPrice,!value.collapsed);hide(refs.miniChange,!value.collapsed);
  text(refs.code,value.code);attr(refs.code,'title',value.symbol);
  text(refs.miniPrice,value.price);text(refs.miniChange,value.percent);attr(refs.miniChange,'class',`watch-detail-mini-chg ${value.tone}`);
  attr(refs.move,'data-move-asset',value.assetId);attr(refs.move,'title',`移动「${value.name}」到其他分组`);
  attr(refs.compare,'data-card-compare',value.chartIndex);
  const toggleLabel=value.collapsed?'展开详情':'收起详情';attr(refs.toggle,'title',toggleLabel);attr(refs.toggle,'aria-label',toggleLabel);attr(refs.toggle,'aria-expanded',!value.collapsed);
  attr(refs.togglePath,'d',value.collapsed?'m6 15 6-6 6 6':'m6 9 6 6 6-6');
  text(refs.name,value.name);attr(refs.name,'title',value.name);text(refs.exchange,value.exchange?`· ${value.exchange}`:'');hide(refs.exchange,!value.exchange);
  text(refs.meta,value.meta);text(refs.price,value.price);text(refs.currency,value.currency);hide(refs.currency,!value.currency);
  attr(refs.change,'class',`watch-detail-change-row ${value.tone}`);text(refs.delta,value.delta);text(refs.percent,value.percent);
  refs.dot.classList.toggle('stale',value.stale);text(refs.status,value.status);
  text(refs.volume,value.volume);text(refs.rangeLabel,value.hasDay?'日内区间':'区间');text(refs.range,value.range);text(refs.open,value.open);text(refs.previous,value.previous);
}
