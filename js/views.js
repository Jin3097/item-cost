// 核心页面视图渲染函数（v5.3：4 Tab 含「足迹」日记页、Supabase 云同步入口、周期订阅/耗材、回购同款、实物家底估值、精简统计页）
import { icon } from './icons.js';
import {
  computeItemMetrics,
  computeWishMetrics,
  computeGlobalStats,
  computePeriodReview,
  buildMonthCalendar,
  buildGlobalMonthFootprint,
  buildFootprintDay,
  formatMoney,
  formatNum,
  formatDuration,
  formatClock,
  getTodayStr
} from './calc.js';
import { getSyncConfig, isSyncConfigured } from './sync.js';
import { getAIConfig, AI_PRESETS } from './ai_parser.js';
import { esc } from './modals.js';

export const APP_VERSION = 'v5.4';

/**
 * 平板 / 桌面端 iPadOS 风格固定侧边栏（< 768px 自动隐藏）
 */
export function renderSidebar(state) {
  const activeTab = state.selectedItemId ? 'items' : state.tab;
  const syncCfg = getSyncConfig();
  return `
    <aside class="sidebar" aria-label="侧边导航">
      <div class="sidebar-brand">
        <div class="sidebar-logo">📦</div>
        <div>
          <div class="sidebar-title">物尽其用</div>
          <div class="sidebar-sub">物品成本记 · ${APP_VERSION}</div>
        </div>
      </div>

      <nav class="sidebar-nav">
        <button type="button" class="sidebar-item ${activeTab === 'items' ? 'active' : ''}" data-action="switch-tab" data-tab="items">
          ${icon('box', 19)} <span>我的物品</span>
        </button>
        <button type="button" class="sidebar-item ${activeTab === 'footprint' ? 'active' : ''}" data-action="switch-tab" data-tab="footprint">
          ${icon('footprint', 19)} <span>今日足迹</span>
        </button>
        <button type="button" class="sidebar-item ${activeTab === 'stats' ? 'active' : ''}" data-action="switch-tab" data-tab="stats">
          ${icon('chart', 19)} <span>消费统计</span>
        </button>
        <button type="button" class="sidebar-item ${activeTab === 'settings' ? 'active' : ''}" data-action="switch-tab" data-tab="settings">
          ${icon('settings', 19)} <span>设置与同步</span>
        </button>
      </nav>

      <div class="sidebar-actions">
        <button type="button" class="btn-primary full-width" style="padding:10px 14px;font-size:14px;" data-action="open-add-item">
          ${icon('plus', 17)} 记一件物品
        </button>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          <button type="button" class="btn-secondary" style="padding:8px 6px;font-size:12px;" data-action="open-batch-combo">
            ${icon('zap', 14)} 套装打卡
          </button>
          <button type="button" class="btn-secondary" style="padding:8px 6px;font-size:12px;" data-action="${isSyncConfigured(syncCfg) ? 'quick-cloud-sync' : 'open-cloud-sync'}">
            ${icon('cloud', 14)} 云同步
          </button>
        </div>
      </div>
    </aside>
  `;
}

const DONUT_COLORS = ['#007AFF', '#34C759', '#FF9500', '#AF52DE', '#FF3B30', '#5AC8FA', '#FF2D55', '#8E8E93'];

function renderAvatar(item, cls = 'item-avatar') {
  if (item.photo) {
    return `<div class="${cls}"><img src="${esc(item.photo)}" alt="${esc(item.name)}" loading="lazy" /></div>`;
  }
  return `<div class="${cls}">${esc(item.emoji || '📦')}</div>`;
}

function renderStatusBadges(metrics, compact = false) {
  const list = [];
  list.push(`<span class="badge ${metrics.activity.badgeCls}">${esc(compact ? metrics.activity.shortLabel : metrics.activity.label)}</span>`);
  if (metrics.hasExpiryAlert && metrics.expiry) {
    list.push(`<span class="badge ${metrics.expiry.badgeCls}">${esc(compact ? (metrics.expiry.status === 'expired' ? '已过期' : `保质剩${metrics.expiry.daysLeft}天`) : metrics.expiry.label)}</span>`);
  }
  if (metrics.hasWarrantyAlert && metrics.warranty) {
    list.push(`<span class="badge badge-orange">${esc(compact ? `保修剩${metrics.warranty.daysLeft}天` : metrics.warranty.label)}</span>`);
  }
  if (metrics.recurring && metrics.activity.code !== 'retired') {
    if (metrics.hasRecurringAlert) {
      list.push(`<span class="badge ${metrics.recurring.badgeCls}">${esc(compact ? '周期到期' : metrics.recurring.label)}</span>`);
    } else if (!compact) {
      list.push(`<span class="badge badge-blue">${esc(metrics.recurring.typeLabel)}</span>`);
    }
  }
  if (!compact) {
    if (metrics.priceType === 'gift') {
      list.push('<span class="badge badge-green">赠品</span>');
    } else if (metrics.isLegacy) {
      list.push('<span class="badge badge-gray">旧物/估算</span>');
    }
  }
  return `<div class="badge-row">${list.join('')}</div>`;
}

function getCostDisplay(item, metrics) {
  let mainCostHtml = '';
  let subCostText = '';

  if (metrics.priceType === 'gift' && (metrics.extraCostTotal || 0) === 0) {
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
    if (metrics.recurring) {
      subCostText = `月均 ${formatMoney(metrics.recurring.monthlyCost)}/月`;
    } else if (item.mode === 'count') {
      subCostText = metrics.unitCost !== null
        ? `${formatMoney(metrics.unitCost, metrics.isUnitEstimate)}/${esc(metrics.unitLabel)}`
        : (metrics.consumable?.baseUnitPrice != null ? `基准 ${formatMoney(metrics.consumable.baseUnitPrice)}/${esc(metrics.unitLabel)}` : '暂无使用');
    } else if (item.mode === 'duration') {
      subCostText = metrics.unitCost !== null
        ? `${formatMoney(metrics.unitCost, metrics.isUnitEstimate)}/时`
        : '暂无时长';
    } else {
      subCostText = `净 ${formatMoney(metrics.netCost, metrics.isPriceEstimate)}`;
    }
  } else {
    if (item.mode === 'count' || item.mode === 'duration') {
      mainCostHtml = metrics.unitCost !== null
        ? `<div class="cost-big ${metrics.tone}">${formatMoney(metrics.unitCost, metrics.isUnitEstimate)}<span class="cost-unit">/${esc(metrics.unitLabel)}</span></div>`
        : `<div class="cost-big normal" style="font-size:15px;">待使用</div>`;
      subCostText = '日期未知';
    } else {
      mainCostHtml = `<div class="cost-big normal">${formatMoney(metrics.netCost, metrics.isPriceEstimate)}</div>`;
      subCostText = '日期未知';
    }
  }
  return { mainCostHtml, subCostText };
}

/**
 * 列表视图物品卡片
 */
