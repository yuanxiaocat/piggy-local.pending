// pages/stats/stats.js — 钱包页：汇总资产 / 指标 / 柱状图 / 分类占比 / 徽章（数据备份卡已移至首页）
const P = require('../../utils/core.js');
const backup = require('../../utils/backup.js');
const kb = require('../../utils/keyboard.js');
const tbb = require('../../utils/tabbar.js');
const sheet = require('../../utils/sheet.js');
const COLORS = ['#F5A623', '#3FA96A', '#4A90D9', '#E5604D', '#9B6BD3', '#2BB3B0', '#D9774A', '#7A8B99', '#C0392B'];
Page({
  data: { range: 'this', wOpen: true },
  onShow() {
    const tb = this.getTabBar && this.getTabBar();
    if (tb) tb.setData({ selected: 3 });
    kb.start(h => {
      // 仅弹窗开着时才响应高度变化：分享面板等系统弹层也会触发此事件，误 setData 会整页抖一下
      if (!(this.data.showWallet || this.data.showTr) || h === this.data.kbH) return;
      this.setData({ kbH: h });
      sheet.open(this, '.sheet-inner'); setTimeout(() => this._resyncLater(), 160);
    });
    tbb.show();
    this.refreshIfChanged();
  },
  onHide() { kb.stop(); },
  onUnload() { kb.stop(); },
  noop() {},
  onFieldFocus(e) { const f = e.currentTarget.dataset.f; if (f && this.data.siv !== f) this.setData({ siv: f }); },
  _resyncLater() { const v = this.data.siv; if (!v) return; this.setData({ siv: '' }); setTimeout(() => this.setData({ siv: v }), 60); },
  refreshIfChanged() { const v = P.getVersion(); if (this._seenV === v && this.data.inited) return; this._seenV = v; this.setData({ inited: true }); this.refresh(); },
  refresh() {
    const d = P.state, t = P.today(), ym = P.monthKey(t);
    const m = P.Stats.metrics(this.data.range);
    const bars = P.Stats.monthlyBars(6);
    const max = Math.max(...bars.map(b => Math.max(b.income, b.expense)), 1);
    function fmtTip(fen) {
      if (!fen) return '';
      const y = fen / 100;
      return y >= 10000 ? (y / 10000).toFixed(1) + '万' : String(Math.round(y));
    }
    const barsView = bars.map(b => ({
      lb: b.ym.slice(5) + '月',
      inStyle: 'height:' + Math.max(b.income > 0 ? 3 : 0, b.income / max * 100).toFixed(1) + '%',
      outStyle: 'height:' + Math.max(b.expense > 0 ? 3 : 0, b.expense / max * 100).toFixed(1) + '%',
      tipIn: fmtTip(b.income), tipOut: fmtTip(b.expense)
    }));
    const share = P.Stats.catShare(ym);
    const shareView = { total: share.total,
      items: share.items.map((x, i) => Object.assign({}, x, {
        color: COLORS[i % COLORS.length], pctTxt: x.pct.toFixed(0) + '%', amtTxt: P.money(x.amt),
        segStyle: 'width:' + x.pct.toFixed(1) + '%;background:' + COLORS[i % COLORS.length]
      })) };
    // 钱包：汇总资产 + 各账户
    const wlist = P.Wallet.accounts();
    const wTotal = P.Wallet.total();
    const savedTotal = d.checkins.reduce((s, c) => s + c.amount, 0);
    const monthSaved = d.checkins.filter(c => P.monthKey(c.date) === ym).reduce((s, c) => s + c.amount, 0);
    const wallet = {
      accounts: wlist.map(a => ({ id: a.id, name: a.name, icon: a.icon, color: a.color, icoStyle: 'background:' + a.color + '1a', balTxt: P.money(a.balance), balance: a.balance })),
      totalTxt: P.moneyC(wTotal), savedTxt: P.moneyC(savedTotal), grandTxt: P.money(wTotal),
      monthSavedTxt: P.moneyC(monthSaved),   // 大字全精度，小字短格式；账户行 balTxt 全精度
      count: wlist.length
    };
    this.setData({
      rangeTxt: { this: '本月', '3': '近3月', '6': '近6月', year: '今年' }[this.data.range],
      m: Object.assign({}, m, {
        savedTxt: P.money(m.saved), balanceTxt: P.money(m.balance),
        incomeTxt: P.money(m.income),
        rateTxt: m.savingsRate == null ? '―' : m.savingsRate.toFixed(1) + '%',
        dayExpTxt: P.money(Math.round(m.dailyExpense))
      }),
      hasBars: bars.some(b => b.income || b.expense), bars: barsView,
      hasShare: share.total > 0, share: shareView,
      wallet,
      badges: P.Badges.all(), unlocked: P.Badges.all().filter(b => b.unlocked).length
    });
  },
  setRange(e) { this.setData({ range: e.currentTarget.dataset.r }); this.refresh(); },
  onShareAppMessage() {
    // 分享解锁门槛：分享过小程序才能用本地备份节点/导出（任意页分享均计入）
    backup.unlockByShare(this);
    // 分享内容仅推小程序本身，不携带任何个人数据
    const img = getApp().globalData.shareImg;
    return { title: '存钱罐 · 每天存一点的小习惯', path: '/pages/home/home', imageUrl: img || undefined };
  },
  // ===== 钱包：编辑/新增/转账 =====
  toggleWallet() { this.setData({ wOpen: this.data.wOpen === false }); },
  editWallet(e) {
    const id = e.currentTarget.dataset.id;
    const a = id ? P.Wallet.byId(id) : null;
    const kind = a ? (a.kind || (a.key === 'credit' ? 'credit' : 'save')) : 'save';
    tbb.hide();
    this.setData({
      showWallet: true, wId: id || '', wKind: kind,
      wName: a ? a.name : '', wBalance: a ? String(a.balance / 100) : '0',
      sugNames: P.Wallet.SUGGEST[kind], isCreditType: kind === 'credit',
      saveSug: P.Wallet.SUGGEST.save, creditSug: P.Wallet.SUGGEST.credit
    });
    sheet.open(this, '.sheet-inner');
  },
  closeWallet() { tbb.show(); this.setData({ showWallet: false }); },
  onWName(e) { this.setData({ wName: e.detail.value }); },
  onWBal(e) { this.setData({ wBalance: e.detail.value }); },
  onWKind(e) {
    const kind = e.currentTarget.dataset.k;
    this.setData({ wKind: kind, isCreditType: kind === 'credit', sugNames: P.Wallet.SUGGEST[kind] });
  },
  onWSug(e) { this.setData({ wName: e.currentTarget.dataset.n }); },
  // 欠款切换：数字前加/去负号（digit 键盘无负号键）
  negBalance() {
    let v = (this.data.wBalance || '').trim();
    v = v.startsWith('-') ? v.slice(1) : (parseFloat(v) > 0 ? '-' + v : v);
    this.setData({ wBalance: v });
  },
  saveWallet() {
    const raw = (this.data.wBalance || '').trim();
    const bal = raw === '' ? 0 : parseFloat(raw);          // 默认 0.00
    if (isNaN(bal)) return wx.showToast({ title: '请输入余额数字', icon: 'none' });
    const isCredit = this.data.wId
      ? ((this.data.wKind || (P.Wallet.byId(this.data.wId) || {}).kind) === 'credit')
      : this.data.wKind === 'credit';
    if (bal < 0 && !isCredit) return wx.showToast({ title: '储蓄账户余额不能为负，选信用账户可填欠款', icon: 'none' });
    const fen = P.yuan2fen(bal);
    const name = (this.data.wName || '').trim();
    if (this.data.wId) {
      const w = P.Wallet.byId(this.data.wId);
      // 已有账户保持原类型；新增时类别决定 key
      P.Wallet.update(this.data.wId, { name: name || (w ? w.name : ''), balanceFen: fen });
    } else {
      const w = P.Wallet.add({ kind: isCredit ? 'credit' : 'save', name: name || (isCredit ? '信用卡' : '储蓄账户') });
      P.Wallet.update(w.id, { balanceFen: fen });
    }
    tbb.show();
    this.setData({ showWallet: false });
    this.refresh();
    wx.showToast({ title: '钱包已更新 💼', icon: 'none' });
  },
  askDelWallet() {
    const id = this.data.wId;
    if (!id) return;
    wx.showModal({ title: '删除账户？', content: '仅删除余额记录，不影响流水/打卡', confirmColor: '#E5604D',
      success: r => { if (r.confirm) { P.Wallet.remove(id); tbb.show(); this.setData({ showWallet: false }); this.refresh(); } } });
  },
  // 长按账户行：上下排序
  reorderAcc(e) {
    const id = e.currentTarget.dataset.id;
    const accs = P.Wallet.accounts();
    const i = accs.findIndex(a => a.id === id);
    if (i < 0 || accs.length < 2) return;
    const acts = [];
    if (i > 0) { acts.push('⬆️ 上移一位'); }
    if (i < accs.length - 1) { acts.push('⬇️ 下移一位'); }
    if (i > 0) { acts.push('🔝 移到最前'); }
    wx.showActionSheet({
      itemList: acts.map(a => a + '（' + accs[i].name + '）'),
      success: res => {
        const a = acts[res.tapIndex];
        if (a.startsWith('⬆')) P.Wallet.move(id, -1);
        else if (a.startsWith('⬇')) P.Wallet.move(id, 1);
        else P.Wallet.move(id, 'top');
        this.refresh();
        wx.showToast({ title: '已排序', icon: 'none' });
      }
    });
  },
  openTr(e) {
    const id = e.currentTarget.dataset.id;
    const accs = P.Wallet.accounts();
    if (accs.length < 2) return wx.showToast({ title: '至少两个账户才能转账', icon: 'none' });
    tbb.hide();
    this.setData({
      showTr: true, trFrom: id || accs[0].id, trTo: accs.find(a => a.id !== (id || accs[0].id)).id,
      trAmount: '', trNote: '', accs: accs.map(a => ({ id: a.id, name: a.name, icon: a.icon, balance: a.balance })),
      accNames: accs.map(a => a.icon + ' ' + a.name),
      fromIdx: Math.max(0, accs.findIndex(a => a.id === (id || accs[0].id))),
      toIdx: Math.max(0, accs.findIndex(a => a.id !== (id || accs[0].id)))
    });
    sheet.open(this, '.sheet-inner');
  },
  closeTr() { tbb.show(); this.setData({ showTr: false }); },
  onTrFrom(e) {
    const i = +e.detail.value; const a = this.data.accs[i];
    let to = this.data.toIdx; if (to === i) to = (i + 1) % this.data.accs.length;
    this.setData({ trFrom: a.id, fromIdx: i, trTo: this.data.accs[to].id, toIdx: to });
  },
  onTrTo(e) {
    const i = +e.detail.value; const a = this.data.accs[i];
    let from = this.data.fromIdx; if (from === i) from = (i + 1) % this.data.accs.length;
    this.setData({ trTo: a.id, toIdx: i, trFrom: this.data.accs[from].id, fromIdx: from });
  },
  onTrAmt(e) { this.setData({ trAmount: e.detail.value }); },
  onTrNote(e) { this.setData({ trNote: e.detail.value }); },
  swapTr() { this.setData({ trFrom: this.data.trTo, trTo: this.data.trFrom, fromIdx: this.data.toIdx, toIdx: this.data.fromIdx }); },
  submitTr() {
    const v = parseFloat(this.data.trAmount);
    if (!(v > 0)) return wx.showToast({ title: '请输入金额', icon: 'none' });
    const fen = P.yuan2fen(v);
    const from = P.Wallet.byId(this.data.trFrom);
    if (from.balance < fen) return wx.showToast({ title: from.name + '余额不足', icon: 'none' });
    P.Wallet.transfer(this.data.trFrom, this.data.trTo, fen, { note: this.data.trNote || '' });
    tbb.show();
    this.setData({ showTr: false });
    this.refresh();
    wx.showToast({ title: '转账成功，已生成流水 ⇄', icon: 'none' });
  }
});
