// Bottom Sheet 弹窗组件集合（支持消耗品余量、保质期/PAO、3档日期、4档价格、历史基数）
import { icon } from './icons.js';
import { getTodayStr, formatMoney, formatNum, diffDays } from './calc.js';
import { compressImageFile } from './db.js';

export function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const EMOJI_PRESETS = ['📦', '💊', '🧴', '📱', '💻', '🎧', '⌚', '📷', '👟', '👕', '🧥', '👜', '💄', '🏋️', '🚲', '🎮', '📚', '☕', '🛋️', '🎫'];
const UNIT_PRESETS = ['次', '穿', '粒', '片', '张', '袋', '瓶', 'ml'];

const modalRoot = () => document.getElementById('modal-root');

export function closeModal() {
  const root = modalRoot();
  if (root) root.innerHTML = '';
}

function mountSheet(title, bodyHtml, onMount) {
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
export function openItemFormModal({ item = null, categories = [], onSave }) {
  const isEdit = Boolean(item);
  const today = getTodayStr();
  const thisYear = new Date().getFullYear();

  let selectedEmoji = item?.emoji || '📦';
  let photoDataUrl = item?.photo || '';
  let currentMode = item?.mode || 'count';
  let priceType = item?.priceType || 'exact'; // exact | estimate | unknown | gift
  let datePrecision = item?.datePrecision || 'exact'; // exact | month | year | unknown

  const initFuzzyYear = datePrecision === 'year'
    ? (item?.fuzzyDate || String(thisYear - 1))
    : String(thisYear - 1);
  const initFuzzyMonth = datePrecision === 'month'
    ? (item?.fuzzyDate || today.slice(0, 7))
    : today.slice(0, 7);
  const initFuzzySub = datePrecision === 'year' ? 'year' : 'month';
  let fuzzySubMode = initFuzzySub;

  const initHistHours = item?.mode === 'duration' && item?.initialUsage
    ? Number((item.initialUsage / 60).toFixed(1))
    : '';
  const initHistCount = item?.mode === 'count' && item?.initialUsage
    ? item.initialUsage
    : '';

  const catOptions = categories.map((c) =>
    `<option value="${esc(c)}" ${(item?.category || categories[0]) === c ? 'selected' : ''}>${esc(c)}</option>`
  ).join('');

  const body = `
    <form class="form-stack" id="item-form">
      <div class="form-row-2">
        <div class="field" style="grid-column:span 2;">
          <label>物品名称 *</label>
          <input name="name" type="text" required maxlength="40" placeholder="例如：维生素D3、补水面膜、降噪耳机" value="${esc(item?.name || '')}" />
        </div>
      </div>

      <div class="field">
        <label>分类</label>
        <select name="category">${catOptions}</select>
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
          <input name="price" type="number" step="0.01" min="0" placeholder="0.00" value="${item && item.price !== null && item.price !== undefined && priceType !== 'gift' && priceType !== 'unknown' ? esc(item.price) : ''}" />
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
              ${UNIT_PRESETS.map((u) => `<button type="button" class="preset-pill ${(item?.unit || '次') === u ? 'active' : ''}" data-unit="${u}" style="padding:5px 10px;font-size:12px;">${u}</button>`).join('')}
            </div>
            <input name="unit" type="text" maxlength="6" placeholder="次 / 粒 / 张 / ml" value="${esc(item?.unit || '次')}" style="margin-top:4px;" />
          </div>
          <div class="form-row-2">
            <div class="field">
              <label>总份量/数量（选填）</label>
              <input name="totalQuantity" type="number" step="any" min="0" placeholder="如 60 粒 / 20 张" value="${item?.totalQuantity ? esc(item.totalQuantity) : ''}" />
            </div>
            <div class="field">
              <label>默认每次用量</label>
              <input name="defaultStep" type="number" step="any" min="0.1" placeholder="默认 1" value="${item?.defaultStep ? esc(item.defaultStep) : '1'}" />
            </div>
          </div>
          <span class="field-hint" style="margin-top:-4px;">填了总量会自动展示剩余进度条，首页按钮自动变成「-每次用量」。</span>
        </div>

        <div class="form-row-2">
          <div class="field" id="initial-usage-wrap">
            <label id="initial-usage-label">建档前已用（选填）</label>
            <input name="initialUsage" type="number" step="any" min="0" placeholder="旧物可填约数" value="${esc(currentMode === 'duration' ? initHistHours : initHistCount)}" />
          </div>
          <div class="field" id="target-cost-wrap">
            <label id="target-label">回本目标单价（选填）</label>
            <input name="targetCost" type="number" step="0.1" min="0" placeholder="如 10" value="${item?.targetCost ? esc(item.targetCost) : ''}" />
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
            <input name="purchaseDate" type="date" value="${esc(item?.purchaseDate || today)}" />
          </div>
          <div class="field">
            <label>启用/开封日（选填）</label>
            <input name="startDate" type="date" value="${esc(item?.startDate || '')}" />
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

      <div class="form-section-box">
        <div class="form-section-title">保质期 / 有效期提醒（选填，适合药品/面膜/护肤品）</div>
        <div class="form-row-2">
          <div class="field">
            <label>保质期至（具体日期）</label>
            <input name="expiryDate" type="date" value="${esc(item?.expiryDate || '')}" />
          </div>
          <div class="field">
            <label>开封后保质月数 (PAO)</label>
            <input name="paoMonths" type="number" min="0" max="120" step="1" placeholder="如 6 或 12" value="${item?.paoMonths ? esc(item.paoMonths) : ''}" />
          </div>
        </div>
        <span class="field-hint">两者都填时自动取较早日期；到期前 30 天内橙标提醒「注意保质期」。</span>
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

      <div class="field">
        <label>或选一个图标</label>
        <div class="emoji-picker" id="emoji-picker">
          ${EMOJI_PRESETS.map((em) => `<button type="button" class="emoji-opt ${em === selectedEmoji ? 'active' : ''}" data-emoji="${em}">${em}</button>`).join('')}
        </div>
      </div>

      <div class="field">
        <label>备注（选填）</label>
        <textarea name="note" rows="2" maxlength="160" placeholder="服用说明、存放位置或使用心得…">${esc(item?.note || '')}</textarea>
      </div>

      <button type="submit" class="btn-primary full-width">${isEdit ? '保存修改' : '添加到我的物品'}</button>
    </form>
  `;

  mountSheet(isEdit ? '编辑物品' : '记一件新物品', body, (sheet) => {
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
        modeHintEl.textContent = '适合药品(粒/片)、面膜(张)、衣服、跑鞋等；填总量可自动追踪余量。';
        countExtraWrap.style.display = '';
        initialWrap.style.display = '';
        initialLabel.textContent = '建档前已用数量（选填）';
        targetLabel.textContent = '回本目标单价 (选填)';
      } else if (currentMode === 'duration') {
        modeHintEl.textContent = '适合耳机、游戏机、健身卡等，支持快捷录时长和实时计时。';
        countExtraWrap.style.display = 'none';
        initialWrap.style.display = '';
        initialLabel.textContent = '建档前已用小时（选填）';
        targetLabel.textContent = '目标每小时成本 (选填)';
      } else {
        modeHintEl.textContent = '适合手机、床垫、会员年卡等，无需打卡自动按天计算。';
        countExtraWrap.style.display = 'none';
        initialWrap.style.display = 'none';
        targetLabel.textContent = '目标日均成本 (选填)';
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

    sheet.querySelector('#emoji-picker').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-emoji]');
      if (!btn) return;
      selectedEmoji = btn.dataset.emoji;
      sheet.querySelectorAll('.emoji-opt').forEach((el) => el.classList.toggle('active', el === btn));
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

      const payload = {
        ...(item || {}),
        name,
        price,
        priceType,
        category: String(fd.get('category') || '其他'),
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
        emoji: selectedEmoji,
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
 * 分类管理弹窗
 */
export function openCategoriesModal({ categories, onSave }) {
  let list = [...categories];

  const renderBody = () => `
    <div class="form-stack">
      <div style="display:flex;gap:8px;">
        <input id="new-cat-input" type="text" maxlength="10" placeholder="输入新分类名，如：宠物、母婴" style="flex:1;background:var(--bg-secondary);border:none;border-radius:12px;padding:10px 12px;outline:none;" />
        <button type="button" id="add-cat-btn" class="btn-primary" style="padding:10px 16px;">添加</button>
      </div>
      <div class="preset-pills" id="cat-list-wrap">
        ${list.map((c) => `
          <span class="preset-pill" style="display:inline-flex;align-items:center;gap:6px;">
            ${esc(c)}
            ${list.length > 1 ? `<button type="button" data-del-cat="${esc(c)}" style="color:var(--text-tertiary);display:inline-flex;">${icon('close', 13)}</button>` : ''}
          </span>
        `).join('')}
      </div>
      <button type="button" id="save-cats-btn" class="btn-primary full-width">保存分类</button>
    </div>
  `;

  const bind = (sheet) => {
    sheet.querySelector('#add-cat-btn').addEventListener('click', () => {
      const input = sheet.querySelector('#new-cat-input');
      const val = input.value.trim();
      if (!val || list.includes(val)) return;
      list.push(val);
      sheet.querySelector('.form-stack').outerHTML = renderBody();
      bind(sheet);
    });
    sheet.querySelector('#cat-list-wrap').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-del-cat]');
      if (!btn) return;
      list = list.filter((c) => c !== btn.dataset.delCat);
      sheet.querySelector('.form-stack').outerHTML = renderBody();
      bind(sheet);
    });
    sheet.querySelector('#save-cats-btn').addEventListener('click', async () => {
      await onSave(list);
      closeModal();
    });
  };

  mountSheet('管理物品分类', renderBody(), bind);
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
