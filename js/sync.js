// Supabase 免费云同步引擎（纯原生 fetch + WebCrypto AES-GCM-256 端到端加密 + 时间戳/墓碑双向智能合并）

const SYNC_CFG_KEY = 'item_cost_cloud_sync_v2';
const TABLE_NAME = 'item_cost_sync';
const TOMBSTONE_TTL_MS = 90 * 86400000;

export const SUPABASE_SETUP_SQL = `create table if not exists public.item_cost_sync (
  sync_key text primary key,
  payload text not null,
  updated_at bigint not null
);
alter table public.item_cost_sync enable row level security;
drop policy if exists "item_cost_sync_all" on public.item_cost_sync;
create policy "item_cost_sync_all" on public.item_cost_sync
  for all to anon, authenticated using (true) with check (true);
grant usage on schema public to anon, authenticated;
grant all on table public.item_cost_sync to anon, authenticated;`;

export function getSyncConfig() {
  try {
    const raw = localStorage.getItem(SYNC_CFG_KEY);
    if (!raw) {
      return {
        url: '',
        anonKey: '',
        passphrase: '',
        includePhotos: true,
        autoSync: false,
        lastSyncAt: 0,
        lastSyncSummary: ''
      };
    }
    const p = JSON.parse(raw);
    return {
      url: String(p.url || ''),
      anonKey: String(p.anonKey || ''),
      passphrase: String(p.passphrase || ''),
      includePhotos: p.includePhotos !== false,
      autoSync: Boolean(p.autoSync),
      lastSyncAt: Number(p.lastSyncAt) || 0,
      lastSyncSummary: String(p.lastSyncSummary || '')
    };
  } catch {
    return { url: '', anonKey: '', passphrase: '', includePhotos: true, autoSync: false, lastSyncAt: 0, lastSyncSummary: '' };
  }
}

export function isSyncConfigured(cfg = getSyncConfig()) {
  return Boolean(cfg.url && cfg.anonKey && cfg.passphrase);
}

export function saveSyncConfig(patch) {
  const next = { ...getSyncConfig(), ...patch };
  localStorage.setItem(SYNC_CFG_KEY, JSON.stringify(next));
  return next;
}

function bytesToBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function deriveSyncKeyId(passphrase) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`item-cost-sync::${passphrase}`));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('').slice(0, 40);
}

async function deriveAesKey(passphrase, saltBytes) {
  const baseKey = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: saltBytes, iterations: 100000, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptPayload(plainText, passphrase) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(passphrase, salt);
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(plainText)
  );
  return JSON.stringify({
    encrypted: true,
    alg: 'AES-GCM-256',
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    data: bytesToBase64(new Uint8Array(cipher))
  });
}

export async function decryptPayload(rawText, passphrase) {
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('云端数据格式异常');
  }
  if (!parsed || !parsed.encrypted) return parsed;
  if (!passphrase) throw new Error('请输入同步密码');
  try {
    const salt = base64ToBytes(parsed.salt);
    const iv = base64ToBytes(parsed.iv);
    const data = base64ToBytes(parsed.data);
    const key = await deriveAesKey(passphrase, salt);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data);
    return JSON.parse(new TextDecoder().decode(plain));
  } catch {
    throw new Error('解密失败，请检查同步密码是否正确');
  }
}

/**
 * 双向智能合并两份快照（按记录 id + updatedAt + 软删除墓碑）
 */
