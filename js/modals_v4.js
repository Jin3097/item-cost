// v4.0 扩展弹窗：追加维护/配件费、心愿单冷静期模拟、固定套装与临时多选批量打卡
import { icon } from './icons.js';
import { getTodayStr, formatMoney, formatNum } from './calc.js';
import { genId } from './db.js';
import { esc, mountSheet, closeModal } from './modals.js';

/**
 * 1. 单品追加维护 / 配件 / 耗材费弹窗
 */
export function openExtraCostModal({ item, onSave }) {
  const today = getTodayStr();
  const body = `
    <form class="form-stack" id="extra-cost-form">
      <div class="form-row-2">
        <div class="field">
          <label>费用金额 (元) *</label>
          <input name="amount" type="number" step="0.01" min="0.01" required placeholder="例如 99" />
        </div>
        <div class="field">
          <label>发生日期</label>
          <input name="date" type="date" required value="${esc(today)}" />
        </div>
      </div>
      <div class="field">
        <label>费用说明 *</label>
        <input name="note" type="text" required maxlength="40" placeholder="例如：更换电池、买保护壳、换滤芯、干洗" />
      </div>
      <span class="field-hint">该笔费用将自动并入「${esc(item.name)}」的总净花费，重新计算真实日均与单次成本。</span>
      <button type="submit" class="btn-primary full-width">计入总成本</button>
    </form>
  `;

  mountSheet(`追加「${item.name}」维护/配件费`, body, (sheet) => {
    sheet.querySelector('#extra-cost-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const amount = Math.max(0, Number(fd.get('amount')) || 0);
      const note = String(fd.get('note') || '').trim();
      if (amount <= 0 || !note) return;
      await onSave({
        id: genId('ec'),
        date: String(fd.get('date') || today),
        amount,
        note
      });
      closeModal();
    });
  });
}

/**
 * 2. 新建 / 编辑心愿单（买前模拟成本 + 冷静期倒计时）
 */
