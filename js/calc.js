// 核心成本、余量、保质期、旧物估算与活跃度计算引擎（纯函数，无 DOM 依赖）

/**
 * 获取本地日期字符串 YYYY-MM-DD
 */
export function getTodayStr(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * 将 YYYY-MM-DD 安全转为 UTC 午夜时间戳，避免时区与夏令时误差
 */
export function parseDateUTC(dateStr) {
  if (!dateStr || typeof dateStr !== 'string') return NaN;
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return NaN;
  return Date.UTC(parts[0], parts[1] - 1, parts[2]);
}

/**
 * 计算两个日期字符串之间相差的天数 (end - start)
 */
export function diffDays(startStr, endStr) {
  const s = parseDateUTC(startStr);
  const e = parseDateUTC(endStr);
  if (Number.isNaN(s) || Number.isNaN(e)) return 0;
  return Math.round((e - s) / 86400000);
}

/**
 * 日期加上若干个月（用于开封后保质月数 PAO 推算与周期续费）
 */
export function addMonths(dateStr, months) {
  if (!dateStr || !months) return null;
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
  const d = new Date(Date.UTC(parts[0], parts[1] - 1 + Number(months), parts[2]));
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * 日期加上若干天（用于自定义周期耗材更换推算）
 */
export function addDays(dateStr, days) {
  if (!dateStr || !days) return null;
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + Number(days)));
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * 按周期类型推算下一次续费/更换日期
 */
export function advanceRecurringDate(baseDate, recurringType, recurringDays = 0) {
  if (!baseDate || !recurringType || recurringType === 'none') return null;
  if (recurringType === 'monthly') return addMonths(baseDate, 1);
  if (recurringType === 'quarterly') return addMonths(baseDate, 3);
  if (recurringType === 'yearly') return addMonths(baseDate, 12);
  if (recurringType === 'custom_days' && Number(recurringDays) > 0) {
    return addDays(baseDate, Number(recurringDays));
  }
  return null;
}

/**
 * 格式化金额
 */
export function formatMoney(val, isEstimate = false) {
  if (val === null || val === undefined || Number.isNaN(val) || !Number.isFinite(val)) {
    return '—';
  }
  const prefix = isEstimate ? '约 ¥' : '¥';
  if (val >= 10000) return `${prefix}${val.toFixed(0)}`;
  if (val >= 100) return `${prefix}${val.toFixed(1)}`;
  return `${prefix}${val.toFixed(2)}`;
}

/**
 * 格式化数量（避免浮点尾巴）
 */
export function formatNum(val) {
  const n = Number(val) || 0;
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(2)));
}

/**
 * 格式化时长（分钟 -> 友好中文）
 */
export function formatDuration(minutes) {
  const mins = Math.round(Number(minutes) || 0);
  if (mins <= 0) return '0 分钟';
  if (mins < 60) return `${mins} 分钟`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m === 0 ? `${h} 小时` : `${h} 小时 ${m} 分`;
}

/**
 * 格式化秒表时钟 HH:MM:SS
 */