function renderItemCard(item, metrics, activeTimer) {
  const isTiming = activeTimer && activeTimer.itemId === item.id;
  const { mainCostHtml, subCostText } = getCostDisplay(item, metrics);

  const extraTag = metrics.extraCostTotal > 0 ? ` + 维护 ${formatMoney(metrics.extraCostTotal)}` : '';
  const priceText = metrics.priceType === 'gift'
    ? `赠品 ¥0${extraTag}`
    : !metrics.hasKnownPrice
      ? `价格未知${extraTag}`
      : `${formatMoney(metrics.price, metrics.isPriceEstimate)}${extraTag}${metrics.resalePrice > 0 ? ` → 净 ${formatMoney(metrics.netCost)}` : ''}`;

  const holdingText = metrics.datePrecision === 'unknown'
    ? '日期未知'
    : metrics.notStarted
      ? `${esc(metrics.effectiveStart)} 启用`
      : `持有 ${metrics.holdingDays} 天${metrics.isDateEstimate ? '（估）' : ''}`;

  let usageText = '';
  if (metrics.recurring && item.status === 'active') {
    usageText = `下次 ${esc(metrics.recurring.nextDueDate || '-')}`;
  } else if (metrics.consumable) {
    usageText = `已用 ${formatNum(metrics.totalAmount)} / ${formatNum(metrics.consumable.totalQuantity)} ${esc(metrics.unitLabel)}`;
  } else if (item.mode === 'count') {
    usageText = `已用 ${formatNum(metrics.totalAmount)} ${esc(metrics.unitLabel)} · ${metrics.usedDays} 天`;
  } else if (item.mode === 'duration') {
    usageText = `累计 ${formatDuration(metrics.totalAmount)} · ${metrics.usedDays} 天`;
  } else {
    usageText = metrics.datePrecision === 'unknown' ? '按天服役中' : (metrics.notStarted ? '尚未启用' : `已自动持有 ${metrics.holdingDays} 天`);
  }

  let footerActions = '';
  if (item.status === 'active') {
    if (metrics.recurring && item.mode === 'days') {
      const btnText = metrics.recurring.type === 'custom_days' ? '已更换' : '已续费';
      footerActions = `
        <button type="button" class="btn-quick neutral" data-action="open-finish" data-id="${esc(item.id)}">停用</button>
        <button type="button" class="btn-quick solid" data-action="open-renew-cycle" data-id="${esc(item.id)}">${btnText}</button>
      `;
    } else if (item.mode === 'count') {
      if (metrics.consumable?.isDepleted) {
        footerActions = `
          <button type="button" class="btn-quick neutral" data-action="repurchase-item" data-id="${esc(item.id)}">回购同款</button>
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
      footerActions = `<button type="button" class="btn-quick neutral" data-action="open-finish" data-id="${esc(item.id)}">标记退役</button>`;
    }
  } else {
    footerActions = `
      <span class="badge badge-gray">退役于 ${esc(metrics.effectiveEnd)}</span>
      <button type="button" class="btn-quick" data-action="repurchase-item" data-id="${esc(item.id)}">${icon('copy', 12)} 回购同款</button>
    `;
  }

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
            ${item.location ? `<span>📍${esc(item.location)}</span>` : ''}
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
        <span class="usage-summary-pill">${icon(metrics.recurring ? 'repeat' : (item.mode === 'duration' ? 'clock' : 'calendar'), 13)} ${usageText}</span>
        <div class="quick-actions">${footerActions}</div>
      </div>
    </article>
  `;
}

/**
 * 双列紧凑网格卡片
 */
function renderGridCard(item, metrics, activeTimer) {
  const isTiming = activeTimer && activeTimer.itemId === item.id;
  const { mainCostHtml, subCostText } = getCostDisplay(item, metrics);

  let quickBtn = '';
  if (item.status === 'active') {
    if (metrics.recurring && item.mode === 'days') {
      quickBtn = `<button type="button" class="btn-quick solid" style="padding:4px 9px;font-size:12px;" data-action="open-renew-cycle" data-id="${esc(item.id)}">${metrics.recurring.type === 'custom_days' ? '已换' : '续费'}</button>`;
    } else if (item.mode === 'count') {
      if (metrics.consumable?.isDepleted) {
        quickBtn = `<button type="button" class="btn-quick green" style="padding:4px 9px;font-size:12px;" data-action="open-finish" data-id="${esc(item.id)}">去退役</button>`;
      } else {
        quickBtn = `<button type="button" class="btn-quick solid" style="padding:4px 9px;font-size:12px;" data-action="quick-plus" data-id="${esc(item.id)}">${metrics.consumable ? '-' : '+'}${formatNum(metrics.defaultStep)}${esc(metrics.unitLabel)}</button>`;
      }
    } else if (item.mode === 'duration') {
      quickBtn = isTiming
        ? `<button type="button" class="btn-quick danger" style="padding:4px 9px;font-size:12px;" data-action="stop-timer" data-id="${esc(item.id)}">结束</button>`
        : `<button type="button" class="btn-quick solid" style="padding:4px 9px;font-size:12px;" data-action="start-timer" data-id="${esc(item.id)}">计时</button>`;
    } else {
      quickBtn = `<span style="font-size:11px;color:var(--text-tertiary);">${metrics.holdingDays !== null ? `${metrics.holdingDays}天` : '服役中'}</span>`;
    }
  } else {
    quickBtn = `<button type="button" class="btn-quick" style="padding:4px 8px;font-size:11px;" data-action="repurchase-item" data-id="${esc(item.id)}">回购</button>`;
  }

  return `
    <article class="grid-card">
      <div style="display:flex;flex-direction:column;gap:7px;">
        <div class="grid-card-top" data-action="open-detail" data-id="${esc(item.id)}">
          ${renderAvatar(item, 'grid-avatar')}
          <span class="badge badge-gray">${esc(item.category || '其他')}</span>
        </div>
        <div class="grid-name" data-action="open-detail" data-id="${esc(item.id)}">${esc(item.name)}</div>
        ${renderStatusBadges(metrics, true)}
        ${metrics.consumable ? `
          <div class="goal-bar-track" style="height:4px;">
            <div class="stock-bar-fill ${metrics.consumable.isDepleted ? 'empty' : (metrics.consumable.isLowStock ? 'low' : '')}" style="width:${metrics.consumable.remainPct}%"></div>
          </div>
          <div style="font-size:11px;color:var(--text-tertiary);">剩 ${formatNum(metrics.consumable.remaining)}/${formatNum(metrics.consumable.totalQuantity)} ${esc(metrics.unitLabel)}</div>
        ` : ''}
      </div>

      <div class="grid-footer">
        <div data-action="open-detail" data-id="${esc(item.id)}" style="cursor:pointer;min-width:0;">
          <div style="transform:scale(0.88);transform-origin:left center;">${mainCostHtml}</div>
          <div style="font-size:11px;color:var(--text-tertiary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${subCostText}</div>
        </div>
        ${quickBtn}
      </div>
    </article>
  `;
}

/**
 * 渲染心愿单 / 冷静期视图
 */
function renderWishlistSection(state) {
  const todayStr = getTodayStr();
  const waiting = state.wishlist.filter((w) => w.status === 'waiting');
  const dropped = state.wishlist.filter((w) => w.status === 'dropped');
  const totalSaved = dropped.reduce((s, w) => s + Math.max(0, Number(w.price) || 0), 0);

  return `
    <section class="wish-banner">
      <div>
        <div style="font-size:12px;color:var(--text-secondary);">冷静期防剁手 · 累计已省</div>
        <div style="font-size:22px;font-weight:800;color:var(--green);margin-top:2px;">${formatMoney(totalSaved)} <span style="font-size:12px;font-weight:500;color:var(--text-secondary);">（成功拔草 ${dropped.length} 件）</span></div>
      </div>
      <button type="button" class="btn-primary" style="padding:9px 14px;font-size:13px;" data-action="open-add-wish">${icon('plus', 15)} 记心愿</button>
    </section>

    ${waiting.length > 0 ? `
      <section class="item-list">
        ${waiting.map((w) => {
          const wm = computeWishMetrics(w, todayStr);
          return `
            <article class="wish-card">
              <div style="display:flex;align-items:center;gap:12px;">
                <div class="item-avatar">${esc(w.emoji || '✨')}</div>
                <div style="flex:1;min-width:0;">
                  <div class="item-title-row">
                    <span class="item-name">${esc(w.name)}</span>
                    <span class="badge badge-gray">${esc(w.category || '其他')}</span>
                  </div>
                  <div class="item-sub">
                    <span>预估 ${formatMoney(wm.price)}</span>
                    <span>加入于 ${esc(wm.createdDate)}</span>
                  </div>
                  <div class="badge-row">
                    ${wm.coolDone
                      ? '<span class="badge badge-green">冷静期已满 · 可决定</span>'
                      : `<span class="badge badge-orange">冷静倒计时 · 剩 ${wm.remainCoolDays} 天</span>`
                    }
                    ${wm.simulatedUnitCost !== null
                      ? `<span class="badge badge-blue">模拟 ${formatMoney(wm.simulatedUnitCost)}/${esc(wm.expectedUnit)}</span>`
                      : ''
                    }
                  </div>
                </div>
              </div>
              ${w.reason ? `<div style="font-size:12px;color:var(--text-secondary);background:var(--bg-secondary);padding:8px 10px;border-radius:10px;">心动理由：${esc(w.reason)}</div>` : ''}
              <div class="item-card-footer">
                <div style="display:flex;gap:6px;">
                  <button type="button" class="btn-quick neutral" data-action="edit-wish" data-id="${esc(w.id)}">编辑</button>
                  <button type="button" class="btn-quick danger" data-action="delete-wish" data-id="${esc(w.id)}">删除</button>
                </div>
                <div class="quick-actions">
                  <button type="button" class="btn-quick green" data-action="drop-wish" data-id="${esc(w.id)}">拔草省钱</button>
                  <button type="button" class="btn-quick solid" data-action="buy-wish" data-id="${esc(w.id)}">买了转入</button>
                </div>
              </div>
            </article>
          `;
        }).join('')}
      </section>
    ` : `
      <section class="empty-state">
        <div class="empty-emoji">✨</div>
        <h3 class="empty-title">心愿单空空如也</h3>
        <p class="empty-sub">下次看到心动好物先别急着下单，放进这里模拟一下单次成本、冷静 7 天再决定！</p>
        <button type="button" class="btn-primary" data-action="open-add-wish">${icon('plus', 16)} 添加第一个心愿</button>
      </section>
    `}

    ${dropped.length > 0 ? `
      <section class="section-card">
        <h2 class="section-title">已成功拔草 (${dropped.length})</h2>
        <div class="log-list">
          ${dropped.map((w) => `
            <div class="log-row">
              <div style="min-width:0;">
                <div style="font-weight:600;font-size:14px;">${esc(w.emoji || '✨')} ${esc(w.name)}</div>
                <div class="log-note">${esc(w.resolvedDate || w.createdDate)} 放弃购买</div>
              </div>
              <div class="log-val-col">
                <span style="font-weight:700;color:var(--green);">省 ${formatMoney(w.price)}</span>
                <button type="button" class="btn-quick neutral" style="padding:4px 8px;font-size:11px;" data-action="delete-wish" data-id="${esc(w.id)}">移除</button>
              </div>
            </div>
          `).join('')}
        </div>
      </section>
    ` : ''}
  `;
}

function filterAndSortItems(state) {
  const { items, logs, filterStatus, filterTag, filterCategory, searchQuery, sortBy } = state;
  const todayStr = getTodayStr();
  const enrichedAll = items.map((item) => ({ item, metrics: computeItemMetrics(item, logs, todayStr) }));
  const statusPool = enrichedAll.filter(({ item }) => (filterStatus === 'active' ? item.status === 'active' : item.status !== 'active'));

  const list = statusPool
    .filter(({ metrics }) => {
      if (filterStatus !== 'active' || filterTag === 'all') return true;
      if (filterTag === 'expiry') return metrics.hasExpiryAlert || metrics.hasWarrantyAlert || metrics.hasRecurringAlert;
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
        || (item.location || '').toLowerCase().includes(q)
        || (item.note || '').toLowerCase().includes(q);
    });

  list.sort((a, b) => {
    if (sortBy === 'daily_desc') return (b.metrics.dailyCost ?? -1) - (a.metrics.dailyCost ?? -1);
    if (sortBy === 'daily_asc') return (a.metrics.dailyCost ?? 999999) - (b.metrics.dailyCost ?? 999999);
    if (sortBy === 'price_desc') return (b.metrics.netCost ?? -1) - (a.metrics.netCost ?? -1);
    if (sortBy === 'recent_used') return (b.metrics.lastUsedDate || '').localeCompare(a.metrics.lastUsedDate || '');
    if (sortBy === 'expiry_asc') {
      const aMin = Math.min(a.metrics.expiry?.daysLeft ?? 999999, a.metrics.recurring?.daysLeft ?? 999999);
      const bMin = Math.min(b.metrics.expiry?.daysLeft ?? 999999, b.metrics.recurring?.daysLeft ?? 999999);
      return aMin - bMin;
    }
    return (b.item.createdAt || 0) - (a.item.createdAt || 0);
  });

  return { statusPool, list };
}

/**
 * 局部渲染物品列表容器内容（搜索输入时仅更新此区域，不销毁重建输入框）
 */
export function renderItemsListContent(state, precomputedList = null) {
  const { items, viewMode, activeTimer } = state;
  const list = precomputedList || filterAndSortItems(state).list;
  if (list.length > 0) {
    return viewMode === 'grid'
      ? `<section class="item-grid">${list.map(({ item, metrics }) => renderGridCard(item, metrics, activeTimer)).join('')}</section>`
      : `<section class="item-list">${list.map(({ item, metrics }) => renderItemCard(item, metrics, activeTimer)).join('')}</section>`;
  }
  return `
    <section class="empty-state">
      <div class="empty-emoji">${items.length === 0 ? '🧾' : '🔍'}</div>
      <h3 class="empty-title">${items.length === 0 ? '还没有记录任何物品' : '没有符合条件的物品'}</h3>
      <p class="empty-sub">${items.length === 0 ? '支持一句话速录、药品余量、保质期提醒与自动日均计算。' : '试试切换状态、分类或清空搜索词。'}</p>
      <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center;margin-top:4px;">
        <button type="button" class="btn-primary" data-action="open-add-item">${icon('plus', 16)} 记第一件物品</button>
        ${items.length === 0 ? `<button type="button" class="btn-secondary" data-action="seed-sample">载入示例数据</button>` : ''}
      </div>
    </section>
  `;
}

/**
 * 首页：物品列表 / 心愿单 / 网格页
 */
export function renderItemsPage(state) {
  const { items, logs, categories, wishlist, filterStatus, filterTag, filterCategory, searchQuery, sortBy, viewMode, activeTimer, syncBusy } = state;
  const stats = computeGlobalStats(items, logs);
  const timerItem = activeTimer ? items.find((i) => i.id === activeTimer.itemId) : null;
  const waitingWishCount = wishlist.filter((w) => w.status === 'waiting').length;
  const syncCfg = getSyncConfig();

  const { statusPool, list } = filterAndSortItems(state);

  const catCountMap = {};
  for (const { item } of statusPool) {
    const c = item.category || '其他';
    catCountMap[c] = (catCountMap[c] || 0) + 1;
  }

  const extraCats = Object.keys(catCountMap).filter((c) => !categories.includes(c));
  const usedCats = ['全部', ...categories, ...extraCats];
  const totalAlertCount = stats.expiryAlertCount + stats.warrantyAlertCount + stats.recurringAlertCount;

  let alertBannerHtml = '';
  if (filterStatus !== 'wishlist' && (totalAlertCount > 0 || stats.idleCount > 0)) {
    const parts = [];
    if (stats.recurringAlertCount > 0) parts.push(`${stats.recurringAlertCount} 件周期到期`);
    if (stats.expiryAlertCount > 0) parts.push(`${stats.expiryAlertCount} 件注意保质期`);
    if (stats.warrantyAlertCount > 0) parts.push(`${stats.warrantyAlertCount} 件保修临期`);
    if (stats.idleCount > 0) parts.push(`${stats.idleCount} 件闲置吃灰`);
    const isDanger = stats.expiredCount > 0;
    alertBannerHtml = `
      <div class="alert-banner ${isDanger ? 'danger' : ''}">
        <span>⚠️ ${parts.join(' · ')}</span>
        <div class="alert-banner-actions">
          ${totalAlertCount > 0 ? `<button type="button" class="alert-pill-btn" data-action="quick-filter-tag" data-val="expiry">看临期</button>` : ''}
          ${stats.idleCount > 0 ? `<button type="button" class="alert-pill-btn" data-action="quick-filter-tag" data-val="low_idle">看闲置</button>` : ''}
        </div>
      </div>
    `;
  }

  return `
    <header class="top-bar">
      <div class="top-bar-row">
        <h1 class="page-title">物尽其用</h1>
        <div style="display:flex;align-items:center;gap:8px;">
          <button type="button" class="icon-btn" data-action="${isSyncConfigured(syncCfg) ? 'quick-cloud-sync' : 'open-cloud-sync'}" aria-label="云同步" title="云同步" style="${syncBusy ? 'color:var(--blue);' : ''}">
            ${icon('cloud', 17)}
          </button>
          <button type="button" class="icon-btn" data-action="open-batch-combo" aria-label="套装与批量打卡" title="套装与批量打卡">
            ${icon('zap', 17)}
          </button>
          <button type="button" class="icon-btn" data-action="toggle-view-mode" aria-label="切换列表或双列网格" title="${viewMode === 'grid' ? '切换为列表视图' : '切换为双列网格'}">
            ${icon(viewMode === 'grid' ? 'list' : 'grid', 17)}
          </button>
          <button type="button" class="icon-btn primary" data-action="${filterStatus === 'wishlist' ? 'open-add-wish' : 'open-add-item'}" aria-label="添加">
            ${icon('plus', 20)}
          </button>
        </div>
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

      <div class="segmented three">
        <button type="button" class="segmented-btn ${filterStatus === 'active' ? 'active' : ''}" data-action="set-status" data-val="active">使用中 (${stats.allActiveCount})</button>
        <button type="button" class="segmented-btn ${filterStatus === 'wishlist' ? 'active' : ''}" data-action="set-status" data-val="wishlist">心愿单 (${waitingWishCount})</button>
        <button type="button" class="segmented-btn ${filterStatus === 'finished' ? 'active' : ''}" data-action="set-status" data-val="finished">已退役 (${stats.allFinishedCount})</button>
      </div>

      ${filterStatus === 'wishlist' ? renderWishlistSection(state) : `
        ${filterStatus === 'active' ? `
          <div class="chip-scroll">
            <button type="button" class="chip ${filterTag === 'all' ? 'active' : ''}" data-action="set-tag" data-val="all">全部状态</button>
            <button type="button" class="chip ${filterTag === 'expiry' ? 'active' : ''}" data-action="set-tag" data-val="expiry">保质/保修/周期${totalAlertCount ? `<span class="chip-count">${totalAlertCount}</span>` : ''}</button>
            <button type="button" class="chip ${filterTag === 'frequent' ? 'active' : ''}" data-action="set-tag" data-val="frequent">经常使用</button>
            <button type="button" class="chip ${filterTag === 'low_idle' ? 'active' : ''}" data-action="set-tag" data-val="low_idle">闲置少用${stats.lowOrIdleCount ? `<span class="chip-count">${stats.lowOrIdleCount}</span>` : ''}</button>
            <button type="button" class="chip ${filterTag === 'legacy' ? 'active' : ''}" data-action="set-tag" data-val="legacy">存量旧物${stats.legacyCount ? `<span class="chip-count">${stats.legacyCount}</span>` : ''}</button>
          </div>
        ` : ''}

        <div class="toolbar-row">
          <div class="search-box">
            ${icon('search', 16)}
            <input type="search" id="search-input" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="搜索名称、分类、存放位置或备注…" value="${esc(searchQuery)}" />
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

        <div class="chip-scroll" id="category-chip-bar">
          ${usedCats.map((cat) => {
            const cnt = cat === '全部' ? statusPool.length : (catCountMap[cat] || 0);
            return `
              <button type="button" class="chip ${filterCategory === cat ? 'active' : ''}" data-action="set-category" data-val="${esc(cat)}" data-cat-chip="1">
                <span>${esc(cat)}</span><span class="chip-count">${cnt}</span>
              </button>
            `;
          }).join('')}
          <button type="button" class="chip chip-manage" data-action="manage-categories" aria-label="排序和管理分类">
            ${icon('sliders', 13)} <span>排序</span>
          </button>
        </div>

        <div id="items-list-container">
          ${renderItemsListContent(state, list)}
        </div>
      `}
    </main>
  `;
}

/**
 * 新 Tab：「足迹」全局按天使用日记页
 */
export function renderFootprintPage(state) {
  const todayStr = getTodayStr();
  const selDate = state.footprintDate || todayStr;
  const fpYear = state.fpYear;
  const fpMonth = state.fpMonth;
  const calCells = buildGlobalMonthFootprint(state.logs, fpYear, fpMonth);
  const dayData = buildFootprintDay(state.items, state.logs, selDate);

  return `
    <header class="top-bar">
      <div class="top-bar-row">
        <h1 class="page-title">今日足迹</h1>
        <div style="display:flex;align-items:center;gap:8px;">
          ${selDate !== todayStr ? `<button type="button" class="btn-quick neutral" data-action="fp-go-today">回今天</button>` : ''}
          <button type="button" class="icon-btn primary" data-action="open-batch-combo" aria-label="套装或批量打卡" title="批量打卡">${icon('zap', 17)}</button>
        </div>
      </div>
    </header>

    <main class="content">
      <div class="split-2col">
      <section class="section-card">
        <div class="section-head">
          <h2 class="section-title">使用足迹月历</h2>
          <div class="cal-nav">
            <button type="button" class="cal-nav-btn" data-action="fp-prev-month" aria-label="上个月">${icon('chevronLeft', 16)}</button>
            <span style="font-size:13px;font-weight:600;min-width:74px;text-align:center;">${fpYear}年${fpMonth}月</span>
            <button type="button" class="cal-nav-btn" data-action="fp-next-month" aria-label="下个月">${icon('chevronRight', 16)}</button>
          </div>
        </div>
        <div class="cal-weekdays">
          <span>日</span><span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span>六</span>
        </div>
        <div class="cal-grid">
          ${calCells.map((cell) => {
            if (cell.empty) return '<div class="cal-day empty"></div>';
            let cls = 'cal-day';
            if (cell.dateStr === todayStr) cls += ' today';
            if (cell.itemCount > 0) cls += cell.itemCount >= 3 ? ' has-log-heavy' : ' has-log';
            if (cell.dateStr === selDate) cls += ' footprint-day-selected';
            return `
              <button type="button" class="${cls}" data-action="fp-pick-day" data-date="${cell.dateStr}">
                <span>${cell.day}</span>
                ${cell.itemCount > 0 ? `<span class="cal-day-dot">${cell.itemCount}件</span>` : ''}
              </button>
            `;
          }).join('')}
        </div>
      </section>

      <section class="section-card">
        <div class="section-head">
          <div>
            <h2 class="section-title">${selDate === todayStr ? '今天' : esc(selDate)}用了这些</h2>
            <div class="settings-desc" style="margin-top:2px;">共 ${dayData.uniqueItemCount} 件物品 · ${dayData.logCount} 条记录${dayData.totalMinutes > 0 ? ` · 时长 ${formatDuration(dayData.totalMinutes)}` : ''}</div>
          </div>
          <button type="button" class="btn-quick" data-action="open-batch-combo">${icon('plus', 13)} 批量补录</button>
        </div>

        ${dayData.entries.length > 0 ? `
          <div class="log-list">
            ${dayData.entries.map(({ log, item }) => {
              const isCons = item.mode === 'count' && Number(item.totalQuantity) > 0;
              const valText = item.mode === 'duration'
                ? formatDuration(log.amount)
                : `${isCons ? '-' : '+'}${formatNum(log.amount)} ${esc(item.unit || '次')}`;
              return `
                <div class="log-row">
                  <div style="display:flex;align-items:center;gap:10px;min-width:0;cursor:pointer;" data-action="open-detail" data-id="${esc(item.id)}">
                    <span style="font-size:22px;flex-shrink:0;">${esc(item.emoji || '📦')}</span>
                    <div style="min-width:0;">
                      <div style="font-weight:600;font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(item.name)}</div>
                      <div class="log-note">${esc(item.category || '其他')}${log.note ? ` · ${esc(log.note)}` : ''}</div>
                    </div>
                  </div>
                  <div class="log-val-col">
                    <span class="log-amount">${valText}</span>
                    <button type="button" class="btn-quick neutral" style="padding:4px 8px;font-size:12px;" data-action="edit-log" data-log-id="${esc(log.id)}" data-id="${esc(item.id)}">编辑</button>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        ` : `
          <div style="text-align:center;padding:18px 8px;">
            <div style="font-size:28px;margin-bottom:6px;">🗓️</div>
            <p style="margin:0;font-size:13px;color:var(--text-tertiary);">${selDate === todayStr ? '今天还没有使用记录，点右上角 ⚡ 一键批量打卡吧！' : '这一天没有打卡记录。'}</p>
          </div>
        `}
      </section>
      </div>
    </main>
  `;
}

/**
 * 物品详情页（含周期订阅、大件估值折旧、回购同款、维护费、保修与月历）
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

  const extraPart = metrics.extraCostTotal > 0 ? ` + 维护 ${formatMoney(metrics.extraCostTotal)}` : '';
  const resalePart = metrics.resalePrice > 0 ? ` - 回血 ${formatMoney(metrics.resalePrice)}` : '';
  const priceLine = metrics.priceType === 'gift'
    ? `赠品 ¥0${extraPart}${metrics.netCost > 0 ? ` = 净 ${formatMoney(metrics.netCost)}` : ''}`
    : !metrics.hasKnownPrice
      ? `价格未知${extraPart}`
      : `原价 ${formatMoney(metrics.price, metrics.isPriceEstimate)}${extraPart}${resalePart}${(metrics.extraCostTotal > 0 || metrics.resalePrice > 0) ? ` = 净 ${formatMoney(metrics.netCost)}` : ''}`;

  return `
    <header class="top-bar">
      <div class="top-bar-row">
        <button type="button" class="top-bar-back" data-action="back-home">
          ${icon('chevronLeft', 20)} 返回
        </button>
        <span class="top-bar-center-title">${esc(item.name)}</span>
        <div style="display:flex;gap:8px;">
          <button type="button" class="icon-btn" data-action="repurchase-item" data-id="${esc(item.id)}" aria-label="回购同款" title="回购同款">${icon('copy', 16)}</button>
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

      <div class="${showUsageSection ? 'split-2col' : 'form-stack'}">
      <div class="form-stack">
      <section class="detail-hero">
        <div class="detail-hero-top">
          ${renderAvatar(item, 'detail-avatar')}
          <div style="flex:1;min-width:0;">
            <div style="font-size:20px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(item.name)}</div>
            ${renderStatusBadges(metrics)}
            <div class="item-sub" style="margin-top:6px;">
              <span>分类：${esc(item.category || '其他')}</span>
              ${item.location ? `<span>📍 ${esc(item.location)}</span>` : ''}
              <span>${esc(metrics.dateDisplayText)}</span>
            </div>
            <div class="item-sub" style="margin-top:3px;">
              <span>${priceLine}</span>
            </div>
          </div>
        </div>

        ${metrics.recurring ? `
          <div class="metric-box" style="${metrics.hasRecurringAlert ? 'background:var(--orange-soft);' : ''}">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
              <div>
                <div class="metric-box-label">${icon('repeat', 12)} ${esc(metrics.recurring.typeLabel)} · 月均 ${formatMoney(metrics.recurring.monthlyCost)}/月</div>
                <div style="font-size:15px;font-weight:700;margin-top:2px;">${esc(metrics.recurring.label)}</div>
              </div>
              ${item.status === 'active' ? `<button type="button" class="btn-quick solid" data-action="open-renew-cycle" data-id="${esc(item.id)}">${metrics.recurring.type === 'custom_days' ? '已更换' : '已续费'}</button>` : ''}
            </div>
          </div>
        ` : ''}

        ${metrics.valuation ? `
          <div class="metric-box">
            <div class="goal-bar-head" style="margin-bottom:5px;">
              <span style="font-weight:700;color:var(--text);">当前估算残值 ${formatMoney(metrics.valuation.currentValue)}</span>
              <span>${metrics.valuation.source === 'manual' ? '手动二手估值' : `按 ${metrics.valuation.lifeMonths} 个月线性折旧`} · 保值 ${metrics.valuation.retainPct}%</span>
            </div>
            <div class="goal-bar-track" style="height:6px;">
              <div class="goal-bar-fill done" style="width:${metrics.valuation.retainPct}%"></div>
            </div>
          </div>
        ` : ''}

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

        ${metrics.warranty ? `
          <div class="metric-box" style="${metrics.warranty.status === 'expiring' ? 'background:var(--orange-soft);' : ''}">
            <div class="metric-box-label" style="${metrics.warranty.status === 'expiring' ? 'color:var(--orange);' : ''}">${icon('shield', 12)} 质保 / 保修期</div>
            <div style="font-size:15px;font-weight:700;margin-top:2px;">${esc(metrics.warranty.label)}</div>
            <div class="metric-box-hint">保修截止：${esc(metrics.warranty.date)}</div>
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
              <button type="button" class="btn-secondary" data-action="open-log" data-id="${esc(item.id)}">自定义用量</button>
            ` : item.mode === 'duration' ? `
              <button type="button" class="btn-primary" style="flex:1;" data-action="open-log" data-id="${esc(item.id)}">记录时长</button>
              ${isTiming
                ? `<button type="button" class="btn-danger" data-action="stop-timer" data-id="${esc(item.id)}">${icon('stop', 14)} 结束计时</button>`
                : `<button type="button" class="btn-secondary" data-action="start-timer" data-id="${esc(item.id)}">${icon('play', 14)} 开始计时</button>`
              }
            ` : ''}
            <button type="button" class="btn-secondary" style="${item.mode === 'days' ? 'flex:1;' : ''}" data-action="open-finish" data-id="${esc(item.id)}">${icon('flag', 15)} 标记退役</button>
          ` : `
            <button type="button" class="btn-primary" style="flex:1;" data-action="repurchase-item" data-id="${esc(item.id)}">${icon('copy', 15)} 回购同款</button>
            <button type="button" class="btn-secondary" data-action="open-finish" data-id="${esc(item.id)}">改退役</button>
            <button type="button" class="btn-secondary" data-action="reopen-item" data-id="${esc(item.id)}">${icon('refresh', 15)} 重启</button>
          `}
        </div>
      </section>

      <section class="section-card">
        <div class="section-head">
          <h2 class="section-title">${icon('wrench', 15)} 维护 / 配件 / 续费记录 (${formatMoney(metrics.extraCostTotal)})</h2>
          <button type="button" class="btn-quick" data-action="open-add-extra-cost" data-id="${esc(item.id)}">${icon('plus', 14)} 追加费用</button>
        </div>
        ${metrics.extraCosts.length > 0 ? `
          <div class="log-list">
            ${metrics.extraCosts.map((ec) => `
              <div class="log-row">
                <div>
                  <div class="log-date">${esc(ec.note)}</div>
                  <div class="log-note">${esc(ec.date)}</div>
                </div>
                <div class="log-val-col">
                  <span class="log-amount" style="color:var(--orange);">+${formatMoney(ec.amount)}</span>
                  <button type="button" class="btn-quick danger" style="padding:4px 8px;font-size:12px;" data-action="delete-extra-cost" data-id="${esc(item.id)}" data-ec-id="${esc(ec.id)}">删</button>
                </div>
              </div>
            `).join('')}
          </div>
        ` : `
          <p style="margin:2px 0;font-size:12px;color:var(--text-tertiary);">如换电池、配镜头、换滤芯或周期续费均可记于此，自动并入总净成本。</p>
        `}
      </section>
      </div>

      ${showUsageSection ? `
        <div class="form-stack">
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
        </div>
      ` : ''}
      </div>
    </main>
  `;
}

/**
 * 纯 SVG 环形占比图
 */
function renderDonutChart(byCategory, totalNetCost) {
  const valid = byCategory.filter((c) => c.netCost > 0);
  if (valid.length === 0 || totalNetCost <= 0) {
    return '<p style="margin:0;color:var(--text-tertiary);font-size:13px;">暂无金额分布数据</p>';
  }

  const r = 48;
  const circ = 2 * Math.PI * r;
  let offset = 0;

  const slices = valid.slice(0, 7);
  if (valid.length > 7) {
    const rest = valid.slice(7).reduce((s, c) => s + c.netCost, 0);
    const restCount = valid.slice(7).reduce((s, c) => s + c.count, 0);
    slices.push({ category: '其他合并', netCost: rest, count: restCount });
  }

  const circles = slices.map((cat, idx) => {
    const ratio = cat.netCost / totalNetCost;
    const dash = Math.max(2, ratio * circ);
    const color = DONUT_COLORS[idx % DONUT_COLORS.length];
    const html = `<circle cx="63" cy="63" r="${r}" fill="none" stroke="${color}" stroke-width="16" stroke-dasharray="${dash.toFixed(2)} ${(circ - dash).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 63 63)" />`;
    offset += dash;
    return html;
  }).join('');

  const legend = slices.map((cat, idx) => {
    const pct = Math.round((cat.netCost / totalNetCost) * 100);
    const color = DONUT_COLORS[idx % DONUT_COLORS.length];
    return `
      <div class="legend-row">
        <span style="display:inline-flex;align-items:center;gap:6px;min-width:0;">
          <span class="legend-dot" style="background:${color};"></span>
          <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500;">${esc(cat.category)} (${cat.count})</span>
        </span>
        <span style="font-variant-numeric:tabular-nums;color:var(--text-secondary);white-space:nowrap;">${formatMoney(cat.netCost)} · ${pct}%</span>
      </div>
    `;
  }).join('');

  return `
    <div class="donut-wrap">
      <div class="donut-svg-box">
        <svg width="126" height="126" viewBox="0 0 126 126" aria-label="分类消费环形占比图">
          <circle cx="63" cy="63" r="${r}" fill="none" stroke="var(--bg-secondary)" stroke-width="16" />
          ${circles}
        </svg>
        <div class="donut-center">
          <span style="font-size:10px;color:var(--text-tertiary);">净投入</span>
          <span style="font-size:13px;font-weight:700;">${formatMoney(totalNetCost)}</span>
        </div>
      </div>
      <div class="donut-legend">${legend}</div>
    </div>
  `;
}

/**
 * 月度消费复盘视图（已按要求精简隐藏年度报告）
 */
function renderMonthReviewBody(state) {
  const review = computePeriodReview(
    state.items,
    state.logs,
    state.wishlist,
    'month',
    state.reviewYear,
    state.reviewMonth,
    getTodayStr(),
    { exactOnly: state.statsExactOnly }
  );

  return `
    <div class="period-nav">
      <button type="button" class="cal-nav-btn" data-action="review-prev" aria-label="上个月">${icon('chevronLeft', 16)}</button>
      <span style="font-size:16px;font-weight:700;min-width:130px;text-align:center;">${state.reviewYear} 年 ${state.reviewMonth} 月复盘</span>
      <button type="button" class="cal-nav-btn" data-action="review-next" aria-label="下个月">${icon('chevronRight', 16)}</button>
    </div>

    <section class="detail-hero">
      <div class="metrics-grid">
        <div class="metric-box">
          <div class="metric-box-label">本月净花费</div>
          <div class="metric-box-val" style="color:var(--blue);">${formatMoney(review.boughtNetCost)}</div>
          <div class="metric-box-hint">新购 ${review.boughtCount} 件${review.periodExtraCost > 0 ? ` · 维护 ${formatMoney(review.periodExtraCost)}` : ''}</div>
        </div>
        <div class="metric-box">
          <div class="metric-box-label">冷静拔草已省</div>
          <div class="metric-box-val" style="color:var(--green);">${formatMoney(review.savedMoney)}</div>
          <div class="metric-box-hint">放弃冲动购买 ${review.savedCount} 件${review.boughtResale > 0 ? ` · 回血 ${formatMoney(review.boughtResale)}` : ''}</div>
        </div>
      </div>

      ${(review.bestValueItem || review.dustyItem) ? `
        <div class="review-award-grid">
          ${review.bestValueItem ? `
            <div class="award-card" data-action="open-detail" data-id="${esc(review.bestValueItem.item.id)}">
              <span style="font-size:11px;color:var(--green);font-weight:700;">🏆 本月最值好物</span>
              <span style="font-weight:700;font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(review.bestValueItem.item.emoji || '')} ${esc(review.bestValueItem.item.name)}</span>
              <span style="font-size:12px;color:var(--text-tertiary);">日均 ${formatMoney(review.bestValueItem.metrics.dailyCost)}/天</span>
            </div>
          ` : ''}
          ${review.dustyItem ? `
            <div class="award-card" data-action="open-detail" data-id="${esc(review.dustyItem.item.id)}">
              <span style="font-size:11px;color:var(--orange);font-weight:700;">🕸️ 留意少用</span>
              <span style="font-weight:700;font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(review.dustyItem.item.emoji || '')} ${esc(review.dustyItem.item.name)}</span>
              <span style="font-size:12px;color:var(--text-tertiary);">${esc(review.dustyItem.metrics.activity.shortLabel)} · 净 ${formatMoney(review.dustyItem.metrics.netCost)}</span>
            </div>
          ` : ''}
        </div>
      ` : ''}
    </section>

    <section class="section-card">
      <h2 class="section-title">本月购入明细 (${review.boughtItems.length})</h2>
      ${review.boughtItems.length > 0 ? review.boughtItems.map(({ item, metrics }) => `
        <div class="rank-item" data-action="open-detail" data-id="${esc(item.id)}">
          <div style="display:flex;align-items:center;gap:10px;min-width:0;">
            <span style="font-size:20px;">${esc(item.emoji || '📦')}</span>
            <div style="min-width:0;">
              <div style="font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(item.name)}</div>
              <div style="font-size:12px;color:var(--text-tertiary);">${esc(metrics.dateDisplayText)} · ${esc(metrics.activity.shortLabel)}</div>
            </div>
          </div>
          <div style="text-align:right;white-space:nowrap;">
            <div style="font-weight:700;">${formatMoney(metrics.netCost, metrics.isPriceEstimate)}</div>
            <div style="font-size:11px;color:var(--text-tertiary);">${metrics.dailyCost !== null ? `${formatMoney(metrics.dailyCost)}/天` : ''}</div>
          </div>
        </div>
      `).join('') : `<p style="margin:0;color:var(--text-tertiary);font-size:13px;">本月暂无新购入记录。</p>`}
    </section>
  `;
}

/**
 * 统计看板页（精简为：全部总览 | 月度复盘 + 实物家底估值卡）
 */
export function renderStatsPage(state) {
  const stats = computeGlobalStats(state.items, state.logs, getTodayStr(), {
    exactOnly: state.statsExactOnly
  });
  const totalSavedAll = state.wishlist
    .filter((w) => w.status === 'dropped')
    .reduce((s, w) => s + Math.max(0, Number(w.price) || 0), 0);

  const distMeta = [
    { key: 'frequent', label: '经常使用', color: 'var(--green)' },
    { key: 'active', label: '活跃中', color: 'var(--blue)' },
    { key: 'low', label: '较少使用', color: 'var(--orange)' },
    { key: 'idle', label: '闲置吃灰', color: 'var(--red)' },
    { key: 'unstarted', label: '囤货未启', color: 'var(--purple)' },
    { key: 'retired', label: '已退役', color: 'var(--text-tertiary)' }
  ].filter((d) => (stats.activityDist[d.key] || 0) > 0);

  const av = stats.assetValuation;

  return `
    <header class="top-bar">
      <div class="top-bar-row">
        <h1 class="page-title">消费统计</h1>
      </div>
    </header>

    <main class="content">
      <div class="segmented">
        <button type="button" class="segmented-btn ${state.statsPeriod !== 'month' ? 'active' : ''}" data-action="set-stats-period" data-val="all">全部总览</button>
        <button type="button" class="segmented-btn ${state.statsPeriod === 'month' ? 'active' : ''}" data-action="set-stats-period" data-val="month">月度复盘</button>
      </div>

      <div class="toggle-row">
        <div>
          <div>仅统计精准记录</div>
          <div class="settings-desc" style="font-weight:400;">排除存量旧物、估算价、忘价与赠品（当前纳入 ${stats.totalCount}/${stats.allTotalCount} 件）</div>
        </div>
        <button type="button" class="switch-btn ${state.statsExactOnly ? 'on' : ''}" data-action="toggle-stats-exact" aria-label="仅统计精准记录">
          <span class="switch-knob"></span>
        </button>
      </div>

      ${state.statsPeriod === 'month' ? renderMonthReviewBody(state) : `
        <div class="bento-grid">
        <section class="detail-hero">
          <div class="metrics-grid">
            <div class="metric-box">
              <div class="metric-box-label">在役综合日均</div>
              <div class="metric-box-val" style="color:var(--blue);">${formatMoney(stats.activeDailyTotal)}<span class="cost-unit">/天</span></div>
              <div class="metric-box-hint">正在服役 ${stats.activeCount} 件${stats.monthlyRecurringTotal > 0 ? ` · 订阅 ${formatMoney(stats.monthlyRecurringTotal)}/月` : ''}</div>
            </div>
            <div class="metric-box">
              <div class="metric-box-label">全部净投入</div>
              <div class="metric-box-val">${formatMoney(stats.totalNetCost)}</div>
              <div class="metric-box-hint">${stats.totalExtraCost > 0 ? `含维护 ${formatMoney(stats.totalExtraCost)}` : (stats.totalResale > 0 ? `累计回血 ${formatMoney(stats.totalResale)}` : `共统计 ${stats.totalCount} 件`)}</div>
            </div>
          </div>
          ${totalSavedAll > 0 ? `
            <div style="font-size:12px;color:var(--green);font-weight:600;background:var(--green-soft);padding:8px 12px;border-radius:10px;">
              ✨ 冷静心愿单已累计帮你防剁手省下 ${formatMoney(totalSavedAll)}
            </div>
          ` : ''}
        </section>

        <section class="valuation-hero">
          <div style="display:flex;align-items:center;justify-content:space-between;">
            <span style="font-size:13px;font-weight:700;">💼 我的实物家底估值</span>
            <span class="badge badge-blue">已估值 ${av.valuedCount} 件大件</span>
          </div>
          ${av.valuedCount > 0 ? `
            <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;">
              <div>
                <div class="summary-label">当前估算残值</div>
                <div style="font-size:18px;font-weight:800;color:var(--green);">${formatMoney(av.currentTotal)}</div>
              </div>
              <div>
                <div class="summary-label">大件原始投入</div>
                <div style="font-size:16px;font-weight:700;">${formatMoney(av.originalTotal)}</div>
              </div>
              <div>
                <div class="summary-label">累计折旧折损</div>
                <div style="font-size:16px;font-weight:700;color:var(--orange);">${formatMoney(av.depreciationTotal)}</div>
              </div>
            </div>
          ` : `
            <p style="margin:0;font-size:12px;color:var(--text-secondary);">在手机、电脑、相机等大件的编辑页填上「预计寿命」或「手动二手估值」，即可在这里实时查看你家里在役大件大概还值多少钱。</p>
          `}
        </section>

        <section class="section-card">
          <h2 class="section-title">分类净花费占比</h2>
          ${renderDonutChart(stats.byCategory, stats.totalNetCost)}
        </section>

        ${distMeta.length > 0 ? `
          <section class="section-card">
            <h2 class="section-title">物品活跃度分布</h2>
            <div class="dist-bar">
              ${distMeta.map((d) => {
                const cnt = stats.activityDist[d.key];
                const w = Math.max(4, (cnt / Math.max(1, stats.totalCount)) * 100);
                return `<div style="width:${w.toFixed(1)}%;background:${d.color};"></div>`;
              }).join('')}
            </div>
            <div class="dist-legend">
              ${distMeta.map((d) => `
                <span class="dist-item"><span class="legend-dot" style="background:${d.color};"></span>${d.label} ${stats.activityDist[d.key]}件</span>
              `).join('')}
            </div>
          </section>
        ` : ''}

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
        </div>
      `}
    </main>
  `;
}

/**
 * 设置页（Supabase 云同步 + AI 本地配置 + 备份导出 + v5.3）
 */
export function renderSettingsPage(state) {
  const themeLabel = state.theme === 'light' ? '始终浅色' : state.theme === 'dark' ? '始终深色' : '跟随系统';
  const syncCfg = getSyncConfig();
  const aiCfg = getAIConfig();
  const aiPresetLabel = AI_PRESETS[aiCfg.provider]?.label || aiCfg.provider;

  return `
    <header class="top-bar">
      <div class="top-bar-row">
        <h1 class="page-title">设置与同步</h1>
      </div>
    </header>

    <main class="content">
      <section class="settings-group">
        <button type="button" class="settings-row" data-action="open-cloud-sync">
          <div class="settings-row-left">
            <span class="settings-icon" style="background:var(--blue-soft);color:var(--blue);">${icon('cloud', 18)}</span>
            <div>
              <div style="font-weight:600;">云同步</div>
              <div class="settings-desc">${isSyncConfigured(syncCfg) ? (syncCfg.lastSyncSummary || '已开启 · 点击同步') : '未配置'}</div>
            </div>
          </div>
          ${icon('chevronRight', 18)}
        </button>

        <button type="button" class="settings-row" data-action="open-ai-config">
          <div class="settings-row-left">
            <span class="settings-icon" style="background:var(--purple-soft);color:var(--purple);">${icon('sparkles', 18)}</span>
            <div>
              <div style="font-weight:600;">AI 一句话 / 拍照智能录入</div>
              <div class="settings-desc">${aiCfg.apiKey ? `已配置 ${esc(aiPresetLabel)}（Key 仅存本机）` : '当前使用免费离线速录 · 填个人 Key 解锁拍照识图'}</div>
            </div>
          </div>
          ${icon('chevronRight', 18)}
        </button>
      </section>

      <section class="settings-group">
        <button type="button" class="settings-row" data-action="export-backup">
          <div class="settings-row-left">
            <span class="settings-icon" style="background:var(--blue-soft);color:var(--blue);">${icon('download', 18)}</span>
            <div>
              <div style="font-weight:600;">导出 JSON 完整备份</div>
              <div class="settings-desc">含 ${state.items.length} 件物品、${state.logs.length} 条流水、${state.combos.length} 个套装与 ${state.wishlist.length} 条心愿</div>
            </div>
          </div>
          ${icon('chevronRight', 18)}
        </button>

        <button type="button" class="settings-row" data-action="export-csv">
          <div class="settings-row-left">
            <span class="settings-icon" style="background:var(--purple-soft);color:var(--purple);">${icon('table', 18)}</span>
            <div>
              <div style="font-weight:600;">导出 CSV 表格（Excel / Numbers）</div>
              <div class="settings-desc">含原价、配件维护费、保修期与日均单价</div>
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
              <div style="font-weight:600;">分类拖拽排序与管理</div>
              <div class="settings-desc">当前共 ${state.categories.length} 个小分类，可自由拖动排序或改名</div>
            </div>
          </div>
          ${icon('chevronRight', 18)}
        </button>

        <button type="button" class="settings-row" data-action="open-batch-combo">
          <div class="settings-row-left">
            <span class="settings-icon" style="background:var(--blue-soft);color:var(--blue);">${icon('zap', 18)}</span>
            <div>
              <div style="font-weight:600;">管理快捷套装与批量打卡</div>
              <div class="settings-desc">当前已配置 ${state.combos.length} 个固定套装</div>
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
              <div class="settings-desc">添加药品余量、面膜、旧大衣、耳机等 6 件示例物品</div>
            </div>
          </div>
          ${icon('chevronRight', 18)}
        </button>

        <button type="button" class="settings-row" data-action="force-refresh-app">
          <div class="settings-row-left">
            <span class="settings-icon" style="background:var(--green-soft);color:var(--green);">${icon('refresh', 18)}</span>
            <div>
              <div style="font-weight:600;">检查并刷新到最新版</div>
              <div class="settings-desc">当前版本 ${APP_VERSION} · 仅刷新网页缓存，不删除你的物品数据</div>
            </div>
          </div>
          ${icon('chevronRight', 18)}
        </button>
      </section>

      <p style="text-align:center;font-size:12px;color:var(--text-tertiary);margin:6px 0 0;">
        物尽其用 ${APP_VERSION} · 数据默认存本机，开启云同步后加密同步。
      </p>
    </main>
  `;
}

/**
 * 底部 4 Tab 导航栏（物品 | 足迹 | 统计 | 设置）
 */
export function renderTabBar(activeTab) {
  return `
    <nav class="tab-bar" aria-label="主导航">
      <button type="button" class="tab-btn ${activeTab === 'items' ? 'active' : ''}" data-action="switch-tab" data-tab="items">
        ${icon('box', 21)}
        <span>物品</span>
      </button>
      <button type="button" class="tab-btn ${activeTab === 'footprint' ? 'active' : ''}" data-action="switch-tab" data-tab="footprint">
        ${icon('footprint', 21)}
        <span>足迹</span>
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
