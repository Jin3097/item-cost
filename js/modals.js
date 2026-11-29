// Bottom Sheet 弹窗组件集合（v3.0：全站等高对齐、苹果 Emoji 导入+常用库、存放位置、触摸拖拽分类排序）
import { icon } from './icons.js';
import { getTodayStr, formatMoney, formatNum, diffDays, addMonths, advanceRecurringDate } from './calc.js';
import { compressImageFile } from './db.js';
import { getAIConfig, parseOfflineText, parseWithAI } from './ai_parser.js';

export function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const EMOJI_PRESETS = [
  '📦', '👕', '👖', '🧥', '👗', '👟', '🥾', '👜',
  '🧢', '👓', '⌚', '📱', '💻', '🎧', '📷', '🎮',
  '💊', '🧴', '💄', '🪥', '🏋️', '🚲', '📚', '☕',
  '🛋️', '🪴', '🎫', '🎁'
];
const UNIT_PRESETS = ['次', '穿', '粒', '片', '张', '袋', '瓶', 'ml'];

/**
 * 提取用户从苹果 Emoji 键盘输入的最后一个完整字素（兼容肤色/复合 Emoji）
 */
function extractLastGrapheme(str) {
  const trimmed = String(str || '').trim();
  if (!trimmed) return '';
  if (typeof Intl !== 'undefined' && Intl.Segmenter) {
    const seg = new Intl.Segmenter('zh', { granularity: 'grapheme' });
    const parts = Array.from(seg.segment(trimmed), (s) => s.segment);
    return parts[parts.length - 1] || '';
  }
  const arr = Array.from(trimmed);
  return arr[arr.length - 1] || '';
}

const modalRoot = () => document.getElementById('modal-root');

export function closeModal() {
  const root = modalRoot();
  if (root) root.innerHTML = '';
}

export function mountSheet(title, bodyHtml, onMount) {
  const root = modalRoot();
  root.innerHTML = `
    <div class="modal-backdrop" data-close-backdrop="1">
      <div class="modal-sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <div class="sheet-handle"></div>
        <div class="sheet-header">
          <h3 class="sheet-title">${esc(title)}</h3>
          <button type="button" class="icon-btn" data-close-modal="1" aria-label="关闭">${icon('close', 18)}</button>
        </div>
        ${bodyHtml}
      </div>
    </div>
  `;

  root.querySelector('[data-close-backdrop]')?.addEventListener('click', (e) => {
    if (e.target.dataset.closeBackdrop) closeModal();
  });
  root.querySelector('[data-close-modal]')?.addEventListener('click', closeModal);

  if (onMount) onMount(root.querySelector('.modal-sheet'));
}

/**
 * 新建 / 编辑物品弹窗
 */