export function formatClock(elapsedMs) {
  const totalSec = Math.max(0, Math.floor(elapsedMs / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

/**
 * 解析三档购买日期精度
 */
export function resolveItemDate(item) {
  const precision = item.datePrecision || 'exact';
  if (precision === 'unknown') {
    return {
      precision: 'unknown',
      effectiveStart: null,
      displayText: '日期未知',
      isDateEstimate: false
    };
  }
  if (precision === 'year') {
    const y = String(item.fuzzyDate || '').slice(0, 4);
    if (/^\d{4}$/.test(y)) {
      return {
        precision: 'year',
        effectiveStart: `${y}-07-01`,
        displayText: `约 ${y}年`,
        isDateEstimate: true
      };
    }
  }
  if (precision === 'month') {
    const ym = String(item.fuzzyDate || '').slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(ym)) {
      const [y, m] = ym.split('-');
      return {
        precision: 'month',
        effectiveStart: `${ym}-15`,
        displayText: `约 ${y}年${Number(m)}月`,
        isDateEstimate: true
      };
    }
  }
  const exactStart = item.startDate || item.purchaseDate || null;
  return {
    precision: 'exact',
    effectiveStart: exactStart,
    displayText: item.purchaseDate || exactStart || '日期未知',
    isDateEstimate: false
  };
}

/**
 * 计算单件物品的多维度成本、消耗余量、保质期与智能活跃度状态
 */
export function computeItemMetrics(item, allLogs = [], todayStr = getTodayStr()) {
  // 1. 价格、四档价格类型与追加维护/配件费（全成本合并）
  const priceType = item.priceType || 'exact'; // exact | estimate | unknown | gift
  const hasKnownPrice = priceType !== 'unknown';
  const rawPrice = priceType === 'gift' ? 0 : (hasKnownPrice ? Math.max(0, Number(item.price) || 0) : null);
  const extraCosts = Array.isArray(item.extraCosts) ? item.extraCosts : [];
  const extraCostTotal = extraCosts.reduce((s, c) => s + Math.max(0, Number(c.amount) || 0), 0);
  const resalePrice = item.status === 'sold' ? Math.max(0, Number(item.resalePrice) || 0) : 0;
  const totalInvested = hasKnownPrice ? rawPrice + extraCostTotal : null;
  const netCost = hasKnownPrice ? Math.max(0, totalInvested - resalePrice) : null;
  const isPriceEstimate = priceType === 'estimate';

  // 2. 日期精度与持有天数
  const dateInfo = resolveItemDate(item);
  const effectiveStart = dateInfo.effectiveStart;
  const effectiveEnd = item.status === 'active' ? todayStr : (item.endDate || todayStr);
  let notStarted = false;
  let holdingDays = null;

  if (effectiveStart) {
    const rawDiff = diffDays(effectiveStart, effectiveEnd);
    notStarted = item.status === 'active' && rawDiff < 0;
    holdingDays = notStarted ? 0 : Math.max(1, rawDiff + 1);
  }

  // 3. 使用流水与建档前历史已用基数
  const itemLogs = allLogs.filter((l) => l.itemId === item.id);
  const logCount = itemLogs.length;
  const logAmount = itemLogs.reduce((sum, l) => sum + (Number(l.amount) || 0), 0);
  const initialUsage = item.mode === 'days' ? 0 : Math.max(0, Number(item.initialUsage) || 0);
  const totalAmount = Number((initialUsage + logAmount).toFixed(2));
  const hasInitialUsage = initialUsage > 0;

  const uniqueDates = new Set(itemLogs.map((l) => l.date));
  const usedDays = uniqueDates.size;

  let lastUsedDate = null;
  const recentDates = new Set();
  let recentAmount = 0;
  for (const l of itemLogs) {
    if (!l.date) continue;
    if (!lastUsedDate || l.date > lastUsedDate) {
      lastUsedDate = l.date;
    }
    const ago = diffDays(l.date, todayStr);
    if (ago >= 0 && ago <= 30) {
      recentDates.add(l.date);
      recentAmount += Number(l.amount) || 0;
    }
  }
  const daysSinceLast = lastUsedDate ? diffDays(lastUsedDate, todayStr) : null;
  const recentUsedDays = recentDates.size;

  // 4. 成本计算
  const isDailyEstimate = dateInfo.isDateEstimate || isPriceEstimate;
  const isUnitEstimate = isPriceEstimate || hasInitialUsage;

  const dailyCost = (hasKnownPrice && holdingDays !== null && holdingDays > 0)
    ? netCost / holdingDays
    : null;
  const usedDayCost = (hasKnownPrice && usedDays > 0)
    ? netCost / usedDays
    : null;

  let unitCost = null;
  let unitLabel = '';
  let totalHours = 0;

  if (item.mode === 'count') {
    unitLabel = item.unit || '次';
    unitCost = (hasKnownPrice && totalAmount > 0) ? netCost / totalAmount : null;
  } else if (item.mode === 'duration') {
    unitLabel = '小时';
    totalHours = totalAmount / 60;
    unitCost = (hasKnownPrice && totalHours > 0) ? netCost / totalHours : null;
  }

  // 5. 定量消耗品余量（融入按次模式）
  const totalQuantity = item.mode === 'count' ? Math.max(0, Number(item.totalQuantity) || 0) : 0;
  const defaultStep = item.mode === 'count'
    ? (Number(item.defaultStep) > 0 ? Number(item.defaultStep) : 1)
    : 1;
  let consumable = null;
  if (totalQuantity > 0) {
    const remaining = Math.max(0, Number((totalQuantity - totalAmount).toFixed(2)));
    const remainPct = Math.max(0, Math.min(100, Math.round((remaining / totalQuantity) * 100)));
    const usedPct = Math.max(0, Math.min(100, Math.round((Math.min(totalAmount, totalQuantity) / totalQuantity) * 100)));
    consumable = {
      totalQuantity,
      defaultStep,
      remaining,
      remainPct,
      usedPct,
      isDepleted: remaining <= 0,
      isLowStock: remaining > 0 && remainPct <= 15,
      baseUnitPrice: hasKnownPrice ? netCost / totalQuantity : null
    };
  }

  // 6. 保质期与开封保质月数 (PAO)
  const rawExpiry = (item.expiryDate || '').trim() || null;
  const paoMonths = Math.max(0, Math.round(Number(item.paoMonths) || 0));
  const paoExpiry = (paoMonths > 0 && effectiveStart && !notStarted)
    ? addMonths(effectiveStart, paoMonths)
    : null;

  let effectiveExpiry = null;
  let expirySource = null;
  if (rawExpiry && paoExpiry) {
    if (diffDays(rawExpiry, paoExpiry) >= 0) {
      effectiveExpiry = rawExpiry;
      expirySource = 'date';
    } else {
      effectiveExpiry = paoExpiry;
      expirySource = 'pao';
    }
  } else if (rawExpiry) {
    effectiveExpiry = rawExpiry;
    expirySource = 'date';
  } else if (paoExpiry) {
    effectiveExpiry = paoExpiry;
    expirySource = 'pao';
  }

  let expiry = null;
  if (effectiveExpiry) {
    const daysLeft = diffDays(todayStr, effectiveExpiry);
    let status = 'ok';
    let label = `保质期至 ${effectiveExpiry}`;
    let badgeCls = 'badge-gray';
    if (daysLeft < 0) {
      status = 'expired';
      label = `已过期 ${Math.abs(daysLeft)} 天`;
      badgeCls = 'badge-red';
    } else if (daysLeft === 0) {
      status = 'expiring';
      label = '注意保质期 · 今日到期';
      badgeCls = 'badge-orange';
    } else if (daysLeft <= 30) {
      status = 'expiring';
      label = `注意保质期 · 剩 ${daysLeft} 天`;
      badgeCls = 'badge-orange';
    }
    expiry = {
      date: effectiveExpiry,
      source: expirySource,
      paoMonths,
      daysLeft,
      status, // ok | expiring | expired
      label,
      badgeCls
    };
  }

  // 7. 智能 5 档活跃度状态 + 已退役
  let activity;
  if (item.status !== 'active') {
    const reasonMap = { used_up: '已用完', sold: '已转卖', broken: '已报废' };
    activity = {
      code: 'retired',
      label: `已退役 · ${reasonMap[item.status] || '结项'}`,
      shortLabel: '已退役',
      badgeCls: item.status === 'used_up' ? 'badge-green' : item.status === 'sold' ? 'badge-purple' : 'badge-gray'
    };
  } else if (notStarted) {
    activity = { code: 'unstarted', label: '囤货未启', shortLabel: '囤货未启', badgeCls: 'badge-purple' };
  } else if (item.mode === 'days') {
    activity = { code: 'active', label: '活跃中', shortLabel: '活跃中', badgeCls: 'badge-blue' };
  } else {
    const isFrequent = daysSinceLast !== null && daysSinceLast <= 7 && (
      recentUsedDays >= 8
      || (item.mode === 'count' && recentAmount >= 10)
      || (item.mode === 'duration' && recentAmount >= 600)
    );
    const isActive = daysSinceLast !== null && daysSinceLast <= 14 && (
      recentUsedDays >= 3 || (holdingDays !== null && holdingDays <= 14)
    );
    const isFreshNoLog = lastUsedDate === null && holdingDays !== null && holdingDays <= 14;
    const isLow = daysSinceLast !== null && daysSinceLast <= 30;

    if (isFrequent) {
      activity = { code: 'frequent', label: '经常使用', shortLabel: '经常使用', badgeCls: 'badge-green' };
    } else if (isActive || isFreshNoLog) {
      activity = { code: 'active', label: '活跃中', shortLabel: '活跃中', badgeCls: 'badge-blue' };
    } else if (isLow) {
      activity = { code: 'low', label: '较少使用', shortLabel: '较少使用', badgeCls: 'badge-orange' };
    } else {
      activity = { code: 'idle', label: '闲置吃灰', shortLabel: '闲置吃灰', badgeCls: 'badge-red' };
    }
  }

  // 8. 存量旧物判定
  const isLegacy = dateInfo.precision !== 'exact' || priceType !== 'exact' || hasInitialUsage;

  // 9. 回本目标进度
  let goal = null;
  const targetCost = Number(item.targetCost) || 0;
  if (targetCost > 0 && hasKnownPrice && netCost > 0) {
    if (item.mode === 'count') {
      const needed = Math.ceil(netCost / targetCost);
      const remain = Math.max(0, Number((needed - totalAmount).toFixed(1)));
      const progress = Math.min(100, Math.round((totalAmount / needed) * 100));
      goal = {
        reached: totalAmount >= needed,
        progress,
        label: `目标 ${formatMoney(targetCost)}/${unitLabel}`,
        remainText: remain <= 0 ? '已回本' : `还差 ${formatNum(remain)} ${unitLabel}`
      };
    } else if (item.mode === 'duration') {
      const neededHours = netCost / targetCost;
      const remainHours = Math.max(0, neededHours - totalHours);
      const progress = Math.min(100, Math.round((totalHours / neededHours) * 100));
      goal = {
        reached: totalHours >= neededHours,
        progress,
        label: `目标 ${formatMoney(targetCost)}/小时`,
        remainText: remainHours <= 0 ? '已回本' : `还差 ${remainHours.toFixed(1)} 小时`
      };
    } else if (holdingDays !== null) {
      const neededDays = Math.ceil(netCost / targetCost);
      const remainDays = Math.max(0, neededDays - holdingDays);
      const progress = Math.min(100, Math.round((holdingDays / neededDays) * 100));
      goal = {
        reached: holdingDays >= neededDays,
        progress,
        label: `目标 ${formatMoney(targetCost)}/天`,
        remainText: remainDays === 0 ? '已回本' : `还差 ${remainDays} 天`
      };
    }
  }

  // 10. 成本色标
  let tone = 'normal';
  if (priceType === 'gift') {
    tone = 'good';
  } else if (goal) {
    tone = goal.reached ? 'good' : (goal.progress < 25 && (holdingDays || 0) > 14 ? 'high' : 'normal');
  } else if (dailyCost !== null) {
    if (dailyCost <= 1 || (unitCost !== null && unitCost <= 2)) {
      tone = 'good';
    } else if (dailyCost >= 20 && (holdingDays || 0) >= 7) {
      tone = 'high';
    }
  } else if (unitCost !== null) {
    if (unitCost <= 2) tone = 'good';
  }

  // 是否存在保质期预警（仅在役物品提醒）
  const hasExpiryAlert = item.status === 'active' && Boolean(expiry && (expiry.status === 'expiring' || expiry.status === 'expired'));

  // 11. 保修期 / 质保到期提醒（到期前 30 天内温和提醒，过期静默标注已过保）
  const rawWarranty = (item.warrantyDate || '').trim() || null;
  let warranty = null;
  if (rawWarranty) {
    const wDaysLeft = diffDays(todayStr, rawWarranty);
    if (wDaysLeft < 0) {
      warranty = { date: rawWarranty, daysLeft: wDaysLeft, status: 'expired', label: '已过保', badgeCls: 'badge-gray' };
    } else if (wDaysLeft === 0) {
      warranty = { date: rawWarranty, daysLeft: 0, status: 'expiring', label: '保修今日到期', badgeCls: 'badge-orange' };
    } else if (wDaysLeft <= 30) {
      warranty = { date: rawWarranty, daysLeft: wDaysLeft, status: 'expiring', label: `保修将到期 · 剩 ${wDaysLeft} 天`, badgeCls: 'badge-orange' };
    } else {
      warranty = { date: rawWarranty, daysLeft: wDaysLeft, status: 'ok', label: `保修至 ${rawWarranty}`, badgeCls: 'badge-blue' };
    }
  }
  const hasWarrantyAlert = item.status === 'active' && warranty?.status === 'expiring';

  // 12. 周期性订阅 / 定期耗材更换提醒（借鉴 Renewlet）
  const recurringType = item.recurringType || 'none';
  const recurringDays = Math.max(0, Math.round(Number(item.recurringDays) || 0));
  let recurring = null;
  if (recurringType !== 'none') {
    const typeLabelMap = {
      monthly: '按月续费',
      quarterly: '按季续费',
      yearly: '按年续费',
      custom_days: `每 ${recurringDays || 30} 天更换`
    };
    const nextDueDate = (item.nextDueDate || '').trim()
      || advanceRecurringDate(effectiveStart || todayStr, recurringType, recurringDays || 30);
    const fee = item.recurringFee !== undefined && item.recurringFee !== '' && item.recurringFee !== null
      ? Math.max(0, Number(item.recurringFee) || 0)
      : (hasKnownPrice ? rawPrice : 0);
    let monthlyCost = 0;
    if (recurringType === 'monthly') monthlyCost = fee;
    else if (recurringType === 'quarterly') monthlyCost = fee / 3;
    else if (recurringType === 'yearly') monthlyCost = fee / 12;
    else if (recurringType === 'custom_days') monthlyCost = fee * (30.4 / Math.max(1, recurringDays || 30));

    const rDaysLeft = nextDueDate ? diffDays(todayStr, nextDueDate) : null;
    let rStatus = 'ok';
    let rLabel = nextDueDate ? `下次 ${nextDueDate}` : typeLabelMap[recurringType];
    let rBadgeCls = 'badge-blue';
    if (rDaysLeft !== null) {
      if (rDaysLeft < 0) {
        rStatus = 'overdue';
        rLabel = `周期已逾期 ${Math.abs(rDaysLeft)} 天`;
        rBadgeCls = 'badge-red';
      } else if (rDaysLeft === 0) {
        rStatus = 'due_soon';
        rLabel = '今日到期/需更换';
        rBadgeCls = 'badge-orange';
      } else if (rDaysLeft <= 7) {
        rStatus = 'due_soon';
        rLabel = `${recurringType === 'custom_days' ? '即将更换' : '即将续费'} · 剩 ${rDaysLeft} 天`;
        rBadgeCls = 'badge-orange';
      }
    }
    recurring = {
      type: recurringType,
      typeLabel: typeLabelMap[recurringType] || '周期项',
      days: recurringDays,
      fee,
      monthlyCost,
      nextDueDate,
      daysLeft: rDaysLeft,
      status: rStatus,
      label: rLabel,
      badgeCls: rBadgeCls
    };
  }
  const hasRecurringAlert = item.status === 'active' && Boolean(recurring && (recurring.status === 'due_soon' || recurring.status === 'overdue'));

  // 13. 大件轻折旧估值（借鉴 worthbase / xiwu）
  const lifeMonths = Math.max(0, Math.round(Number(item.lifeMonths) || 0));
  const hasManualVal = item.manualValue !== '' && item.manualValue !== null && item.manualValue !== undefined && !Number.isNaN(Number(item.manualValue));
  let valuation = null;
  if (item.status === 'active' && (hasManualVal || (lifeMonths > 0 && hasKnownPrice && (rawPrice || 0) > 0 && holdingDays !== null))) {
    const baseOrig = hasKnownPrice ? (rawPrice || 0) : 0;
    let currentValue = 0;
    let source = 'linear';
    if (hasManualVal) {
      currentValue = Math.max(0, Number(item.manualValue));
      source = 'manual';
    } else {
      const ratio = Math.max(0, 1 - holdingDays / (lifeMonths * 30.4));
      currentValue = Number((baseOrig * ratio).toFixed(2));
      source = 'linear';
    }
    const depreciation = Math.max(0, Number((baseOrig - currentValue).toFixed(2)));
    const retainPct = baseOrig > 0 ? Math.min(100, Math.max(0, Math.round((currentValue / baseOrig) * 100))) : 0;
    valuation = {
      source,
      lifeMonths,
      originalPrice: baseOrig,
      currentValue,
      depreciation,
      retainPct
    };
  }

  return {
    priceType,
    hasKnownPrice,
    price: rawPrice,
    extraCosts,
    extraCostTotal,
    totalInvested,
    resalePrice,
    netCost,
    isPriceEstimate,
    datePrecision: dateInfo.precision,
    dateDisplayText: dateInfo.displayText,
    isDateEstimate: dateInfo.isDateEstimate,
    isDailyEstimate,
    isUnitEstimate,
    effectiveStart,
    effectiveEnd,
    notStarted,
    holdingDays,
    dailyCost,
    usedDays,
    usedDayCost,
    logCount,
    logAmount,
    initialUsage,
    hasInitialUsage,
    totalAmount,
    totalHours,
    unitCost,
    unitLabel,
    lastUsedDate,
    daysSinceLast,
    recentUsedDays,
    consumable,
    defaultStep,
    expiry,
    hasExpiryAlert,
    warranty,
    hasWarrantyAlert,
    recurring,
    hasRecurringAlert,
    valuation,
    activity,
    isLegacy,
    goal,
    tone
  };
}

/**
 * 计算心愿单模拟成本与冷静期倒计时
 */
export function computeWishMetrics(wish, todayStr = getTodayStr()) {
  const price = Math.max(0, Number(wish.price) || 0);
  const expectedUses = Math.max(0, Number(wish.expectedUses) || 0);
  const expectedUnit = wish.expectedUnit || '次';
  const simulatedUnitCost = expectedUses > 0 ? price / expectedUses : null;
  const createdDate = wish.createdDate || getTodayStr(new Date(wish.createdAt || Date.now()));
  const coolDays = Math.max(0, Math.round(Number(wish.coolDays) || 0));
  const passedDays = Math.max(0, diffDays(createdDate, todayStr));
  const remainCoolDays = Math.max(0, coolDays - passedDays);
  return {
    price,
    expectedUses,
    expectedUnit,
    simulatedUnitCost,
    createdDate,
    coolDays,
    passedDays,
    remainCoolDays,
    coolDone: remainCoolDays === 0
  };
}

/**
 * 构建某年某月的日历打卡聚合数据
 */
export function buildMonthCalendar(itemLogs, year, month) {
  const firstDay = new Date(year, month - 1, 1);
  const startWeekday = firstDay.getDay();
  const daysInMonth = new Date(year, month, 0).getDate();
  const prefix = `${year}-${String(month).padStart(2, '0')}-`;

  const dayMap = new Map();
  for (const log of itemLogs) {
    if (!log.date || !log.date.startsWith(prefix)) continue;
    const prev = dayMap.get(log.date) || { total: 0, count: 0, logs: [] };
    prev.total = Number((prev.total + (Number(log.amount) || 0)).toFixed(2));
    prev.count += 1;
    prev.logs.push(log);
    dayMap.set(log.date, prev);
  }

  const cells = [];
  for (let i = 0; i < startWeekday; i++) {
    cells.push({ empty: true });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${prefix}${String(d).padStart(2, '0')}`;
    const info = dayMap.get(dateStr) || null;
    cells.push({
      empty: false,
      day: d,
      dateStr,
      total: info ? info.total : 0,
      logCount: info ? info.count : 0,
      logs: info ? info.logs : []
    });
  }
  return cells;
}

/**
 * 计算全局统计看板与预警汇总
 * @param {Array} items
 * @param {Array} allLogs
 * @param {string} todayStr
 * @param {{ exactOnly?: boolean }} options
 */
export function computeGlobalStats(items, allLogs, todayStr = getTodayStr(), options = {}) {
  const allEnriched = items.map((item) => ({
    item,
    metrics: computeItemMetrics(item, allLogs, todayStr)
  }));

  // 预警统计始终基于全部在役物品
  const allActive = allEnriched.filter((e) => e.item.status === 'active');
  const expiryAlertCount = allActive.filter((e) => e.metrics.hasExpiryAlert).length;
  const expiredCount = allActive.filter((e) => e.metrics.expiry?.status === 'expired').length;
  const idleCount = allActive.filter((e) => e.metrics.activity.code === 'idle').length;
  const lowOrIdleCount = allActive.filter((e) => e.metrics.activity.code === 'idle' || e.metrics.activity.code === 'low').length;
  const legacyCount = allActive.filter((e) => e.metrics.isLegacy).length;

  // 统计口径筛选（是否仅看精准记录）
  const enriched = options.exactOnly
    ? allEnriched.filter((e) => !e.metrics.isLegacy)
    : allEnriched;

  const active = enriched.filter((e) => e.item.status === 'active');
  const finished = enriched.filter((e) => e.item.status !== 'active');

  const totalPurchase = enriched.reduce((s, e) => s + (e.metrics.price || 0), 0);
  const totalNetCost = enriched.reduce((s, e) => s + (e.metrics.netCost || 0), 0);
  const totalResale = enriched.reduce((s, e) => s + (e.metrics.resalePrice || 0), 0);

  // 仅累加有有效持有日均的在役物品（忘记日期/忘记价格不拉偏）
  const activeDailyTotal = active.reduce((s, e) => s + (e.metrics.dailyCost || 0), 0);

  const catMap = new Map();
  for (const e of enriched) {
    const cat = e.item.category || '其他';
    const prev = catMap.get(cat) || { category: cat, netCost: 0, count: 0, dailyCost: 0 };
    prev.netCost += e.metrics.netCost || 0;
    prev.count += 1;
    if (e.item.status === 'active') {
      prev.dailyCost += e.metrics.dailyCost || 0;
    }
    catMap.set(cat, prev);
  }
  const byCategory = Array.from(catMap.values()).sort((a, b) => b.netCost - a.netCost);

  const withDaily = enriched.filter((e) => e.metrics.dailyCost !== null && (e.metrics.netCost || 0) > 0);
  const bestValue = [...withDaily].sort((a, b) => a.metrics.dailyCost - b.metrics.dailyCost).slice(0, 5);
  const highestDaily = [...withDaily].sort((a, b) => b.metrics.dailyCost - a.metrics.dailyCost).slice(0, 5);

  // 各活跃度状态数量分布（供状态分布条使用）
  const activityDist = {
    frequent: 0,
    active: 0,
    low: 0,
    idle: 0,
    unstarted: 0,
    retired: 0
  };
  for (const e of enriched) {
    const code = e.metrics.activity?.code;
    if (code && Object.prototype.hasOwnProperty.call(activityDist, code)) {
      activityDist[code] += 1;
    }
  }

  // 实物家底估值汇总（仅汇总在役且启用了估值/折旧的物品）
  const valuedActive = active.filter((e) => Boolean(e.metrics.valuation));
  const assetValuation = {
    valuedCount: valuedActive.length,
    originalTotal: valuedActive.reduce((s, e) => s + e.metrics.valuation.originalPrice, 0),
    currentTotal: valuedActive.reduce((s, e) => s + e.metrics.valuation.currentValue, 0),
    depreciationTotal: valuedActive.reduce((s, e) => s + e.metrics.valuation.depreciation, 0)
  };
  const monthlyRecurringTotal = active.reduce((s, e) => s + (e.metrics.recurring?.monthlyCost || 0), 0);

  return {
    totalCount: enriched.length,
    allTotalCount: allEnriched.length,
    activeCount: active.length,
    allActiveCount: allActive.length,
    finishedCount: finished.length,
    allFinishedCount: allEnriched.length - allActive.length,
    totalPurchase,
    totalExtraCost: enriched.reduce((s, e) => s + (e.metrics.extraCostTotal || 0), 0),
    totalNetCost,
    totalResale,
    activeDailyTotal,
    monthlyRecurringTotal,
    assetValuation,
    expiryAlertCount,
    expiredCount,
    warrantyAlertCount: allActive.filter((e) => e.metrics.hasWarrantyAlert).length,
    recurringAlertCount: allActive.filter((e) => e.metrics.hasRecurringAlert).length,
    idleCount,
    lowOrIdleCount,
    legacyCount,
    activityDist,
    byCategory,
    bestValue,
    highestDaily,
    finishedList: finished.sort((a, b) => (b.metrics.effectiveEnd || '').localeCompare(a.metrics.effectiveEnd || ''))
  };
}

/**
 * 构建全局按月足迹日历（用于「足迹」Tab，统计每天使用了多少条/多少件）
 */
export function buildGlobalMonthFootprint(allLogs, year, month) {
  const firstDay = new Date(year, month - 1, 1);
  const startWeekday = firstDay.getDay();
  const daysInMonth = new Date(year, month, 0).getDate();
  const prefix = `${year}-${String(month).padStart(2, '0')}-`;

  const dayMap = new Map();
  for (const log of allLogs) {
    if (!log.date || !log.date.startsWith(prefix)) continue;
    const prev = dayMap.get(log.date) || { itemIds: new Set(), count: 0 };
    prev.itemIds.add(log.itemId);
    prev.count += 1;
    dayMap.set(log.date, prev);
  }

  const cells = [];
  for (let i = 0; i < startWeekday; i++) cells.push({ empty: true });
  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${prefix}${String(d).padStart(2, '0')}`;
    const info = dayMap.get(dateStr);
    cells.push({
      empty: false,
      day: d,
      dateStr,
      itemCount: info ? info.itemIds.size : 0,
      logCount: info ? info.count : 0
    });
  }
  return cells;
}

/**
 * 获取指定日期的全局使用足迹明细
 */
export function buildFootprintDay(items, allLogs, dateStr) {
  const itemMap = new Map(items.map((i) => [i.id, i]));
  const dayLogs = allLogs
    .filter((l) => l.date === dateStr && itemMap.has(l.itemId))
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  const uniqueItems = new Set(dayLogs.map((l) => l.itemId));
  let totalMinutes = 0;
  let totalCountEntries = 0;
  const entries = dayLogs.map((log) => {
    const item = itemMap.get(log.itemId);
    if (item.mode === 'duration') totalMinutes += Number(log.amount) || 0;
    else totalCountEntries += 1;
    return { log, item };
  });
  return {
    dateStr,
    uniqueItemCount: uniqueItems.size,
    logCount: entries.length,
    totalMinutes,
    totalCountEntries,
    entries
  };
}

/**
 * 计算年度 / 月度消费复盘报告数据（含 1-12 月柱状数据、真香王、吃灰王、冷静拔草省钱统计）
 */
export function computePeriodReview(items, allLogs, wishlist = [], periodType = 'year', year = new Date().getFullYear(), month = new Date().getMonth() + 1, todayStr = getTodayStr(), options = {}) {
  const yearPrefix = `${year}-`;
  const monthPrefix = `${year}-${String(month).padStart(2, '0')}-`;
  const matchDate = (dateStr) => {
    if (!dateStr) return false;
    return periodType === 'year' ? dateStr.startsWith(yearPrefix) : dateStr.startsWith(monthPrefix);
  };

  let enriched = items.map((item) => ({
    item,
    metrics: computeItemMetrics(item, allLogs, todayStr)
  }));
  if (options.exactOnly) {
    enriched = enriched.filter((e) => !e.metrics.isLegacy);
  }

  // 归属到该年/月新购的物品（以 purchaseDate 或模糊起始日为准）
  const boughtItems = enriched.filter(({ item, metrics }) => {
    const refDate = item.datePrecision === 'exact' ? (item.purchaseDate || metrics.effectiveStart) : metrics.effectiveStart;
    return matchDate(refDate);
  }).sort((a, b) => (b.metrics.netCost || 0) - (a.metrics.netCost || 0));

  const boughtCount = boughtItems.length;
  const boughtPurchase = boughtItems.reduce((s, e) => s + (e.metrics.price || 0), 0);
  const boughtResale = boughtItems.reduce((s, e) => s + (e.metrics.resalePrice || 0), 0);

  // 该年/月发生的配件维护费（按维护记录自身日期统计）
  let periodExtraCost = 0;
  const monthlySpend = Array.from({ length: 12 }, (_, idx) => ({ month: idx + 1, spend: 0, count: 0 }));

  for (const { item, metrics } of boughtItems) {
    const refDate = item.datePrecision === 'exact' ? (item.purchaseDate || metrics.effectiveStart) : metrics.effectiveStart;
    if (periodType === 'year' && refDate && refDate.startsWith(yearPrefix)) {
      const mIdx = Number(refDate.slice(5, 7)) - 1;
      if (mIdx >= 0 && mIdx < 12) {
        monthlySpend[mIdx].spend += Math.max(0, (metrics.price || 0) - (metrics.resalePrice || 0));
        monthlySpend[mIdx].count += 1;
      }
    }
  }

  for (const { metrics } of enriched) {
    for (const ec of metrics.extraCosts || []) {
      const amt = Math.max(0, Number(ec.amount) || 0);
      if (matchDate(ec.date)) {
        periodExtraCost += amt;
        if (periodType === 'year' && ec.date && ec.date.startsWith(yearPrefix)) {
          const mIdx = Number(ec.date.slice(5, 7)) - 1;
          if (mIdx >= 0 && mIdx < 12) {
            monthlySpend[mIdx].spend += amt;
          }
        }
      }
    }
  }

  const boughtNetCost = Math.max(0, boughtPurchase - boughtResale) + periodExtraCost;

  // 冷静期成功拔草省钱统计
  const droppedWishes = (wishlist || []).filter((w) => w.status === 'dropped' && matchDate(w.resolvedDate || w.createdDate));
  const savedCount = droppedWishes.length;
  const savedMoney = droppedWishes.reduce((s, w) => s + Math.max(0, Number(w.price) || 0), 0);

  // 复盘三冠王（优先从本期新购中评，若本期无数据则为空）
  const pricedBought = boughtItems.filter((e) => e.metrics.dailyCost !== null && (e.metrics.netCost || 0) > 0);
  const bestValueItem = pricedBought.length > 0
    ? [...pricedBought].sort((a, b) => a.metrics.dailyCost - b.metrics.dailyCost)[0]
    : null;
  const dustyCandidates = boughtItems.filter((e) => (e.metrics.netCost || 0) > 0 && (e.metrics.activity.code === 'idle' || e.metrics.activity.code === 'low'));
  const dustyItem = dustyCandidates.length > 0
    ? [...dustyCandidates].sort((a, b) => (b.metrics.netCost || 0) - (a.metrics.netCost || 0))[0]
    : (pricedBought.length > 1 ? [...pricedBought].sort((a, b) => b.metrics.dailyCost - a.metrics.dailyCost)[0] : null);
  const priciestItem = boughtItems.find((e) => (e.metrics.netCost || 0) > 0) || null;

  return {
    periodType,
    year,
    month,
    boughtItems,
    boughtCount,
    boughtPurchase,
    periodExtraCost,
    boughtResale,
    boughtNetCost,
    savedCount,
    savedMoney,
    monthlySpend,
    bestValueItem,
    dustyItem,
    priciestItem
  };
}