export function mergeSnapshots(localSnap, remoteSnap, options = {}) {
  const includePhotos = options.includePhotos !== false;
  const now = Date.now();

  const deletedMap = {};
  const addTombs = (src) => {
    if (!src || typeof src !== 'object') return;
    for (const [id, ts] of Object.entries(src)) {
      const t = Number(ts) || 0;
      if (now - t <= TOMBSTONE_TTL_MS) {
        deletedMap[id] = Math.max(deletedMap[id] || 0, t);
      }
    }
  };
  addTombs(localSnap?.deletedMap);
  addTombs(remoteSnap?.deletedMap);

  const getTs = (rec) => Number(rec?.updatedAt || rec?.createdAt || 0);

  const mergeById = (localArr = [], remoteArr = [], preserveLocalPhoto = false) => {
    const map = new Map();
    for (const r of localArr) {
      if (r && r.id) map.set(r.id, r);
    }
    for (const r of remoteArr) {
      if (!r || !r.id) continue;
      const cur = map.get(r.id);
      if (!cur) {
        map.set(r.id, r);
      } else if (getTs(r) > getTs(cur)) {
        const merged = preserveLocalPhoto && !includePhotos && cur.photo && !r.photo
          ? { ...r, photo: cur.photo }
          : r;
        map.set(r.id, merged);
      }
    }
    const out = [];
    for (const [id, rec] of map.entries()) {
      const delTs = deletedMap[id] || 0;
      if (delTs > getTs(rec)) continue;
      out.push(rec);
    }
    return out;
  };

  const items = mergeById(localSnap?.items, remoteSnap?.items, true)
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  const validItemIds = new Set(items.map((i) => i.id));

  const logs = mergeById(localSnap?.logs, remoteSnap?.logs, false)
    .filter((l) => validItemIds.has(l.itemId))
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0));

  const combos = mergeById(localSnap?.combos, remoteSnap?.combos, false);
  const wishlist = mergeById(localSnap?.wishlist, remoteSnap?.wishlist, false)
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

  const mergeList = (lList = [], rList = [], remoteNewer = false) => {
    const primary = remoteNewer ? rList : lList;
    const secondary = remoteNewer ? lList : rList;
    const seen = new Set();
    const res = [];
    for (const v of [...primary, ...secondary]) {
      if (!v || seen.has(v)) continue;
      seen.add(v);
      res.push(v);
    }
    return res;
  };

  const cleanUnique = (arr = []) => {
    const seen = new Set();
    const res = [];
    for (const v of arr) {
      if (!v || seen.has(v)) continue;
      seen.add(v);
      res.push(v);
    }
    return res;
  };

  const remoteMetaNewer = (Number(remoteSnap?.metaUpdatedAt) || 0) > (Number(localSnap?.metaUpdatedAt) || 0);
  // 分类列表以最新修改的一端为准，确保删掉的默认分类不会在云同步后被旧端复活
  const localCats = cleanUnique(localSnap?.categories);
  const remoteCats = cleanUnique(remoteSnap?.categories);
  const categories = remoteMetaNewer
    ? (remoteCats.length > 0 ? remoteCats : localCats)
    : (localCats.length > 0 ? localCats : remoteCats);
  const customEmojis = mergeList(localSnap?.customEmojis, remoteSnap?.customEmojis, remoteMetaNewer).slice(0, 24);

  return {
    app: 'item-cost-pwa',
    version: 5,
    syncedAt: now,
    metaUpdatedAt: Math.max(Number(localSnap?.metaUpdatedAt) || 0, Number(remoteSnap?.metaUpdatedAt) || 0, now),
    deletedMap,
    categories,
    customEmojis,
    combos,
    wishlist,
    items,
    logs
  };
}

function stripPhotosIfNeeded(snap, includePhotos) {
  if (includePhotos) return snap;
  return {
    ...snap,
    items: (snap.items || []).map((it) => (it.photo ? { ...it, photo: '' } : it))
  };
}

function normalizeSupabaseUrl(rawUrl) {
  let s = String(rawUrl || '').trim();
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
  // 容错：用户直接粘贴了 Supabase 控制台网址 https://supabase.com/dashboard/project/<ref>/...
  const dashMatch = s.match(/supabase\.com\/dashboard\/project\/([a-z0-9]+)/i);
  if (dashMatch) {
    return `https://${dashMatch[1]}.supabase.co`;
  }
  try {
    const u = new URL(s);
    // 容错：去掉多余的 /rest/v1 等路径后缀，只保留 origin
    return u.origin;
  } catch {
    return s.replace(/\/+$/, '');
  }
}