export function openItemFormModal({ item = null, prefill = null, categories = [], customEmojis = [], onSave, onSaveCustomEmojis }) {
  const isEdit = Boolean(item);
  const src = item || prefill || null;
  const today = getTodayStr();
  const thisYear = new Date().getFullYear();

  let selectedEmoji = src?.emoji || '📦';
  let myEmojis = [...customEmojis];
  let photoDataUrl = src?.photo || '';
  let currentMode = src?.mode || 'count';
  let priceType = src?.priceType || 'exact';
  let datePrecision = src?.datePrecision || 'exact';
  let recurringType = src?.recurringType || 'none';

  const initFuzzyYear = datePrecision === 'year'
    ? (src?.fuzzyDate || String(thisYear - 1))
    : String(thisYear - 1);
  const initFuzzyMonth = datePrecision === 'month'
    ? (src?.fuzzyDate || today.slice(0, 7))
    : today.slice(0, 7);
  let fuzzySubMode = datePrecision === 'year' ? 'year' : 'month';

  const initHistHours = src?.mode === 'duration' && src?.initialUsage
    ? Number((src.initialUsage / 60).toFixed(1))
    : '';
  const initHistCount = src?.mode === 'count' && src?.initialUsage
    ? src.initialUsage
    : '';

  const catList = src?.category && !categories.includes(src.category)
    ? [...categories, src.category]
    : categories;
  const catOptions = catList.map((c) =>
    `<option value="${esc(c)}" ${(src?.category || catList[0]) === c ? 'selected' : ''}>${esc(c)}</option>`
  ).join('');
  const hasAIKey = Boolean(getAIConfig().apiKey);

  const body = `
    <form class="form-stack" id="item-form">
      ${!isEdit ? `
        <div class="quick-parse-box">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
            <span class="form-section-title" style="color:var(--blue);">${icon('sparkles', 13)} 一句话 / 拍照智能预填</span>
            <span style="font-size:11px;color:var(--text-tertiary);">${hasAIKey ? 'AI 引擎已就绪' : '免费离线速录'}</span>
          </div>
          <div class="quick-parse-row">
            <input type="text" id="quick-parse-input" placeholder="如：昨天花128买维D 60粒 每次2粒 放药箱" />
            <button type="button" id="quick-parse-btn" class="btn-quick solid" style="height:38px;border-radius:10px;padding:0 12px;white-space:nowrap;">识别</button>
            <label class="btn-quick neutral" style="height:38px;border-radius:10px;padding:0 10px;cursor:pointer;" title="拍照/选图 AI 识图">
              ${icon('camera', 15)}
              <input type="file" id="quick-ai-photo" accept="image/*" style="display:none;" />
            </label>
          </div>
          <span class="field-hint" id="quick-parse-status"></span>
        </div>
      ` : ''}

      <div class="field">
        <label>物品名称 *</label>
        <input name="name" type="text" required maxlength="40" placeholder="例如：维生素D3、直筒牛仔裤、降噪耳机" value="${esc(src?.name || '')}" />
      </div>

      <div class="form-row-2">
        <div class="field">
          <label>小分类</label>
          <select name="category">${catOptions}</select>
        </div>
        <div class="field">
          <label>存放位置 (选填)</label>
          <input name="location" type="text" maxlength="24" placeholder="衣柜 / 药箱 / 抽屉" value="${esc(src?.location || '')}" />
        </div>
      </div>

      <div class="form-section-box">
        <div class="form-section-title">价格信息</div>
        <div class="segmented four" id="price-type-seg">
          <button type="button" class="segmented-btn ${priceType === 'exact' ? 'active' : ''}" data-pt="exact">精确价</button>
          <button type="button" class="segmented-btn ${priceType === 'estimate' ? 'active' : ''}" data-pt="estimate">估算价</button>
          <button type="button" class="segmented-btn ${priceType === 'unknown' ? 'active' : ''}" data-pt="unknown">忘价</button>
          <button type="button" class="segmented-btn ${priceType === 'gift' ? 'active' : ''}" data-pt="gift">赠品</button>
        </div>
        <div class="field" id="price-input-wrap">
          <label id="price-input-label">购买价格 (元) *</label>
          <input name="price" type="number" step="0.01" min="0" placeholder="0.00" value="${src && src.price !== null && src.price !== undefined && priceType !== 'gift' && priceType !== 'unknown' ? esc(src.price) : ''}" />
        </div>
        <span class="field-hint" id="price-hint"></span>
      </div>

      <div class="form-section-box">
        <div class="form-section-title">使用方式与消耗余量</div>
        <div class="segmented three" id="mode-seg">
          <button type="button" class="segmented-btn ${currentMode === 'count' ? 'active' : ''}" data-mode="count">按次/余量</button>
          <button type="button" class="segmented-btn ${currentMode === 'duration' ? 'active' : ''}" data-mode="duration">按时长</button>
          <button type="button" class="segmented-btn ${currentMode === 'days' ? 'active' : ''}" data-mode="days">按天自动</button>
        </div>
        <span class="field-hint" id="mode-hint"></span>

        <div id="count-extra-wrap" class="form-stack" style="gap:9px;">
          <div class="field">
            <label>计量单位（点选或手填）</label>
            <div class="preset-pills" id="unit-presets">
              ${UNIT_PRESETS.map((u) => `<button type="button" class="preset-pill ${(src?.unit || '次') === u ? 'active' : ''}" data-unit="${u}" style="padding:5px 10px;font-size:12px;">${u}</button>`).join('')}
            </div>
            <input name="unit" type="text" maxlength="6" placeholder="次 / 粒 / 张 / ml" value="${esc(src?.unit || '次')}" style="margin-top:4px;" />
          </div>
          <div class="form-row-2">
            <div class="field">
              <label>总数量 (选填)</label>
              <input name="totalQuantity" type="number" step="any" min="0" placeholder="如 60 粒 / 20 张" value="${src?.totalQuantity ? esc(src.totalQuantity) : ''}" />
            </div>
            <div class="field">
              <label>默认每次用量</label>
              <input name="defaultStep" type="number" step="any" min="0.1" placeholder="默认 1" value="${src?.defaultStep ? esc(src.defaultStep) : '1'}" />
            </div>
          </div>
          <span class="field-hint" style="margin-top:-4px;">填了总量会自动展示剩余进度条，首页按钮自动变成「-每次用量」。</span>
        </div>

        <div class="form-row-2">
          <div class="field" id="initial-usage-wrap">
            <label id="initial-usage-label">建档前已用 (选填)</label>
            <input name="initialUsage" type="number" step="any" min="0" placeholder="旧物可填约数" value="${esc(currentMode === 'duration' ? initHistHours : initHistCount)}" />
          </div>
          <div class="field" id="target-cost-wrap">
            <label id="target-label">目标单价 (选填)</label>
            <input name="targetCost" type="number" step="0.1" min="0" placeholder="如 10" value="${src?.targetCost ? esc(src.targetCost) : ''}" />
          </div>
        </div>
      </div>

      <div class="form-section-box">
        <div class="form-section-title">购买与启用时间</div>
        <div class="segmented three" id="date-prec-seg">
          <button type="button" class="segmented-btn ${datePrecision === 'exact' ? 'active' : ''}" data-dp="exact">精确日期</button>
          <button type="button" class="segmented-btn ${datePrecision === 'month' || datePrecision === 'year' ? 'active' : ''}" data-dp="fuzzy">模糊年月</button>
          <button type="button" class="segmented-btn ${datePrecision === 'unknown' ? 'active' : ''}" data-dp="unknown">忘记日期</button>
        </div>

        <div id="date-exact-wrap" class="form-row-2">
          <div class="field">
            <label>购买日期 *</label>
            <input name="purchaseDate" type="date" value="${esc(src?.purchaseDate || today)}" />
          </div>
          <div class="field">
            <label>启用日期 (选填)</label>
            <input name="startDate" type="date" value="${esc(src?.startDate || '')}" />
          </div>
        </div>

        <div id="date-fuzzy-wrap" class="form-stack" style="gap:8px;display:none;">
          <div class="segmented" id="fuzzy-sub-seg">
            <button type="button" class="segmented-btn ${fuzzySubMode === 'month' ? 'active' : ''}" data-fsub="month">只记得年月</button>
            <button type="button" class="segmented-btn ${fuzzySubMode === 'year' ? 'active' : ''}" data-fsub="year">只记得年份</button>
          </div>
          <div class="field" id="fuzzy-month-field">
            <label>大概购买年月</label>
            <input name="fuzzyMonth" type="month" value="${esc(initFuzzyMonth)}" />
          </div>
          <div class="field" id="fuzzy-year-field" style="display:none;">
            <label>大概购买年份</label>
            <input name="fuzzyYear" type="number" min="1990" max="${thisYear + 1}" placeholder="${thisYear - 1}" value="${esc(initFuzzyYear)}" />
          </div>
          <span class="field-hint">模糊时间将按月中/年中估算持有天数，成本自动标「约」。</span>
        </div>

        <span class="field-hint" id="date-unknown-hint" style="display:none;">不强算持有日均、不拉偏全局统计，卡片自动突出单次/每小时成本。</span>
      </div>

      <div class="form-section-box" id="expiry-section-box">
        <div class="form-section-title">保质期 & 保修期提醒（选填）</div>
        <div class="form-row-2">
          <div class="field">
            <label>到期日期</label>
            <input name="expiryDate" type="date" value="${esc(src?.expiryDate || '')}" />
          </div>
          <div class="field">
            <label>开封保质 (月)</label>
            <input name="paoMonths" type="number" min="0" max="120" step="1" placeholder="如 6 或 12" value="${src?.paoMonths ? esc(src.paoMonths) : ''}" />
          </div>
        </div>
        <div class="field">
          <label>保修到期日（数码/家电质保）</label>
          <input name="warrantyDate" type="date" value="${esc(src?.warrantyDate || '')}" />
          <div class="preset-pills" id="warranty-presets" style="margin-top:4px;">
            <button type="button" class="preset-pill" data-w-months="12" style="padding:5px 10px;font-size:12px;">购日起 1 年保</button>
            <button type="button" class="preset-pill" data-w-months="24" style="padding:5px 10px;font-size:12px;">2 年保</button>
            <button type="button" class="preset-pill" data-w-months="36" style="padding:5px 10px;font-size:12px;">3 年保</button>
            <button type="button" class="preset-pill" data-w-months="0" style="padding:5px 10px;font-size:12px;">清空</button>
          </div>
        </div>
      </div>

      <div class="form-section-box">
        <div class="form-section-title">${icon('repeat', 12)} 周期订阅 / 定期耗材更换（选填）</div>
        <div class="field">
          <select name="recurringType" id="recurring-type-select">
            <option value="none" ${recurringType === 'none' ? 'selected' : ''}>非周期物品</option>
            <option value="monthly" ${recurringType === 'monthly' ? 'selected' : ''}>按月续费（会员/iCloud/月卡）</option>
            <option value="quarterly" ${recurringType === 'quarterly' ? 'selected' : ''}>按季续费（每 3 个月）</option>
            <option value="yearly" ${recurringType === 'yearly' ? 'selected' : ''}>按年续费（年费会员/域名）</option>
            <option value="custom_days" ${recurringType === 'custom_days' ? 'selected' : ''}>自定义每 N 天更换（牙刷头/滤芯）</option>
          </select>
        </div>
        <div id="recurring-extra-wrap" class="form-stack" style="gap:9px;display:none;">
          <div class="form-row-2">
            <div class="field" id="recurring-days-field" style="display:none;">
              <label>更换周期 (天)</label>
              <input name="recurringDays" type="number" min="1" max="1000" placeholder="如 90" value="${src?.recurringDays ? esc(src.recurringDays) : '90'}" />
            </div>
            <div class="field">
              <label>下次到期/更换日</label>
              <input name="nextDueDate" type="date" value="${esc(src?.nextDueDate || '')}" />
            </div>
            <div class="field">
              <label>每期费用 (元)</label>
              <input name="recurringFee" type="number" step="0.01" min="0" placeholder="默认同原价" value="${src?.recurringFee !== undefined && src?.recurringFee !== '' ? esc(src.recurringFee) : ''}" />
            </div>
          </div>
          <span class="field-hint">到期前 7 天自动在首页顶部提醒续费或更换，点击「已续费/已更换」一键顺延。</span>
        </div>
      </div>

      <div class="form-section-box">
        <div class="form-section-title">大件家底估值（选填，用于统计页残值估算）</div>
        <div class="form-row-2">
          <div class="field">
            <label>预计寿命 (月)</label>
            <input name="lifeMonths" type="number" min="0" max="600" step="1" placeholder="如 36 个月" value="${src?.lifeMonths ? esc(src.lifeMonths) : ''}" />
          </div>
          <div class="field">
            <label>手动二手估值 (元)</label>
            <input name="manualValue" type="number" min="0" step="1" placeholder="优先于折旧" value="${src?.manualValue !== undefined && src?.manualValue !== '' && src?.manualValue !== null ? esc(src.manualValue) : ''}" />
          </div>
        </div>
        <div class="preset-pills" id="life-presets">
          <button type="button" class="preset-pill" data-life-m="12" style="padding:4px 9px;font-size:12px;">1年</button>
          <button type="button" class="preset-pill" data-life-m="24" style="padding:4px 9px;font-size:12px;">2年</button>
          <button type="button" class="preset-pill" data-life-m="36" style="padding:4px 9px;font-size:12px;">3年</button>
          <button type="button" class="preset-pill" data-life-m="60" style="padding:4px 9px;font-size:12px;">5年</button>
        </div>
      </div>

      <div class="field">
        <label>物品图片（选填，本地压缩保存）</label>
        <div class="photo-preview-row">
          <img id="photo-preview" class="photo-thumb" src="${esc(photoDataUrl)}" style="${photoDataUrl ? '' : 'display:none;'}" alt="预览" />
          <label class="btn-secondary" style="padding:8px 14px;font-size:13px;cursor:pointer;">
            ${icon('camera', 15)} 拍照 / 选图
            <input type="file" id="photo-input" accept="image/*" style="display:none;" />
          </label>
          <button type="button" id="photo-clear" class="btn-quick neutral" style="${photoDataUrl ? '' : 'display:none;'}">移除图片</button>
        </div>
      </div>

      <div class="form-section-box">
        <div class="form-section-title">选择或自由导入图标（支持苹果 Emoji 键盘）</div>
        <div class="emoji-custom-row">
          <div class="emoji-preview-box" id="emoji-preview-box">${esc(selectedEmoji)}</div>
          <div class="field" style="flex:1;">
            <input type="text" id="custom-emoji-input" placeholder="点此用系统 Emoji 键盘输入图标" autocomplete="off" />
          </div>
          <button type="button" id="save-custom-emoji-btn" class="btn-quick solid" style="height:42px;border-radius:12px;padding:0 12px;white-space:nowrap;">存常用</button>
        </div>
        <div id="my-emojis-wrap"></div>
        <div class="emoji-section-label">常用预设</div>
        <div class="emoji-picker" id="emoji-picker">
          ${EMOJI_PRESETS.map((em) => `<button type="button" class="emoji-opt ${em === selectedEmoji ? 'active' : ''}" data-emoji="${em}">${em}</button>`).join('')}
        </div>
      </div>

      <div class="field">
        <label>备注（选填）</label>
        <textarea name="note" rows="2" maxlength="160" placeholder="服用说明、尺码型号或使用心得…">${esc(src?.note || '')}</textarea>
      </div>

      <button type="submit" class="btn-primary full-width">${isEdit ? '保存修改' : (prefill ? '确认回购建档' : '添加到我的物品')}</button>
    </form>
  `;

  const modalTitle = isEdit ? '编辑物品' : (prefill ? '回购同款 · 新建物品' : '记一件新物品');
  mountSheet(modalTitle, body, (sheet) => {
    const form = sheet.querySelector('#item-form');
    const priceWrap = sheet.querySelector('#price-input-wrap');
    const priceLabel = sheet.querySelector('#price-input-label');
    const priceHint = sheet.querySelector('#price-hint');
    const modeHintEl = sheet.querySelector('#mode-hint');
    const countExtraWrap = sheet.querySelector('#count-extra-wrap');
    const initialWrap = sheet.querySelector('#initial-usage-wrap');
    const initialLabel = sheet.querySelector('#initial-usage-label');
    const targetLabel = sheet.querySelector('#target-label');

    const dateExactWrap = sheet.querySelector('#date-exact-wrap');
    const dateFuzzyWrap = sheet.querySelector('#date-fuzzy-wrap');
    const dateUnknownHint = sheet.querySelector('#date-unknown-hint');
    const fuzzyMonthField = sheet.querySelector('#fuzzy-month-field');
    const fuzzyYearField = sheet.querySelector('#fuzzy-year-field');

    const emojiPreview = sheet.querySelector('#emoji-preview-box');
    const customEmojiInput = sheet.querySelector('#custom-emoji-input');
    const myEmojisWrap = sheet.querySelector('#my-emojis-wrap');

    const refreshEmojiSelection = () => {
      emojiPreview.textContent = selectedEmoji;
      sheet.querySelectorAll('.emoji-opt[data-emoji]').forEach((el) => {
        el.classList.toggle('active', el.dataset.emoji === selectedEmoji);
      });
    };

    const renderMyEmojis = () => {
      if (myEmojis.length === 0) {
        myEmojisWrap.innerHTML = '';
        return;
      }
      myEmojisWrap.innerHTML = `
        <div class="emoji-section-label">我的常用图标</div>
        <div class="emoji-picker">
          ${myEmojis.map((em) => `
            <span class="emoji-opt-wrap">
              <button type="button" class="emoji-opt ${em === selectedEmoji ? 'active' : ''}" data-emoji="${esc(em)}">${esc(em)}</button>
              <button type="button" class="emoji-del-mini" data-del-emoji="${esc(em)}" aria-label="移除">×</button>
            </span>
          `).join('')}
        </div>
      `;
    };
    renderMyEmojis();

    customEmojiInput.addEventListener('input', () => {
      const g = extractLastGrapheme(customEmojiInput.value);
      if (g) {
        selectedEmoji = g;
        refreshEmojiSelection();
      }
    });

    sheet.querySelector('#save-custom-emoji-btn').addEventListener('click', async () => {
      const g = extractLastGrapheme(customEmojiInput.value) || selectedEmoji;
      if (!g) return;
      selectedEmoji = g;
      if (!myEmojis.includes(g)) {
        myEmojis = [g, ...myEmojis].slice(0, 24);
        if (onSaveCustomEmojis) await onSaveCustomEmojis(myEmojis);
      }
      customEmojiInput.value = '';
      renderMyEmojis();
      refreshEmojiSelection();
    });

    myEmojisWrap.addEventListener('click', async (e) => {
      const delBtn = e.target.closest('[data-del-emoji]');
      if (delBtn) {
        myEmojis = myEmojis.filter((em) => em !== delBtn.dataset.delEmoji);
        if (onSaveCustomEmojis) await onSaveCustomEmojis(myEmojis);
        renderMyEmojis();
        refreshEmojiSelection();
        return;
      }
      const btn = e.target.closest('[data-emoji]');
      if (btn) {
        selectedEmoji = btn.dataset.emoji;
        refreshEmojiSelection();
      }
    });

    sheet.querySelector('#emoji-picker').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-emoji]');
      if (!btn) return;
      selectedEmoji = btn.dataset.emoji;
      refreshEmojiSelection();
    });

    const updatePriceUI = () => {
      sheet.querySelectorAll('#price-type-seg .segmented-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.pt === priceType);
      });
      if (priceType === 'exact') {
        priceWrap.style.display = '';
        priceLabel.textContent = '购买价格 (元) *';
        priceHint.textContent = '';
      } else if (priceType === 'estimate') {
        priceWrap.style.display = '';
        priceLabel.textContent = '大概估算价格 (元) *';
        priceHint.textContent = '相关成本会自动标注「约」，可在统计页一键排除估算项。';
      } else if (priceType === 'unknown') {
        priceWrap.style.display = 'none';
        priceHint.textContent = '不计入总投入与均摊金额，专注记录使用频率、余量与保质期。';
      } else {
        priceWrap.style.display = 'none';
        priceHint.textContent = '标记为「赠品」(¥0)，不拉高花费，记录陪伴天数与使用次数。';
      }
    };

    const updateModeUI = () => {
      sheet.querySelectorAll('#mode-seg .segmented-btn').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.mode === currentMode);
      });
      if (currentMode === 'count') {
        modeHintEl.textContent = '适合药品(粒/片)、面膜(张)、衣服、裤子等；填总量自动算余量。';
        countExtraWrap.style.display = '';
        initialWrap.style.display = '';
        initialLabel.textContent = '建档前已用 (选填)';
        targetLabel.textContent = '目标单价 (选填)';
      } else if (currentMode === 'duration') {
        modeHintEl.textContent = '适合耳机、游戏机、健身卡等，支持快捷录时长和实时计时。';
        countExtraWrap.style.display = 'none';
        initialWrap.style.display = '';
        initialLabel.textContent = '建档前小时 (选填)';
        targetLabel.textContent = '目标时薪价 (选填)';
      } else {
        modeHintEl.textContent = '适合手机、床垫、会员年卡等，无需打卡自动按天计算。';
        countExtraWrap.style.display = 'none';
        initialWrap.style.display = 'none';
        targetLabel.textContent = '目标日均 (选填)';
      }
    };

    const updateDateUI = () => {
      const topDp = (datePrecision === 'month' || datePrecision === 'year') ? 'fuzzy' : datePrecision;
      sheet.querySelectorAll('#date-prec-seg .segmented-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.dp === topDp);
      });
      dateExactWrap.style.display = topDp === 'exact' ? '' : 'none';
      dateFuzzyWrap.style.display = topDp === 'fuzzy' ? '' : 'none';
      dateUnknownHint.style.display = topDp === 'unknown' ? '' : 'none';

      sheet.querySelectorAll('#fuzzy-sub-seg .segmented-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.fsub === fuzzySubMode);
      });
      fuzzyMonthField.style.display = fuzzySubMode === 'month' ? '' : 'none';
      fuzzyYearField.style.display = fuzzySubMode === 'year' ? '' : 'none';
    };

    updatePriceUI();
    updateModeUI();
    updateDateUI();

    sheet.querySelector('#price-type-seg').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-pt]');
      if (!btn) return;
      priceType = btn.dataset.pt;
      updatePriceUI();
    });

    sheet.querySelector('#mode-seg').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-mode]');
      if (!btn) return;
      currentMode = btn.dataset.mode;
      updateModeUI();
    });

    sheet.querySelector('#unit-presets').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-unit]');
      if (!btn) return;
      form.elements.unit.value = btn.dataset.unit;
      sheet.querySelectorAll('#unit-presets .preset-pill').forEach((el) => el.classList.toggle('active', el === btn));
    });

    sheet.querySelector('#date-prec-seg').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-dp]');
      if (!btn) return;
      const dp = btn.dataset.dp;
      datePrecision = dp === 'fuzzy' ? fuzzySubMode : dp;
      updateDateUI();
    });

    sheet.querySelector('#fuzzy-sub-seg').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-fsub]');
      if (!btn) return;
      fuzzySubMode = btn.dataset.fsub;
      datePrecision = fuzzySubMode;
      updateDateUI();
    });

    sheet.querySelector('#warranty-presets').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-w-months]');
      if (!btn) return;
      const m = Number(btn.dataset.wMonths);
      if (m <= 0) {
        form.elements.warrantyDate.value = '';
        return;
      }
      const base = (datePrecision === 'exact' && form.elements.purchaseDate.value) || today;
      const targetDate = addMonths(base, m);
      if (targetDate) form.elements.warrantyDate.value = targetDate;
    });

    // 周期订阅/耗材联动
    const recSelect = sheet.querySelector('#recurring-type-select');
    const recExtra = sheet.querySelector('#recurring-extra-wrap');
    const recDaysField = sheet.querySelector('#recurring-days-field');
    const updateRecUI = () => {
      recurringType = recSelect.value;
      recExtra.style.display = recurringType === 'none' ? 'none' : '';
      recDaysField.style.display = recurringType === 'custom_days' ? '' : 'none';
      if (recurringType !== 'none' && !form.elements.nextDueDate.value) {
        const base = (datePrecision === 'exact' && form.elements.purchaseDate.value) || today;
        const autoNext = advanceRecurringDate(base, recurringType, Number(form.elements.recurringDays.value) || 90);
        if (autoNext) form.elements.nextDueDate.value = autoNext;
      }
    };
    updateRecUI();
    recSelect.addEventListener('change', updateRecUI);

    // 寿命快选
    sheet.querySelector('#life-presets').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-life-m]');
      if (!btn) return;
      form.elements.lifeMonths.value = btn.dataset.lifeM;
    });

    // 一句话 / 拍照智能预填（离线 + AI 双引擎）
    const applyParsedToForm = (parsed) => {
      if (!parsed) return;
      if (parsed.name) form.elements.name.value = parsed.name;
      if (parsed.category && Array.from(form.elements.category.options).some((o) => o.value === parsed.category)) {
        form.elements.category.value = parsed.category;
      }
      if (parsed.location) form.elements.location.value = parsed.location;
      if (parsed.price !== null && parsed.price !== undefined) {
        priceType = parsed.priceType || 'exact';
        form.elements.price.value = parsed.price;
        updatePriceUI();
      }
      if (parsed.mode) {
        currentMode = parsed.mode;
        updateModeUI();
      }
      if (parsed.unit) form.elements.unit.value = parsed.unit;
      if (parsed.totalQuantity > 0) form.elements.totalQuantity.value = parsed.totalQuantity;
      if (parsed.defaultStep > 0) form.elements.defaultStep.value = parsed.defaultStep;
      if (parsed.purchaseDate) {
        datePrecision = 'exact';
        form.elements.purchaseDate.value = parsed.purchaseDate;
        updateDateUI();
      }
      if (parsed.expiryDate) form.elements.expiryDate.value = parsed.expiryDate;
      if (parsed.paoMonths > 0) form.elements.paoMonths.value = parsed.paoMonths;
      if (parsed.recurringType && parsed.recurringType !== 'none') {
        recSelect.value = parsed.recurringType;
        if (parsed.recurringDays > 0) form.elements.recurringDays.value = parsed.recurringDays;
        updateRecUI();
      }
      if (parsed.emoji) {
        selectedEmoji = parsed.emoji;
        refreshEmojiSelection();
      }
      if (parsed.note) form.elements.note.value = parsed.note;
    };

    const quickInput = sheet.querySelector('#quick-parse-input');
    const quickBtn = sheet.querySelector('#quick-parse-btn');
    const quickStatus = sheet.querySelector('#quick-parse-status');
    const quickPhoto = sheet.querySelector('#quick-ai-photo');

    const runQuickParse = async (imgUrl = '') => {
      const txt = (quickInput?.value || '').trim();
      if (!txt && !imgUrl) return;
      quickBtn.disabled = true;
      quickStatus.textContent = imgUrl ? '正在调用 AI 识别图片…' : (hasAIKey ? '正在智能解析…' : '离线速录解析中…');
      try {
        const res = hasAIKey || imgUrl
          ? await parseWithAI({ text: txt, imageDataUrl: imgUrl, categories: catList, todayStr: today })
          : parseOfflineText(txt, catList, today);
        applyParsedToForm(res);
        quickStatus.textContent = `已自动预填「${res.name || '物品'}」，请核对下方信息后保存。`;
      } catch (err) {
        if (!imgUrl && txt) {
          const fallback = parseOfflineText(txt, catList, today);
          applyParsedToForm(fallback);
          quickStatus.textContent = `AI 不可用，已切换离线解析预填（${err.message}）`;
        } else {
          quickStatus.textContent = err.message || '识别失败';
        }
      } finally {
        quickBtn.disabled = false;
      }
    };

    quickBtn?.addEventListener('click', () => runQuickParse(''));
    quickInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        runQuickParse('');
      }
    });
    quickPhoto?.addEventListener('change', async () => {
      const file = quickPhoto.files?.[0];
      if (!file) return;
      try {
        const compressed = await compressImageFile(file);
        photoDataUrl = compressed;
        photoPreview.src = compressed;
        photoPreview.style.display = '';
        photoClear.style.display = '';
        await runQuickParse(compressed);
      } catch (err) {
        quickStatus.textContent = err.message || '图片读取失败';
      } finally {
        quickPhoto.value = '';
      }
    });

    const photoInput = sheet.querySelector('#photo-input');
    const photoPreview = sheet.querySelector('#photo-preview');
    const photoClear = sheet.querySelector('#photo-clear');

    photoInput.addEventListener('change', async () => {
      const file = photoInput.files?.[0];
      if (!file) return;
      try {
        photoDataUrl = await compressImageFile(file);
        photoPreview.src = photoDataUrl;
        photoPreview.style.display = '';
        photoClear.style.display = '';
      } catch (err) {
        alert(err.message || '图片处理失败');
      }
    });

    photoClear.addEventListener('click', () => {
      photoDataUrl = '';
      photoPreview.src = '';
      photoPreview.style.display = 'none';
      photoClear.style.display = 'none';
      photoInput.value = '';
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const name = String(fd.get('name') || '').trim();
      if (!name) return;

      let price = 0;
      if (priceType === 'exact' || priceType === 'estimate') {
        const rawP = String(fd.get('price') || '').trim();
        if (rawP === '') {
          alert('请填写价格，或切换为「忘价 / 赠品」');
          return;
        }
        price = Math.max(0, Number(rawP) || 0);
      } else if (priceType === 'unknown') {
        price = null;
      } else {
        price = 0;
      }

      let purchaseDate = '';
      let startDate = '';
      let fuzzyDate = '';
      if (datePrecision === 'exact') {
        purchaseDate = String(fd.get('purchaseDate') || today);
        startDate = String(fd.get('startDate') || '').trim() || purchaseDate;
      } else if (datePrecision === 'month') {
        fuzzyDate = String(fd.get('fuzzyMonth') || today.slice(0, 7));
      } else if (datePrecision === 'year') {
        fuzzyDate = String(fd.get('fuzzyYear') || (thisYear - 1)).slice(0, 4);
      }

      const rawInitUsage = Math.max(0, Number(fd.get('initialUsage')) || 0);
      const initialUsage = currentMode === 'duration'
        ? Math.round(rawInitUsage * 60)
        : (currentMode === 'count' ? rawInitUsage : 0);

      const totalQuantity = currentMode === 'count' ? Math.max(0, Number(fd.get('totalQuantity')) || 0) : 0;
      const defaultStep = currentMode === 'count'
        ? (Number(fd.get('defaultStep')) > 0 ? Number(fd.get('defaultStep')) : 1)
        : 1;

      const typedEmoji = extractLastGrapheme(customEmojiInput.value);
      const finalEmoji = typedEmoji || selectedEmoji || '📦';

      const payload = {
        ...(item || {}),
        name,
        price,
        priceType,
        category: String(fd.get('category') || '其他'),
        location: String(fd.get('location') || '').trim(),
        mode: currentMode,
        unit: currentMode === 'count' ? (String(fd.get('unit') || '').trim() || '次') : (currentMode === 'duration' ? '小时' : '天'),
        totalQuantity,
        defaultStep,
        initialUsage,
        targetCost: Number(fd.get('targetCost')) || 0,
        datePrecision,
        purchaseDate,
        startDate,
        fuzzyDate,
        expiryDate: String(fd.get('expiryDate') || '').trim(),
        paoMonths: Math.max(0, Math.round(Number(fd.get('paoMonths')) || 0)),
        warrantyDate: String(fd.get('warrantyDate') || '').trim(),
        recurringType,
        recurringDays: recurringType === 'custom_days' ? Math.max(1, Math.round(Number(fd.get('recurringDays')) || 90)) : 0,
        nextDueDate: recurringType !== 'none' ? String(fd.get('nextDueDate') || '').trim() : '',
        recurringFee: recurringType !== 'none' && String(fd.get('recurringFee') || '').trim() !== '' ? Math.max(0, Number(fd.get('recurringFee')) || 0) : '',
        lifeMonths: Math.max(0, Math.round(Number(fd.get('lifeMonths')) || 0)),
        manualValue: String(fd.get('manualValue') || '').trim() !== '' ? Math.max(0, Number(fd.get('manualValue')) || 0) : '',
        extraCosts: Array.isArray(item?.extraCosts) ? item.extraCosts : [],
        emoji: finalEmoji,
        photo: photoDataUrl,
        note: String(fd.get('note') || '').trim(),
        status: item?.status || 'active',
        resalePrice: item?.resalePrice || 0,
        endDate: item?.endDate || ''
      };

      await onSave(payload);
      closeModal();
    });
  });
}

