/* utils/core.js — 存钱罐核心逻辑（Web 版移植：localStorage → wx storage，金额一律分制） */
const KEY = 'pig' + 'gy' + '.' + 'v1'; // = piggy.v1（拆分写防误替换）

/* ===== 日期/金额工具 ===== */
const pad = n => String(n).padStart(2, '0');
function today(d = new Date()) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function addDays(ymd, n) {
  const [y, m, d] = ymd.split('-').map(Number);
  return today(new Date(y, m - 1, d + n));
}
function diffDays(a, b) {
  const pa = a.split('-').map(Number), pb = b.split('-').map(Number);
  return Math.round((new Date(pb[0], pb[1] - 1, pb[2]) - new Date(pa[0], pa[1] - 1, pa[2])) / 86400000);
}
const monthKey = ymd => ymd.slice(0, 7);
function addMonths(ym, n) {
  const [y, m] = ym.split('-').map(Number);
  const t = new Date(y, m - 1 + n, 1);
  return `${t.getFullYear()}-${pad(t.getMonth() + 1)}`;
}
const uid = p => p + '_' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
/* ISO(UTC) → 本地时钟 MM-DD HH:mm:ss；直接 slice ISO 字符串会少 8 小时（之前的时区 bug） */
function fmtClock(iso) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return String(iso).slice(5, 16).replace('T', ' ');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
const yuan2fen = y => Math.round(parseFloat(y) * 100);
function money(fen) {
  if (state && state.profile.hideAmount) return '****';
  const cur = (state && state.profile.currency) || '¥';
  return cur + (fen / 100).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function moneyShort(fen) { return (fen / 100).toFixed(fen % 100 ? 2 : 0); }
/* 金额短格式：≥1万用「X.XX万」，≥1亿用「X.XX亿」——首页横条等窄位置防截断 */
function moneyC(fen) {
  if (state && state.profile.hideAmount) return '****';
  const cur = (state && state.profile.currency) || '¥';
  const y = fen / 100, a = Math.abs(y), sign = y < 0 ? '-' : '';
  if (a >= 1e8) return sign + cur + (a / 1e8).toFixed(2).replace(/\.?0+$/, '') + '亿';
  if (a >= 1e4) return sign + cur + (a / 1e4).toFixed(2).replace(/\.?0+$/, '') + '万';
  return money(fen);
}

/* ===== 存储 ===== */
function defaultData() {
  return {
    version: 1,
    profile: { nickname: '小猪', currency: '¥', theme: 'light', hideAmount: false },
    goals: [], checkins: [], records: [],
    wallets: [],
    challenge: { enabled: false, startDate: null, mode: 'ascend', fixedAmount: 1000, logs: {}, shuffle: null },
    settings: { celebrate: true, quickAmounts: [1000, 2000, 5000], lastPayWalletId: '' },
    updatedAt: new Date().toISOString()
  };
}
let state = null;
function ensureLoaded() {
  if (state) return state;
  try {
    const raw = wx.getStorageSync(KEY);
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.goals)) throw new Error('空/非法');
    const def = defaultData();
    state = Object.assign(def, raw);
    state.profile = Object.assign(def.profile, raw.profile);
    state.settings = Object.assign(def.settings, raw.settings);
    state.challenge = Object.assign(def.challenge, raw.challenge);
  } catch (e) {
    state = defaultData();
  }
  return state;
}
let saveTimer = null;
let quotaWarned = false;
function writeNow() {
  clearTimeout(saveTimer); saveTimer = null;
  try { wx.setStorageSync(KEY, state); quotaWarned = false; return; }
  catch (e) {
    // 存储满：先自动删最旧快照节点腾空间重试（一次清 2 个）
    try {
      const B = require('./backup.js');
      if (B.trimOldestSnapshots(2)) { wx.setStorageSync(KEY, state); return; }
    } catch (_) {}
    // 仍失败：只弹一次警告，不再弹窗风暴（弹窗叠弹窗会把整个界面卡死无法点击）
    if (!quotaWarned) { quotaWarned = true;
      wx.showModal({ title: '存储空间已满', content: '请先用「📊 导出」保存账单，再用「♻️ 去重」或「🧹 清空」释放空间。', showCancel: false });
    }
  }
}
function commit() {
  state.updatedAt = new Date().toISOString();
  dataVersion++;
  // 防抖落盘：连续快速操作（如连点存钱）合并为一次序列化，大数据量下不卡主线程
  clearTimeout(saveTimer);
  saveTimer = setTimeout(writeNow, 250);
  if (commitHook) { try { commitHook(state); } catch (e) { /* 回调失败不影响本地 */ } }
}
/* 立即落盘（切后台/危险操作前调用） */
function flush() { if (saveTimer) writeNow(); }
let commitHook = null;
function setCommitHook(fn) { commitHook = typeof fn === 'function' ? fn : null; }
/* 数据版本号：任何落盘/替换都 bump，页面 onShow 可比对版本跳过无谓重渲染（分享面板收起触发的 onShow 不再抖） */
let dataVersion = 0;
const getVersion = () => dataVersion;
/* 重置全部数据（保留 guideDone/解锁标记；调用前先备份节点） */
function resetAll() {
  const keepGuide = state && state.settings && state.settings.guideDone;
  state = defaultData();
  if (keepGuide) state.settings.guideDone = true;
  writeNow();
  dataVersion++;
}

