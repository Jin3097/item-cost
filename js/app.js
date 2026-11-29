// 主应用控制器（v5.3：4 Tab 含足迹页、Supabase 自动/手动云同步、AI 速录、周期续费/耗材更换、回购同款）
import {
  genId,
  getAllData,
  saveItem,
  deleteItemWithLogs,
  saveLog,
  deleteLog,
  saveMeta,
  recordDeletedIds,
  getLocalSnapshot,
  applySyncedSnapshot,
  renameCategoryForItems,
  exportBackupJSON,
  exportCSVText,
  importBackupJSON,
  seedSampleData
} from './db.js';
import { computeItemMetrics, formatMoney, formatNum, formatDuration, formatClock, getTodayStr } from './calc.js';
import { getActiveTimer, startTimer, finishTimer } from './timer.js';
import { getSyncConfig, isSyncConfigured, syncWithCloud } from './sync.js';
import {
  openItemFormModal,
  openLogModal,
  openFinishModal,
  openCategoriesModal,
  openInstallGuideModal,
  esc
} from './modals.js';
import {
  openExtraCostModal,
  openWishFormModal,
  openBatchComboModal
} from './modals_v4.js';
import {
  openCloudSyncModal,
  openAIConfigModal,
  openRenewCycleModal
} from './modals_v5.js';
import {
  renderSidebar,
  renderItemsPage,
  renderItemsListContent,
  renderFootprintPage,
  renderDetailPage,
  renderStatsPage,
  renderSettingsPage,
  renderTabBar
} from './views.js';

const now = new Date();
const todayInit = getTodayStr(now);
const state = {
  items: [],
  logs: [],
  categories: [],
  customEmojis: [],
  combos: [],
  wishlist: [],
  viewMode: 'list',
  theme: 'auto',
  tab: 'items', // items | footprint | stats | settings
  selectedItemId: null,
  filterStatus: 'active',
  filterTag: 'all',
  filterCategory: '全部',
  searchQuery: '',
  sortBy: 'newest',
  statsPeriod: 'all', // all | month
  reviewYear: now.getFullYear(),
  reviewMonth: now.getMonth() + 1,
  statsExactOnly: false,
  footprintDate: todayInit,
  fpYear: now.getFullYear(),
  fpMonth: now.getMonth() + 1,
  calYear: now.getFullYear(),
  calMonth: now.getMonth() + 1,
  activeTimer: getActiveTimer(),
  syncBusy: false
};

const appEl = document.getElementById('app');
const toastRoot = document.getElementById('toast-root');
let toastTimer = null;
let clockIntervalId = null;
let autoSyncTimer = null;

function applyTheme(theme) {
  try {
    localStorage.setItem('item_cost_theme_v1', theme || 'auto');
  } catch {}
  if (theme === 'light' || theme === 'dark') {
    document.documentElement.setAttribute('data-theme', theme);
  } else {
    document.documentElement.removeAttribute('data-theme');
  }
  const sysDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const isDark = theme === 'dark' || (theme === 'auto' && sysDark);
  const bg = isDark ? '#000000' : '#F2F2F7';
  const barBg = isDark ? '#000000' : (window.innerWidth < 768 ? '#007AFF' : '#F2F2F7');
  document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
  document.documentElement.style.backgroundColor = bg;
  const metaTheme = document.getElementById('meta-theme-color');
  if (metaTheme) metaTheme.setAttribute('content', barBg);
}

if (window.matchMedia) {
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
    if (state.theme === 'auto') applyTheme('auto');
  });
}

