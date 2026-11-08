// pages/bills/bills.js — 账单页：时间区间 + 账户流水视图 + 记一笔/编辑（钱包管理已移至统计页）
const P = require('../../utils/core.js');
const kb = require('../../utils/keyboard.js');
const tbb = require('../../utils/tabbar.js');
const sheet = require('../../utils/sheet.js');
const csv = require('../../utils/csv.js');
const RANGES = [{ k: 'this', l: '本月' }, { k: '3', l: '近3个月' }, { k: '6', l: '近6个月' }, { k: '12', l: '近12个月' }, { k: 'all', l: '全部' }];
Page({
  data: { range: 'this', type: 'all', kw: '', acct: 'all', groups: [] },
  onShow() {
    const tb = this.getTabBar && this.getTabBar();
    if (tb) tb.setData({ selected: 2 });
    kb.start(h => { if (!this.data.showRec || h === this.data.kbH) return; this.setData({ kbH: h }); sheet.open(this, '.sheet-inner'); setTimeout(() => this._resyncLater(), 160); });
    tbb.show();
    this.refreshIfChanged();
  },
  onHide() { kb.stop(); clearTimeout(this._kwTimer); },
  onUnload() { kb.stop(); clearTimeout(this._kwTimer); },
  noop() {},
  onFieldFocus(e) { const f = e.currentTarget.dataset.f; if (f && this.data.siv !== f) this.setData({ siv: f }); },
  _resyncLater() { const v = this.data.siv; if (!v) return; this.setData({ siv: '' }); setTimeout(() => this.setData({ siv: v }), 60); },
  refreshIfChanged() { const v = P.getVersion(); if (this._seenV === v && this.data.inited) return; this._seenV = v; this.setData({ inited: true }); this.refresh(); },
  // 导出账单：先选时间范围，生成带汇总的 xlsx（不可用时降级）
  exportBills() { csv.pickRange(r => csv.run(r)); },
  keysOf(range) {
    if (range === 'all') return null;
    if (range === 'this') return [P.monthKey(P.today())];
    return P.Stats.lastMonths(+range);
  },
  refresh() {
    const d = P.state;
    const rangeIdx = Math.max(0, RANGES.findIndex(r => r.k === this.data.range));
    const keys = this.keysOf(this.data.range);
    const inKeys = dt => !keys || keys.includes(P.monthKey(dt));
    const scope = d.records.filter(r => inKeys(r.date));
    const income = scope.filter(r => r.type === 'income').reduce((s, r) => s + r.amount, 0);
    const savesAmt = d.checkins.filter(c => inKeys(c.date)).reduce((s, c) => s + c.amount, 0);
    const expense = scope.filter(r => r.type === 'expense').reduce((s, r) => s + r.amount, 0);   // 存入存钱罐不计收支，明细另列
    const savesN = d.checkins.filter(c => inKeys(c.date)).length;
    const sum = {
      income, expense, balance: income - expense, count: scope.length + savesN,
      label: RANGES[rangeIdx].l, saveAmt: savesAmt,
      incomeTxt: P.money(income), expenseTxt: P.money(expense),
      saveTxt: P.money(savesAmt),
      balanceTxt: P.money(Math.abs(income - expense)) + (income - expense < 0 ? '（超支）' : '')
    };
    const groups = P.Records.grouped({ months: keys, type: this.data.type, kw: this.data.kw, acct: this.data.acct, saves: true });
    // 存在不动钱包的记录才露出专区 chip（记账不扣钱的也能找回来编辑/删除）
    const noWalletN = d.records.filter(r => r.type !== 'transfer' && !r.walletId).length
      + d.checkins.filter(c => !c.fromWalletId).length;
    this._noWalletN = noWalletN;
    const acctChips = [{ id: 'all', label: '👛 全部账户' }]
      .concat(P.Wallet.accounts().map(a => ({ id: a.id, label: a.icon + ' ' + a.name })))
      .concat(noWalletN || this.data.acct === 'none' ? [{ id: 'none', label: '💤 不动钱包' }] : []);
    let acctInfo = null;
    if (this.data.acct !== 'all' && this.data.acct !== 'none') {
      const acc = P.Wallet.byId(this.data.acct);
      const aid = this.data.acct;
      const base = scope.filter(r => r.walletId === aid || r.fromId === aid || r.toId === aid);
      const inc = base.filter(r => r.type === 'income' && r.walletId === aid).reduce((s, r) => s + r.amount, 0);
      const exp = base.filter(r => r.type === 'expense' && r.walletId === aid).reduce((s, r) => s + r.amount, 0);
      const tIn = base.filter(r => r.type === 'transfer' && r.toId === aid).reduce((s, r) => s + r.amount, 0);
      const tOut = base.filter(r => r.type === 'transfer' && r.fromId === aid).reduce((s, r) => s + r.amount, 0);
      const cSv = d.checkins.filter(c => c.fromWalletId === aid && inKeys(c.date)).reduce((s, c) => s + c.amount, 0);
      const nSv = d.checkins.filter(c => c.fromWalletId === aid && inKeys(c.date)).length;
      acctInfo = { name: acc ? acc.name : '已删账户', balTxt: acc ? P.money(acc.balance) : '―',
        incTxt: P.money(inc), expTxt: P.money(exp), tInTxt: P.money(tIn), tOutTxt: P.money(tOut),
        saveTxt: cSv ? P.money(cSv) : '', count: base.length + nSv };
    }
    const mcat = keys && keys.length === 1 ? (() => {
      const COLORS = ['#F5A623', '#3FA96A', '#4A90D9'];
      const s = P.Stats.catShare(keys[0]);
      return { total: s.total, top: s.items.slice(0, 3).map((x, i) => Object.assign(x, {
        amtTxt: P.money(x.amt), pctTxt: x.pct.toFixed(0) + '%', icon: P.catIcon(x.cat),
        barStyle: 'width:' + x.pct.toFixed(1) + '%;background:' + COLORS[i % 3]
      })) };
    })() : null;
    this.setData({
      rangeIdx, rangeNames: RANGES.map(r => r.l),
      sum, groups, mcat, hasAny: d.records.length > 0 || d.checkins.length > 0,
      acct: this.data.acct, acctChips, acctInfo
    });
  },
  onRange(e) { this.setData({ range: RANGES[+e.detail.value].k }); this.refresh(); },
  onType(e) { this.setData({ type: e.currentTarget.dataset.t }); this.refresh(); },
  onAcct(e) { this.setData({ acct: e.currentTarget.dataset.id }); this.refresh(); },
  onKw(e) {
    // 关键：不把输入值 setData 回 input 的 value（会打断中文输入法拼音合成）；
    // 只存内存变量 + 防抖 300ms 刷列表
    this._kw = e.detail.value;
    clearTimeout(this._kwTimer);
    this._kwTimer = setTimeout(() => {
      this.setData({ kw: this._kw });
      this.refresh();
    }, 300);
  },
  clearKw() {
    clearTimeout(this._kwTimer);
    this._kw = '';
    this.setData({ kw: '', kwVal: '' });   // kwVal 是一次性重置变量，平时不回写避免打断输入法
    this.refresh();
  },
  // ===== 记一笔 / 编辑 =====
  newRec() { this.openRec(null); },
  openRec(r) {
    if (r && r.type === 'transfer') return wx.showToast({ title: '转账记录可删除（余额自动退回），不能编辑', icon: 'none' });
    tbb.hide();
    const type = r ? r.type : 'expense';
    const cats = type === 'income' ? P.INCOME_CATS : P.EXPENSE_CATS;
    const catIdx = r ? Math.max(0, cats.findIndex(c => c[0] === r.category)) : 0;
    const wOpts = this.wOptions();
    const wIdx = r && r.walletId ? Math.max(0, wOpts.findIndex(o => o.id === r.walletId)) : this.defaultWIdx(wOpts);
    this.setData({
      showRec: true, recId: r ? r.id : '', recType: type,
      recAmount: r ? String(r.amount / 100) : '', recDate: r ? r.date : P.today(),
      recNote: r ? r.note : '', recCatIdx: catIdx, recCats: cats,
      wOpts, wNames: wOpts.map(o => o.label), recWIdx: wIdx
    });
    sheet.open(this, '.sheet-inner');
  },
  wOptions() {
    return [{ id: '', label: '💼 不动钱包' }]
      .concat(P.Wallet.accounts().map(a => ({ id: a.id, label: a.icon + ' ' + a.name })));
  },
  defaultWIdx(wOpts) {
    const saved = P.state.settings.lastPayWalletId;
    const i = wOpts.findIndex(o => o.id === saved);
    return i > 0 ? i : 0;
  },
  onRecW(e) { this.setData({ recWIdx: +e.detail.value }); },
  closeRec() { tbb.show(); this.setData({ showRec: false }); },
  switchType(e) {
    const type = e.currentTarget.dataset.t;
    const cats = type === 'income' ? P.INCOME_CATS : P.EXPENSE_CATS;
    const prevCat = (this.data.recCats[this.data.recCatIdx] || [])[0];
    const newIdx = Math.max(0, cats.findIndex(c => c[0] === prevCat)); // 同名分类（如“其他”）保留
    this.setData({ recType: type, recCats: cats, recCatIdx: newIdx });
  },
  onRecCat(e) { this.setData({ recCatIdx: +e.currentTarget.dataset.idx }); },
  onRecAmt(e) { this.setData({ recAmount: e.detail.value }); },
  onRecDate(e) { this.setData({ recDate: e.detail.value }); },
  onRecNote(e) { this.setData({ recNote: e.detail.value }); },
  saveRec() {
    const v = parseFloat(this.data.recAmount);
    if (!(v > 0)) return wx.showToast({ title: '请输入有效金额', icon: 'none' });
    const walletId = (this.data.wOpts[this.data.recWIdx] || {}).id || '';
    const patch = {
      type: this.data.recType, amountFen: P.yuan2fen(v),
      category: this.data.recCats[this.data.recCatIdx][0],
      date: this.data.recDate, note: this.data.recNote, walletId
    };
    if (walletId) { P.state.settings.lastPayWalletId = walletId; }
    if (this.data.recId) P.Records.update(this.data.recId, patch);
    else P.Records.add(patch);
    tbb.show();
    this.setData({ showRec: false });
    this.refresh();
    const wName = walletId ? this.data.wNames[this.data.recWIdx].replace(/^\S+\s/, '') : '';
    wx.showToast({ title: this.data.recId ? '已更新 ✅' : (wName ? (this.data.recType === 'expense' ? '已从' : '已入') + wName + ' ✅' : '已记账 ✅'), icon: 'none' });
  },
  // ===== 长按：收支=编辑/删除；转账/存钱=删除（自动回退余额） =====
  onLong(e) {
    const id = e.currentTarget.dataset.id;
    const r = P.state.records.find(x => x.id === id);
    if (r) {
      const items = r.type === 'transfer' ? ['🗑 删除（撤销转账）'] : ['✎ 编辑', '🗑 删除'];
      wx.showActionSheet({ itemList: items,
        success: res => { r.type === 'transfer' ? this.delRec(id) : (res.tapIndex === 0 ? this.openRec(r) : this.delRec(id)); } });
      return;
    }
    const c = P.state.checkins.find(x => x.id === id);
    if (!c) return;
    wx.showModal({ title: '删除这笔存钱？', content: '小荷包进度与扣款账户余额将同步回退', confirmColor: '#E5604D',
      success: res => { if (res.confirm) { P.Checkin.remove(id); this.refresh(); } } });
  },
  delRec(id) {
    const r = P.state.records.find(x => x.id === id);
    if (!r) return;
    const isTr = r.type === 'transfer';
    wx.showModal({ title: isTr ? '撤销这笔转账？' : '删除这笔记录？', content: `${r.category} ${P.money(r.amount)}` + (isTr ? '，双方余额将自动回退' : r.walletId ? '，关联账户余额将自动回退' : ''), confirmColor: '#E5604D',
      success: res => { if (res.confirm) { P.Records.remove(id); this.refresh(); } } });
  }
});