/**
 * 打卡 / 补录 / 编辑使用流水弹窗
 */
export function openLogModal({ item, log = null, defaultDate = getTodayStr(), defaultAmount = null, onSave, onDelete }) {
  const isEdit = Boolean(log);
  const isDuration = item.mode === 'duration';
  const unit = item.unit || '次';
  const step = !isDuration && Number(item.defaultStep) > 0 ? Number(item.defaultStep) : 1;

  const initDate = log?.date || defaultDate || getTodayStr();
  const initAmount = log ? log.amount : (defaultAmount ?? (isDuration ? 30 : step));

  const countChoices = Array.from(new Set([step, 1, step * 2, step * 3, step * 5]))
    .filter((v) => v > 0)
    .sort((a, b) => a - b)
    .slice(0, 5);

  const presets = isDuration
    ? [
      { label: '15 分', val: 15 },
      { label: '30 分', val: 30 },
      { label: '45 分', val: 45 },
      { label: '1 小时', val: 60 },
      { label: '1.5 小时', val: 90 },
      { label: '2 小时', val: 120 }
    ]
    : countChoices.map((v) => ({ label: `${formatNum(v)} ${unit}`, val: v }));

  const initHours = isDuration ? Math.floor(initAmount / 60) : 0;
  const initMins = isDuration ? Math.round(initAmount % 60) : 0;

  const body = `
    <form class="form-stack" id="log-form">
      <div class="field">
        <label>快捷选择</label>
        <div class="preset-pills" id="log-presets">
          ${presets.map((p) => `<button type="button" class="preset-pill ${p.val === initAmount ? 'active' : ''}" data-val="${p.val}">${p.label}</button>`).join('')}
        </div>
      </div>

      ${isDuration ? `
        <div class="form-row-2">
          <div class="field">
            <label>小时</label>
            <input type="number" name="hours" min="0" max="240" step="1" value="${initHours}" />
          </div>
          <div class="field">
            <label>分钟</label>
            <input type="number" name="minutes" min="0" max="1440" step="1" value="${initMins}" />
          </div>
        </div>
      ` : `
        <div class="field">
          <label>本次用量 (${esc(unit)})</label>
          <input type="number" name="amount" min="0.1" step="any" required value="${initAmount}" />
        </div>
      `}

      <div class="field">
        <label>使用日期</label>
        <input type="date" name="date" required value="${esc(initDate)}" />
      </div>

      <div class="field">
        <label>备注（选填）</label>
        <input type="text" name="note" maxlength="80" placeholder="记录场景、剂量或感受…" value="${esc(log?.note || '')}" />
      </div>

      <div style="display:flex;gap:10px;">
        ${isEdit && onDelete ? `<button type="button" id="log-delete-btn" class="btn-danger" style="flex:0 0 auto;">删除</button>` : ''}
        <button type="submit" class="btn-primary full-width">${isEdit ? '保存记录' : '确认打卡'}</button>
      </div>
    </form>
  `;

  mountSheet(isEdit ? `编辑「${item.name}」记录` : `记录「${item.name}」使用`, body, (sheet) => {
    const form = sheet.querySelector('#log-form');

    sheet.querySelector('#log-presets').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-val]');
      if (!btn) return;
      const val = Number(btn.dataset.val);
      sheet.querySelectorAll('.preset-pill').forEach((el) => el.classList.toggle('active', el === btn));
      if (isDuration) {
        form.elements.hours.value = Math.floor(val / 60);
        form.elements.minutes.value = val % 60;
      } else {
        form.elements.amount.value = val;
      }
    });

    sheet.querySelector('#log-delete-btn')?.addEventListener('click', async () => {
      if (!confirm('确定删除这条使用记录吗？')) return;
      await onDelete(log.id);
      closeModal();
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      let amount = 0;
      if (isDuration) {
        amount = (Number(form.elements.hours.value) || 0) * 60 + (Number(form.elements.minutes.value) || 0);
      } else {
        amount = Number(form.elements.amount.value) || 0;
      }
      if (amount <= 0) {
        alert(isDuration ? '请填写大于 0 的使用时长' : '请填写大于 0 的用量');
        return;
      }
      await onSave({
        ...(log || {}),
        itemId: item.id,
        date: form.elements.date.value || getTodayStr(),
        amount,
        note: form.elements.note.value.trim()
      });
      closeModal();
    });
  });
}

