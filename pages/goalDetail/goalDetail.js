// pages/goalDetail/goalDetail.js — 目标详情：环形进度 + 流水（按月筛选）+ 存入
const P = require('../../utils/core.js');
const kb = require('../../utils/keyboard.js');
const tbb = require('../../utils/tabbar.js');
const sheet = require('../../utils/sheet.js');
Page({
  data: { id: '', ymFilter: 'all', months: [], items: [] },
  onLoad(o) { this.setData({ id: o.id }); },
  onShow() { kb.start(h => { if (!this.data.showDep || h === this.data.kbH) return; this.setData({ kbH: h }); sheet.open(this, '.sheet-inner'); setTimeout(() => this._resyncLater(), 160); }); this.refreshIfChanged(); },
  onHide() { kb.stop(); },
  onUnload() { kb.stop(); },
  refreshIfChanged() { const v = P.getVersion(); if (this._seenV === v) return; this._seenV = v; this.refresh(); },
  refresh() {
    const g = P.Goals.byId(this.data.id);
    if (!g) return this.setData({ missing: true });
    const p = P.Goals.progress(g);
    const eta = P.Goals.eta(g);
    const t = P.today();
    const daysL = g.deadline ? Math.max(0, P.diffDays(t, g.deadline)) : 0;
    const needLine = (g.status === 'active' && p.remain > 0 && daysL > 0)
      ? '日均存 ' + P.money(Math.ceil(p.remain / daysL)) + ' 可按期达成' : '';
    const all = P.Checkin.forGoal(g.id);
    const months = [...new Set(all.map(c => P.monthKey(c.date)))].sort().reverse();
    let ym = this.data.ymFilter;
    if (ym !== 'all' && !months.includes(ym)) ym = 'all';
    const rawList = ym === 'all' ? all : all.filter(c => c.date.startsWith(ym));
    const list = rawList.slice(0, 60)
      .map(c => ({ id: c.id, date: c.date, amtTxt: '+' + P.money(c.amount), note: c.note || '' }));
    this.setData({
      missing: false, goal: g,
      pct: p.percent.toFixed(1), ringStyle: 'background:conic-gradient(' + g.color + ' ' + p.percent.toFixed(1) + '%, var(--line) 0)',
      wNames: ['💼 不扣款'].concat(P.Wallet.accounts().map(a => a.icon + ' ' + a.name)),
      savedTxt: P.money(p.saved), targetTxt: P.money(g.target),
      etaTxt: eta && g.status === 'active' ? '预计 ' + eta + ' 达成' : '',
      needLine,
      deadlineTxt: g.deadline ? '期限 ' + g.deadline : '',
      overdue: g.deadline && P.diffDays(t, g.deadline) < 0 && !p.isDone,
      months, ym, listMonth: ym === 'all' ? '全部' : ym,
      total: all.length, shown: list.length,
      fltSumTxt: ym !== 'all' ? ' · 计 ' + P.money(rawList.reduce((s, c) => s + c.amount, 0)) : '',
      items: list
    });
  },
  onMonthPick(e) {
    const m = this.data.months[+e.detail.value] || 'all';
    this.setData({ ymFilter: m }); this.refresh();
  },
  // ===== 存入一笔 =====
  deposit() {
    const goals = P.Goals.actives();
    const idx = Math.max(0, goals.findIndex(x => x.id === this.data.id));
    this.setData({ showDep: true, depAmount: '', depNote: '', depGoalIdx: idx + 1, depWIdx: this._wIdx || 0 });
    sheet.open(this, '.sheet-inner');
  },
  onDepWallet(e) { this._wIdx = +e.detail.value; this.setData({ depWIdx: this._wIdx }); },
  closeDep() { this.setData({ showDep: false }); },
  onAmt(e) { this.setData({ depAmount: e.detail.value }); },
  onNote(e) { this.setData({ depNote: e.detail.value }); },
  submitDep() {
    const v = parseFloat(this.data.depAmount);
    if (!(v > 0)) return wx.showToast({ title: '请输入有效金额', icon: 'none' });
    const wId = this.data.depWIdx > 0 ? ((P.Wallet.accounts()[this.data.depWIdx - 1] || {}).id || '') : '';
    const fen = P.yuan2fen(v);
    if (!P.Wallet.enough(wId, fen)) {   // 上轮漏网的入口：储蓄账户余额不足拦截
      const w = P.Wallet.byId(wId);
      return wx.showToast({ title: (w ? w.name : '该账户') + '余额不足（' + (w ? P.money(w.balance) : '0') + '）', icon: 'none' });
    }
    if (wId) P.state.settings.lastPayWalletId = wId;
    const res = P.Checkin.add({ goalId: this.data.id, amountFen: fen, note: this.data.depNote, fromWalletId: wId });
    this.setData({ showDep: false });
    this.refresh();
    if (res.dup) return;
    wx.showToast({ title: '已存入', icon: 'none' });
    if (res.justDone) setTimeout(() => wx.showModal({ title: '🎉 目标达成', content: '恭喜！', showCancel: false }), 400);
  },
  delItem(e) {
    const id = e.currentTarget.dataset.id;
    const c = P.state.checkins.find(x => x.id === id);
    if (!c) return;
    wx.showModal({ title: '删除这笔存入？', content: P.money(c.amount), confirmColor: '#E5604D',
      success: r => { if (r.confirm) { P.Checkin.remove(id); this.refresh(); } } });
  },
  goBack() {
    const pages = getCurrentPages();
    if (pages.length > 1) wx.navigateBack();
    else wx.switchTab({ url: '/pages/home/home' });
  },
  // ===== 共享组件菜单/表单 =====
  openGoalMenu() {
    tbb.hide();
    this.selectComponent('#gmenu').open(this.data.id);
  },
  editGoal(e) {
    this.selectComponent('#gform').open(e.detail.goal);
  },
  menuOpened() { tbb.hide(); },
  menuClosed() { tbb.show(); },
  afterMenuChange() {
    if (P.Goals.byId(this.data.id)) { this.refresh(); }
    else this.goBack();
  },
  noop() {},
  onFieldFocus(e) { const f = e.currentTarget.dataset.f; if (f && this.data.siv !== f) this.setData({ siv: f }); },
  _resyncLater() { const v = this.data.siv; if (!v) return; this.setData({ siv: '' }); setTimeout(() => this.setData({ siv: v }), 60); }
});