/* 旧版遗留清理：云时代的大块垃圾（合并快照/云docId/云解锁标记）占着 10MB 存储配额；
   旧云解锁用户直接继承本地备份解锁；365挑战已下线，清掉其大日志省空间 */
function cleanupLegacy() {
  let dirty = false;
  try {
    if (wx.getStorageSync('piggy.u' + 'nlocked') && !wx.getStorageSync('piggy.b' + 'ack.unlocked'))
      wx.setStorageSync('piggy.b' + 'ack.unlocked', 1);
    ['piggy.snaps', 'piggy.cloud.docid'].forEach(k => { try { wx.removeStorageSync(k); } catch (e) {} });
  } catch (e) {}
  if (state && state.challenge && (Object.keys(state.challenge.logs || {}).length || state.challenge.shuffle)) {
    state.challenge = defaultData().challenge; dirty = true;
  }
  if (dirty) commit();
}

/* 备份恢复：整体替换本地状态（不触发 hook，避免回流） */
function replaceState(remote) {
  const def = defaultData();
  state = Object.assign(def, remote);
  state.profile = Object.assign(def.profile, remote.profile || {});
  state.settings = Object.assign(def.settings, remote.settings || {});
  state.challenge = Object.assign(def.challenge, remote.challenge || {});
  dataVersion++;
  try { wx.setStorageSync(KEY, state); } catch (e) {}
}

/* ===== 钱包联动引擎：流水/打卡与账户余额的自动扣减 ===== */
const walletById = id => ((state && state.wallets) || []).find(w => w.id === id);
/* dir=+1 应用（记一笔）；dir=-1 回退（删/改前还原）。转账与存钱罐不影响收支统计 */
function applyRecord(r, dir) {
  const amt = r.amount * dir;
  if (r.type === 'expense') { const w = walletById(r.walletId); if (w) w.balance -= amt; }
  else if (r.type === 'income') { const w = walletById(r.walletId); if (w) w.balance += amt; }
  else if (r.type === 'transfer') {
    const f = walletById(r.fromId), t = walletById(r.toId);
    if (f) f.balance -= amt;
    if (t) t.balance += amt;
  }
}
function applyCheckin(c, dir) {
  const w = walletById(c.fromWalletId);
  if (w) w.balance -= c.amount * dir;
}

/* ===== 目标 ===== */
const ICONS = ['📱', '✈️', '🚗', '🏠', '💍', '🎮', '📚', '💻', '🎁', '🏥', '🎓', '💰'];
const COLORS = ['#F5A623', '#3FA96A', '#4A90D9', '#E5604D', '#9B6BD3', '#2BB3B0'];
const Goals = {
  actives: () => state.goals.filter(g => g.status === 'active'),
  byId: id => state.goals.find(g => g.id === id),
  create({ name, target, deadline, icon, color }) {
    const g = { id: uid('g'), name: name.slice(0, 20), icon: icon || '💰', color: color || COLORS[0],
      target: yuan2fen(target), deadline: deadline || '', status: 'active',
      createdAt: new Date().toISOString(), doneAt: null };
    state.goals.push(g); commit(); return g;
  },
  update(id, patch) {
    const g = Goals.byId(id); if (!g) return;
    if (patch.name != null) g.name = String(patch.name).slice(0, 20);
    if (patch.target != null) g.target = yuan2fen(patch.target);
    if (patch.deadline != null) g.deadline = patch.deadline;
    if (patch.icon) g.icon = patch.icon;
    if (patch.color) g.color = patch.color;
    Goals.checkDone(g); commit();
  },
  remove(id) {
    // 级联删打卡前先把钱包退款逐笔回退（与单删打卡同口径，修：以前删目标钱不退余额）
    state.checkins.filter(c => c.goalId === id).forEach(c => applyCheckin(c, -1));
    state.checkins = state.checkins.filter(c => c.goalId !== id);
    state.goals = state.goals.filter(g => g.id !== id);
    if (state.lastGoalId === id) delete state.lastGoalId;
    commit();
  },
  saved: id => state.checkins.filter(c => c.goalId === id).reduce((s, c) => s + c.amount, 0),
  progress(goal) {
    const sv = Goals.saved(goal.id);
    return { saved: sv, percent: Math.min(100, sv / goal.target * 100),
      remain: Math.max(0, goal.target - sv), isDone: sv >= goal.target };
  },
  checkDone(goal) {
    if (!goal) return false;
    if (goal.status === 'active' && Goals.saved(goal.id) >= goal.target) {
      goal.status = 'done'; goal.doneAt = new Date().toISOString(); return true;
    }
    return false;
  },
  eta(goal) {
    const { remain } = Goals.progress(goal);
    if (remain <= 0) return null;
    const avg = Checkin.dailyAverage(30);
    if (avg <= 0) return null;
    return addDays(today(), Math.ceil(remain / avg));
  }
};

