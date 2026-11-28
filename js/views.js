// 核心页面视图渲染函数（含消耗品余量、保质期预警、5档活跃度、存量旧物归纳与精准统计开关）
import { icon } from './icons.js';
import {
  computeItemMetrics,
  computeGlobalStats,
  buildMonthCalendar,
  formatMoney,
  formatNum,
  formatDuration,
  formatClock,
  getTodayStr
} from './calc.js';
import { esc } from './modals.js';

function renderAvatar(item, cls = 'item-avatar') {
  if (item.photo) {
    return `<div class="${cls}"><img src="${esc(item.photo)}" alt="${esc(item.name)}" loading="lazy" /></div>`;
  }
  return `<div class="${cls}">${esc(item.emoji || '📦')}</div>`;
}

function renderStatusBadges(metrics) {
  const list = [];
  // 1. 活跃度 / 已退役主状态
  list.push(`<span class="badge ${metrics.activity.badgeCls}">${esc(metrics.activity.label)}</span>`);
  // 2. 保质期预警（独立叠加，互不掩盖）
  if (metrics.hasExpiryAlert && metrics.expiry) {
    list.push(`<span class="badge ${metrics.expiry.badgeCls}">${esc(metrics.expiry.label)}</span>`);
  }
  // 3. 赠品 / 存量旧物角标
  if (metrics.priceType === 'gift') {
    list.push('<span class="badge badge-green">赠品</span>');
  } else if (metrics.isLegacy) {
    list.push('<span class="badge badge-gray">旧物/估算</span>');
  }
  return `<div class="badge-row">${list.join('')}</div>`;
}

/**
 * 物品列表卡片
 */