function showToast(message, actionBtn = null) {
  clearTimeout(toastTimer);
  const label = typeof actionBtn === 'function' ? '撤销' : actionBtn?.label;
  const handler = typeof actionBtn === 'function' ? actionBtn : actionBtn?.onClick;
  toastRoot.innerHTML = `
    <div class="toast-pill">
      <span>${esc(message)}</span>
      ${handler ? `<button type="button" class="toast-undo" id="toast-action-btn">${esc(label)}</button>` : ''}
    </div>
  `;
  if (handler) {
    document.getElementById('toast-action-btn')?.addEventListener('click', async () => {
      clearTimeout(toastTimer);
      toastRoot.innerHTML = '';
      await handler();
    });
  }
  toastTimer = setTimeout(() => {
    toastRoot.innerHTML = '';
  }, handler ? 5500 : 2600);
}

function syncClockTicker() {
  if (state.activeTimer && !clockIntervalId) {
    clockIntervalId = setInterval(() => {
      if (!state.activeTimer) {
        clearInterval(clockIntervalId);
        clockIntervalId = null;
        return;
      }
      const elapsed = Date.now() - state.activeTimer.startedAt;
      const text = formatClock(elapsed);
      document.querySelectorAll('[data-timer-clock]').forEach((el) => {
        el.textContent = text;
      });
    }, 1000);
  } else if (!state.activeTimer && clockIntervalId) {
    clearInterval(clockIntervalId);
    clockIntervalId = null;
  }
}