/**
 * 物品结项 / 退役 / 转卖回血弹窗
 */
export function openFinishModal({ item, metrics, onSave }) {
  const today = getTodayStr();
  let status = item.status !== 'active' ? item.status : 'used_up';
  const initEndDate = item.endDate || today;
  const initResale = item.resalePrice || '';

  const body = `
    <form class="form-stack" id="finish-form">
      <div class="field">
        <label>退役原因</label>
        <div class="segmented three" id="finish-status-seg">
          <button type="button" class="segmented-btn ${status === 'used_up' ? 'active' : ''}" data-status="used_up">已用完</button>
          <button type="button" class="segmented-btn ${status === 'sold' ? 'active' : ''}" data-status="sold">已转卖</button>
          <button type="button" class="segmented-btn ${status === 'broken' ? 'active' : ''}" data-status="broken">过期/报废</button>
        </div>
      </div>

      <div class="field">
        <label>退役结束日期</label>
        <input type="date" name="endDate" required value="${esc(initEndDate)}" />
      </div>

      <div class="field" id="resale-field" style="${status === 'sold' ? '' : 'display:none;'}">
        <label>转卖回血金额 (元)</label>
        <input type="number" name="resalePrice" min="0" step="0.01" placeholder="卖出到手金额" value="${esc(initResale)}" />
      </div>

      <div class="metric-box" id="finish-preview"></div>

      <button type="submit" class="btn-primary full-width">确认退役并锁定最终成本</button>
    </form>
  `;

  mountSheet(`退役结项「${item.name}」`, body, (sheet) => {
    const form = sheet.querySelector('#finish-form');
    const resaleField = sheet.querySelector('#resale-field');
    const previewEl = sheet.querySelector('#finish-preview');

    const updatePreview = () => {
      sheet.querySelectorAll('#finish-status-seg .segmented-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.status === status);
      });
      resaleField.style.display = status === 'sold' ? '' : 'none';
      const endDate = form.elements.endDate.value || today;
      const resale = status === 'sold' ? Math.max(0, Number(form.elements.resalePrice.value) || 0) : 0;

      if (!metrics.hasKnownPrice) {
        previewEl.innerHTML = `
          <div class="metric-box-label">退役复盘预览</div>
          <div class="metric-box-val" style="color:var(--text);">价格未知</div>
          <div class="metric-box-hint">累计使用 ${formatNum(metrics.totalAmount)} ${esc(metrics.unitLabel || '')}</div>
        `;
        return;
      }

      const net = Math.max(0, (metrics.price || 0) - resale);
      const wasteHint = metrics.consumable && metrics.consumable.remaining > 0
        ? ` · 剩余未用 ${formatNum(metrics.consumable.remaining)} ${esc(metrics.unitLabel)}`
        : '';

      if (!metrics.effectiveStart) {
        const uCost = metrics.totalAmount > 0
          ? (item.mode === 'duration' ? net / (metrics.totalAmount / 60) : net / metrics.totalAmount)
          : null;
        previewEl.innerHTML = `
          <div class="metric-box-label">退役复盘预览（购买日期未知）</div>
          <div class="metric-box-val" style="color:var(--blue);">${uCost !== null ? formatMoney(uCost, metrics.isUnitEstimate) : formatMoney(net, metrics.isPriceEstimate)} <span class="cost-unit">${uCost !== null ? `/ ${esc(metrics.unitLabel)}` : '净花费'}</span></div>
          <div class="metric-box-hint">净花费 ${formatMoney(net, metrics.isPriceEstimate)}${wasteHint}</div>
        `;
        return;
      }

      const days = Math.max(1, diffDays(metrics.effectiveStart, endDate) + 1);
      const daily = net / days;
      previewEl.innerHTML = `
        <div class="metric-box-label">退役复盘预览</div>
        <div class="metric-box-val" style="color:var(--blue);">${formatMoney(daily, metrics.isDailyEstimate)} <span class="cost-unit">/ 天</span></div>
        <div class="metric-box-hint">净花费 ${formatMoney(net, metrics.isPriceEstimate)} · 共服役 ${days} 天${status === 'sold' && resale > 0 ? `（回血 ${formatMoney(resale)}）` : ''}${wasteHint}</div>
      `;
    };
    updatePreview();

    sheet.querySelector('#finish-status-seg').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-status]');
      if (!btn) return;
      status = btn.dataset.status;
      updatePreview();
    });
    form.elements.endDate.addEventListener('input', updatePreview);
    form.elements.resalePrice.addEventListener('input', updatePreview);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      await onSave({
        ...item,
        status,
        endDate: form.elements.endDate.value || today,
        resalePrice: status === 'sold' ? Math.max(0, Number(form.elements.resalePrice.value) || 0) : 0
      });
      closeModal();
    });
  });
}