function renderItemCard(item, metrics, activeTimer) {
  const isTiming = activeTimer && activeTimer.itemId === item.id;

  // 价格与持有副标题
  const priceText = metrics.priceType === 'gift'
    ? '赠品 ¥0'
    : !metrics.hasKnownPrice
      ? '价格未知'
      : `${formatMoney(metrics.price, metrics.isPriceEstimate)}${metrics.resalePrice > 0 ? ` → 净 ${formatMoney(metrics.netCost)}` : ''}`;

  const holdingText = metrics.datePrecision === 'unknown'
    ? '购买日期未知'
    : metrics.notStarted
      ? `${esc(metrics.effectiveStart)} 启用`
      : `持有 ${metrics.holdingDays} 天${metrics.isDateEstimate ? '（估）' : ''}`;

  // 右侧主成本 & 辅助成本智能切换
  let mainCostHtml = '';
  let subCostText = '';

  if (metrics.priceType === 'gift') {
    mainCostHtml = `<div class="cost-big good">¥0<span class="cost-unit"> 赠品</span></div>`;
    subCostText = item.mode === 'duration'
      ? `累计 ${formatDuration(metrics.totalAmount)}`
      : item.mode === 'count'
        ? `累计 ${formatNum(metrics.totalAmount)} ${esc(metrics.unitLabel)}`
        : (metrics.holdingDays !== null ? `已用 ${metrics.holdingDays} 天` : '服役中');
  } else if (!metrics.hasKnownPrice) {
    mainCostHtml = `<div class="cost-big normal" style="font-size:15px;">价格未知</div>`;
    subCostText = item.mode === 'duration'
      ? `累计 ${formatDuration(metrics.totalAmount)}`
      : item.mode === 'count'
        ? `累计 ${formatNum(metrics.totalAmount)} ${esc(metrics.unitLabel)}`
        : (metrics.holdingDays !== null ? `已用 ${metrics.holdingDays} 天` : '服役中');
  } else if (metrics.dailyCost !== null) {
    mainCostHtml = `<div class="cost-big ${metrics.tone}">${formatMoney(metrics.dailyCost, metrics.isDailyEstimate)}<span class="cost-unit">/天</span></div>`;
    if (item.mode === 'count') {
      subCostText = metrics.unitCost !== null
        ? `${formatMoney(metrics.unitCost, metrics.isUnitEstimate)} / ${esc(metrics.unitLabel)}`
        : (metrics.consumable?.baseUnitPrice != null ? `基准 ${formatMoney(metrics.consumable.baseUnitPrice)}/${esc(metrics.unitLabel)}` : '暂无使用');
    } else if (item.mode === 'duration') {
      subCostText = metrics.unitCost !== null
        ? `${formatMoney(metrics.unitCost, metrics.isUnitEstimate)} / 小时`
        : '暂无时长';
    } else {
      subCostText = `净 ${formatMoney(metrics.netCost, metrics.isPriceEstimate)}`;
    }
  } else {
    // 忘记购买日期：自动把单次/每小时成本提上主位
    if (item.mode === 'count' || item.mode === 'duration') {
      mainCostHtml = metrics.unitCost !== null
        ? `<div class="cost-big ${metrics.tone}">${formatMoney(metrics.unitCost, metrics.isUnitEstimate)}<span class="cost-unit">/${esc(metrics.unitLabel)}</span></div>`
        : `<div class="cost-big normal" style="font-size:15px;">待使用</div>`;
      subCostText = '日期未知 · 按使用算';
    } else {
      mainCostHtml = `<div class="cost-big normal">${formatMoney(metrics.netCost, metrics.isPriceEstimate)}</div>`;
      subCostText = '日期未知';
    }
  }

  // 底部累计摘要
  let usageText = '';
  if (metrics.consumable) {
    usageText = `已用 ${formatNum(metrics.totalAmount)} / ${formatNum(metrics.consumable.totalQuantity)} ${esc(metrics.unitLabel)}`;
  } else if (item.mode === 'count') {
    usageText = `已用 ${formatNum(metrics.totalAmount)} ${esc(metrics.unitLabel)} · ${metrics.usedDays} 天`;
  } else if (item.mode === 'duration') {
    usageText = `累计 ${formatDuration(metrics.totalAmount)} · ${metrics.usedDays} 天`;
  } else {
    usageText = metrics.datePrecision === 'unknown' ? '按天服役中' : (metrics.notStarted ? '尚未启用' : `已自动持有 ${metrics.holdingDays} 天`);
  }

  // 底部快捷按钮
  let footerActions = '';
  if (item.status === 'active') {
    if (item.mode === 'count') {
      if (metrics.consumable?.isDepleted) {
        footerActions = `
          <button type="button" class="btn-quick neutral" data-action="open-log" data-id="${esc(item.id)}">补录</button>
          <button type="button" class="btn-quick green" data-action="open-finish" data-id="${esc(item.id)}">已用完 · 去退役</button>
        `;
      } else if (metrics.consumable) {
        footerActions = `
          <button type="button" class="btn-quick neutral" data-action="open-log" data-id="${esc(item.id)}">改用量</button>
          <button type="button" class="btn-quick solid" data-action="quick-plus" data-id="${esc(item.id)}">-${formatNum(metrics.defaultStep)} ${esc(metrics.unitLabel)}</button>
        `;
      } else {
        footerActions = `
          <button type="button" class="btn-quick neutral" data-action="open-log" data-id="${esc(item.id)}">补录</button>
          <button type="button" class="btn-quick solid" data-action="quick-plus" data-id="${esc(item.id)}">+${formatNum(metrics.defaultStep)} ${esc(metrics.unitLabel)}</button>
        `;
      }
    } else if (item.mode === 'duration') {
      footerActions = `
        <button type="button" class="btn-quick neutral" data-action="open-log" data-id="${esc(item.id)}">记时长</button>
        ${isTiming
          ? `<button type="button" class="btn-quick danger" data-action="stop-timer" data-id="${esc(item.id)}">${icon('stop', 12)} 结束</button>`
          : `<button type="button" class="btn-quick solid" data-action="start-timer" data-id="${esc(item.id)}">${icon('play', 12)} 计时</button>`
        }
      `;
    } else {
      footerActions = `
        <button type="button" class="btn-quick neutral" data-action="open-finish" data-id="${esc(item.id)}">标记退役</button>
      `;
    }
  } else {
    footerActions = `<span class="badge badge-gray">退役于 ${esc(metrics.effectiveEnd)}</span>`;
  }

  // 消耗品余量进度条（优先展示）或回本进度条
  let barHtml = '';
  if (metrics.consumable) {
    const c = metrics.consumable;
    const fillCls = c.isDepleted ? 'empty' : (c.isLowStock ? 'low' : '');
    const rightHint = c.isDepleted
      ? '<span style="color:var(--red);font-weight:700;">已耗尽 · 可标记退役</span>'
      : (c.baseUnitPrice !== null ? `基准 ${formatMoney(c.baseUnitPrice, metrics.isPriceEstimate)}/${esc(metrics.unitLabel)}` : `余 ${c.remainPct}%`);
    barHtml = `
      <div class="goal-bar-wrap" data-action="open-detail" data-id="${esc(item.id)}" style="cursor:pointer;">
        <div class="goal-bar-head">
          <span style="font-weight:600;color:var(--text-secondary);">剩余 ${formatNum(c.remaining)} / ${formatNum(c.totalQuantity)} ${esc(metrics.unitLabel)}</span>
          <span>${rightHint}</span>
        </div>
        <div class="goal-bar-track">
          <div class="stock-bar-fill ${fillCls}" style="width:${c.remainPct}%"></div>
        </div>
      </div>
    `;
  } else if (metrics.goal) {
    barHtml = `
      <div class="goal-bar-wrap" data-action="open-detail" data-id="${esc(item.id)}" style="cursor:pointer;">
        <div class="goal-bar-head">
          <span>${esc(metrics.goal.label)}</span>
          <span style="${metrics.goal.reached ? 'color:var(--green);font-weight:600;' : ''}">${esc(metrics.goal.remainText)} (${metrics.goal.progress}%)</span>
        </div>
        <div class="goal-bar-track">
          <div class="goal-bar-fill ${metrics.goal.reached ? 'done' : ''}" style="width:${metrics.goal.progress}%"></div>
        </div>
      </div>
    `;
  }

  return `
    <article class="item-card">
      <div class="item-card-main" data-action="open-detail" data-id="${esc(item.id)}">
        ${renderAvatar(item)}
        <div class="item-info">
          <div class="item-title-row">
            <span class="item-name">${esc(item.name)}</span>
            <span class="badge badge-gray">${esc(item.category || '其他')}</span>
          </div>
          <div class="item-sub">
            <span>${priceText}</span>
            <span>${holdingText}</span>
          </div>
          ${renderStatusBadges(metrics)}
        </div>
        <div class="item-cost-col">
          ${mainCostHtml}
          <div class="cost-secondary">${subCostText}</div>
        </div>
      </div>

      ${barHtml}

      <div class="item-card-footer">
        <span class="usage-summary-pill">${icon(item.mode === 'duration' ? 'clock' : 'calendar', 13)} ${usageText}</span>
        <div class="quick-actions">${footerActions}</div>
      </div>
    </article>
  `;
}

/**
 * 首页：物品列表页
 */
