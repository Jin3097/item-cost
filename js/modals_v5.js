// v5.3 扩展弹窗：Supabase 云同步设置、AI 智能识别本地配置、周期续费/耗材更换确认
import { icon } from './icons.js';
import { getTodayStr, advanceRecurringDate } from './calc.js';
import { getSyncConfig, saveSyncConfig, SUPABASE_SETUP_SQL } from './sync.js';
import { AI_PRESETS, getAIConfig, saveAIConfig } from './ai_parser.js';
import { esc, mountSheet, closeModal } from './modals.js';

/**
 * 1. 云同步设置弹窗（Supabase 免费加密同步）
 */
export function openCloudSyncModal({ onRunSync }) {
  const cfg = getSyncConfig();
  const lastText = cfg.lastSyncAt
    ? `${new Date(cfg.lastSyncAt).toLocaleString()} · ${cfg.lastSyncSummary || '成功'}`
    : '尚未同步';

  const body = `
    <form class="form-stack" id="cloud-sync-form">
      <div class="metric-box">
        <div class="metric-box-label">同步状态</div>
        <div style="font-size:13px;font-weight:600;margin-top:3px;">${esc(lastText)}</div>
      </div>

      <div class="field">
        <label>Supabase Project URL *</label>
        <input name="url" type="url" autocomplete="off" placeholder="https://xxxxxx.supabase.co" value="${esc(cfg.url)}" />
      </div>

      <div class="field">
        <label>Anon Public Key *</label>
        <input name="anonKey" type="password" autocomplete="off" placeholder="eyJhbGciOi..." value="${esc(cfg.anonKey)}" />
      </div>

      <div class="field">
        <label>同步密码（两台设备填相同密码）*</label>
        <input name="passphrase" type="password" autocomplete="off" placeholder="用于本地加密与匹配同一份数据" value="${esc(cfg.passphrase)}" />
      </div>

      <div class="form-section-box">
        <label style="display:flex;align-items:center;justify-content:space-between;gap:10px;cursor:pointer;font-size:13px;font-weight:600;">
          <span>同步实物照片</span>
          <input type="checkbox" name="includePhotos" ${cfg.includePhotos ? 'checked' : ''} style="width:20px;height:20px;accent-color:var(--blue);-webkit-appearance:auto;appearance:auto;" />
        </label>
        <label style="display:flex;align-items:center;justify-content:space-between;gap:10px;cursor:pointer;font-size:13px;font-weight:600;">
          <span>后台自动同步</span>
          <input type="checkbox" name="autoSync" ${cfg.autoSync ? 'checked' : ''} style="width:20px;height:20px;accent-color:var(--blue);-webkit-appearance:auto;appearance:auto;" />
        </label>
      </div>

      <button type="submit" class="btn-primary full-width">${icon('cloud', 16)} 保存并立即同步</button>

      <div class="form-row-2">
        <button type="button" class="btn-secondary" style="font-size:13px;padding:10px 8px;" data-sync-btn="push">上传覆盖云端</button>
        <button type="button" class="btn-secondary" style="font-size:13px;padding:10px 8px;" data-sync-btn="pull">下载覆盖本机</button>
      </div>

      <details style="font-size:12px;color:var(--text-secondary);background:var(--bg-secondary);padding:10px 12px;border-radius:12px;">
        <summary style="cursor:pointer;font-weight:600;">首次使用：一键复制建表 SQL</summary>
        <p style="margin:8px 0 6px;">在 Supabase 控制台左侧打开 <b>SQL Editor</b>，粘贴下方语句点 Run 执行一次即可：</p>
        <pre style="margin:0;padding:8px;border-radius:8px;background:var(--bg-elevated);font-size:11px;overflow-x:auto;white-space:pre-wrap;">${esc(SUPABASE_SETUP_SQL)}</pre>
        <button type="button" id="copy-sb-sql" class="btn-quick solid" style="margin-top:8px;">复制建表 SQL</button>
      </details>
    </form>
  `;

  mountSheet('云同步', body, (sheet) => {
    const form = sheet.querySelector('#cloud-sync-form');

    sheet.querySelector('#copy-sb-sql')?.addEventListener('click', async (e) => {
      try {
        await navigator.clipboard.writeText(SUPABASE_SETUP_SQL);
        e.target.textContent = '已复制 ✓';
      } catch {
        alert('请手动长按选中上方 SQL 复制');
      }
    });

    const saveFields = () => {
      const fd = new FormData(form);
      return saveSyncConfig({
        url: String(fd.get('url') || '').trim(),
        anonKey: String(fd.get('anonKey') || '').trim(),
        passphrase: String(fd.get('passphrase') || '').trim(),
        includePhotos: form.elements.includePhotos.checked,
        autoSync: form.elements.autoSync.checked
      });
    };

    const run = async (mode) => {
      const nextCfg = saveFields();
      if (!nextCfg.url || !nextCfg.anonKey || !nextCfg.passphrase) {
        alert('请把 URL、Anon Key 和同步密码填写完整');
        return;
      }
      if (mode === 'push' && !confirm('确定用本机数据覆盖云端吗？')) return;
      if (mode === 'pull' && !confirm('确定用云端数据覆盖本机吗？')) return;
      const submitBtn = form.querySelector('button[type="submit"]');
      const oldHtml = submitBtn.innerHTML;
      submitBtn.disabled = true;
      submitBtn.textContent = '同步中…';
      try {
        await onRunSync(nextCfg, mode);
        closeModal();
      } catch (err) {
        alert(err.message || '同步失败，请检查配置与网络');
        submitBtn.disabled = false;
        submitBtn.innerHTML = oldHtml;
      }
    };

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      run('merge');
    });
    sheet.querySelectorAll('[data-sync-btn]').forEach((btn) => {
      btn.addEventListener('click', () => run(btn.dataset.syncBtn));
    });
  });
}