/**
 * 分类拖拽排序与管理弹窗（支持 iPhone 触摸拖动 + 鼠标拖动 + ↑↓微调 + 改名同步）
 */
export function openCategoriesModal({ categories, itemCounts = {}, onChange, onRename }) {
  let list = [...categories];
  const counts = { ...itemCounts };
  let pendingDeleteIdx = null;
  let statusMsg = '支持删除任意默认分类；每次增删、改名或拖动排序会自动保存。';

  const renderInner = () => {
    let migrateBoxHtml = '';
    if (pendingDeleteIdx !== null && list[pendingDeleteIdx]) {
      const delName = list[pendingDeleteIdx];
      const delCount = counts[delName] || 0;
      const targets = list.filter((_, i) => i !== pendingDeleteIdx);
      const defaultTarget = targets.includes('其他') ? '其他' : (targets[0] || '');
      migrateBoxHtml = `
        <div class="form-section-box" id="cat-migrate-box" style="border:1.5px solid var(--orange);background:var(--orange-soft);">
          <div style="font-size:13px;font-weight:600;color:var(--text);">
            「${esc(delName)}」下还有 ${delCount} 件物品，删除后自动迁移到：
          </div>
          <div style="display:flex;gap:8px;align-items:center;margin-top:8px;">
            <select id="cat-migrate-target" style="flex:1;height:38px;border-radius:10px;border:none;background:var(--bg-elevated);padding:0 10px;font-size:14px;">
              ${targets.map((t) => `<option value="${esc(t)}" ${t === defaultTarget ? 'selected' : ''}>${esc(t)}</option>`).join('')}
            </select>
            <button type="button" id="cat-migrate-confirm" class="btn-quick danger" style="height:38px;padding:0 12px;font-size:13px;">确认删除</button>
            <button type="button" id="cat-migrate-cancel" class="btn-quick neutral" style="height:38px;padding:0 10px;font-size:13px;">取消</button>
          </div>
        </div>
      `;
    }

    return `
      <div class="form-stack" id="cat-manager-root">
        <div style="display:flex;gap:8px;">
          <input id="new-cat-input" type="text" maxlength="10" placeholder="输入新小分类，如：裤子、鞋子、帽子" style="flex:1;height:42px;background:var(--bg-secondary);border:none;border-radius:12px;padding:0 12px;outline:none;" />
          <button type="button" id="add-cat-btn" class="btn-primary" style="height:42px;padding:0 16px;">添加</button>
        </div>
        <div class="field-hint" id="cat-status-hint">${esc(statusMsg)}</div>
        ${migrateBoxHtml}
        <div class="cat-sort-list" id="cat-sort-list">
          ${list.map((c, idx) => `
            <div class="cat-sort-item" data-idx="${idx}" data-cat="${esc(c)}">
              <span class="cat-drag-handle" data-drag-handle="1" aria-label="拖动排序">${icon('grip', 18)}</span>
              <button type="button" class="cat-name-btn" data-rename-idx="${idx}">
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(c)}</span>
                <span class="badge badge-gray">${counts[c] || 0} 件</span>
              </button>
              <div style="display:flex;align-items:center;gap:4px;">
                <button type="button" class="btn-quick neutral" style="padding:4px 7px;font-size:12px;" data-move-up="${idx}" ${idx === 0 ? 'disabled style="opacity:0.35;padding:4px 7px;font-size:12px;"' : ''}>↑</button>
                <button type="button" class="btn-quick neutral" style="padding:4px 7px;font-size:12px;" data-move-down="${idx}" ${idx === list.length - 1 ? 'disabled style="opacity:0.35;padding:4px 7px;font-size:12px;"' : ''}>↓</button>
                ${list.length > 1 ? `<button type="button" class="btn-quick danger" style="padding:4px 7px;" data-del-idx="${idx}" aria-label="删除">${icon('close', 13)}</button>` : ''}
              </div>
            </div>
          `).join('')}
        </div>
        <button type="button" id="close-cats-btn" class="btn-primary full-width">完成</button>
      </div>
    `;
  };

  const bind = (sheet) => {
    const rootEl = sheet.querySelector('#cat-manager-root');
    const listEl = sheet.querySelector('#cat-sort-list');

    const rerender = () => {
      rootEl.outerHTML = renderInner();
      bind(sheet);
    };

    const persistNow = async (tipText) => {
      statusMsg = tipText || '已自动保存 ✓';
      if (onChange) await onChange([...list]);
      rerender();
    };

    const addCat = async () => {
      const input = sheet.querySelector('#new-cat-input');
      const val = input.value.trim();
      if (!val) return;
      if (list.includes(val)) {
        alert('该分类已经存在');
        return;
      }
      pendingDeleteIdx = null;
      list.push(val);
      await persistNow(`已添加「${val}」并自动保存 ✓`);
    };

    sheet.querySelector('#add-cat-btn').addEventListener('click', addCat);
    sheet.querySelector('#new-cat-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        addCat();
      }
    });

    sheet.querySelector('#cat-migrate-cancel')?.addEventListener('click', () => {
      pendingDeleteIdx = null;
      rerender();
    });

    sheet.querySelector('#cat-migrate-confirm')?.addEventListener('click', async () => {
      if (pendingDeleteIdx === null || !list[pendingDeleteIdx]) return;
      const oldName = list[pendingDeleteIdx];
      const targetName = sheet.querySelector('#cat-migrate-target')?.value;
      if (!targetName || targetName === oldName) return;
      const movedCount = counts[oldName] || 0;
      if (onRename) await onRename(oldName, targetName);
      counts[targetName] = (counts[targetName] || 0) + movedCount;
      delete counts[oldName];
      list.splice(pendingDeleteIdx, 1);
      pendingDeleteIdx = null;
      await persistNow(`已删除「${oldName}」，${movedCount} 件物品已迁至「${targetName}」 ✓`);
    });

    listEl.addEventListener('click', async (e) => {
      const up = e.target.closest('[data-move-up]');
      if (up) {
        const i = Number(up.dataset.moveUp);
        if (i > 0) {
          pendingDeleteIdx = null;
          [list[i - 1], list[i]] = [list[i], list[i - 1]];
          await persistNow('排序已自动保存 ✓');
        }
        return;
      }
      const down = e.target.closest('[data-move-down]');
      if (down) {
        const i = Number(down.dataset.moveDown);
        if (i < list.length - 1) {
          pendingDeleteIdx = null;
          [list[i + 1], list[i]] = [list[i], list[i + 1]];
          await persistNow('排序已自动保存 ✓');
        }
        return;
      }
      const del = e.target.closest('[data-del-idx]');
      if (del) {
        if (list.length <= 1) {
          alert('至少需要保留 1 个分类');
          return;
        }
        const i = Number(del.dataset.delIdx);
        const delName = list[i];
        const cnt = counts[delName] || 0;
        if (cnt > 0) {
          pendingDeleteIdx = i;
          rerender();
          sheet.querySelector('#cat-migrate-box')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          return;
        }
        pendingDeleteIdx = null;
        list.splice(i, 1);
        const fallbackTarget = list.includes('其他') ? '其他' : list[0];
        if (onRename && fallbackTarget) await onRename(delName, fallbackTarget);
        await persistNow(`已删除分类「${delName}」并自动保存 ✓`);
        return;
      }
      const ren = e.target.closest('[data-rename-idx]');
      if (ren) {
        const i = Number(ren.dataset.renameIdx);
        const oldName = list[i];
        const nextName = prompt(`重命名分类「${oldName}」：`, oldName);
        if (!nextName) return;
        const trimmed = nextName.trim();
        if (!trimmed || trimmed === oldName) return;
        if (list.includes(trimmed)) {
          alert('已存在同名分类');
          return;
        }
        pendingDeleteIdx = null;
        list[i] = trimmed;
        counts[trimmed] = counts[oldName] || 0;
        delete counts[oldName];
        if (onRename) await onRename(oldName, trimmed);
        await persistNow(`已将「${oldName}」改名为「${trimmed}」并自动保存 ✓`);
      }
    });

    // Pointer Events 触摸/鼠标拖拽排序
    let dragEl = null;
    listEl.addEventListener('pointerdown', (e) => {
      const handle = e.target.closest('[data-drag-handle]');
      if (!handle) return;
      const itemEl = handle.closest('.cat-sort-item');
      if (!itemEl) return;
      e.preventDefault();
      dragEl = itemEl;
      dragEl.classList.add('dragging');
      handle.setPointerCapture?.(e.pointerId);

      const onMove = (ev) => {
        if (!dragEl) return;
        const siblings = Array.from(listEl.querySelectorAll('.cat-sort-item:not(.dragging)'));
        for (const sib of siblings) {
          const rect = sib.getBoundingClientRect();
          const midY = rect.top + rect.height / 2;
          if (ev.clientY < midY) {
            listEl.insertBefore(dragEl, sib);
            return;
          }
        }
        listEl.appendChild(dragEl);
      };

      const onEnd = async () => {
        if (!dragEl) return;
        dragEl.classList.remove('dragging');
        list = Array.from(listEl.querySelectorAll('.cat-sort-item')).map((el) => el.dataset.cat);
        dragEl = null;
        pendingDeleteIdx = null;
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onEnd);
        window.removeEventListener('pointercancel', onEnd);
        await persistNow('排序已自动保存 ✓');
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onEnd);
      window.addEventListener('pointercancel', onEnd);
    });

    sheet.querySelector('#close-cats-btn').addEventListener('click', closeModal);
  };

  mountSheet('分类排序与管理', renderInner(), bind);
}