export function renderItemsPage(state) {
  const { items, logs, categories, filterStatus, filterTag, filterCategory, searchQuery, sortBy, activeTimer } = state;
  const stats = computeGlobalStats(items, logs);
  const todayStr = getTodayStr();
  const timerItem = activeTimer ? items.find((i) => i.id === activeTimer.itemId) : null;

  let list = items
    .map((item) => ({ item, metrics: computeItemMetrics(item, logs, todayStr) }))
    .filter(({ item }) => (filterStatus === 'active' ? item.status === 'active' : item.status !== 'active'))
    .filter(({ metrics }) => {
      if (filterStatus !== 'active' || filterTag === 'all') return true;
      if (filterTag === 'expiry') return metrics.hasExpiryAlert;
      if (filterTag === 'frequent') return metrics.activity.code === 'frequent';
      if (filterTag === 'low_idle') return metrics.activity.code === 'low' || metrics.activity.code === 'idle';
      if (filterTag === 'legacy') return metrics.isLegacy;
      return true;
    })
    .filter(({ item }) => (filterCategory === '全部' ? true : item.category === filterCategory))
    .filter(({ item }) => {
      if (!searchQuery.trim()) return true;
      const q = searchQuery.trim().toLowerCase();
      return (item.name || '').toLowerCase().includes(q)
        || (item.category || '').toLowerCase().includes(q)
        || (item.note || '').toLowerCase().includes(q);
    });

  list.sort((a, b) => {
    if (sortBy === 'daily_desc') return (b.metrics.dailyCost ?? -1) - (a.metrics.dailyCost ?? -1);
    if (sortBy === 'daily_asc') return (a.metrics.dailyCost ?? 999999) - (b.metrics.dailyCost ?? 999999);
    if (sortBy === 'price_desc') return (b.metrics.netCost ?? -1) - (a.metrics.netCost ?? -1);
    if (sortBy === 'recent_used') return (b.metrics.lastUsedDate || '').localeCompare(a.metrics.lastUsedDate || '');
    if (sortBy === 'expiry_asc') return (a.metrics.expiry?.daysLeft ?? 999999) - (b.metrics.expiry?.daysLeft ?? 999999);
    return (b.item.createdAt || 0) - (a.item.createdAt || 0);
  });

  const usedCats = ['全部', ...categories];

  // 顶部预警横幅（仅在存在临期/过期或吃灰物品时出现）
  let alertBannerHtml = '';
  if (stats.expiryAlertCount > 0 || stats.idleCount > 0) {
    const parts = [];
    if (stats.expiryAlertCount > 0) parts.push(`${stats.expiryAlertCount} 件注意保质期`);
    if (stats.idleCount > 0) parts.push(`${stats.idleCount} 件闲置吃灰`);
    const isDanger = stats.expiredCount > 0;
    alertBannerHtml = `
      <div class="alert-banner ${isDanger ? 'danger' : ''}">
        <span>⚠️ ${parts.join(' · ')}</span>
        <div class="alert-banner-actions">
          ${stats.expiryAlertCount > 0 ? `<button type="button" class="alert-pill-btn" data-action="quick-filter-tag" data-val="expiry">看保质期</button>` : ''}
          ${stats.idleCount > 0 ? `<button type="button" class="alert-pill-btn" data-action="quick-filter-tag" data-val="low_idle">看闲置</button>` : ''}
        </div>
      </div>
    `;
  }

  return `
    <header class="top-bar">
      <div class="top-bar-row">
        <h1 class="page-title">物尽其用</h1>
        <button type="button" class="icon-btn primary" data-action="open-add-item" aria-label="添加物品">
          ${icon('plus', 20)}
        </button>
      </div>
    </header>

    <main class="content">
      ${timerItem ? `
        <div class="active-timer-banner">
          <div class="active-timer-info">
            <span class="pulse-dot"></span>
            <div style="min-width:0;">
              <div style="font-size:12px;opacity:0.9;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">正在使用 · ${esc(timerItem.name)}</div>
              <div class="active-timer-clock" data-timer-clock="1">${formatClock(Date.now() - activeTimer.startedAt)}</div>
            </div>
          </div>
          <button type="button" class="active-timer-stop" data-action="stop-timer" data-id="${esc(timerItem.id)}">结束并入账</button>
        </div>
      ` : ''}

      <section class="summary-banner">
        <div class="summary-metric">
          <span class="summary-label">在役综合日均</span>
          <span class="summary-value accent">${formatMoney(stats.activeDailyTotal)}</span>
        </div>
        <div class="summary-metric">
          <span class="summary-label">累计净投入</span>
          <span class="summary-value">${formatMoney(stats.totalNetCost)}</span>
        </div>
        <div class="summary-metric">
          <span class="summary-label">在役 / 退役</span>
          <span class="summary-value">${stats.allActiveCount} <span style="font-size:13px;color:var(--text-tertiary);font-weight:500;">/ ${stats.allFinishedCount}</span></span>
        </div>
      </section>

      ${alertBannerHtml}

      <div class="segmented">
        <button type="button" class="segmented-btn ${filterStatus === 'active' ? 'active' : ''}" data-action="set-status" data-val="active">使用中 (${stats.allActiveCount})</button>
        <button type="button" class="segmented-btn ${filterStatus === 'finished' ? 'active' : ''}" data-action="set-status" data-val="finished">已退役 (${stats.allFinishedCount})</button>
      </div>

      ${filterStatus === 'active' ? `
        <div class="chip-scroll">
          <button type="button" class="chip ${filterTag === 'all' ? 'active' : ''}" data-action="set-tag" data-val="all">全部状态</button>
          <button type="button" class="chip ${filterTag === 'expiry' ? 'active' : ''}" data-action="set-tag" data-val="expiry">注意保质期${stats.expiryAlertCount ? ` (${stats.expiryAlertCount})` : ''}</button>
          <button type="button" class="chip ${filterTag === 'frequent' ? 'active' : ''}" data-action="set-tag" data-val="frequent">经常使用</button>
          <button type="button" class="chip ${filterTag === 'low_idle' ? 'active' : ''}" data-action="set-tag" data-val="low_idle">闲置少用${stats.lowOrIdleCount ? ` (${stats.lowOrIdleCount})` : ''}</button>
          <button type="button" class="chip ${filterTag === 'legacy' ? 'active' : ''}" data-action="set-tag" data-val="legacy">存量旧物${stats.legacyCount ? ` (${stats.legacyCount})` : ''}</button>
        </div>
      ` : ''}

      <div class="toolbar-row">
        <div class="search-box">
          ${icon('search', 16)}
          <input type="search" id="search-input" placeholder="搜索物品名称或备注…" value="${esc(searchQuery)}" />
        </div>
        <select class="sort-select" id="sort-select" aria-label="排序方式">
          <option value="newest" ${sortBy === 'newest' ? 'selected' : ''}>最近添加</option>
          <option value="daily_desc" ${sortBy === 'daily_desc' ? 'selected' : ''}>日均最高</option>
          <option value="daily_asc" ${sortBy === 'daily_asc' ? 'selected' : ''}>日均最值</option>
          <option value="expiry_asc" ${sortBy === 'expiry_asc' ? 'selected' : ''}>快过期优先</option>
          <option value="price_desc" ${sortBy === 'price_desc' ? 'selected' : ''}>价格最高</option>
          <option value="recent_used" ${sortBy === 'recent_used' ? 'selected' : ''}>最近使用</option>
        </select>
      </div>

      <div class="chip-scroll">
        ${usedCats.map((cat) => `
          <button type="button" class="chip ${filterCategory === cat ? 'active' : ''}" data-action="set-category" data-val="${esc(cat)}">${esc(cat)}</button>
        `).join('')}
      </div>

      ${list.length > 0 ? `
        <section class="item-list">
          ${list.map(({ item, metrics }) => renderItemCard(item, metrics, activeTimer)).join('')}
        </section>
      ` : `
        <section class="empty-state">
          <div class="empty-emoji">${items.length === 0 ? '🧾' : '🔍'}</div>
          <h3 class="empty-title">${items.length === 0 ? '还没有记录任何物品' : '没有符合条件的物品'}</h3>
          <p class="empty-sub">${items.length === 0 ? '记录每件东西的价格、余量、保质期与使用次数，自动算出平均每天花你多少钱。' : '试试切换状态、分类或清空搜索词。'}</p>
          <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center;margin-top:4px;">
            <button type="button" class="btn-primary" data-action="open-add-item">${icon('plus', 16)} 记第一件物品</button>
            ${items.length === 0 ? `<button type="button" class="btn-secondary" data-action="seed-sample">载入示例数据</button>` : ''}
          </div>
        </section>
      `}
    </main>
  `;
}