/* 今日心理引导（打卡页/首页共用）：紧迫度排序 + 差额 + 建议金额 */
function pickUrgentGoal() {
  const act = Goals.actives();
  if (!act.length) return null;
  return act.slice().sort((a, b) => {
    const da = a.deadline ? diffDays(today(), a.deadline) : 99999;
    const db = b.deadline ? diffDays(today(), b.deadline) : 99999;
    if (da !== db) return da - db;
    return Goals.progress(a).percent - Goals.progress(b).percent;
  })[0];
}
function goalSuggestion(g, doneTodayAmt) {
  const p = Goals.progress(g);
  const days = g.deadline ? Math.max(0, diffDays(today(), g.deadline)) : 0;
  const need = days > 0 ? p.remain / days : p.remain;
  const round10 = v => Math.max(10, Math.ceil(v / 1000) * 10);   // 分→元，向上取整到 10
  let sugs = [];
  if (!doneTodayAmt) {
    if (days > 0) { const n = round10(need); sugs = [n, Math.min(n * 2, 500), 5].filter((v, i, a) => v > 0 && a.indexOf(v) === i).slice(0, 3); }
    else sugs = [10, 20, 50];
  }
  return {
    icon: doneTodayAmt ? '✅' : (g.deadline && days <= 7 ? '⏰' : '🎯'),
    goalId: g.id,
    title: doneTodayAmt
      ? '今天已存 ' + money(doneTodayAmt) + '，给自律的自己点个赞'
      : '今天为「' + g.name + '」存一笔？',
    sub: doneTodayAmt
      ? g.icon + ' ' + g.name + ' 又近了一步（' + p.percent.toFixed(1) + '%）'
      : g.deadline
        ? (days > 0 ? '距期限 ' + days + ' 天，日均存这些就追得上' : '已过期限，再存一笔重燃进度')
        : '建个带期限的目标，每天数据会追着你存',
    barStyle: 'width:' + p.percent.toFixed(1) + '%;background:' + g.color,
    pctW: true,
    pctTxt: p.percent.toFixed(1) + '%',
    remainTxt: doneTodayAmt ? '' : money(p.remain),
    needTxt: (!doneTodayAmt && days > 0) ? money(Math.ceil(need)) : '',
    daysTxt: g.deadline && days > 0 ? String(days) : '',
    sugs
  };
}
function todayNudge() {
  const doneTodayAmt = state.checkins.filter(c => c.date === today()).reduce((s, c) => s + c.amount, 0);
  const g = pickUrgentGoal();
  if (!g) return { icon: '🌟', title: '先定一个小目标吧', sub: '有了目标，每天打卡都会告诉你离它更近了', sugs: [], noGoal: true };
  return goalSuggestion(g, doneTodayAmt);
}

