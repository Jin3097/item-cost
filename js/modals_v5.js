// v5.0 扩展弹窗：GitHub 私有 Gist 云同步设置、AI 智能识别本地配置、周期续费/耗材更换确认
import { icon } from './icons.js';
import { getTodayStr, advanceRecurringDate, formatMoney } from './calc.js';
import { getSyncConfig, saveSyncConfig } from './sync.js';
import { AI_PRESETS, getAIConfig, saveAIConfig } from './ai_parser.js';
import { esc, mountSheet, closeModal } from './modals.js';

/**
 * 1. GitHub 私有 Gist 云端同步设置与手动同步弹窗
 */
export function openCloudSyncModal({ onRunSync }) {
  const cfg = getSyncConfig();
  const lastText = cfg.lastSyncAt
    ? `${new Date(cfg.lastSyncAt).toLocaleString()} · ${cfg.lastSyncSummary || '成功'}`
    : '尚未同步过';

  const body = `
    <form class="form-stack" id="cloud-sync-form">
      <div class="metric-box">
        <div class="metric-box-label">上次同步状态</div>
        <div style="font-size:13px;font-weight:600;margin-top:3px;">${esc(lastText)}</div>
      </div>

      <div class="field">
        <label>GitHub Personal Access Token (仅需勾选 gist 权限) *</label>
        <input name="token" type="password" autocomplete="off" placeholder="ghp_... 或 github_pat_..." value="${esc(cfg.token)}" />
        <span class="field-hint">去 GitHub → Settings → Developer settings → Personal access tokens (classic) 新建，只勾选「gist」一项即可。Token 仅存本机浏览器，绝不上传。</span>
      </div>

      <div class="form-row-2">
        <div class="field">
          <label>Gist ID（留空自动查找/创建）</label>
          <input name="gistId" type="text" placeholder="新设备留空自动识别" value="${esc(cfg.gistId)}" />
        </div>
        <div class="field">
          <label>加密口令（选填，推荐设）</label>
          <input name="passphrase" type="password" autocomplete="off" placeholder="本地 AES-256 加密" value="${esc(cfg.passphrase)}" />
        </div>
      </div>

      <div class="form-section-box">
        <label style="display:flex;align-items:center;justify-content:space-between;gap:10px;cursor:pointer;font-size:13px;font-weight:600;">
          <span>同步压缩后的实物照片（关闭更省流量）</span>
          <input type="checkbox" name="includePhotos" ${cfg.includePhotos ? 'checked' : ''} style="width:20px;height:20px;accent-color:var(--blue);-webkit-appearance:auto;appearance:auto;" />
        </label>
        <label style="display:flex;align-items:center;justify-content:space-between;gap:10px;cursor:pointer;font-size:13px;font-weight:600;">
          <span>开启后台自动同步（启动拉取 + 改动 3 秒防抖同步）</span>
          <input type="checkbox" name="autoSync" ${cfg.autoSync ? 'checked' : ''} style="width:20px;height:20px;accent-color:var(--blue);-webkit-appearance:auto;appearance:auto;" />
        </label>
      </div>

      <button type="submit" class="btn-primary full-width" data-sync-mode="merge">${icon('cloud', 16)} 保存配置并立即智能合并同步</button>

      <div class="form-row-2">
        <button type="button" class="btn-secondary" style="font-size:13px;padding:10px 8px;" data-sync-btn="push">强制上传覆盖云端</button>
        <button type="button" class="btn-secondary" style="font-size:13px;padding:10px 8px;" data-sync-btn="pull">强制下载覆盖本机</button>
      </div>
      <span class="field-hint" style="text-align:center;">智能合并会按每条记录的时间戳保留两台设备各自的新增与修改，不会互相覆盖。</span>
    </form>
  `;

  mountSheet('GitHub 私有 Gist 云端同步', body, (sheet) => {
    const form = sheet.querySelector('#cloud-sync-form');

    const saveFields = () => {
      const fd = new FormData(form);
      return saveSyncConfig({
        token: String(fd.get('token') || '').trim(),
        gistId: String(fd.get('gistId') || '').trim(),
        passphrase: String(fd.get('passphrase') || ''),
        includePhotos: form.elements.includePhotos.checked,
        autoSync: form.elements.autoSync.checked
      });
    };

    const run = async (mode) => {
      const nextCfg = saveFields();
      if (!nextCfg.token) {
        alert('请先填写 GitHub Token');
        return;
      }
      if (mode === 'push' && !confirm('确定用本机数据完全覆盖云端快照吗？')) return;
      if (mode === 'pull' && !confirm('确定用云端数据完全覆盖本机数据吗？')) return;
      const submitBtn = form.querySelector('button[type="submit"]');
      const oldHtml = submitBtn.innerHTML;
      submitBtn.disabled = true;
      submitBtn.textContent = '正在同步中…';
      try {
        await onRunSync(nextCfg, mode);
        closeModal();
      } catch (err) {
        alert(err.message || '同步失败，请检查网络或 Token 权限');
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
        <span class="field-hint">如需拍照识图，请选支持视觉的模型（如 gemini-2.5-flash、qwen-vl-plus、gpt-4o-mini）。</span>
      </div>

      <div class="field">
        <label>个人 API Key（留空则仅用免费离线速录）</label>
        <input name="apiKey" type="password" autocomplete="off" placeholder="sk-... 或 AIza..." value="${esc(cfg.apiKey)}" />
        <span class="field-hint">安全承诺：API Key 仅存在你当前手机浏览器本地，绝不上传至 GitHub Gist，也不进 JSON 备份文件。</span>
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