/**
 * 物品详情页（多维成本 + 余量/保质期 + 月历打卡 + 使用流水 + 退役复盘）
 */
export function renderDetailPage(state) {
  const item = state.items.find((i) => i.id === state.selectedItemId);
  if (!item) {
    return `<div class="content"><div class="empty-state"><p>找不到该物品</p><button class="btn-primary" data-action="back-home">返回列表</button></div></div>`;
  }

  const todayStr = getTodayStr();
  const itemLogs = state.logs.filter((l) => l.itemId === item.id);
  const metrics = computeItemMetrics(item, itemLogs, todayStr);
  const isTiming = state.activeTimer && state.activeTimer.itemId === item.id;

  const calYear = state.calYear;
  const calMonth = state.calMonth;
  const calCells = buildMonthCalendar(itemLogs, calYear, calMonth);
  const showUsageSection = item.mode !== 'days';

  const priceLine = metrics.priceType === 'gift'
    ? '赠品 ¥0'
    : !metrics.hasKnownPrice
      ? '价格未知'
      : `原价 ${formatMoney(metrics.price, metrics.isPriceEstimate)}${metrics.resalePrice > 0 ? ` · 回血 -${formatMoney(metrics.resalePrice)} · 净 ${formatMoney(metrics.netCost)}` : ''}`;

  return `
    <header class="top-bar">
      <div class="top-bar-row">
        <button type="button" class="top-bar-back" data-action="back-home">
          ${icon('chevronLeft', 20)} 返回
        </button>
        <span class="top-bar-center-title">${esc(item.name)}</span>
        <div style="display:flex;gap:8px;">
          <button type="button" class="icon-btn" data-action="edit-item" data-id="${esc(item.id)}" aria-label="编辑">${icon('edit', 16)}</button>
          <button type="button" class="icon-btn" data-action="delete-item" data-id="${esc(item.id)}" aria-label="删除" style="color:var(--red);">${icon('trash', 16)}</button>
        </div>
      </div>
    </header>

    <main class="content">
      ${isTiming ? `
        <div class="active-timer-banner">
          <div class="active-timer-info">
            <span class="pulse-dot"></span>
            <div>
              <div style="font-size:12px;opacity:0.9;">正在计时使用中</div>
              <div class="active-timer-clock" data-timer-clock="1">${formatClock(Date.now() - state.activeTimer.startedAt)}</div>
            </div>
          </div>
          <button type="button" class="active-timer-stop" data-action="stop-timer" data-id="${esc(item.id)}">结束并入账</button>
        </div>
      ` : ''}

      <section class="detail-hero">
        <div class="detail-hero-top">
          ${renderAvatar(item, 'detail-avatar')}
          <div style="flex:1;min-width:0;">
            <div style="font-size:20px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(item.name)}</div>
            ${renderStatusBadges(metrics)}
            <div class="item-sub" style="margin-top:6px;">
              <span>分类：${esc(item.category || '其他')}</span>
              <span>${esc(metrics.dateDisplayText)}</span>
              ${item.datePrecision === 'exact' && item.startDate && item.startDate !== item.purchaseDate ? `<span>启用 ${esc(item.startDate)}</span>` : ''}
            </div>
            <div class="item-sub" style="margin-top:3px;">
              <span>${priceLine}</span>
            </div>
          </div>
        </div>

        ${metrics.consumable ? `
          <div class="metric-box">
            <div class="goal-bar-head" style="margin-bottom:6px;">
              <span style="font-weight:700;color:var(--text);">剩余 ${formatNum(metrics.consumable.remaining)} / ${formatNum(metrics.consumable.totalQuantity)} ${esc(metrics.unitLabel)}</span>
              <span>已用 ${metrics.consumable.usedPct}%${metrics.consumable.baseUnitPrice !== null ? ` · 基准 ${formatMoney(metrics.consumable.baseUnitPrice, metrics.isPriceEstimate)}/${esc(metrics.unitLabel)}` : ''}</span>
            </div>
            <div class="goal-bar-track" style="height:8px;">
              <div class="stock-bar-fill ${metrics.consumable.isDepleted ? 'empty' : (metrics.consumable.isLowStock ? 'low' : '')}" style="width:${metrics.consumable.remainPct}%"></div>
            </div>
          </div>
        ` : ''}

        ${metrics.expiry ? `
          <div class="metric-box" style="${metrics.expiry.status === 'expired' ? 'background:var(--red-soft);' : (metrics.expiry.status === 'expiring' ? 'background:var(--orange-soft);' : '')}">
            <div class="metric-box-label" style="${metrics.expiry.status === 'expired' ? 'color:var(--red);' : (metrics.expiry.status === 'expiring' ? 'color:var(--orange);' : '')}">保质期 / 有效期</div>
            <div style="font-size:15px;font-weight:700;margin-top:2px;">${esc(metrics.expiry.label)}</div>
            <div class="metric-box-hint">截止日期：${esc(metrics.expiry.date)}${metrics.expiry.source === 'pao' ? `（按开封后 ${metrics.expiry.paoMonths} 个月推算）` : ''}</div>
          </div>
        ` : ''}

        <div class="metrics-grid">
          <div class="metric-box">
            <div class="metric-box-label">日均持有成本</div>
            <div class="metric-box-val" style="color:var(--blue);">${metrics.dailyCost !== null ? formatMoney(metrics.dailyCost, metrics.isDailyEstimate) : '—'}${metrics.dailyCost !== null ? '<span class="cost-unit">/天</span>' : ''}</div>
            <div class="metric-box-hint">${metrics.datePrecision === 'unknown' ? '购买日期未知' : (metrics.notStarted ? '尚未到启用日' : `共持有 ${metrics.holdingDays} 天`)}</div>
          </div>

          <div class="metric-box">
            <div class="metric-box-label">${item.mode === 'count' ? `单${esc(metrics.unitLabel)}成本` : item.mode === 'duration' ? '每小时成本' : '累计净花费'}</div>
            <div class="metric-box-val">${item.mode === 'days' ? formatMoney(metrics.netCost, metrics.isPriceEstimate) : (metrics.unitCost !== null ? formatMoney(metrics.unitCost, metrics.isUnitEstimate) : '—')}${item.mode !== 'days' && metrics.unitCost !== null ? `<span class="cost-unit">/${esc(metrics.unitLabel)}</span>` : ''}</div>
            <div class="metric-box-hint">${item.mode === 'count' ? `累计 ${formatNum(metrics.totalAmount)} ${esc(metrics.unitLabel)}${metrics.hasInitialUsage ? `（含历史 ${formatNum(metrics.initialUsage)}）` : ''}` : item.mode === 'duration' ? `累计 ${formatDuration(metrics.totalAmount)}${metrics.hasInitialUsage ? `（含历史 ${(metrics.initialUsage / 60).toFixed(1)}h）` : ''}` : (item.status === 'active' ? '持续分摊中' : `退役于 ${esc(metrics.effectiveEnd)}`)}</div>
          </div>

          ${showUsageSection ? `
            <div class="metric-box">
              <div class="metric-box-label">实际使用日均</div>
              <div class="metric-box-val">${metrics.usedDayCost !== null ? formatMoney(metrics.usedDayCost, metrics.isPriceEstimate) : '—'}${metrics.usedDayCost !== null ? '<span class="cost-unit">/使用天</span>' : ''}</div>
              <div class="metric-box-hint">有打卡记录 ${metrics.usedDays} 天</div>
            </div>
            <div class="metric-box">
              <div class="metric-box-label">最近使用</div>
              <div class="metric-box-val" style="font-size:16px;padding-top:3px;">${metrics.lastUsedDate ? esc(metrics.lastUsedDate) : '暂无记录'}</div>
              <div class="metric-box-hint">${metrics.daysSinceLast !== null ? (metrics.daysSinceLast === 0 ? '今天刚用过' : `${metrics.daysSinceLast} 天前用过`) : `共 ${metrics.logCount} 条流水`}</div>
            </div>
          ` : ''}
        </div>

        ${metrics.goal ? `
          <div class="goal-bar-wrap">
            <div class="goal-bar-head">
              <span>${esc(metrics.goal.label)}</span>
              <span style="${metrics.goal.reached ? 'color:var(--green);font-weight:700;' : ''}">${esc(metrics.goal.remainText)} (${metrics.goal.progress}%)</span>
            </div>
            <div class="goal-bar-track" style="height:7px;">
              <div class="goal-bar-fill ${metrics.goal.reached ? 'done' : ''}" style="width:${metrics.goal.progress}%"></div>
            </div>
          </div>
        ` : ''}

        ${item.note ? `<div style="font-size:13px;color:var(--text-secondary);background:var(--bg-secondary);padding:10px 12px;border-radius:12px;">备注：${esc(item.note)}</div>` : ''}

        <div style="display:flex;gap:10px;flex-wrap:wrap;">
          ${item.status === 'active' ? `
            ${item.mode === 'count' ? `
              <button type="button" class="btn-primary" style="flex:1;" data-action="quick-plus" data-id="${esc(item.id)}">${metrics.consumable ? `-${formatNum(metrics.defaultStep)}` : `+${formatNum(metrics.defaultStep)}`} ${esc(metrics.unitLabel)}</button>
              <button type="button" class="btn-secondary" data-action="open-log" data-id="${esc(item.id)}">自定义用量/补录</button>
            ` : item.mode === 'duration' ? `
              <button type="button" class="btn-primary" style="flex:1;" data-action="open-log" data-id="${esc(item.id)}">记录时长</button>
              ${isTiming
                ? `<button type="button" class="btn-danger" data-action="stop-timer" data-id="${esc(item.id)}">${icon('stop', 14)} 结束计时</button>`
                : `<button type="button" class="btn-secondary" data-action="start-timer" data-id="${esc(item.id)}">${icon('play', 14)} 开始计时</button>`
              }
            ` : ''}
            <button type="button" class="btn-secondary" style="${item.mode === 'days' ? 'flex:1;' : ''}" data-action="open-finish" data-id="${esc(item.id)}">${icon('flag', 15)} 标记退役/转卖</button>
          ` : `
            <button type="button" class="btn-secondary" style="flex:1;" data-action="open-finish" data-id="${esc(item.id)}">修改退役信息</button>
            <button type="button" class="btn-primary" style="flex:1;" data-action="reopen-item" data-id="${esc(item.id)}">${icon('refresh', 15)} 重新启用</button>
          `}
        </div>
      </section>

      ${showUsageSection ? `
        <section class="section-card">
          <div class="section-head">
            <h2 class="section-title">使用月历（点击日期可补录）</h2>
            <div class="cal-nav">
              <button type="button" class="cal-nav-btn" data-action="cal-prev" aria-label="上个月">${icon('chevronLeft', 16)}</button>
              <span style="font-size:13px;font-weight:600;min-width:74px;text-align:center;">${calYear}年${calMonth}月</span>
              <button type="button" class="cal-nav-btn" data-action="cal-next" aria-label="下个月">${icon('chevronRight', 16)}</button>
            </div>
          </div>
          <div class="cal-weekdays">
            <span>日</span><span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span>六</span>
          </div>
          <div class="cal-grid">
            ${calCells.map((cell) => {
              if (cell.empty) return '<div class="cal-day empty"></div>';
              const isToday = cell.dateStr === todayStr;
              let cls = 'cal-day';
              if (isToday) cls += ' today';
              if (cell.total > 0) {
                const heavy = item.mode === 'count' ? cell.total >= metrics.defaultStep * 2 : cell.total >= 60;
                cls += heavy ? ' has-log-heavy' : ' has-log';
              }
              const subText = cell.total > 0
                ? (item.mode === 'count' ? `${formatNum(cell.total)}${metrics.unitLabel}` : (cell.total >= 60 ? `${(cell.total / 60).toFixed(1)}h` : `${cell.total}m`))
                : '';
              return `
                <button type="button" class="${cls}" data-action="cal-pick-day" data-date="${cell.dateStr}" data-id="${esc(item.id)}">
                  <span>${cell.day}</span>
                  ${subText ? `<span class="cal-day-dot">${esc(subText)}</span>` : ''}
                </button>
              `;
            }).join('')}
          </div>
        </section>

        <section class="section-card">
          <div class="section-head">
            <h2 class="section-title">使用流水 (${itemLogs.length})</h2>
            <button type="button" class="btn-quick" data-action="open-log" data-id="${esc(item.id)}">${icon('plus', 14)} 新增记录</button>
          </div>
          ${metrics.hasInitialUsage ? `
            <div style="font-size:12px;color:var(--text-tertiary);background:var(--bg-secondary);padding:8px 11px;border-radius:10px;">
              另含建档前历史已用基数：${item.mode === 'duration' ? formatDuration(metrics.initialUsage) : `${formatNum(metrics.initialUsage)} ${esc(metrics.unitLabel)}`}（已计入总单价，不占用月历日期）
            </div>
          ` : ''}
          ${itemLogs.length > 0 ? `
            <div class="log-list">
              ${itemLogs.map((log) => `
                <div class="log-row">
                  <div>
                    <div class="log-date">${esc(log.date)}</div>
                    ${log.note ? `<div class="log-note">${esc(log.note)}</div>` : ''}
                  </div>
                  <div class="log-val-col">
                    <span class="log-amount">${item.mode === 'duration' ? formatDuration(log.amount) : `${metrics.consumable ? '-' : '+'}${formatNum(log.amount)} ${esc(metrics.unitLabel)}`}</span>
                    <button type="button" class="btn-quick neutral" style="padding:5px 9px;font-size:12px;" data-action="edit-log" data-log-id="${esc(log.id)}" data-id="${esc(item.id)}">编辑</button>
                  </div>
                </div>
              `).join('')}
            </div>
          ` : `
            <p style="margin:6px 0;font-size:13px;color:var(--text-tertiary);text-align:center;">还没有打卡流水，点击上方按钮记录第一次使用吧。</p>
          `}
        </section>
      ` : ''}
    </main>
  `;
}

