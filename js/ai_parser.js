// 离线中文速录 + 自填个人 AI API Key 双引擎解析器（Key 仅存本机，绝不上云）
import { getTodayStr } from './calc.js';

const AI_CFG_KEY = 'item_cost_ai_cfg_v1';

export const AI_PRESETS = {
  deepseek: { label: 'DeepSeek V4.1 Flash', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-flash', protocol: 'openai' },
  deepseek_pro: { label: 'DeepSeek V4 Pro', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-v4-pro', protocol: 'openai' },
  qwen: { label: '通义千问 (兼容模式)', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-vl-plus', protocol: 'openai' },
  siliconflow: { label: '硅基流动 SiliconFlow', baseUrl: 'https://api.siliconflow.cn/v1', model: 'Qwen/Qwen2.5-VL-72B-Instruct', protocol: 'openai' },
  gemini: { label: 'Google Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-2.5-flash', protocol: 'gemini' },
  openai: { label: 'OpenAI / 自定义兼容', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', protocol: 'openai' }
};

export function getAIConfig() {
  try {
    const raw = localStorage.getItem(AI_CFG_KEY);
    if (!raw) return { provider: 'deepseek', baseUrl: AI_PRESETS.deepseek.baseUrl, model: AI_PRESETS.deepseek.model, apiKey: '' };
    const p = JSON.parse(raw);
    return {
      provider: p.provider || 'deepseek',
      baseUrl: String(p.baseUrl || AI_PRESETS.deepseek.baseUrl),
      model: String(p.model || AI_PRESETS.deepseek.model),
      apiKey: String(p.apiKey || '')
    };
  } catch {
    return { provider: 'deepseek', baseUrl: AI_PRESETS.deepseek.baseUrl, model: AI_PRESETS.deepseek.model, apiKey: '' };
  }
}

export function saveAIConfig(patch) {
  const next = { ...getAIConfig(), ...patch };
  localStorage.setItem(AI_CFG_KEY, JSON.stringify(next));
  return next;
}

function shiftDays(baseStr, delta) {
  const [y, m, d] = baseStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

const KEYWORD_HINTS = [
  { re: /维生|胶囊|药|片剂|钙|鱼油|益生菌|喷雾|滴眼/, cat: '药品', emoji: '💊' },
  { re: /面膜|洁面|洗面|面霜|精华|防晒|水乳|口红|护手霜|护肤/, cat: '美护', emoji: '🧴' },
  { re: /裤|牛仔|短裤|卫裤|西裤/, cat: '裤子', emoji: '👖' },
  { re: /鞋|靴|拖鞋|跑鞋|板鞋/, cat: '鞋子', emoji: '👟' },
  { re: /衣|外套|大衣|羽绒|卫衣|衬衫|T恤|毛衣|裙/, cat: '衣服', emoji: '👕' },
  { re: /耳机|手机|电脑|平板|键盘|鼠标|相机|手表|音箱|充电/, cat: '数码', emoji: '🎧' },
  { re: /滤芯|牙刷|刷头|毛巾|洗衣|纸巾|杯|锅|伞/, cat: '日用', emoji: '🪥' },
  { re: /会员|订阅|iCloud|网易云|Spotify|B站|爱奇艺|腾讯视频|网盘|月卡|年卡/, cat: '会员', emoji: '🎫' },
  { re: /哑铃|瑜伽|球拍|自行车|健身|跳绳/, cat: '运动', emoji: '🏋️' }
];

/**
 * 引擎 A：零成本离线中文自然语言速录解析器
 * 示例：“昨天花 128 买 维生素D3 60粒 每次2粒 放客厅药箱 明年8月到期”
 */
export function parseOfflineText(rawInput, categories = [], todayStr = getTodayStr()) {
  let text = String(rawInput || '').trim();
  const out = {
    name: '',
    price: null,
    priceType: 'exact',
    purchaseDate: todayStr,
    datePrecision: 'exact',
    mode: 'count',
    unit: '次',
    totalQuantity: 0,
    defaultStep: 1,
    location: '',
    expiryDate: '',
    paoMonths: 0,
    recurringType: 'none', // none | monthly | quarterly | yearly | custom_days
    recurringDays: 0,
    category: categories[0] || '其他',
    emoji: '📦'
  };
  if (!text) return out;

  const yearNow = Number(todayStr.slice(0, 4));
  let cleaned = text;

  // 1. 相对与绝对购买日期
  if (/前天/.test(cleaned)) {
    out.purchaseDate = shiftDays(todayStr, -2);
    cleaned = cleaned.replace(/前天/g, ' ');
  } else if (/昨天/.test(cleaned)) {
    out.purchaseDate = shiftDays(todayStr, -1);
    cleaned = cleaned.replace(/昨天/g, ' ');
  } else if (/今天/.test(cleaned)) {
    out.purchaseDate = todayStr;
    cleaned = cleaned.replace(/今天/g, ' ');
  }

  // 2. 保质期 / 到期日期
  const expIso = cleaned.match(/(?:保质期(?:至|到)?|到期(?:日|时间)?|有效期(?:至|到)?)\s*(\d{4})[-/.年](\d{1,2})(?:[-/.月](\d{1,2}))?/);
  if (expIso) {
    out.expiryDate = `${expIso[1]}-${String(expIso[2]).padStart(2, '0')}-${String(expIso[3] || 1).padStart(2, '0')}`;
    cleaned = cleaned.replace(expIso[0], ' ');
  } else {
    const expNextYear = cleaned.match(/明年\s*(\d{1,2})\s*月(?:(\d{1,2})[日号]?)?\s*(?:到期|过期)/);
    if (expNextYear) {
      out.expiryDate = `${yearNow + 1}-${String(expNextYear[1]).padStart(2, '0')}-${String(expNextYear[2] || 1).padStart(2, '0')}`;
      cleaned = cleaned.replace(expNextYear[0], ' ');
    }
  }
  const paoMatch = cleaned.match(/(?:开封|PAO)\s*(\d{1,2})\s*(?:个?月|M)/i);
  if (paoMatch) {
    out.paoMonths = Number(paoMatch[1]);
    cleaned = cleaned.replace(paoMatch[0], ' ');
  }

  // 3. 周期订阅 / 周期耗材更换
  const customCycle = cleaned.match(/每\s*(\d+)\s*天(?:一?换|更换|续费|扣费)?/);
  if (customCycle) {
    out.mode = 'days';
    out.recurringType = 'custom_days';
    out.recurringDays = Number(customCycle[1]);
    cleaned = cleaned.replace(customCycle[0], ' ');
  } else if (/每月|月付|包月/.test(cleaned)) {
    out.mode = 'days';
    out.recurringType = 'monthly';
    cleaned = cleaned.replace(/每月|月付|包月/g, ' ');
  } else if (/每季|季付|包季/.test(cleaned)) {
    out.mode = 'days';
    out.recurringType = 'quarterly';
    cleaned = cleaned.replace(/每季|季付|包季/g, ' ');
  } else if (/每年|年付|包年/.test(cleaned)) {
    out.mode = 'days';
    out.recurringType = 'yearly';
    cleaned = cleaned.replace(/每年|年付|包年/g, ' ');
  }

  // 4. 默认每次用量（如 每次2粒 / 一次1张）
  const stepMatch = cleaned.match(/(?:每次|一次|一天|每顿)(?:吃|用|敷|喝)?\s*(\d+(?:\.\d+)?)\s*(粒|片|张|袋|瓶|次|穿|ml|克|g)?/i);
  if (stepMatch) {
    out.defaultStep = Number(stepMatch[1]) || 1;
    if (stepMatch[2]) out.unit = stepMatch[2];
    cleaned = cleaned.replace(stepMatch[0], ' ');
  }

  // 5. 总数量与单位（如 60粒 / 20张）
  const qtyMatch = cleaned.match(/(\d+(?:\.\d+)?)\s*(粒|片|张|袋|瓶|支|条|ml)/i);
  if (qtyMatch) {
    out.mode = 'count';
    out.totalQuantity = Number(qtyMatch[1]) || 0;
    out.unit = qtyMatch[2];
    cleaned = cleaned.replace(qtyMatch[0], ' ');
  }

  // 6. 价格（优先带货币词或“花了”的数字）
  const priceMatch = cleaned.match(/(?:¥|￥|花了?|价格|买了?)\s*(\d+(?:\.\d{1,2})?)\s*(?:元|块)?|(\d+(?:\.\d{1,2})?)\s*(?:元|块)/);
  if (priceMatch) {
    out.price = Number(priceMatch[1] || priceMatch[2]);
    cleaned = cleaned.replace(priceMatch[0], ' ');
  }

  // 7. 存放位置（如 放客厅药箱 / 在衣柜上层）
  const locMatch = cleaned.match(/(?:放在?|存在|收在|位置[:：]?)\s*([^\s,，。；;]+)/);
  if (locMatch) {
    out.location = locMatch[1].slice(0, 20);
    cleaned = cleaned.replace(locMatch[0], ' ');
  }

  // 8. 分类与 Emoji 猜测
  for (const h of KEYWORD_HINTS) {
    if (h.re.test(text)) {
      out.emoji = h.emoji;
      if (categories.includes(h.cat)) {
        out.category = h.cat;
      } else {
        const fuzzy = categories.find((c) => c.includes(h.cat) || h.cat.includes(c));
        if (fuzzy) out.category = fuzzy;
      }
      break;
    }
  }

  // 9. 清理剩余动词得到物品名称
  const name = cleaned
    .replace(/买了?一?[盒瓶件条双个张只袋套]?|在(?:京东|淘宝|拼多多|天猫|山姆|盒马|超市|官网)|花了?|元|块/g, ' ')
    .replace(/[，,。；;：:]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  out.name = name.slice(0, 36) || text.slice(0, 20);

  return out;
}

/**
 * 引擎 B：调用用户自填的 AI API（兼容 OpenAI / DeepSeek / 通义千问 / 硅基流动 / Gemini）
 */
export async function parseWithAI({ text = '', imageDataUrl = '', categories = [], todayStr = getTodayStr(), config = getAIConfig() }) {
  const apiKey = String(config?.apiKey || '').trim();
  if (!apiKey) {
    if (imageDataUrl) throw new Error('拍照识图需要先在「设置 → AI 智能识别配置」中填入你自己的 API Key');
    return parseOfflineText(text, categories, todayStr);
  }

  const prompt = `今天是 ${todayStr}。请将用户描述或图片中的物品信息提取为严格 JSON（不要 markdown 代码块，不要解释文字），字段如下：
{
  "name": "物品简称(必填)",
  "price": 数字或null,
  "category": "从[${categories.join(',')}]中选最接近的1个",
  "emoji": "最贴切的1个Emoji",
  "mode": "count 或 duration 或 days",
  "unit": "如 次/穿/粒/片/张/ml/小时/天",
  "totalQuantity": 总数量数字(无总量填0),
  "defaultStep": 默认单次用量数字(默认1),
  "purchaseDate": "YYYY-MM-DD(默认${todayStr})",
  "expiryDate": "YYYY-MM-DD或空字符串",
  "paoMonths": 开封保质月数整数或0,
  "location": "存放位置或空字符串",
  "recurringType": "none 或 monthly 或 quarterly 或 yearly 或 custom_days",
  "recurringDays": 自定义周期天数整数或0,
  "note": "简短补充备注或空字符串"
}
用户输入：${text || '请识别图片中的物品'}`;

  let contentText = '';
  const baseUrl = String(config.baseUrl || '').replace(/\/+$/, '');
  const model = String(config.model || '').trim();

  if (config.provider === 'gemini') {
    const parts = [{ text: prompt }];
    if (imageDataUrl) {
      const m = imageDataUrl.match(/^data:([^;]+);base64,(.+)$/);
      if (m) parts.push({ inline_data: { mime_type: m[1], data: m[2] } });
    }
    const url = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts }] })
    });
    if (!res.ok) throw new Error(`Gemini 接口请求失败 (${res.status})`);
    const json = await res.json();
    contentText = json?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  } else {
    const userContent = imageDataUrl
      ? [
        { type: 'text', text: prompt },
        { type: 'image_url', image_url: { url: imageDataUrl } }
      ]
      : prompt;
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        messages: [{ role: 'user', content: userContent }]
      })
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      let detail = '';
      try {
        detail = JSON.parse(errBody)?.error?.message || '';
      } catch {
        detail = errBody.slice(0, 80);
      }
      throw new Error(`AI 接口请求失败 (${res.status})${detail ? `：${detail}` : '，请检查 Base URL、模型名与 API Key'}`);
    }
    const json = await res.json();
    contentText = json?.choices?.[0]?.message?.content || '';
  }

  const jsonMatch = contentText.match(/\{[\s\S]*\}/);
  if (!jsonMatch) throw new Error('AI 返回内容不是有效 JSON，请重试或改用离线速录');
  const parsed = JSON.parse(jsonMatch[0]);

  return {
    name: String(parsed.name || '').trim(),
    price: parsed.price !== null && parsed.price !== undefined && parsed.price !== '' ? Math.max(0, Number(parsed.price) || 0) : null,
    priceType: parsed.price === null || parsed.price === '' ? 'unknown' : 'exact',
    category: categories.includes(parsed.category) ? parsed.category : (categories[0] || '其他'),
    emoji: String(parsed.emoji || '📦').trim() || '📦',
    mode: ['count', 'duration', 'days'].includes(parsed.mode) ? parsed.mode : 'count',
    unit: String(parsed.unit || '次').trim() || '次',
    totalQuantity: Math.max(0, Number(parsed.totalQuantity) || 0),
    defaultStep: Number(parsed.defaultStep) > 0 ? Number(parsed.defaultStep) : 1,
    purchaseDate: /^\d{4}-\d{2}-\d{2}$/.test(String(parsed.purchaseDate || '')) ? parsed.purchaseDate : todayStr,
    datePrecision: 'exact',
    expiryDate: /^\d{4}-\d{2}-\d{2}$/.test(String(parsed.expiryDate || '')) ? parsed.expiryDate : '',
    paoMonths: Math.max(0, Math.round(Number(parsed.paoMonths) || 0)),
    location: String(parsed.location || '').trim(),
    recurringType: ['none', 'monthly', 'quarterly', 'yearly', 'custom_days'].includes(parsed.recurringType) ? parsed.recurringType : 'none',
    recurringDays: Math.max(0, Math.round(Number(parsed.recurringDays) || 0)),
    note: String(parsed.note || '').trim()
  };
}