/* ===== 打卡 ===== */
const Checkin = {
  add({ goalId = '', amountFen, note = '', date, fromWalletId = '' }) {
    const c = { id: uid('c'), goalId, date: date || today(), amount: Math.round(amountFen), note, fromWalletId, createdAt: new Date().toISOString() };
    // 防连点：1.5s 内同目标+同日+同额+同备注+同账户视为重复点击，不再落账
    const sig = [goalId, c.date, c.amount, note, fromWalletId].join('|');
    if (Checkin._last && Checkin._last.sig === sig && Date.now() - Checkin._last.t < 1500) {
      return { c: Checkin._last.c, justDone: false, dup: true };
    }
    Checkin._last = { sig, t: Date.now(), c };
    state.checkins.push(c);
    state.lastGoalId = goalId;
    applyCheckin(c, 1);   // 从钱包账户自动扣款
    const justDone = goalId ? Goals.checkDone(Goals.byId(goalId)) : false;
    commit();
    return { c, justDone };
  },
  /* 一键去重：同目标+日期+金额+备注+账户只保留最早一条，多出的删除并退回钱包扣款 */
  dedupe() {
    const seen = new Set();
    const sorted = state.checkins.slice().sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    const keep = [];
    let removed = 0;
    for (const c of sorted) {
      const sig = [c.goalId, c.date, c.amount, c.note || '', c.fromWalletId || ''].join('|');
      if (seen.has(sig)) { removed++; applyCheckin(c, -1); continue; }   // 重复记录扣掉的钱退回账户
      seen.add(sig); keep.push(c);
    }
    if (removed) { state.checkins = keep; commit(); }
    return removed;
  },
  remove(id) {
    const c = state.checkins.find(x => x.id === id);
    if (c) applyCheckin(c, -1);   // 删除打卡 → 退回钱包
    state.checkins = state.checkins.filter(x => x.id !== id); commit();
  },
  forGoal(goalId) {
    return state.checkins.filter(c => c.goalId === goalId)
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  },
  dailyAverage(days = 30) {
    const end = today(), start = addDays(end, -(days - 1));
    return state.checkins.filter(c => c.date >= start && c.date <= end).reduce((s, c) => s + c.amount, 0) / days;
  },
  streak() {
    const set = new Set(state.checkins.map(c => c.date));
    if (!set.size) return 0;
    let cursor = today(), n = 0;
    if (!set.has(cursor)) cursor = addDays(cursor, -1);
    while (set.has(cursor)) { n++; cursor = addDays(cursor, -1); }
    return n;
  },
  longestStreak() {
    const dates = [...new Set(state.checkins.map(c => c.date))].sort();
    let best = 0, cur = 0, prev = null;
    for (const d of dates) { cur = (prev && diffDays(prev, d) === 1) ? cur + 1 : 1; best = Math.max(best, cur); prev = d; }
    return best;
  },
  dayMap(ym) {
    const m = {};
    state.checkins.forEach(c => { if (c.date.startsWith(ym)) m[c.date] = (m[c.date] || 0) + c.amount; });
    return m;
  },
  monthTotal(ym) { return state.checkins.filter(c => c.date.startsWith(ym)).reduce((s, c) => s + c.amount, 0); }
};