/**
 * 统计看板页（带「仅看精准记录」开关）
 */
export function renderStatsPage(state) {
  const stats = computeGlobalStats(state.items, state.logs, getTodayStr(), {
    exactOnly: state.statsExactOnly
  });
  const maxCatCost = Math.max(1, ...stats.byCategory.map((c) => c.netCost));

  return `
    <header class="top-bar">
      <div class="top-bar-row">
        <h1 class="page-title">消费统计</h1>
      </div>
    </header>

    <main class="content">
      <div class="toggle-row">
        <div>
          <div>仅统计精准记录</div>
          <div class="settings-desc" style="font-weight:400;">排除存量旧物、估算价、忘价与赠品（当前纳入 ${stats.totalCount}/${stats.allTotalCount} 件）</div>
        </div>
        <button type="button" class="switch-btn ${state.statsExactOnly ? 'on' : ''}" data-action="toggle-stats-exact" aria-label="仅统计精准记录">
          <span class="switch-knob"></span>
        </button>
      </div>

      <section class="detail-hero">
        <div class="metrics-grid">
          <div class="metric-box">
            <div class="metric-box-label">在役综合日均</div>
            <div class="metric-box-val" style="color:var(--blue);">${formatMoney(stats.activeDailyTotal)}<span class="cost-unit">/天</span></div>
            <div class="metric-box-hint">正在服役 ${stats.activeCount} 件</div>
          </div>
          <div class="metric-box">
            <div class="metric-box-label">全部净投入</div>
            <div class="metric-box-val">${formatMoney(stats.totalNetCost)}</div>
            <div class="metric-box-hint">${stats.totalResale > 0 ? `累计回血 ${formatMoney(stats.totalResale)}` : `共统计 ${stats.totalCount} 件`}</div>
          </div>
        </div>
      </section>

      <section class="section-card">
        <h2 class="section-title">分类净花费占比</h2>
        ${stats.byCategory.length > 0 ? stats.byCategory.map((cat) => {
          const pct = stats.totalNetCost > 0 ? Math.round((cat.netCost / stats.totalNetCost) * 100) : 0;
          const barW = Math.max(4, Math.round((cat.netCost / maxCatCost) * 100));
          return `
            <div class="bar-row">
              <div class="bar-row-head">
                <span style="font-weight:600;">${esc(cat.category)} <span style="color:var(--text-tertiary);font-weight:400;">(${cat.count}件)</span></span>
                <span>${formatMoney(cat.netCost)} <span style="color:var(--text-tertiary);">(${pct}%)</span></span>
              </div>
              <div class="bar-track"><div class="bar-fill" style="width:${barW}%"></div></div>
            </div>
          `;
        }).join('') : `<p style="margin:0;color:var(--text-tertiary);font-size:13px;">暂无数据</p>`}
      </section>

      ${stats.bestValue.length > 0 ? `
        <section class="section-card">
          <h2 class="section-title">日均最值好物（Top 5）</h2>
          ${stats.bestValue.map(({ item, metrics }, idx) => `
            <div class="rank-item" data-action="open-detail" data-id="${esc(item.id)}">
              <div style="display:flex;align-items:center;gap:10px;min-width:0;">
                <span class="badge badge-green">${idx + 1}</span>
                <span style="font-size:18px;">${esc(item.emoji || '📦')}</span>
                <div style="min-width:0;">
                  <div style="font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(item.name)}</div>
                  <div style="font-size:12px;color:var(--text-tertiary);">持有 ${metrics.holdingDays} 天 · 净 ${formatMoney(metrics.netCost, metrics.isPriceEstimate)}</div>
                </div>
              </div>
              <div style="font-weight:700;color:var(--green);white-space:nowrap;">${formatMoney(metrics.dailyCost, metrics.isDailyEstimate)}/天</div>
            </div>
          `).join('')}
        </section>

        <section class="section-card">
          <h2 class="section-title">日均成本最高（留意吃灰）</h2>
          ${stats.highestDaily.map(({ item, metrics }, idx) => `
            <div class="rank-item" data-action="open-detail" data-id="${esc(item.id)}">
              <div style="display:flex;align-items:center;gap:10px;min-width:0;">
                <span class="badge badge-orange">${idx + 1}</span>
                <span style="font-size:18px;">${esc(item.emoji || '📦')}</span>
                <div style="min-width:0;">
                  <div style="font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(item.name)}</div>
                  <div style="font-size:12px;color:var(--text-tertiary);">持有 ${metrics.holdingDays} 天 · ${esc(metrics.activity.shortLabel)}</div>
                </div>
              </div>
              <div style="font-weight:700;color:var(--orange);white-space:nowrap;">${formatMoney(metrics.dailyCost, metrics.isDailyEstimate)}/天</div>
            </div>
          `).join('')}
        </section>
      ` : ''}

      <section class="section-card">
        <h2 class="section-title">已退役复盘 (${stats.finishedList.length})</h2>
        ${stats.finishedList.length > 0 ? stats.finishedList.map(({ item, metrics }) => {
          const extra = item.mode === 'count'
            ? `共 ${formatNum(metrics.totalAmount)}${metrics.unitLabel} · ${metrics.unitCost !== null ? `${formatMoney(metrics.unitCost, metrics.isUnitEstimate)}/${metrics.unitLabel}` : '无打卡'}`
            : item.mode === 'duration'
              ? `共 ${formatDuration(metrics.totalAmount)} · ${metrics.unitCost !== null ? `${formatMoney(metrics.unitCost, metrics.isUnitEstimate)}/小时` : '无时长'}`
              : (metrics.holdingDays !== null ? `服役 ${metrics.holdingDays} 天` : '已退役');
          return `
            <div class="rank-item" data-action="open-detail" data-id="${esc(item.id)}">
              <div style="min-width:0;">
                <div style="display:flex;align-items:center;gap:6px;">
                  <span style="font-weight:600;">${esc(item.name)}</span>
                  <span class="badge ${metrics.activity.badgeCls}">${esc(metrics.activity.label)}</span>
                </div>
                <div style="font-size:12px;color:var(--text-tertiary);margin-top:2px;">
                  ${esc(metrics.dateDisplayText)} 至 ${esc(metrics.effectiveEnd)} · ${extra}
                </div>
              </div>
              <div style="text-align:right;white-space:nowrap;">
                <div style="font-weight:700;color:var(--blue);">${metrics.dailyCost !== null ? `${formatMoney(metrics.dailyCost, metrics.isDailyEstimate)}/天` : '—'}</div>
                <div style="font-size:11px;color:var(--text-tertiary);">净 ${formatMoney(metrics.netCost, metrics.isPriceEstimate)}</div>
              </div>
            </div>
          `;
        }).join('') : `<p style="margin:0;color:var(--text-tertiary);font-size:13px;">还没有已退役的物品。某件东西用完或转卖后，标记退役即可在这里回看最终日均成本。</p>`}
      </section>
    </main>
  `;
}