export function openWishFormModal({ wish = null, categories = [], onSave }) {
  const isEdit = Boolean(wish);
  let coolDays = wish?.coolDays ?? 7;
  let expectedUnit = wish?.expectedUnit || '次';

  const catOptions = categories.map((c) =>
    `<option value="${esc(c)}" ${(wish?.category || categories[0]) === c ? 'selected' : ''}>${esc(c)}</option>`
  ).join('');

  const body = `
    <form class="form-stack" id="wish-form">
      <div class="form-row-2">
        <div class="field" style="grid-column:span 2;">
          <label>想买什么？*</label>
          <input name="name" type="text" required maxlength="40" placeholder="例如：新款运动相机、羊毛开衫" value="${esc(wish?.name || '')}" />
        </div>
      </div>

      <div class="form-row-2">
        <div class="field">
          <label>预估价格 (元) *</label>
          <input name="price" type="number" step="0.01" min="0" required placeholder="0.00" value="${wish ? esc(wish.price) : ''}" />
        </div>
        <div class="field">
          <label>小分类</label>
          <select name="category">${catOptions}</select>
        </div>
      </div>

      <div class="form-section-box">
        <div class="form-section-title">买前成本模拟（防冲动消费）</div>
        <div class="form-row-2">
          <div class="field">
            <label>预计总共会用</label>
            <input name="expectedUses" type="number" step="1" min="0" placeholder="如 30" value="${wish?.expectedUses ? esc(wish.expectedUses) : ''}" />
          </div>
          <div class="field">
            <label>预计计量单位</label>
            <select name="expectedUnit">
              ${['次', '天', '小时', '穿', '粒', '张'].map((u) => `<option value="${u}" ${expectedUnit === u ? 'selected' : ''}>${u}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="metric-box" id="wish-sim-preview" style="background:var(--bg-elevated);"></div>
      </div>

      <div class="field">
        <label>设置冷静期倒计时</label>
        <div class="segmented four" id="cool-days-seg">
          ${[3, 7, 14, 30].map((d) => `<button type="button" class="segmented-btn ${coolDays === d ? 'active' : ''}" data-cool="${d}">${d} 天</button>`).join('')}
        </div>
      </div>

      <div class="form-row-2">
        <div class="field">
          <label>图标（可输 Emoji）</label>
          <input name="emoji" type="text" maxlength="6" placeholder="✨" value="${esc(wish?.emoji || '✨')}" />
        </div>
        <div class="field">
          <label>心动理由（选填）</label>
          <input name="reason" type="text" maxlength="60" placeholder="为什么想买？" value="${esc(wish?.reason || '')}" />
        </div>
      </div>

      <button type="submit" class="btn-primary full-width">${isEdit ? '保存心愿' : '加入心愿单冷静一下'}</button>
    </form>
  `;

  mountSheet(isEdit ? '编辑心愿单' : '加入买前心愿单', body, (sheet) => {
    const form = sheet.querySelector('#wish-form');
    const previewEl = sheet.querySelector('#wish-sim-preview');

    const updatePreview = () => {
      const p = Math.max(0, Number(form.elements.price.value) || 0);
      const u = Math.max(0, Number(form.elements.expectedUses.value) || 0);
      const unit = form.elements.expectedUnit.value || '次';
      if (p > 0 && u > 0) {
        const each = p / u;
        previewEl.innerHTML = `
          <div class="metric-box-label">如果买下来用满 ${u} ${esc(unit)}</div>
          <div class="metric-box-val" style="color:var(--blue);font-size:18px;">${formatMoney(each)} <span class="cost-unit">/ ${esc(unit)}</span></div>
          <div class="metric-box-hint">${each > 50 ? '单次成本偏高，建议先冷静几天再决定！' : '性价比看起来还不错，冷静期后再确认是否刚需。'}</div>
        `;
      } else {
        previewEl.innerHTML = `<div class="metric-box-hint">填上预估价格与预计使用次数/天数，立即模拟单次成本。</div>`;
      }
    };
    updatePreview();

    form.elements.price.addEventListener('input', updatePreview);
    form.elements.expectedUses.addEventListener('input', updatePreview);
    form.elements.expectedUnit.addEventListener('change', updatePreview);

    sheet.querySelector('#cool-days-seg').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-cool]');
      if (!btn) return;
      coolDays = Number(btn.dataset.cool);
      sheet.querySelectorAll('#cool-days-seg .segmented-btn').forEach((b) => {
        b.classList.toggle('active', Number(b.dataset.cool) === coolDays);
      });
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const name = String(fd.get('name') || '').trim();
      if (!name) return;
      await onSave({
        ...(wish || {}),
        id: wish?.id || genId('wish'),
        name,
        price: Math.max(0, Number(fd.get('price')) || 0),
        category: String(fd.get('category') || '其他'),
        expectedUses: Math.max(0, Number(fd.get('expectedUses')) || 0),
        expectedUnit: String(fd.get('expectedUnit') || '次'),
        coolDays,
        emoji: String(fd.get('emoji') || '').trim() || '✨',
        reason: String(fd.get('reason') || '').trim(),
        status: wish?.status || 'waiting',
        createdDate: wish?.createdDate || getTodayStr(),
        createdAt: wish?.createdAt || Date.now()
      });
      closeModal();
    });
  });
}

/**
 * 3. 固定套装一键打卡 + 临时多选批量打卡弹窗
 */
export function openBatchComboModal({ items = [], combos = [], onRunBatch, onSaveCombos }) {
  const activeLoggable = items.filter((it) => it.status === 'active' && it.mode !== 'days');
  let modeTab = combos.length > 0 ? 'combos' : 'batch'; // combos | batch | create_combo
  let localCombos = [...combos];
  const selectedMap = new Map(); // itemId -> amount

  const getDefaultAmt = (it) => (it.mode === 'duration' ? 30 : (Number(it.defaultStep) > 0 ? Number(it.defaultStep) : 1));
  const fmtEntryAmt = (it, amt) => (it.mode === 'duration' ? `${amt}分` : `${formatNum(amt)}${it.unit || '次'}`);

  const renderContent = () => {
    if (activeLoggable.length === 0) {
      return `
        <div class="empty-state" style="box-shadow:none;padding:24px 12px;">
          <div class="empty-emoji">⚡</div>
          <h3 class="empty-title">暂无可打卡的在役物品</h3>
          <p class="empty-sub">先添加几件「按次/余量」或「按时长」物品，即可在这里组合套装或一键批量打卡。</p>
        </div>
      `;
    }

    if (modeTab === 'create_combo') {
      return `
        <form class="form-stack" id="combo-create-form">
          <div class="form-row-2">
            <div class="field">
              <label>套装名称 *</label>
              <input name="name" type="text" required maxlength="20" placeholder="例如：每日保健品、早起护肤" />
            </div>
            <div class="field">
              <label>图标</label>
              <input name="emoji" type="text" maxlength="6" value="⚡" />
            </div>
          </div>
          <div class="field">
            <label>勾选套装包含的物品（已选 ${selectedMap.size} 件）</label>
            <div class="form-stack" style="gap:7px;max-height:260px;overflow-y:auto;">
              ${activeLoggable.map((it) => {
                const checked = selectedMap.has(it.id);
                const amt = checked ? selectedMap.get(it.id) : getDefaultAmt(it);
                return `
                  <div class="batch-check-row ${checked ? 'checked' : ''}" data-toggle-pick="${esc(it.id)}">
                    <div style="display:flex;align-items:center;gap:9px;min-width:0;">
                      <span class="batch-check-box">${checked ? icon('check', 13) : ''}</span>
                      <span style="font-size:18px;">${esc(it.emoji || '📦')}</span>
                      <span style="font-weight:600;font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(it.name)}</span>
                    </div>
                    <div style="display:flex;align-items:center;gap:5px;" data-stop-toggle="1">
                      <input type="number" step="any" min="0.1" data-pick-amt="${esc(it.id)}" value="${amt}" style="width:62px;height:32px;border-radius:8px;border:none;background:var(--bg-elevated);text-align:center;font-size:13px;" />
                      <span style="font-size:12px;color:var(--text-tertiary);">${it.mode === 'duration' ? '分' : esc(it.unit || '次')}</span>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>
          <div style="display:flex;gap:8px;">
            <button type="button" id="cancel-create-combo" class="btn-secondary">返回</button>
            <button type="submit" class="btn-primary full-width">保存套装</button>
          </div>
        </form>
      `;
    }

    return `
      <div class="form-stack" id="batch-combo-root">
        <div class="segmented" id="bc-tab-seg">
          <button type="button" class="segmented-btn ${modeTab === 'combos' ? 'active' : ''}" data-bctab="combos">固定套装 (${localCombos.length})</button>
          <button type="button" class="segmented-btn ${modeTab === 'batch' ? 'active' : ''}" data-bctab="batch">今日多选打卡</button>
        </div>

        ${modeTab === 'combos' ? `
          <div class="form-stack" style="gap:10px;">
            ${localCombos.length > 0 ? localCombos.map((c) => {
              const validEntries = (c.entries || [])
                .map((en) => ({ en, item: activeLoggable.find((i) => i.id === en.itemId) }))
                .filter((x) => x.item);
              return `
                <div class="combo-card">
                  <div class="combo-head">
                    <div style="font-weight:700;font-size:15px;">${esc(c.emoji || '⚡')} ${esc(c.name)}</div>
                    <div style="display:flex;gap:6px;">
                      <button type="button" class="btn-quick danger" style="padding:5px 8px;" data-del-combo="${esc(c.id)}" aria-label="删除套装">${icon('trash', 13)}</button>
                      <button type="button" class="btn-quick solid" data-run-combo="${esc(c.id)}" ${validEntries.length === 0 ? 'disabled' : ''}>一键打卡 (${validEntries.length})</button>
                    </div>
                  </div>
                  <div class="combo-items-tags">
                    ${validEntries.length > 0
                      ? validEntries.map(({ en, item }) => `<span class="badge badge-gray">${esc(item.emoji || '')} ${esc(item.name)} · ${fmtEntryAmt(item, en.amount)}</span>`).join('')
                      : '<span class="field-hint">套装内物品已全部退役或删除</span>'
                    }
                  </div>
                </div>
              `;
            }).join('') : `
              <p class="field-hint" style="text-align:center;padding:12px 0;">还没有固定套装。把每天一起吃的药或固定装备建个套装，以后一点全搞定！</p>
            `}
            <button type="button" id="open-create-combo" class="btn-secondary full-width">${icon('plus', 15)} 新建固定套装</button>
          </div>
        ` : `
          <div class="form-stack" style="gap:10px;">
            <div class="field">
              <label>打卡日期</label>
              <input type="date" id="batch-date-input" value="${esc(getTodayStr())}" />
            </div>
            <div class="form-stack" style="gap:7px;max-height:280px;overflow-y:auto;">
              ${activeLoggable.map((it) => {
                const checked = selectedMap.has(it.id);
                const amt = checked ? selectedMap.get(it.id) : getDefaultAmt(it);
                return `
                  <div class="batch-check-row ${checked ? 'checked' : ''}" data-toggle-pick="${esc(it.id)}">
                    <div style="display:flex;align-items:center;gap:9px;min-width:0;">
                      <span class="batch-check-box">${checked ? icon('check', 13) : ''}</span>
                      <span style="font-size:18px;">${esc(it.emoji || '📦')}</span>
                      <div style="min-width:0;">
                        <div style="font-weight:600;font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(it.name)}</div>
                        <div style="font-size:11px;color:var(--text-tertiary);">${esc(it.category || '其他')}</div>
                      </div>
                    </div>
                    <div style="display:flex;align-items:center;gap:5px;" data-stop-toggle="1">
                      <input type="number" step="any" min="0.1" data-pick-amt="${esc(it.id)}" value="${amt}" style="width:62px;height:32px;border-radius:8px;border:none;background:var(--bg-elevated);text-align:center;font-size:13px;" />
                      <span style="font-size:12px;color:var(--text-tertiary);">${it.mode === 'duration' ? '分' : esc(it.unit || '次')}</span>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
            <button type="button" id="run-batch-btn" class="btn-primary full-width" ${selectedMap.size === 0 ? 'disabled style="opacity:0.5;"' : ''}>
              一键全部打卡 (${selectedMap.size} 件)
            </button>
          </div>
        `}
      </div>
    `;
  };

  const bind = (sheet) => {
    const rerender = () => {
      const container = sheet.querySelector('#batch-combo-root, #combo-create-form, .empty-state');
      if (container) container.outerHTML = renderContent();
      bind(sheet);
    };

    sheet.querySelector('#bc-tab-seg')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-bctab]');
      if (!btn) return;
      modeTab = btn.dataset.bctab;
      selectedMap.clear();
      rerender();
    });

    sheet.querySelector('#open-create-combo')?.addEventListener('click', () => {
      modeTab = 'create_combo';
      selectedMap.clear();
      rerender();
    });

    sheet.querySelector('#cancel-create-combo')?.addEventListener('click', () => {
      modeTab = 'combos';
      selectedMap.clear();
      rerender();
    });

    sheet.querySelectorAll('[data-toggle-pick]').forEach((row) => {
      row.addEventListener('click', (e) => {
        if (e.target.closest('[data-stop-toggle]')) return;
        const itemId = row.dataset.togglePick;
        const it = activeLoggable.find((x) => x.id === itemId);
        if (!it) return;
        if (selectedMap.has(itemId)) {
          selectedMap.delete(itemId);
        } else {
          const inp = row.querySelector(`[data-pick-amt="${itemId}"]`);
          selectedMap.set(itemId, Math.max(0.1, Number(inp?.value) || getDefaultAmt(it)));
        }
        rerender();
      });
    });

    sheet.querySelectorAll('[data-pick-amt]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const id = inp.dataset.pickAmt;
        const val = Math.max(0.1, Number(inp.value) || 0.1);
        selectedMap.set(id, val);
      });
    });

    sheet.querySelector('#combo-create-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (selectedMap.size === 0) {
        alert('请至少勾选 1 件物品');
        return;
      }
      const fd = new FormData(e.target);
      const name = String(fd.get('name') || '').trim();
      if (!name) return;
      const newCombo = {
        id: genId('combo'),
        name,
        emoji: String(fd.get('emoji') || '').trim() || '⚡',
        entries: Array.from(selectedMap.entries()).map(([itemId, amount]) => ({ itemId, amount }))
      };
      localCombos = [newCombo, ...localCombos];
      await onSaveCombos(localCombos);
      modeTab = 'combos';
      selectedMap.clear();
      rerender();
    });

    sheet.querySelectorAll('[data-del-combo]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('确定删除这个固定套装吗？')) return;
        localCombos = localCombos.filter((c) => c.id !== btn.dataset.delCombo);
        await onSaveCombos(localCombos);
        rerender();
      });
    });

    sheet.querySelectorAll('[data-run-combo]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const combo = localCombos.find((c) => c.id === btn.dataset.runCombo);
        if (!combo) return;
        const entries = combo.entries.filter((en) => activeLoggable.some((i) => i.id === en.itemId));
        if (entries.length === 0) return;
        await onRunBatch(entries, getTodayStr(), `套装「${combo.name}」`);
        closeModal();
      });
    });

    sheet.querySelector('#run-batch-btn')?.addEventListener('click', async () => {
      if (selectedMap.size === 0) return;
      const dateStr = sheet.querySelector('#batch-date-input')?.value || getTodayStr();
      const entries = Array.from(selectedMap.entries()).map(([itemId, amount]) => ({ itemId, amount }));
      await onRunBatch(entries, dateStr, '批量打卡');
      closeModal();
    });
  };

  mountSheet('套装与批量打卡', renderContent(), bind);
}
