// 主应用控制器（v3.0：双列网格切换、分类长按排序、苹果 Emoji 常用库、CSV 导出、一键清缓存更新）
import {
  getAllData,
  saveItem,
  deleteItemWithLogs,
  saveLog,
  deleteLog,
  saveMeta,
  renameCategoryForItems,
  exportBackupJSON,
  exportCSVText,
  importBackupJSON,
  seedSampleData
} from './db.js';
import { computeItemMetrics, formatMoney, formatNum, formatDuration, formatClock, getTodayStr } from './calc.js';
import { getActiveTimer, startTimer, finishTimer } from './timer.js';
import {
  openItemFormModal,
  openLogModal,
  openFinishModal,
  openCategoriesModal,
  openInstallGuideModal,
  esc
} from './modals.js';
import {
  renderItemsPage,
  renderDetailPage,
  renderStatsPage,
  renderSettingsPage,
  renderTabBar
} from './views.js';

const now = new Date();
const state = {
  items: [],
  logs: [],
  categories: [],
  customEmojis: [],
  viewMode: 'list', // list | grid
  theme: 'auto',
  tab: 'items', // items | stats | settings
  selectedItemId: null,
  filterStatus: 'active',
  filterTag: 'all',
  filterCategory: '全部',
  searchQuery: '',
  sortBy: 'newest',
  statsExactOnly: false,
  calYear: now.getFullYear(),
  calMonth: now.getMonth() + 1,
  activeTimer: getActiveTimer()
};

const appEl = document.getElementById('app');
const toastRoot = document.getElementById('toast-root');
let toastTimer = null;
let clockIntervalId = null;

function applyTheme(theme) {
  if (theme === 'light' || theme === 'dark') {
    document.documentElement.setAttribute('data-theme', theme);
  } else {
    document.documentElement.removeAttribute('data-theme');
  }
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
  }, handler ? 5000 : 2600);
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
    onSave: async (cats) => {
      await saveMeta('categories', cats);
      await reloadData();
      showToast('分类顺序与名称已保存');
    }
  });
}

async function reloadData() {
  try {
    const data = await getAllData();
    state.items = data.items;
    state.logs = data.logs;
    state.categories = data.categories;
    state.customEmojis = data.customEmojis;
    state.viewMode = data.viewMode;
    state.theme = data.theme;
    state.activeTimer = getActiveTimer();
    applyTheme(state.theme);
    syncClockTicker();
    render();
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
  let html = '';
  if (state.selectedItemId) {
    html = renderDetailPage(state);
  } else if (state.tab === 'stats') {
    html = renderStatsPage(state);
  } else if (state.tab === 'settings') {
    html = renderSettingsPage(state);
  } else {
    html = renderItemsPage(state);
  }
  if (!state.selectedItemId) {
    html += renderTabBar(state.tab);
  }
  appEl.innerHTML = html;
  bindDynamicInputs();
}

function bindDynamicInputs() {
  const searchInput = document.getElementById('search-input');
  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      const pos = e.target.selectionStart;
      render();
      const next = document.getElementById('search-input');
      if (next) {
        next.focus();
        next.setSelectionRange(pos, pos);
      }
    });
  }

  const sortSelect = document.getElementById('sort-select');
  if (sortSelect) {
    sortSelect.addEventListener('change', (e) => {
      state.sortBy = e.target.value;
      render();
    });
  }

  // 长按首页任意分类胶囊直接弹出拖拽排序面板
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
        await reloadData();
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
            await reloadData();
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
          await reloadData();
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
          await reloadData();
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
      await reloadData();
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
      await reloadData();
      const updated = computeItemMetrics(item, state.logs);
      if (maybePromptDepletedFinish(item)) break;

      const hint = updated.consumable
        ? ` · 剩 ${formatNum(updated.consumable.remaining)} ${updated.unitLabel}`
        : (updated.unitCost !== null ? ` · 单${updated.unitLabel}降至 ${formatMoney(updated.unitCost, updated.isUnitEstimate)}` : '');
      const verb = updated.consumable ? `-${formatNum(amount)}` : `+${formatNum(amount)}`;
      showToast(`「${item.name}」${verb} ${updated.unitLabel}${hint}`, async () => {
        await deleteLog(saved.id);
        await reloadData();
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
          await reloadData();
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
          await reloadData();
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
          await reloadData();
          showToast('记录已更新');
        },
        onDelete: async (logId) => {
          await deleteLog(logId);
          await reloadData();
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
          await reloadData();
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
          await reloadData();
          showToast(`「${updatedItem.name}」已退役，最终成本已锁定`);
        }
      });
      break;
    }

    case 'reopen-item': {
      const item = state.items.find((i) => i.id === id);
      if (!item) return;
      await saveItem({ ...item, status: 'active', endDate: '', resalePrice: 0 });
      await reloadData();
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
      await reloadData();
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
      await reloadData();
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

// 启动加载
reloadData();