/**
 * PWA 安装指引弹窗
 */
export function openInstallGuideModal() {
  const body = `
    <div class="form-stack" style="font-size:14px;color:var(--text-secondary);">
      <div class="metric-box">
        <div style="font-weight:700;color:var(--text);margin-bottom:6px;">iPhone / iPad（Safari 浏览器）</div>
        <div>1. 用系统自带 Safari 打开本页面网址</div>
        <div>2. 点击底部中间的「分享」图标（方框带向上箭头）</div>
        <div>3. 向下滑动，点击「添加到主屏幕」→「添加」</div>
      </div>
      <div class="metric-box">
        <div style="font-weight:700;color:var(--text);margin-bottom:6px;">Android 手机（Chrome / Edge / 系统浏览器）</div>
        <div>1. 点击右上角「⋮」菜单</div>
        <div>2. 选择「安装应用」或「添加到主屏幕」</div>
      </div>
      <p style="margin:0;font-size:12px;color:var(--text-tertiary);">添加后可像普通 App 一样全屏运行、支持断网离线打卡。建议定期在设置中导出 JSON 备份文件防换机丢失。</p>
      <button type="button" class="btn-primary full-width" data-close-modal="1">我知道了</button>
    </div>
  `;
  mountSheet('添加到手机主屏幕', body, (sheet) => {
    sheet.querySelector('[data-close-modal]')?.addEventListener('click', closeModal);
  });
}