/**
 * 2. AI 一句话 / 拍照识图 API 本地配置弹窗
 */
export function openAIConfigModal({ onSaved }) {
  const cfg = getAIConfig();
  let provider = cfg.provider || 'deepseek';

  const body = `
    <form class="form-stack" id="ai-cfg-form">
      <div class="field">
        <label>选择服务商模板（一键填充地址与默认模型）</label>
        <div class="preset-pills" id="ai-preset-pills">
          ${Object.entries(AI_PRESETS).map(([k, p]) => `
            <button type="button" class="preset-pill ${provider === k ? 'active' : ''}" data-provider="${k}" style="padding:6px 11px;font-size:12px;">${esc(p.label)}</button>
          `).join('')}
        </div>
      </div>

      <div class="field">
        <label>API Base URL</label>
        <input name="baseUrl" type="url" required value="${esc(cfg.baseUrl)}" />
      </div>

      <div class="field">
        <label>模型名称 (Model)</label>
        <input name="model" type="text" required value="${esc(cfg.model)}" />
        <span class="field-hint">如需拍照识图，请选支持视觉的模型（如 deepseek-flash、deepseek-v4-pro、qwen-vl-plus、gemini-2.5-flash）。</span>
      </div>

      <div class="field">
        <label>个人 API Key（留空则仅用免费离线速录）</label>
        <input name="apiKey" type="password" autocomplete="off" placeholder="sk-... 或 AIza..." value="${esc(cfg.apiKey)}" />
        <span class="field-hint">安全承诺：API Key 仅存在你当前手机浏览器本地，绝不上传云端，也不进 JSON 备份文件。</span>
      </div>

      <button type="submit" class="btn-primary full-width">保存 AI 配置</button>
    </form>
  `;

  mountSheet('AI 智能识别配置（仅存本机）', body, (sheet) => {
    const form = sheet.querySelector('#ai-cfg-form');

    sheet.querySelector('#ai-preset-pills').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-provider]');
      if (!btn) return;
      provider = btn.dataset.provider;
      const preset = AI_PRESETS[provider];
      sheet.querySelectorAll('#ai-preset-pills .preset-pill').forEach((el) => el.classList.toggle('active', el === btn));
      if (preset) {
        form.elements.baseUrl.value = preset.baseUrl;
        form.elements.model.value = preset.model;
      }
    });

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const next = saveAIConfig({
        provider,
        baseUrl: String(fd.get('baseUrl') || '').trim(),
        model: String(fd.get('model') || '').trim(),
        apiKey: String(fd.get('apiKey') || '').trim()
      });
      if (onSaved) onSaved(next);
      closeModal();
    });
  });
}

/**
 * 3. 周期订阅续费 / 定期耗材更换确认弹窗
 */
export function openRenewCycleModal({ item, metrics, onConfirm }) {
  const today = getTodayStr();
  const r = metrics.recurring;
  const isReplace = r.type === 'custom_days';
  const defaultNext = advanceRecurringDate(today, r.type, r.days || 30) || today;

  const body = `
    <form class="form-stack" id="renew-cycle-form">
      <div class="form-row-2">
        <div class="field">
          <label>${isReplace ? '本次更换花费 (元)' : '本次续费金额 (元)'}</label>
          <input name="fee" type="number" step="0.01" min="0" value="${esc(r.fee)}" />
        </div>
        <div class="field">
          <label>发生日期</label>
          <input name="date" type="date" required value="${esc(today)}" />
        </div>
      </div>

      <div class="field">
        <label>${isReplace ? '下次预计更换日期' : '下次续费到期日期'}</label>
        <input name="nextDueDate" type="date" required value="${esc(defaultNext)}" />
        <span class="field-hint">已按「${esc(r.typeLabel)}」从今天自动推算，也可手动微调。</span>
      </div>

      <div class="field">
        <label>备注</label>
        <input name="note" type="text" maxlength="40" value="${isReplace ? '定期更换耗材' : `周期续费 (${esc(r.typeLabel)})`}" />
      </div>

      <button type="submit" class="btn-primary full-width">${isReplace ? '确认已更换并顺延周期' : '确认已续费并计入总花费'}</button>
    </form>
  `;

  mountSheet(`${isReplace ? '更换耗材' : '周期续费'}「${item.name}」`, body, (sheet) => {
    const form = sheet.querySelector('#renew-cycle-form');
    form.elements.date.addEventListener('change', () => {
      const next = advanceRecurringDate(form.elements.date.value || today, r.type, r.days || 30);
      if (next) form.elements.nextDueDate.value = next;
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      await onConfirm({
        fee: Math.max(0, Number(fd.get('fee')) || 0),
        date: String(fd.get('date') || today),
        nextDueDate: String(fd.get('nextDueDate') || defaultNext),
        note: String(fd.get('note') || '').trim() || (isReplace ? '定期更换耗材' : '周期续费')
      });
      closeModal();
    });
  });
}