function triggerDownload(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

async function performCloudSync(cfg = getSyncConfig(), mode = 'merge', silent = false) {
  if (state.syncBusy || !isSyncConfigured(cfg)) return;
  if (!navigator.onLine) {
    if (!silent) showToast('当前处于离线状态，联网后再试同步');
    return;
  }
  state.syncBusy = true;
  if (!silent) render();
  try {
    const localSnap = await getLocalSnapshot();
    const res = await syncWithCloud(localSnap, cfg, mode);
    if (res.finalSnap) {
      await applySyncedSnapshot(res.finalSnap);
    }
    await reloadData(false);
    if (!silent) showToast(res.summary);
  } catch (err) {
    if (!silent) throw err;
    console.warn('Silent auto-sync skipped:', err?.message);
  } finally {
    state.syncBusy = false;
    render();
  }
}

function scheduleAutoSync() {
  const cfg = getSyncConfig();
  if (!cfg.autoSync || !isSyncConfigured(cfg)) return;
  clearTimeout(autoSyncTimer);
  autoSyncTimer = setTimeout(() => {
    performCloudSync(getSyncConfig(), 'merge', true).catch(() => {});
  }, 3000);
}

function getAllCategoryCounts() {
  const counts = {};
  for (const it of state.items) {
    const c = it.category || '其他';
    counts[c] = (counts[c] || 0) + 1;
  }
  return counts;
}

function openCategoryManager() {
  openCategoriesModal({
    categories: state.categories,
    itemCounts: getAllCategoryCounts(),
    onRename: async (oldName, newName) => {
      await renameCategoryForItems(oldName, newName);
      if (state.filterCategory === oldName) {
        state.filterCategory = newName;
      }
    },
    onChange: async (cats) => {
      if (state.filterCategory !== '全部' && !cats.includes(state.filterCategory)) {
        state.filterCategory = '全部';
      }
      await saveMeta('categories', cats);
      await reloadData(true);
    }
  });
}

async function reloadData(triggerSync = false) {
  try {
    const data = await getAllData();
    state.items = data.items;
    state.logs = data.logs;
    state.categories = data.categories;
    state.customEmojis = data.customEmojis;
    state.combos = data.combos;
    state.wishlist = data.wishlist;
    state.viewMode = data.viewMode;
    state.theme = data.theme;
    state.activeTimer = getActiveTimer();
    applyTheme(state.theme);
    syncClockTicker();
    render();
    if (triggerSync) scheduleAutoSync();
  } catch (err) {
    console.error('Load data failed:', err);
    appEl.innerHTML = `
      <div class="content">
        <div class="empty-state">
          <div class="empty-emoji">⚠️</div>
          <h3 class="empty-title">本地存储初始化失败</h3>
          <p class="empty-sub">请确认当前不是禁止本地数据库的无痕浏览模式（错误：${esc(err?.message || '未知错误')}）。</p>
        </div>
      </div>
    `;
  }
}

function render() {
  let mainHtml = '';
  if (state.selectedItemId) {
    mainHtml = renderDetailPage(state);
  } else if (state.tab === 'footprint') {
    mainHtml = renderFootprintPage(state);
  } else if (state.tab === 'stats') {
    mainHtml = renderStatsPage(state);
  } else if (state.tab === 'settings') {
    mainHtml = renderSettingsPage(state);
  } else {
    mainHtml = renderItemsPage(state);
  }
  const sidebarHtml = renderSidebar(state);
  const tabHtml = !state.selectedItemId ? renderTabBar(state.tab) : '';
  appEl.innerHTML = `<div class="app-layout">${sidebarHtml}<div class="app-main">${mainHtml}</div></div>${tabHtml}`;
  bindDynamicInputs();
}

function bindDynamicInputs() {
  const searchInput = document.getElementById('search-input');
  if (searchInput) {
    let isComposing = false;
    const applySearch = (val) => {
      state.searchQuery = val;
      const listContainer = document.getElementById('items-list-container');
      if (listContainer) {
        listContainer.innerHTML = renderItemsListContent(state);
      }
    };
    searchInput.addEventListener('compositionstart', () => {
      isComposing = true;
    });
    searchInput.addEventListener('compositionend', (e) => {
      isComposing = false;
      applySearch(e.target.value);
    });
    searchInput.addEventListener('input', (e) => {
      if (isComposing || e.isComposing) return;
      applySearch(e.target.value);
    });
    searchInput.addEventListener('search', (e) => {
      applySearch(e.target.value);
    });
  }

  const sortSelect = document.getElementById('sort-select');
  if (sortSelect) {
    sortSelect.addEventListener('change', (e) => {
      state.sortBy = e.target.value;
      render();
    });
  }

  const catBar = document.getElementById('category-chip-bar');
  if (catBar) {
    let pressTimer = null;
    catBar.addEventListener('pointerdown', (e) => {
      if (!e.target.closest('[data-cat-chip]')) return;
      pressTimer = setTimeout(() => {
        pressTimer = null;
        openCategoryManager();
      }, 520);
    });
    const cancelPress = () => {
      if (pressTimer) {
        clearTimeout(pressTimer);
        pressTimer = null;
      }
    };
    catBar.addEventListener('pointerup', cancelPress);
    catBar.addEventListener('pointercancel', cancelPress);
    catBar.addEventListener('pointermove', cancelPress);
  }

  const importInput = document.getElementById('import-backup-input');
  if (importInput) {
    importInput.addEventListener('change', async () => {
      const file = importInput.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const replace = confirm('点击“确定”将覆盖现有数据；点击“取消”则合并到现有数据中。');
        const res = await importBackupJSON(text, replace ? 'replace' : 'merge');
        await reloadData(true);
        showToast(`恢复成功：导入 ${res.items} 件物品、${res.logs} 条记录`);
      } catch (err) {
        alert(err.message || '导入失败，请确认文件为本应用导出的 JSON');
      } finally {
        importInput.value = '';
      }
    });
  }
}

function maybePromptDepletedFinish(item) {
  const metrics = computeItemMetrics(item, state.logs);
  if (item.status === 'active' && metrics.consumable?.isDepleted) {
    showToast(`「${item.name}」余量已归 0！`, {
      label: '立即退役结算',
      onClick: () => {
        openFinishModal({
          item,
          metrics,
          onSave: async (updatedItem) => {
            await saveItem(updatedItem);
            await reloadData(true);
            showToast(`「${updatedItem.name}」已退役，最终日均已锁定`);
          }
        });
      }
    });
    return true;
  }
  return false;
}