/* ===== 收支 ===== */
const EXPENSE_CATS = [['餐饮','🍜'],['交通','🚌'],['购物','🛍️'],['居住','🏠'],['娱乐','🎬'],['医疗','💊'],['学习','📖'],['人情','🧧'],['投资','📈'],['其他','📦']];
const INCOME_CATS = [['工资','💼'],['兼职','🛠️'],['投资收益','📊'],['红包','🧧'],['其他','💰']];
const TRANSFER_CAT = ['转账', '⇄'];
const catIcon = cat => ((EXPENSE_CATS.concat(INCOME_CATS, [TRANSFER_CAT])).find(c => c[0] === cat) || ['📦'])[1];
const Records = {
  add({ type, amountFen, category, date, note = '', walletId = '', fromId = '', toId = '' }) {
    const r = { id: uid('r'), type, amount: Math.round(amountFen), category, date: date || today(), note, walletId, fromId, toId, createdAt: new Date().toISOString() };
    state.records.push(r);
    applyRecord(r, 1);   // 支出扣款 / 收入入账 / 转账划转
    commit(); return r;
  },
  update(id, patch) {
    const r = state.records.find(x => x.id === id); if (!r) return;
    applyRecord(r, -1);  // 先还原旧效果
    if (patch.type) r.type = patch.type;
    if (patch.amountFen != null) r.amount = Math.round(patch.amountFen);
    if (patch.category) r.category = patch.category;
    if (patch.date) r.date = patch.date;
    if (patch.note != null) r.note = patch.note;
    if (patch.walletId != null) r.walletId = patch.walletId;
    applyRecord(r, 1);   // 再应用新效果
    commit();
  },
  remove(id) {
    const r = state.records.find(x => x.id === id);
    if (r) applyRecord(r, -1);   // 删流水 → 余额回退（含撤销转账）
    state.records = state.records.filter(x => x.id !== id); commit();
  },
  grouped(opts = {}) {
    const { ym = '', type = 'all', kw = '', acct = 'all', saves = false, months = null, limit = 300 } = opts;
    let list = state.records.slice();
    if (months && months.length) { const ks = new Set(months); list = list.filter(r => ks.has(monthKey(r.date))); }
    else if (ym) list = list.filter(r => r.date.startsWith(ym));
    if (type !== 'all') list = list.filter(r => r.type === type);
    if (acct === 'none') list = list.filter(r => r.type !== 'transfer' && !r.walletId);   // 不动钱包专区
    else if (acct && acct !== 'all') list = list.filter(r => r.walletId === acct || r.fromId === acct || r.toId === acct);
    else list = list.filter(r => !!r.walletId || !!r.fromId);   // 默认「全部账户」= 资金真动过的流水
    if (saves && type === 'all') {   // 存入存钱罐：只进「全部」明细展示，不计入收/支统计；选具体账户时该账户的扣款行也展示
      let cs = state.checkins.map(c => ({ id: c.id, type: 'save', amount: c.amount, category: '小荷包',
        date: c.date, note: c.note || '', walletId: c.fromWalletId || '', goalId: c.goalId, createdAt: c.createdAt }));
      if (months && months.length) { const ks = new Set(months); cs = cs.filter(c => ks.has(monthKey(c.date))); }
      else if (ym) cs = cs.filter(c => c.date.startsWith(ym));
      if (acct === 'none') cs = cs.filter(c => !c.walletId);
      else if (acct && acct !== 'all') cs = cs.filter(c => c.walletId === acct);
      else cs = cs.filter(c => !!c.walletId);   // 「不扣款」的存钱不进默认流水
      list = list.concat(cs);
    }
    if (kw) {
      const k = kw.toLowerCase();
      list = list.filter(r => {
        const gname = r.goalId ? ((Goals.byId(r.goalId) || {}).name || '') : '';
        return (r.category + ' ' + (r.note || '') + ' ' + gname + ' ' + r.amount / 100).toLowerCase().includes(k);
      });
    }
    const sorted = list.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
    const groups = [];
    for (const r of sorted) {
      const g = groups[groups.length - 1];
      if (g && g.date === r.date) g.items.push(r);
      else groups.push({ date: r.date, items: [r], income: 0, expense: 0 });
    }
    groups.forEach(g => {
      g.label = g.date === today() ? '今天' : g.date;
      g.items.forEach(r => {
        if (r.type === 'income') g.income += r.amount;
        else if (r.type === 'expense') g.expense += r.amount;   // 存入存钱罐不计当日支出（钱包扣款在账户视图单列）
        r.amtTxt = (r.type === 'income' ? '+' : r.type === 'transfer' ? '⇄ ' : r.type === 'save' ? '存 ' : '-') + money(r.amount);
        r.ico = r.type === 'save' ? '💰' : catIcon(r.category);
        if (r.type === 'transfer') {
          const f = walletById(r.fromId), t = walletById(r.toId);
          r.sub = ((f ? f.name : '已删账户') + ' → ' + (t ? t.name : '已删账户')) + (r.note ? ' · ' + r.note : '');
        } else if (r.type === 'save') {
          const g2 = Goals.byId(r.goalId), w = walletById(r.walletId);
          r.sub = '存入「' + (g2 ? g2.name : '自由存钱') + '」' + (w ? ' · 自' + w.name : ' · 不动钱包') + (r.note ? ' · ' + r.note : '');
        } else {
          const w = walletById(r.walletId);
          r.sub = r.note ? (r.note + (w ? ' · ' + (r.type === 'expense' ? '付：' : '入：') + w.name : ''))
                         : (w ? (r.type === 'expense' ? '付：' : '入：') + w.name : '');
        }
      });
      g.incomeTxt = g.income ? '收 ' + money(g.income) : '';
      g.expenseTxt = g.expense ? '支 ' + money(g.expense) : '';
    });
    return groups;
  },
  monthSummary(ym) {
    const list = state.records.filter(r => r.date.startsWith(ym));
    const income = list.filter(r => r.type === 'income').reduce((s, r) => s + r.amount, 0);
    const expense = list.filter(r => r.type === 'expense').reduce((s, r) => s + r.amount, 0);
    return { income, expense, balance: income - expense, count: list.length };
  }
};