/**
 * 设置页
 */
export function renderSettingsPage(state) {
  const themeLabel = state.theme === 'light' ? '始终浅色' : state.theme === 'dark' ? '始终深色' : '跟随系统';

  return `
    <header class="top-bar">
      <div class="top-bar-row">
        <h1 class="page-title">设置与备份</h1>
      </div>
    </header>

    <main class="content">
      <section class="settings-group">
        <button type="button" class="settings-row" data-action="export-backup">
          <div class="settings-row-left">
            <span class="settings-icon" style="background:var(--blue-soft);color:var(--blue);">${icon('download', 18)}</span>
            <div>
              <div style="font-weight:600;">导出 JSON 备份</div>
              <div class="settings-desc">保存全部 ${state.items.length} 件物品与 ${state.logs.length} 条记录到本地文件</div>
            </div>
          </div>
          ${icon('chevronRight', 18)}
        </button>

        <label class="settings-row" style="cursor:pointer;">
          <div class="settings-row-left">
            <span class="settings-icon" style="background:var(--green-soft);color:var(--green);">${icon('upload', 18)}</span>
            <div>
              <div style="font-weight:600;">从 JSON 恢复备份</div>
              <div class="settings-desc">换手机或重装后导入之前导出的备份文件</div>
            </div>
          </div>
          ${icon('chevronRight', 18)}
          <input type="file" id="import-backup-input" accept="application/json,.json" style="display:none;" />
        </label>
      </section>

      <section class="settings-group">
        <button type="button" class="settings-row" data-action="manage-categories">
          <div class="settings-row-left">
            <span class="settings-icon" style="background:var(--purple-soft);color:var(--purple);">${icon('tag', 18)}</span>
            <div>
              <div style="font-weight:600;">管理物品分类</div>
              <div class="settings-desc">当前共 ${state.categories.length} 个分类</div>
            </div>
          </div>
          ${icon('chevronRight', 18)}
        </button>

        <button type="button" class="settings-row" data-action="cycle-theme">
          <div class="settings-row-left">
            <span class="settings-icon" style="background:var(--orange-soft);color:var(--orange);">${icon('moon', 18)}</span>
            <div>
              <div style="font-weight:600;">界面外观主题</div>
              <div class="settings-desc">当前：${themeLabel}（点击切换）</div>
            </div>
          </div>
          ${icon('chevronRight', 18)}
        </button>

        <button type="button" class="settings-row" data-action="open-install-guide">
          <div class="settings-row-left">
            <span class="settings-icon" style="background:var(--blue-soft);color:var(--blue);">${icon('smartphone', 18)}</span>
            <div>
              <div style="font-weight:600;">添加到手机主屏幕 (PWA)</div>
              <div class="settings-desc">查看 iPhone / Android 全屏离线安装步骤</div>
            </div>
          </div>
          ${icon('chevronRight', 18)}
        </button>
      </section>

      <section class="settings-group">
        <button type="button" class="settings-row" data-action="seed-sample">
          <div class="settings-row-left">
            <span class="settings-icon" style="background:var(--bg-secondary);color:var(--text-secondary);">${icon('box', 18)}</span>
            <div>
              <div style="font-weight:600;">追加演示数据</div>
              <div class="settings-desc">添加药品余量、面膜、旧物、耳机等 6 件示例物品</div>
            </div>
          </div>
          ${icon('chevronRight', 18)}
        </button>
      </section>

      <p style="text-align:center;font-size:12px;color:var(--text-tertiary);margin:6px 0 0;">
        数据 100% 存储在你的手机浏览器本地 IndexedDB 中，不上传任何服务器。
      </p>
    </main>
  `;
}

/**
 * 底部 Tab 导航栏
 */
export function renderTabBar(activeTab) {
  return `
    <nav class="tab-bar" aria-label="主导航">
      <button type="button" class="tab-btn ${activeTab === 'items' ? 'active' : ''}" data-action="switch-tab" data-tab="items">
        ${icon('box', 21)}
        <span>物品</span>
      </button>
      <button type="button" class="tab-btn ${activeTab === 'stats' ? 'active' : ''}" data-action="switch-tab" data-tab="stats">
        ${icon('chart', 21)}
        <span>统计</span>
      </button>
      <button type="button" class="tab-btn ${activeTab === 'settings' ? 'active' : ''}" data-action="switch-tab" data-tab="settings">
        ${icon('settings', 21)}
        <span>设置</span>
      </button>
    </nav>
  `;
}