async function sbFetch(baseUrl, anonKey, path, options = {}) {
  const cleanBase = normalizeSupabaseUrl(baseUrl);
  const key = String(anonKey || '').trim();
  if (key.startsWith('sb_secret_')) {
    throw new Error('不能使用 Secret Key（浏览器端被 Supabase 禁止），请改填 Publishable key (sb_publishable_...) 或 Legacy anon key (eyJ...)');
  }
  const headers = {
    apikey: key,
    'Content-Type': 'application/json',
    ...(options.headers || {})
  };
  // 兼容旧版 JWT anon key 与新版 sb_publishable_* key（非 JWT 不应放入 Bearer 头）
  if (key.split('.').length === 3) {
    headers.Authorization = `Bearer ${key}`;
  }
  const res = await fetch(`${cleanBase}/rest/v1/${path}`, {
    ...options,
    headers
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    let detail = '';
    try {
      const parsed = JSON.parse(errText);
      detail = parsed?.message || parsed?.hint || parsed?.error || '';
    } catch {
      detail = errText.slice(0, 100);
    }
    if (res.status === 401 || res.status === 403) {
      throw new Error(`密钥无效或无权限 (${res.status})${detail ? `：${detail}` : ''}`);
    }
    if (errText.includes('does not exist') || errText.includes('Could not find the table') || errText.includes('PGRST205') || errText.includes('42P01')) {
      throw new Error('找不到同步表 item_cost_sync，请确认建表 SQL 已在当前项目执行，或等 10 秒重试');
    }
    if (res.status === 404) {
      throw new Error('接口地址 404，请确认 Supabase Project URL 形如 https://你的项目ID.supabase.co（不要带多余后缀）');
    }
    throw new Error(`云同步请求失败 (${res.status})：${errText.slice(0, 80)}`);
  }
  const ct = res.headers.get('content-type') || '';
  return ct.includes('application/json') ? res.json() : null;
}

/**
 * 执行 Supabase 云同步
 * @param {object} localSnap
 * @param {object} cfg
 * @param {'merge'|'push'|'pull'} mode
 */
export async function syncWithCloud(localSnap, cfg, mode = 'merge') {
  const url = String(cfg?.url || '').trim();
  const anonKey = String(cfg?.anonKey || '').trim();
  const passphrase = String(cfg?.passphrase || '').trim();

  if (!url || !anonKey) throw new Error('请填写 Supabase URL 和 Anon Key');
  if (!passphrase) throw new Error('请设置一个同步密码（用于区分和加密你的数据）');

  const syncKey = await deriveSyncKeyId(passphrase);

  // 1. 拉取云端已有快照
  const rows = await sbFetch(
    url,
    anonKey,
    `${TABLE_NAME}?sync_key=eq.${encodeURIComponent(syncKey)}&select=payload,updated_at&limit=1`,
    { method: 'GET' }
  );

  let remoteSnap = null;
  if (Array.isArray(rows) && rows.length > 0 && rows[0].payload) {
    remoteSnap = await decryptPayload(rows[0].payload, passphrase);
  }

  let finalSnap;
  if (mode === 'pull') {
    if (!remoteSnap) throw new Error('云端暂无该密码对应的数据');
    finalSnap = remoteSnap;
  } else if (mode === 'push') {
    finalSnap = { ...localSnap, app: 'item-cost-pwa', version: 5, syncedAt: Date.now() };
  } else {
    finalSnap = remoteSnap
      ? mergeSnapshots(localSnap, remoteSnap, { includePhotos: cfg.includePhotos })
      : { ...localSnap, app: 'item-cost-pwa', version: 5, syncedAt: Date.now() };
  }

  // 2. 加密并写入云端（upsert）
  if (mode !== 'pull') {
    const uploadObj = stripPhotosIfNeeded(finalSnap, cfg.includePhotos);
    const encrypted = await encryptPayload(JSON.stringify(uploadObj), passphrase);
    await sbFetch(url, anonKey, `${TABLE_NAME}?on_conflict=sync_key`, {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({
        sync_key: syncKey,
        payload: encrypted,
        updated_at: Date.now()
      })
    });
  }

  const now = Date.now();
  const summary = mode === 'pull'
    ? `已下载 ${finalSnap.items?.length || 0} 件物品`
    : mode === 'push'
      ? `已上传 ${finalSnap.items?.length || 0} 件物品`
      : `同步成功 · 共 ${finalSnap.items?.length || 0} 件物品`;

  saveSyncConfig({ lastSyncAt: now, lastSyncSummary: summary });
  return { finalSnap, summary, hadRemote: Boolean(remoteSnap) };
}
