// IndexedDB 本地存储封装 + 图片压缩 + JSON 备份导出/导入
import { getTodayStr, computeItemMetrics, formatNum } from './calc.js';

const DB_NAME = 'item_cost_pwa_db';
const DB_VERSION = 1;

export const DEFAULT_CATEGORIES = ['数码', '衣服', '裤子', '鞋子', '日用', '药品', '美护', '运动', '其他'];

let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('items')) {
        db.createObjectStore('items', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('logs')) {
        const logStore = db.createObjectStore('logs', { keyPath: 'id' });
        logStore.createIndex('itemId', 'itemId', { unique: false });
        logStore.createIndex('date', 'date', { unique: false });
      }
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function runTx(storeNames, mode, fn) {
  return openDB().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(storeNames, mode);
    let result;
    try {
      result = fn(tx);
    } catch (err) {
      reject(err);
      return;
    }
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
  }));
}

function reqToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function genId(prefix = 'id') {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `${prefix}_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export async function getAllData() {
  const db = await openDB();
  const tx = db.transaction(['items', 'logs', 'meta'], 'readonly');
  const [items, logs, metaRows] = await Promise.all([
    reqToPromise(tx.objectStore('items').getAll()),
    reqToPromise(tx.objectStore('logs').getAll()),
    reqToPromise(tx.objectStore('meta').getAll())
  ]);
  const metaMap = Object.fromEntries(metaRows.map((r) => [r.key, r.value]));
  return {
    items: items.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)),
    logs: logs.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0)),
    categories: Array.isArray(metaMap.categories) && metaMap.categories.length > 0
      ? metaMap.categories
      : [...DEFAULT_CATEGORIES],
    customEmojis: Array.isArray(metaMap.customEmojis) ? metaMap.customEmojis : [],
    combos: Array.isArray(metaMap.combos) ? metaMap.combos : [],
    wishlist: Array.isArray(metaMap.wishlist) ? metaMap.wishlist : [],
    deletedMap: metaMap.deletedMap && typeof metaMap.deletedMap === 'object' ? metaMap.deletedMap : {},
    metaUpdatedAt: Number(metaMap.metaUpdatedAt) || 0,
    viewMode: metaMap.viewMode === 'grid' ? 'grid' : 'list',
    theme: metaMap.theme || 'auto'
  };
}

/**
 * 记录软删除墓碑（用于多端云同步时不复活已删记录）
 */
export async function recordDeletedIds(ids = []) {
  if (!Array.isArray(ids) || ids.length === 0) return;
  const data = await getAllData();
  const nextMap = { ...(data.deletedMap || {}) };
  const now = Date.now();
  for (const id of ids) {
    if (id) nextMap[id] = now;
  }
  await saveMeta('deletedMap', nextMap);
}

/**
 * 构造本地同步快照（不含 API Key 与 Token）
 */
export async function getLocalSnapshot() {
  const data = await getAllData();
  return {
    app: 'item-cost-pwa',
    version: 5,
    metaUpdatedAt: data.metaUpdatedAt || 0,
    deletedMap: data.deletedMap || {},
    categories: data.categories,
    customEmojis: data.customEmojis,
    combos: data.combos,
    wishlist: data.wishlist,
    items: data.items,
    logs: data.logs
  };
}

/**
 * 原子写入云端合并后的快照到本地 IndexedDB
 */
export async function applySyncedSnapshot(snap) {
  await runTx(['items', 'logs', 'meta'], 'readwrite', (tx) => {
    const itemStore = tx.objectStore('items');
    const logStore = tx.objectStore('logs');
    const metaStore = tx.objectStore('meta');
    itemStore.clear();
    logStore.clear();
    for (const item of snap.items || []) {
      if (item && item.id) itemStore.put(item);
    }
    for (const log of snap.logs || []) {
      if (log && log.id) logStore.put(log);
    }
    if (Array.isArray(snap.categories) && snap.categories.length > 0) {
      metaStore.put({ key: 'categories', value: snap.categories });
    }
    if (Array.isArray(snap.customEmojis)) {
      metaStore.put({ key: 'customEmojis', value: snap.customEmojis });
    }
    if (Array.isArray(snap.combos)) {
      metaStore.put({ key: 'combos', value: snap.combos });
    }
    if (Array.isArray(snap.wishlist)) {
      metaStore.put({ key: 'wishlist', value: snap.wishlist });
    }
    if (snap.deletedMap && typeof snap.deletedMap === 'object') {
      metaStore.put({ key: 'deletedMap', value: snap.deletedMap });
    }
    metaStore.put({ key: 'metaUpdatedAt', value: snap.metaUpdatedAt || Date.now() });
  });
}

/**
 * 批量重命名或迁移分类（同时更新该分类下的所有已有物品与心愿单）
 */
export async function renameCategoryForItems(oldName, newName) {
  if (!oldName || !newName || oldName === newName) return;
  const db = await openDB();
  const tx = db.transaction(['items', 'meta'], 'readwrite');
  const itemStore = tx.objectStore('items');
  const metaStore = tx.objectStore('meta');
  const now = Date.now();

  const items = await reqToPromise(itemStore.getAll());
  for (const it of items) {
    if (it.category === oldName) {
      itemStore.put({ ...it, category: newName, updatedAt: now });
    }
  }

  const wishRow = await reqToPromise(metaStore.get('wishlist'));
  if (Array.isArray(wishRow?.value) && wishRow.value.some((w) => w.category === oldName)) {
    const nextWishes = wishRow.value.map((w) => (
      w.category === oldName ? { ...w, category: newName, updatedAt: now } : w
    ));
    metaStore.put({ key: 'wishlist', value: nextWishes });
  }

  await new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * 导出 UTF-8 BOM CSV 表格（Excel / Apple Numbers 直接打开无乱码）
 */
export async function exportCSVText() {
  const data = await getAllData();
  const todayStr = getTodayStr();
  const escCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const headers = [
    '物品名称', '分类', '存放位置', '状态', '价格类型', '原价(元)', '配件维护费(元)', '转卖回血(元)', '净成本(元)',
    '购买时间', '持有天数', '计量方式', '累计用量', '剩余量', '保质期至', '保修期至', '日均成本(元/天)', '单次/每小时成本', '备注'
  ];
  const ptMap = { exact: '精确', estimate: '估算', unknown: '忘价', gift: '赠品' };
  const modeMap = { count: '按次/余量', duration: '按时长', days: '按天自动' };

  const rows = [headers.map(escCell).join(',')];
  for (const item of data.items) {
    const m = computeItemMetrics(item, data.logs, todayStr);
    const usageStr = item.mode === 'duration'
      ? `${(m.totalAmount / 60).toFixed(2)} 小时`
      : item.mode === 'count'
        ? `${formatNum(m.totalAmount)} ${m.unitLabel}`
        : `${m.holdingDays ?? '-'} 天`;
    const remainStr = m.consumable
      ? `${formatNum(m.consumable.remaining)} / ${formatNum(m.consumable.totalQuantity)} ${m.unitLabel}`
      : '';
    const unitCostStr = m.unitCost !== null ? `${m.unitCost.toFixed(2)} 元/${m.unitLabel}` : '';

    rows.push([
      item.name,
      item.category || '其他',
      item.location || '',
      m.activity.label,
      ptMap[m.priceType] || '精确',
      m.price ?? '',
      m.extraCostTotal || 0,
      m.resalePrice || 0,
      m.netCost ?? '',
      m.dateDisplayText,
      m.holdingDays ?? '',
      modeMap[item.mode] || item.mode,
      usageStr,
      remainStr,
      m.expiry?.date || '',
      m.warranty?.date || '',
      m.dailyCost !== null ? m.dailyCost.toFixed(2) : '',
      unitCostStr,
      item.note || ''
    ].map(escCell).join(','));
  }
  return '\uFEFF' + rows.join('\r\n');
}

export async function saveItem(item) {
  const now = Date.now();
  const record = {
    ...item,
    id: item.id || genId('item'),
    createdAt: item.createdAt || now,
    updatedAt: now
  };
  await runTx(['items'], 'readwrite', (tx) => {
    tx.objectStore('items').put(record);
  });
  return record;
}

export async function deleteItemWithLogs(itemId) {
  const db = await openDB();
  const tx = db.transaction(['items', 'logs'], 'readwrite');
  tx.objectStore('items').delete(itemId);
  const logStore = tx.objectStore('logs');
  const idx = logStore.index('itemId');
  const keys = await reqToPromise(idx.getAllKeys(itemId));
  for (const k of keys) {
    logStore.delete(k);
  }
  await new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  await recordDeletedIds([itemId, ...keys]);
}

export async function saveLog(log) {
  const now = Date.now();
  const record = {
    ...log,
    id: log.id || genId('log'),
    date: log.date || getTodayStr(),
    amount: Number(log.amount) || 0,
    note: (log.note || '').trim(),
    createdAt: log.createdAt || now,
    updatedAt: now
  };
  await runTx(['logs'], 'readwrite', (tx) => {
    tx.objectStore('logs').put(record);
  });
  return record;
}

export async function deleteLog(logId) {
  await runTx(['logs'], 'readwrite', (tx) => {
    tx.objectStore('logs').delete(logId);
  });
  await recordDeletedIds([logId]);
}

export async function saveMeta(key, value) {
  await runTx(['meta'], 'readwrite', (tx) => {
    const store = tx.objectStore('meta');
    store.put({ key, value });
    if (key === 'categories' || key === 'customEmojis') {
      store.put({ key: 'metaUpdatedAt', value: Date.now() });
    }
  });
}

/**
 * 导出完整备份对象
 */
export async function exportBackupJSON() {
  const data = await getAllData();
  return JSON.stringify({
    app: 'item-cost-pwa',
    version: 4,
    exportedAt: new Date().toISOString(),
    categories: data.categories,
    customEmojis: data.customEmojis,
    combos: data.combos,
    wishlist: data.wishlist,
    items: data.items,
    logs: data.logs
  }, null, 2);
}

/**
 * 导入备份 JSON
 * @param {string} jsonText
 * @param {'replace'|'merge'} mode
 */
export async function importBackupJSON(jsonText, mode = 'replace') {
  const parsed = JSON.parse(jsonText);
  if (!parsed || !Array.isArray(parsed.items) || !Array.isArray(parsed.logs)) {
    throw new Error('备份文件格式不正确，缺少 items 或 logs 数据');
  }
  await runTx(['items', 'logs', 'meta'], 'readwrite', (tx) => {
    const itemStore = tx.objectStore('items');
    const logStore = tx.objectStore('logs');
    const metaStore = tx.objectStore('meta');
    if (mode === 'replace') {
      itemStore.clear();
      logStore.clear();
    }
    for (const item of parsed.items) {
      if (item && item.id && item.name) itemStore.put(item);
    }
    for (const log of parsed.logs) {
      if (log && log.id && log.itemId) logStore.put(log);
    }
    if (Array.isArray(parsed.categories) && parsed.categories.length > 0) {
      metaStore.put({ key: 'categories', value: parsed.categories });
    }
    if (Array.isArray(parsed.customEmojis)) {
      metaStore.put({ key: 'customEmojis', value: parsed.customEmojis });
    }
    if (Array.isArray(parsed.combos)) {
      metaStore.put({ key: 'combos', value: parsed.combos });
    }
    if (Array.isArray(parsed.wishlist)) {
      metaStore.put({ key: 'wishlist', value: parsed.wishlist });
    }
  });
  return { items: parsed.items.length, logs: parsed.logs.length };
}

/**
 * 前端压缩图片为轻量 JPEG DataURL（最大边 560px，约 35KB）
 */
export function compressImageFile(file, maxSize = 560, quality = 0.78) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('解析图片失败'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxSize || height > maxSize) {
          if (width >= height) {
            height = Math.round((height * maxSize) / width);
            width = maxSize;
          } else {
            width = Math.round((width * maxSize) / height);
            height = maxSize;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * 加载演示数据（空状态体验用）
 */
export async function seedSampleData() {
  const today = new Date();
  const daysAgo = (n) => {
    const d = new Date(today);
    d.setDate(d.getDate() - n);
    return getTodayStr(d);
  };

  const daysOffset = (n) => {
    const d = new Date(today);
    d.setDate(d.getDate() + n);
    return getTodayStr(d);
  };

  const i1 = genId('item');
  const i2 = genId('item');
  const i3 = genId('item');
  const i4 = genId('item');
  const i5 = genId('item');
  const i6 = genId('item');

  const sampleItems = [
    {
      id: i1,
      name: '维生素D3软胶囊 (60粒)',
      price: 120,
      priceType: 'exact',
      purchaseDate: daysAgo(45),
      startDate: daysAgo(40),
      datePrecision: 'exact',
      mode: 'count',
      unit: '粒',
      totalQuantity: 60,
      defaultStep: 2,
      initialUsage: 0,
      expiryDate: daysOffset(18),
      paoMonths: 0,
      category: '药品',
      location: '客厅药箱第一层',
      emoji: '💊',
      photo: '',
      targetCost: 0,
      status: 'active',
      resalePrice: 0,
      endDate: '',
      note: '每天随餐吃 2 粒，临期提醒示例',
      createdAt: Date.now() - 6000
    },
    {
      id: i2,
      name: '补水面膜 (20张装)',
      price: 160,
      priceType: 'exact',
      purchaseDate: daysAgo(50),
      startDate: daysAgo(48),
      datePrecision: 'exact',
      mode: 'count',
      unit: '张',
      totalQuantity: 20,
      defaultStep: 1,
      initialUsage: 0,
      expiryDate: daysOffset(120),
      paoMonths: 0,
      category: '美护',
      emoji: '🧴',
      photo: '',
      targetCost: 0,
      status: 'active',
      resalePrice: 0,
      endDate: '',
      note: '每周敷 2 张',
      createdAt: Date.now() - 5000
    },
    {
      id: i3,
      name: '降噪头戴耳机',
      price: 1599,
      priceType: 'exact',
      purchaseDate: daysAgo(90),
      startDate: daysAgo(90),
      datePrecision: 'exact',
      mode: 'duration',
      unit: '小时',
      initialUsage: 0,
      category: '数码',
      emoji: '🎧',
      photo: '',
      targetCost: 15,
      status: 'active',
      resalePrice: 0,
      endDate: '',
      note: '通勤和工作时戴',
      createdAt: Date.now() - 4000
    },
    {
      id: i4,
      name: '旧羊绒大衣（存量旧物）',
      price: 1200,
      priceType: 'estimate',
      purchaseDate: '',
      startDate: '',
      datePrecision: 'year',
      fuzzyDate: String(today.getFullYear() - 2),
      mode: 'count',
      unit: '穿',
      totalQuantity: 0,
      defaultStep: 1,
      initialUsage: 35,
      category: '衣服',
      location: '卧室衣柜左侧',
      emoji: '🧥',
      photo: '',
      targetCost: 25,
      status: 'active',
      resalePrice: 0,
      endDate: '',
      note: '大概两年前买的，建档前已穿约 35 次',
      createdAt: Date.now() - 3000
    },
    {
      id: i5,
      name: '主力智能手机',
      price: 5499,
      priceType: 'exact',
      purchaseDate: daysAgo(420),
      startDate: daysAgo(420),
      datePrecision: 'exact',
      mode: 'days',
      unit: '天',
      category: '数码',
      emoji: '📱',
      photo: '',
      targetCost: 10,
      status: 'active',
      resalePrice: 0,
      endDate: '',
      note: '每天必用，自动按天计算',
      createdAt: Date.now() - 2000
    },
    {
      id: i6,
      name: '缓震慢跑鞋',
      price: 680,
      priceType: 'exact',
      purchaseDate: daysAgo(210),
      startDate: daysAgo(200),
      datePrecision: 'exact',
      mode: 'count',
      unit: '次',
      category: '鞋子',
      location: '玄关鞋柜',
      emoji: '👟',
      photo: '',
      targetCost: 15,
      status: 'used_up',
      resalePrice: 0,
      endDate: daysAgo(8),
      note: '鞋底磨平退役',
      createdAt: Date.now() - 1000
    }
  ];

  const sampleLogs = [
    { id: genId('log'), itemId: i1, date: daysAgo(20), amount: 2, note: '午饭后', createdAt: Date.now() - 950 },
    { id: genId('log'), itemId: i1, date: daysAgo(25), amount: 2, note: '', createdAt: Date.now() - 940 },
    { id: genId('log'), itemId: i1, date: daysAgo(32), amount: 10, note: '前期补录', createdAt: Date.now() - 930 },
    { id: genId('log'), itemId: i2, date: daysAgo(0), amount: 1, note: '睡前补水', createdAt: Date.now() - 920 },
    { id: genId('log'), itemId: i2, date: daysAgo(3), amount: 1, note: '', createdAt: Date.now() - 910 },
    { id: genId('log'), itemId: i2, date: daysAgo(6), amount: 1, note: '', createdAt: Date.now() - 900 },
    { id: genId('log'), itemId: i2, date: daysAgo(9), amount: 1, note: '', createdAt: Date.now() - 890 },
    { id: genId('log'), itemId: i2, date: daysAgo(12), amount: 1, note: '', createdAt: Date.now() - 880 },
    { id: genId('log'), itemId: i2, date: daysAgo(15), amount: 1, note: '', createdAt: Date.now() - 870 },
    { id: genId('log'), itemId: i2, date: daysAgo(18), amount: 1, note: '', createdAt: Date.now() - 860 },
    { id: genId('log'), itemId: i2, date: daysAgo(22), amount: 1, note: '', createdAt: Date.now() - 850 },
    { id: genId('log'), itemId: i3, date: daysAgo(1), amount: 90, note: '写文档降噪', createdAt: Date.now() - 800 },
    { id: genId('log'), itemId: i3, date: daysAgo(3), amount: 120, note: '通勤听播客', createdAt: Date.now() - 750 },
    { id: genId('log'), itemId: i3, date: daysAgo(6), amount: 150, note: '咖啡厅办公', createdAt: Date.now() - 700 },
    { id: genId('log'), itemId: i4, date: daysAgo(36), amount: 1, note: '降温穿了一次', createdAt: Date.now() - 600 },
    { id: genId('log'), itemId: i6, date: daysAgo(8), amount: 52, note: '累计跑步 52 次退役', createdAt: Date.now() - 200 }
  ];

  await runTx(['items', 'logs'], 'readwrite', (tx) => {
    const iStore = tx.objectStore('items');
    const lStore = tx.objectStore('logs');
    sampleItems.forEach((it) => iStore.put(it));
    sampleLogs.forEach((lg) => lStore.put(lg));
  });
}
