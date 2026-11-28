// 跨刷新持久化计时器（基于 localStorage，切后台/重启页面不丢计时）

const STORAGE_KEY = 'item_cost_active_timer_v1';

export function getActiveTimer() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.itemId || !parsed.startedAt) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function startTimer(itemId) {
  const state = { itemId, startedAt: Date.now() };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  return state;
}

export function clearTimer() {
  localStorage.removeItem(STORAGE_KEY);
}

/**
 * 结束计时并返回持续毫秒与向上取整的分钟数（至少 1 分钟）
 */
export function finishTimer() {
  const current = getActiveTimer();
  if (!current) return null;
  const elapsedMs = Math.max(0, Date.now() - current.startedAt);
  const minutes = Math.max(1, Math.round(elapsedMs / 60000));
  clearTimer();
  return {
    itemId: current.itemId,
    startedAt: current.startedAt,
    elapsedMs,
    minutes
  };
}