// 统一事件委托
appEl.addEventListener('click', async (e) => {
  const target = e.target.closest('[data-action]');
  if (!target) return;
  const action = target.dataset.action;
  const id = target.dataset.id;

  switch (action) {
    case 'switch-tab':
      state.tab = target.dataset.tab;
      state.selectedItemId = null;
      render();
      window.scrollTo(0, 0);
      break;

    case 'back-home':
      state.selectedItemId = null;
      render();
      window.scrollTo(0, 0);
      break;

    case 'open-detail':
      state.selectedItemId = id;
      state.calYear = new Date().getFullYear();
      state.calMonth = new Date().getMonth() + 1;
      render();
      window.scrollTo(0, 0);
      break;

    case 'toggle-view-mode': {
      const nextMode = state.viewMode === 'grid' ? 'list' : 'grid';
      state.viewMode = nextMode;
      await saveMeta('viewMode', nextMode);
      render();
      break;
    }

    case 'set-status':
      state.filterStatus = target.dataset.val;
      render();
      break;

    case 'set-tag':
      state.filterTag = target.dataset.val;
      render();
      break;

    case 'quick-filter-tag':
      state.filterStatus = 'active';
      state.filterCategory = '全部';
      state.filterTag = target.dataset.val;
      if (target.dataset.val === 'expiry') state.sortBy = 'expiry_asc';
      render();
      break;

    case 'set-category':
      state.filterCategory = target.dataset.val;
      render();
      break;

    case 'toggle-stats-exact':
      state.statsExactOnly = !state.statsExactOnly;
      render();
      break;

    case 'set-stats-period':
      state.statsPeriod = target.dataset.val;
      render();
      break;

    case 'review-prev':
      state.reviewMonth -= 1;
      if (state.reviewMonth < 1) {
        state.reviewMonth = 12;
        state.reviewYear -= 1;
      }
      render();
      break;

    case 'review-next':
      state.reviewMonth += 1;
      if (state.reviewMonth > 12) {
        state.reviewMonth = 1;
        state.reviewYear += 1;
      }
      render();
      break;

    case 'fp-prev-month':
      state.fpMonth -= 1;
      if (state.fpMonth < 1) {
        state.fpMonth = 12;
        state.fpYear -= 1;
      }
      render();
      break;

    case 'fp-next-month':
      state.fpMonth += 1;
      if (state.fpMonth > 12) {
        state.fpMonth = 1;
        state.fpYear += 1;
      }
      render();
      break;

    case 'fp-pick-day':
      state.footprintDate = target.dataset.date;
      render();
      break;

    case 'fp-go-today': {
      const d = new Date();
      state.footprintDate = getTodayStr(d);
      state.fpYear = d.getFullYear();
      state.fpMonth = d.getMonth() + 1;
      render();
      break;
    }

    case 'open-cloud-sync':
      openCloudSyncModal({
        onRunSync: async (cfg, mode) => {
          await performCloudSync(cfg, mode, false);
        }
      });
      break;

    case 'quick-cloud-sync':
      try {
        await performCloudSync(getSyncConfig(), 'merge', false);
      } catch (err) {
        showToast(err.message || '云端同步失败');
      }
      break;

    case 'open-ai-config':
      openAIConfigModal({
        onSaved: () => {
          render();
          showToast('AI 识别配置已保存到本机');
        }
      });
      break;

    case 'open-renew-cycle': {
      const item = state.items.find((i) => i.id === id);
      if (!item) return;
      const metrics = computeItemMetrics(item, state.logs);
      if (!metrics.recurring) return;
      openRenewCycleModal({
        item,
        metrics,
        onConfirm: async ({ fee, date, nextDueDate, note }) => {
          const nextExtras = fee > 0
            ? [{ id: genId('ec'), date, amount: fee, note }, ...(Array.isArray(item.extraCosts) ? item.extraCosts : [])]
            : (Array.isArray(item.extraCosts) ? item.extraCosts : []);
          await saveItem({ ...item, nextDueDate, extraCosts: nextExtras });
          await reloadData(true);
          showToast(`已顺延至 ${nextDueDate}${fee > 0 ? `，并计入 ${formatMoney(fee)}` : ''}`);
        }
      });
      break;
    }

    case 'repurchase-item': {
      const src = state.items.find((i) => i.id === id);
      if (!src) return;
      const today = getTodayStr();
      const prefill = {
        name: src.name,
        price: src.price,
        priceType: src.priceType || 'exact',
        category: src.category,
        location: src.location || '',
        mode: src.mode,
        unit: src.unit,
        totalQuantity: src.totalQuantity || 0,
        defaultStep: src.defaultStep || 1,
        initialUsage: 0,
        targetCost: src.targetCost || 0,
        datePrecision: 'exact',
        purchaseDate: today,
        startDate: today,
        expiryDate: '',
        paoMonths: src.paoMonths || 0,
        warrantyDate: '',
        recurringType: src.recurringType || 'none',
        recurringDays: src.recurringDays || 0,
        recurringFee: src.recurringFee || '',
        lifeMonths: src.lifeMonths || 0,
        manualValue: '',
        emoji: src.emoji || '📦',
        photo: src.photo || '',
        note: src.note || ''
      };
      openItemFormModal({
        prefill,
        categories: state.categories,
        customEmojis: state.customEmojis,
        onSaveCustomEmojis: async (list) => {
          state.customEmojis = list;
          await saveMeta('customEmojis', list);
        },
        onSave: async (payload) => {
          await saveItem(payload);
          state.selectedItemId = null;
          state.tab = 'items';
          state.filterStatus = 'active';
          await reloadData(true);
          showToast(`已回购建档「${payload.name}」`);
        }
      });
      break;
    }

    case 'open-batch-combo':
      openBatchComboModal({
        items: state.items,
        combos: state.combos,
        onSaveCombos: async (nextCombos) => {
          const oldIds = new Set(state.combos.map((c) => c.id));
          const newIds = new Set(nextCombos.map((c) => c.id));
          const removed = Array.from(oldIds).filter((cid) => !newIds.has(cid));
          if (removed.length > 0) await recordDeletedIds(removed);
          state.combos = nextCombos.map((c) => ({ ...c, updatedAt: c.updatedAt || Date.now() }));
          await saveMeta('combos', state.combos);
          render();
          scheduleAutoSync();
        },
        onRunBatch: async (entries, dateStr, noteLabel) => {
          const createdIds = [];
          for (const en of entries) {
            const saved = await saveLog({
              itemId: en.itemId,
              date: dateStr,
              amount: en.amount,
              note: noteLabel
            });
            createdIds.push(saved.id);
          }
          await reloadData(true);
          showToast(`${noteLabel}完成：已记录 ${createdIds.length} 件物品`, {
            label: '全部撤销',
            onClick: async () => {
              for (const lid of createdIds) {
                await deleteLog(lid);
              }
              await reloadData(true);
              showToast(`已撤销刚才批量打卡的 ${createdIds.length} 条记录`);
            }
          });
        }
      });
      break;

    case 'open-add-extra-cost': {
      const item = state.items.find((i) => i.id === id);
      if (!item) return;
      openExtraCostModal({
        item,
        onSave: async (ec) => {
          const nextExtras = [ec, ...(Array.isArray(item.extraCosts) ? item.extraCosts : [])];
          await saveItem({ ...item, extraCosts: nextExtras });
          await reloadData(true);
          showToast(`已追加维护费 +${formatMoney(ec.amount)} 并重算成本`);
        }
      });
      break;
    }

    case 'delete-extra-cost': {
      const item = state.items.find((i) => i.id === id);
      const ecId = target.dataset.ecId;
      if (!item || !ecId) return;
      if (!confirm('确定删除这笔维护/配件费吗？')) return;
      const nextExtras = (item.extraCosts || []).filter((c) => c.id !== ecId);
      await saveItem({ ...item, extraCosts: nextExtras });
      await reloadData(true);
      showToast('已删除该笔维护费');
      break;
    }

    case 'open-add-wish':
      openWishFormModal({
        categories: state.categories,
        onSave: async (wish) => {
          const next = [{ ...wish, updatedAt: Date.now() }, ...state.wishlist];
          await saveMeta('wishlist', next);
          state.filterStatus = 'wishlist';
          await reloadData(true);
          showToast(`已将「${wish.name}」加入心愿单，冷静 ${wish.coolDays} 天`);
        }
      });
      break;

    case 'edit-wish': {
      const wish = state.wishlist.find((w) => w.id === id);
      if (!wish) return;
      openWishFormModal({
        wish,
        categories: state.categories,
        onSave: async (updated) => {
          const next = state.wishlist.map((w) => (w.id === updated.id ? { ...updated, updatedAt: Date.now() } : w));
          await saveMeta('wishlist', next);
          await reloadData(true);
          showToast('心愿已更新');
        }
      });
      break;
    }

    case 'drop-wish': {
      const wish = state.wishlist.find((w) => w.id === id);
      if (!wish) return;
      const next = state.wishlist.map((w) => (w.id === id ? { ...w, status: 'dropped', resolvedDate: getTodayStr(), updatedAt: Date.now() } : w));
      await saveMeta('wishlist', next);
      await reloadData(true);
      showToast(`太棒了！成功拔草「${wish.name}」，省下 ${formatMoney(wish.price)}`);
      break;
    }

    case 'buy-wish': {
      const wish = state.wishlist.find((w) => w.id === id);
      if (!wish) return;
      const mode = wish.expectedUnit === '天' ? 'days' : (wish.expectedUnit === '小时' ? 'duration' : 'count');
      const today = getTodayStr();
      await saveItem({
        name: wish.name,
        price: wish.price,
        priceType: 'exact',
        category: wish.category || state.categories[0] || '其他',
        location: '',
        mode,
        unit: mode === 'count' ? (wish.expectedUnit || '次') : (mode === 'duration' ? '小时' : '天'),
        totalQuantity: 0,
        defaultStep: 1,
        initialUsage: 0,
        targetCost: wish.expectedUses > 0 && wish.price > 0 ? Number((wish.price / wish.expectedUses).toFixed(2)) : 0,
        datePrecision: 'exact',
        purchaseDate: today,
        startDate: today,
        fuzzyDate: '',
        expiryDate: '',
        paoMonths: 0,
        warrantyDate: '',
        recurringType: 'none',
        recurringDays: 0,
        nextDueDate: '',
        recurringFee: '',
        lifeMonths: 0,
        manualValue: '',
        extraCosts: [],
        emoji: wish.emoji || '📦',
        photo: '',
        note: wish.reason ? `心愿单转入：${wish.reason}` : '从心愿单转入',
        status: 'active',
        resalePrice: 0,
        endDate: ''
      });
      const nextWishes = state.wishlist.map((w) => (w.id === id ? { ...w, status: 'bought', resolvedDate: today, updatedAt: Date.now() } : w));
      await saveMeta('wishlist', nextWishes);
      state.filterStatus = 'active';
      await reloadData(true);
      showToast(`「${wish.name}」已转为正式在役物品！`);
      break;
    }

    case 'delete-wish': {
      const wish = state.wishlist.find((w) => w.id === id);
      if (!wish) return;
      if (!confirm(`确定删除心愿「${wish.name}」吗？`)) return;
      const next = state.wishlist.filter((w) => w.id !== id);
      await recordDeletedIds([id]);
      await saveMeta('wishlist', next);
      await reloadData(true);
      showToast('已删除该条心愿');
      break;
    }

    case 'open-add-item':
      openItemFormModal({
        categories: state.categories,
        customEmojis: state.customEmojis,
        onSaveCustomEmojis: async (list) => {
          state.customEmojis = list;
          await saveMeta('customEmojis', list);
        },
        onSave: async (payload) => {
          await saveItem(payload);
          await reloadData(true);
          showToast(`已添加「${payload.name}」`);
        }
      });
      break;

    case 'edit-item': {
      const item = state.items.find((i) => i.id === id);
      if (!item) return;
      openItemFormModal({
        item,
        categories: state.categories,
        customEmojis: state.customEmojis,
        onSaveCustomEmojis: async (list) => {
          state.customEmojis = list;
          await saveMeta('customEmojis', list);
        },
        onSave: async (payload) => {
          await saveItem(payload);
          await reloadData(true);
          showToast('物品信息已更新');
        }
      });
      break;
    }

    case 'delete-item': {
      const item = state.items.find((i) => i.id === id);
      if (!item) return;
      if (!confirm(`确定删除「${item.name}」及其所有使用记录吗？此操作不可恢复。`)) return;
      if (state.activeTimer?.itemId === id) {
        finishTimer();
      }
      await deleteItemWithLogs(id);
      state.selectedItemId = null;
      await reloadData(true);
      showToast(`已删除「${item.name}」`);
      break;
    }

    case 'quick-plus': {
      const item = state.items.find((i) => i.id === id);
      if (!item) return;
      const before = computeItemMetrics(item, state.logs);
      const step = before.defaultStep || 1;
      const amount = before.consumable
        ? Math.min(step, Math.max(0.1, before.consumable.remaining))
        : step;
      const saved = await saveLog({ itemId: item.id, date: getTodayStr(), amount, note: '' });
      await reloadData(true);
      const updated = computeItemMetrics(item, state.logs);
      if (maybePromptDepletedFinish(item)) break;

      const hint = updated.consumable
        ? ` · 剩 ${formatNum(updated.consumable.remaining)} ${updated.unitLabel}`
        : (updated.unitCost !== null ? ` · 单${updated.unitLabel}降至 ${formatMoney(updated.unitCost, updated.isUnitEstimate)}` : '');
      const verb = updated.consumable ? `-${formatNum(amount)}` : `+${formatNum(amount)}`;
      showToast(`「${item.name}」${verb} ${updated.unitLabel}${hint}`, async () => {
        await deleteLog(saved.id);
        await reloadData(true);
        showToast('已撤销刚才的记录');
      });
      break;
    }

    case 'open-log': {
      const item = state.items.find((i) => i.id === id);
      if (!item) return;
      openLogModal({
        item,
        onSave: async (logData) => {
          await saveLog(logData);
          await reloadData(true);
          if (!maybePromptDepletedFinish(item)) {
            showToast(item.mode === 'duration' ? `已记录 ${formatDuration(logData.amount)}` : `已记录 ${formatNum(logData.amount)} ${item.unit || '次'}`);
          }
        }
      });
      break;
    }

    case 'cal-pick-day': {
      const item = state.items.find((i) => i.id === id);
      const dateStr = target.dataset.date;
      if (!item || !dateStr) return;
      openLogModal({
        item,
        defaultDate: dateStr,
        onSave: async (logData) => {
          await saveLog(logData);
          await reloadData(true);
          if (!maybePromptDepletedFinish(item)) {
            showToast(`已记录 ${dateStr} 的使用`);
          }
        }
      });
      break;
    }

    case 'edit-log': {
      const item = state.items.find((i) => i.id === id);
      const log = state.logs.find((l) => l.id === target.dataset.logId);
      if (!item || !log) return;
      openLogModal({
        item,
        log,
        onSave: async (logData) => {
          await saveLog(logData);
          await reloadData(true);
          showToast('记录已更新');
        },
        onDelete: async (logId) => {
          await deleteLog(logId);
          await reloadData(true);
          showToast('已删除该条记录');
        }
      });
      break;
    }

    case 'start-timer': {
      const item = state.items.find((i) => i.id === id);
      if (!item) return;
      if (state.activeTimer && state.activeTimer.itemId !== id) {
        const running = state.items.find((i) => i.id === state.activeTimer.itemId);
        if (!confirm(`「${running?.name || '另一件物品'}」正在计时中，要切换为给「${item.name}」计时吗？（原计时不会入账）`)) {
          return;
        }
      }
      state.activeTimer = startTimer(id);
      syncClockTicker();
      render();
      showToast(`开始为「${item.name}」计时`);
      break;
    }

    case 'stop-timer': {
      const res = finishTimer();
      state.activeTimer = null;
      syncClockTicker();
      render();
      if (!res) return;
      const item = state.items.find((i) => i.id === res.itemId);
      if (!item) return;
      openLogModal({
        item,
        defaultDate: getTodayStr(),
        defaultAmount: res.minutes,
        onSave: async (logData) => {
          await saveLog(logData);
          await reloadData(true);
          showToast(`计时已入账：${formatDuration(logData.amount)}`);
        }
      });
      break;
    }

    case 'open-finish': {
      const item = state.items.find((i) => i.id === id);
      if (!item) return;
      const metrics = computeItemMetrics(item, state.logs);
      openFinishModal({
        item,
        metrics,
        onSave: async (updatedItem) => {
          await saveItem(updatedItem);
          await reloadData(true);
          showToast(`「${updatedItem.name}」已退役，最终成本已锁定`);
        }
      });
      break;
    }

    case 'reopen-item': {
      const item = state.items.find((i) => i.id === id);
      if (!item) return;
      await saveItem({ ...item, status: 'active', endDate: '', resalePrice: 0 });
      await reloadData(true);
      showToast(`「${item.name}」已重新启用`);
      break;
    }

    case 'cal-prev':
      state.calMonth -= 1;
      if (state.calMonth < 1) {
        state.calMonth = 12;
        state.calYear -= 1;
      }
      render();
      break;

    case 'cal-next':
      state.calMonth += 1;
      if (state.calMonth > 12) {
        state.calMonth = 1;
        state.calYear += 1;
      }
      render();
      break;

    case 'export-backup': {
      const json = await exportBackupJSON();
      triggerDownload(json, `物尽其用备份_${getTodayStr()}.json`, 'application/json;charset=utf-8');
      showToast('JSON 备份文件已开始下载');
      break;
    }

    case 'export-csv': {
      const csv = await exportCSVText();
      triggerDownload(csv, `物尽其用账单_${getTodayStr()}.csv`, 'text/csv;charset=utf-8');
      showToast('CSV 表格已开始下载（支持 Excel / Numbers）');
      break;
    }

    case 'manage-categories':
      openCategoryManager();
      break;

    case 'cycle-theme': {
      const order = ['auto', 'light', 'dark'];
      const next = order[(order.indexOf(state.theme) + 1) % order.length];
      await saveMeta('theme', next);
      await reloadData(false);
      break;
    }

    case 'open-install-guide':
      openInstallGuideModal();
      break;

    case 'seed-sample':
      await seedSampleData();
      state.tab = 'items';
      state.filterStatus = 'active';
      state.filterTag = 'all';
      state.filterCategory = '全部';
      await reloadData(true);
      showToast('已载入 6 件演示物品');
      break;

    case 'force-refresh-app': {
      try {
        if ('caches' in window) {
          const keys = await caches.keys();
          await Promise.all(keys.map((k) => caches.delete(k)));
        }
        if ('serviceWorker' in navigator) {
          const regs = await navigator.serviceWorker.getRegistrations();
          await Promise.all(regs.map((r) => r.unregister()));
        }
      } catch {}
      showToast('缓存已清理，正在刷新到最新版…');
      setTimeout(() => location.reload(), 450);
      break;
    }
  }
});

// 注册离线 Service Worker
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

// 启动加载 + 可选静默自动云同步
reloadData(false).then(() => {
  const cfg = getSyncConfig();
  if (cfg.autoSync && isSyncConfigured(cfg) && navigator.onLine) {
    performCloudSync(cfg, 'merge', true).catch(() => {});
  }
});