/* ===== 365 挑战 ===== */
function shuffled365() {
  const a = Array.from({ length: 365 }, (_, i) => i + 1);
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1));[a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const Challenge = {
  start({ mode, fixedAmountYuan, startDate }) {
    const ch = state.challenge;
    ch.enabled = true; ch.mode = mode || 'ascend';
    ch.fixedAmount = yuan2fen(fixedAmountYuan || 10);
    ch.startDate = startDate || today(); ch.logs = {};
    ch.shuffle = ch.mode === 'random' ? shuffled365() : null;
    commit(); return ch;
  },
  stop() { state.challenge.enabled = false; commit(); },
  dayNumber(date) {
    const ch = state.challenge;
    if (!ch.startDate) return 0;
    return Math.min(365, Math.max(1, diffDays(ch.startDate, date || today()) + 1));
  },
  amountFor(n) {
    const ch = state.challenge;
    switch (ch.mode) {
      case 'descend': return (366 - n) * 100;
      case 'fixed': return ch.fixedAmount || 1000;
      case 'random': return ((ch.shuffle && ch.shuffle[n - 1]) || n) * 100;
      default: return n * 100;
    }
  },
  checkin(date, amountFen) { state.challenge.logs[date || today()] = Math.round(amountFen); commit(); },
  summary() {
    const ch = state.challenge;
    if (!ch.enabled) return null;
    const n = Challenge.dayNumber();
    const totalSaved = Object.values(ch.logs).reduce((s, v) => s + v, 0);
    const theory = ch.mode === 'fixed' ? 365 * (ch.fixedAmount || 1000) : 365 * 366 / 2 * 100;
    return { dayNumber: n, shouldToday: Challenge.amountFor(n), savedToday: ch.logs[today()] || 0,
      totalSaved, daysDone: Object.keys(ch.logs).length, theory,
      percent: Math.min(100, totalSaved / theory * 100) };
  }
};

/* ===== 统计 ===== */
function lastMonths(n) {
  const cur = monthKey(today()); const out = [];
  for (let i = n - 1; i >= 0; i--) out.push(addMonths(cur, -i));
  return out;
}
/* 区间实际已过天数：当前月按今天几号算，历史月按整月天数 */
function daysElapsed(keys) {
  const cur = monthKey(today());
  const dom = Number(today().slice(8, 10));
  let d = 0;
  keys.forEach(ym => {
    const [y, m] = ym.split('-').map(Number);
    d += ym === cur ? dom : new Date(y, m, 0).getDate();
  });
  return Math.max(1, d);
}
const Stats = {
  monthlyBars(n = 6) {
    return lastMonths(n).map(ym => {
      const income = state.records.filter(r => r.type === 'income' && r.date.startsWith(ym)).reduce((s, r) => s + r.amount, 0);
      const expense = state.records.filter(r => r.type === 'expense' && r.date.startsWith(ym)).reduce((s, r) => s + r.amount, 0);
      return { ym, lb: ym.slice(5) + '月', income, expense };
    });
  },
  catShare(ym) {
    const list = state.records.filter(r => r.type === 'expense' && r.date.startsWith(ym));
    const total = list.reduce((s, r) => s + r.amount, 0);
    const byCat = {};
    list.forEach(r => { byCat[r.category] = (byCat[r.category] || 0) + r.amount; });
    const items = Object.entries(byCat).map(([cat, amt]) => ({ cat, amt, pct: total ? amt / total * 100 : 0 })).sort((a, b) => b.amt - a.amt);
    return { total, items };
  },
  metrics(range = 'this') {
    const keys = new Set(range === 'this' ? [monthKey(today())] : range === '3' ? lastMonths(3) : range === '6' ? lastMonths(6) : lastMonths(12));
    const inR = x => keys.has(monthKey(x.date));
    const income = state.records.filter(r => r.type === 'income' && inR(r)).reduce((s, r) => s + r.amount, 0);
    const expense = state.records.filter(r => r.type === 'expense' && inR(r)).reduce((s, r) => s + r.amount, 0);
    const saved = income - expense;                 // 期间存款 = 收入 − 支出（净存口径）
    const days = daysElapsed(keys);                 // 本月过 3 天就按 3 天算
    return { saved, income, expense, balance: saved, days,
      savingsRate: income > 0 ? (saved / income * 100) : null,
      dailyExpense: expense > 0 ? expense / days : 0, streak: Checkin.streak() };
  }
};

/* ===== 徽章 ===== */
const BADGES = [
  { id: 'first', icon: '🌱', name: '第一笔', desc: '完成首次存钱打卡', f: () => [state.checkins.length, 1] },
  { id: 's7', icon: '🔥', name: '七日之约', desc: '连续打卡7天', f: () => [Checkin.longestStreak(), 7] },
  { id: 's30', icon: '🚀', name: '卅日之功', desc: '连续打卡30天', f: () => [Checkin.longestStreak(), 30] },
  { id: 's100', icon: '💯', name: '百日筑基', desc: '连续打卡100天', f: () => [Checkin.longestStreak(), 100] },
  { id: 'done1', icon: '🏆', name: '首战告捷', desc: '达成首个目标', f: () => [state.goals.filter(g => g.status === 'done').length, 1] },
  { id: 'done3', icon: '🥇', name: '三连冠', desc: '达成3个目标', f: () => [state.goals.filter(g => g.status === 'done').length, 3] },
  { id: 'tenK', icon: '💰', name: '万元户', desc: '累计存入¥1万', f: () => [state.checkins.reduce((s, c) => s + c.amount, 0), 1000000] },
  { id: 'fiftyK', icon: '🏦', name: '五万金主', desc: '累计存入¥5万', f: () => [state.checkins.reduce((s, c) => s + c.amount, 0), 5000000] },
  { id: 'hundredK', icon: '👑', name: '十万长者', desc: '累计存入¥10万', f: () => [state.checkins.reduce((s, c) => s + c.amount, 0), 10000000] },
  { id: 's200', icon: '💎', name: '二百日功成', desc: '连续打卡200天', f: () => [Checkin.longestStreak(), 200] },
  { id: 's365', icon: '🏔️', name: '一年之功', desc: '连续打卡365天', f: () => [Checkin.longestStreak(), 365] },
  { id: 'vault', icon: '🐋', name: '资产鲸鱼', desc: '钱包余额≥¥20万', f: () => [Wallet.total(), 20000000] },
  { id: 'slam', icon: '🎖️', name: '目标全满贯', desc: '全部目标达成(≥3个)', f: () => { const gs = state.goals.filter(g => g.status !== 'archived'); return [gs.length && gs.every(g => g.status === 'done') ? gs.length : 0, 3]; } },
  { id: 'rec50', icon: '📒', name: '记账达人', desc: '记录50笔流水', f: () => [state.records.length, 50] },
  { id: 'rate30', icon: '💰', name: '储蓄之星', desc: '单月储蓄率≥30%', f: () => {
      let hit = 0;
      for (const ym of lastMonths(6)) {
        const sv = state.checkins.filter(c => c.date.startsWith(ym)).reduce((s, c) => s + c.amount, 0);
        const inc = state.records.filter(r => r.type === 'income' && r.date.startsWith(ym)).reduce((s, r) => s + r.amount, 0);
        if (inc > 0 && sv / inc >= 0.3) hit++;
      }
      return [hit, 1];
    } }
];
const Badges = {
  all() {
    return BADGES.map(d => {
      const [now, target] = d.f();
      return { id: d.id, icon: d.icon, name: d.name, desc: d.desc, now: Math.min(now, target), target, unlocked: now >= target };
    });
  }
};

/* ===== 钱包：储蓄/信用双分类账户，余额可负（仅信用），支持长按排序 ===== */
const WALLET_KINDS = {
  save:   { label: '储蓄账户', icon: '💰', color: '#3FA96A', neg: false, sug: ['微信余额', '支付宝余额', '银行卡'] },
  credit: { label: '信用账户', icon: '💳', color: '#E5604D', neg: true,  sug: ['花呗', '月付', '信用卡'] }
};
const WALLET_TYPES = [
  { key: 'wechat', name: '微信余额', icon: '💚', color: '#3FA96A', kind: 'save' },
  { key: 'alipay', name: '支付宝余额', icon: '💙', color: '#4A90D9', kind: 'save' },
  { key: 'bank',   name: '银行卡',     icon: '🏦', color: '#F5A623', kind: 'save' },
  { key: 'invest', name: '基金证券',   icon: '📈', color: '#9B6BD3', kind: 'save' },
  { key: 'cash',   name: '现金',       icon: '💵', color: '#2BB3B0', kind: 'save' },
  { key: 'credit', name: '信用卡',     icon: '💳', color: '#E5604D', kind: 'credit' }
];
const isCreditWallet = w => !!w && (w.kind === 'credit' || (!w.kind && w.key === 'credit'));
const SAVE_KEY_BY_NAME = { '微信余额': 'wechat', '支付宝余额': 'alipay', '银行卡': 'bank', '基金证券': 'invest', '现金': 'cash' };
const Wallet = {
  TYPES: WALLET_TYPES,
  SUGGEST: { save: WALLET_KINDS.save.sug, credit: WALLET_KINDS.credit.sug },
  accounts() {
    if (!state.wallets) state.wallets = [];
    return state.wallets;
  },
  /* 首次使用自动拉齐四大常规账户 */
  ensureDefaults() {
    if (!state.wallets) state.wallets = [];
    const has = k => state.wallets.some(w => w.key === k);
    ['wechat', 'alipay', 'bank', 'invest'].forEach(k => {
      if (!has(k)) {
        const t = WALLET_TYPES.find(x => x.key === k);
        state.wallets.push({ id: uid('w'), key: t.key, name: t.name, icon: t.icon, color: t.color, balance: 0 });
      }
    });
    commit();
  },
  add({ key, name, kind }) {
    kind = kind || (key === 'credit' ? 'credit' : 'save');
    if (kind === 'credit') {
      const t = WALLET_TYPES.find(x => x.kind === 'credit');
      const w = { id: uid('w'), key: 'credit', kind: 'credit', name: name || '信用卡', icon: '💳', color: t.color, balance: 0 };
      Wallet.accounts().push(w); commit(); return w;
    }
    const k = key && key !== 'credit' ? key : (SAVE_KEY_BY_NAME[name] || 'custom');
    const t = WALLET_TYPES.find(x => x.key === k);
    const w = { id: uid('w'), key: k, kind: 'save',
      name: name || (t ? t.name : '储蓄账户'),
      icon: t ? t.icon : '💰', color: t ? t.color : '#3FA96A', balance: 0 };
    Wallet.accounts().push(w); commit(); return w;
  },
  /* 排序：dir = -1 上移 / 1 下移 / 'top' 置顶 */
  move(id, dir) {
    const arr = Wallet.accounts();
    const i = arr.findIndex(a => a.id === id);
    if (i < 0) return false;
    let j;
    if (dir === 'top') { if (i === 0) return false; j = 0; }
    else { j = i + dir; if (j < 0 || j >= arr.length) return false; }
    const [x] = arr.splice(i, 1); arr.splice(j, 0, x);
    commit(); return true;
  },
  rename(id, name) { const w = Wallet.byId(id); if (w && name) { w.name = name.slice(0, 8); commit(); } },
  update(id, patch) {
    const w = Wallet.byId(id); if (!w) return;
    if (patch.name != null && patch.name !== '') w.name = String(patch.name).slice(0, 8);
    if (patch.kind != null && WALLET_KINDS[patch.kind]) {
      w.kind = patch.kind;
      if (patch.key == null) { w.key = patch.kind === 'credit' ? 'credit' : (w.key === 'credit' ? 'custom' : w.key); }
      w.icon = WALLET_KINDS[w.kind].icon; w.color = WALLET_KINDS[w.kind].color;
    }
    if (patch.balanceFen != null) {
      const v = Math.round(patch.balanceFen);
      // 信用账户（花呗/月付/信用卡）余额可为负=欠款；储蓄账户不允许负余额
      w.balance = (isCreditWallet(w) || v >= 0) ? v : Math.max(0, v);
    }
    commit();
  },
  remove(id) { state.wallets = Wallet.accounts().filter(w => w.id !== id); commit(); },
  byId: id => Wallet.accounts().find(w => w.id === id),
  /* 余额是否足够支付：不选账户恒真；信用账户刷卡即欠款，恒真 */
  enough(id, fen) { if (!id) return true; const w = Wallet.byId(id); return !!w && (isCreditWallet(w) || (w.balance || 0) >= fen); },
  total: () => Wallet.accounts().reduce((s, w) => s + (w.balance || 0), 0),
  /* 调余额（可正可负） */
  adjust(id, deltaFen) {
    const w = Wallet.byId(id); if (!w) return false;
    w.balance = Math.max(0, (w.balance || 0) + deltaFen);
    commit(); return true;
  },
  /* 转账：from 扣 to 加；from 不足拒绝 */
  /* 转账：自动生成一条 type='transfer' 流水，删流水即撤销转账 */
  transfer(fromId, toId, fen, opts = {}) {
    const f = Wallet.byId(fromId), t = Wallet.byId(toId);
    if (!f || !t || f === t || fen <= 0 || (f.balance || 0) < fen) return false;
    return Records.add({ type: 'transfer', amountFen: fen, category: '转账',
      fromId, toId, date: opts.date, note: opts.note || '' });
  },
  /* 存钱罐存入同步：从账户扣钱（可选关联） */
  depositFrom(id, fen) {   // 打卡存钱时从账户划转；账户不足则不扣不报错
    const w = Wallet.byId(id);
    if (w && (isCreditWallet(w) || (w.balance || 0) >= fen)) { w.balance -= fen; commit(); return true; }
    return false;
  },
  isCredit: isCreditWallet,
  KINDS: WALLET_KINDS
};

module.exports = {
  KEY, ensureLoaded, commit, flush, resetAll, cleanupLegacy, setCommitHook, replaceState, getVersion,
  get state() { return state; },
  today, addDays, diffDays, monthKey, addMonths, lastMonths,
  pad, uid, yuan2fen, money, moneyShort, moneyC, catIcon, fmtClock,
  ICONS, COLORS, Goals, Checkin, Records, Challenge, Stats, Badges, Wallet,
  daysElapsed, pickUrgentGoal, goalSuggestion, todayNudge,
  EXPENSE_CATS, INCOME_CATS
};
