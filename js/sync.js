// GitHub 私有 Gist 云端同步引擎（WebCrypto AES-GCM 可选加密 + 时间戳/墓碑双向智能合并）

const SYNC_CFG_KEY = 'item_cost_gist_sync_v1';
const GIST_FILENAME = 'item-cost-pwa-sync.json';
const GIST_DESC = '物尽其用 · 物品成本记 私有云同步快照';
const TOMBSTONE_TTL_MS = 90 * 86400000;

export function getSyncConfig() {
  try {
    const raw = localStorage.getItem(SYNC_CFG_KEY);
    if (!raw) {
      return {
        token: '',
        gistId: '',
        passphrase: '',
        includePhotos: true,
        autoSync: false,
        lastSyncAt: 0,
        lastSyncSummary: ''
      };
    }
    const p = JSON.parse(raw);
    return {
      token: String(p.token || ''),
      gistId: String(p.gistId || ''),
      passphrase: String(p.passphrase || ''),
      includePhotos: p.includePhotos !== false,
      autoSync: Boolean(p.autoSync),
      lastSyncAt: Number(p.lastSyncAt) || 0,
      lastSyncSummary: String(p.lastSyncSummary || '')
    };
  } catch {
    return { token: '', gistId: '', passphrase: '', includePhotos: true, autoSync: false, lastSyncAt: 0, lastSyncSummary: '' };
  }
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

async function deriveAesKey(passphrase, saltBytes) {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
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
    throw new Error('云端快照内容损坏，无法解析 JSON');
  }
  if (!parsed || !parsed.encrypted) return parsed;
  if (!passphrase) {
    throw new Error('云端数据已加密，请先填写同步加密口令');
  }
  try {
    const salt = base64ToBytes(parsed.salt);
    const iv = base64ToBytes(parsed.iv);
    const data = base64ToBytes(parsed.data);
    const key = await deriveAesKey(passphrase, salt);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data);
    return JSON.parse(new TextDecoder().decode(plain));
  } catch {
    throw new Error('解密失败，请检查同步加密口令是否正确');
  }
}

/**
 * 双向智能合并两份快照（按记录 id + updatedAt + 软删除墓碑，避免多端互相覆盖）
 */
export function mergeSnapshots(localSnap, remoteSnap, options = {}) {
  const includePhotos = options.includePhotos !== false;
  const now = Date.now();

  // 1. 合并软删除墓碑（保留 90 天内）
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
        // 如果未开启照片同步，保留本机已有的照片不被远端空值覆盖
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

  // 合并有序列表（categories / customEmojis）：以更新时间新的一方顺序为主，补入另一方独有项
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

  const remoteMetaNewer = (Number(remoteSnap?.metaUpdatedAt) || 0) > (Number(localSnap?.metaUpdatedAt) || 0);
  const categories = mergeList(localSnap?.categories, remoteSnap?.categories, remoteMetaNewer);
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

async function ghFetch(url, token, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token.trim()}`,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {})
    }
  });
  if (!res.ok) {
    let msg = `GitHub API 错误 (${res.status})`;
    if (res.status === 401) msg = 'Token 无效或已过期，请检查 GitHub Token';
    else if (res.status === 403) msg = 'Token 缺少 gist 权限或触发频率限制';
    else if (res.status === 404) msg = '找不到指定的 Gist（请清空 Gist ID 让系统自动重找）';
    throw new Error(msg);
  }
  return res.json();
}

async function findExistingSyncGist(token) {
  const gists = await ghFetch('https://api.github.com/gists?per_page=50', token);
  if (!Array.isArray(gists)) return null;
  return gists.find((g) => g.files && g.files[GIST_FILENAME]) || null;
}

async function fetchGistContent(gistObj, token) {
  const fileMeta = gistObj?.files?.[GIST_FILENAME];
  if (!fileMeta) return null;
  if (!fileMeta.truncated && typeof fileMeta.content === 'string') {
    return fileMeta.content;
  }
  if (fileMeta.raw_url) {
    const res = await fetch(fileMeta.raw_url, {
      headers: { Authorization: `Bearer ${token.trim()}` }
    });
    if (res.ok) return res.text();
  }
  return null;
}

/**
 * 执行 GitHub 私有 Gist 云端同步
 * @param {object} localSnap 本地完整快照
 * @param {object} cfg 同步配置
 * @param {'merge'|'push'|'pull'} mode
 */
export async function syncWithGitHubGist(localSnap, cfg, mode = 'merge') {
  const token = String(cfg?.token || '').trim();
  if (!token) throw new Error('请先填写 GitHub Personal Access Token（需勾选 gist 权限）');

  let gistId = String(cfg.gistId || '').trim();
  let remoteGist = null;

  if (gistId) {
    remoteGist = await ghFetch(`https://api.github.com/gists/${gistId}`, token);
  } else {
    remoteGist = await findExistingSyncGist(token);
    if (remoteGist) gistId = remoteGist.id;
  }

  let remoteSnap = null;
  if (remoteGist) {
    const rawContent = await fetchGistContent(remoteGist, token);
    if (rawContent && rawContent.trim()) {
      remoteSnap = await decryptPayload(rawContent, cfg.passphrase || '');
    }
  }

  let finalSnap;
  if (mode === 'pull') {
    if (!remoteSnap) throw new Error('云端尚无同步记录，无法下载');
    finalSnap = remoteSnap;
  } else if (mode === 'push') {
    finalSnap = { ...localSnap, app: 'item-cost-pwa', version: 5, syncedAt: Date.now() };
  } else {
    finalSnap = remoteSnap
      ? mergeSnapshots(localSnap, remoteSnap, { includePhotos: cfg.includePhotos })
      : { ...localSnap, app: 'item-cost-pwa', version: 5, syncedAt: Date.now() };
  }

  if (mode !== 'pull') {
    const uploadObj = stripPhotosIfNeeded(finalSnap, cfg.includePhotos);
    const plainJson = JSON.stringify(uploadObj);
    const content = cfg.passphrase
      ? await encryptPayload(plainJson, cfg.passphrase)
      : plainJson;

    if (gistId) {
      await ghFetch(`https://api.github.com/gists/${gistId}`, token, {
        method: 'PATCH',
        body: JSON.stringify({
          description: GIST_DESC,
          files: { [GIST_FILENAME]: { content } }
        })
      });
    } else {
      const created = await ghFetch('https://api.github.com/gists', token, {
        method: 'POST',
        body: JSON.stringify({
          description: GIST_DESC,
          public: false,
          files: { [GIST_FILENAME]: { content } }
        })
      });
      gistId = created.id;
    }
  }

  const now = Date.now();
  const summary = mode === 'pull'
    ? `已下载云端 ${finalSnap.items?.length || 0} 件物品`
    : mode === 'push'
      ? `已覆盖上传 ${finalSnap.items?.length || 0} 件物品`
      : `智能同步完成 · 共 ${finalSnap.items?.length || 0} 件物品 / ${finalSnap.logs?.length || 0} 条记录`;

  saveSyncConfig({ gistId, lastSyncAt: now, lastSyncSummary: summary });
  return { gistId, finalSnap, summary, hadRemote: Boolean(remoteSnap) };
}
