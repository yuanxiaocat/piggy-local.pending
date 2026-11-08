// pages/checkin/checkin.js — 打卡页：顶部选目标 + 一键存（含余额校验） + 日历热力图 + 补打卡
const P = require('../../utils/core.js');
const kb = require('../../utils/keyboard.js');
const tbb = require('../../utils/tabbar.js');
const sheet = require('../../utils/sheet.js');
const backup = require('../../utils/backup.js');
Page({
  data: { ym: P.monthKey(P.today()), cells: [], selIdx: 0 },
  onShow() {
    const tb = this.getTabBar && this.getTabBar();
    if (tb) tb.setData({ selected: 1 });
    kb.start(h => { if (!this.data.showDep || h === this.data.kbH) return; this.setData({ kbH: h }); sheet.open(this, '.sheet-inner'); setTimeout(() => this._resyncLater(), 160); });
    tbb.show();
    this.refresh();
  },
  onHide() { kb.stop(); },
  onUnload() { kb.stop(); },
  noop() {},
  onFieldFocus(e) { const f = e.currentTarget.dataset.f; if (f && this.data.siv !== f) this.setData({ siv: f }); },
  _resyncLater() { const v = this.data.siv; if (!v) return; this.setData({ siv: '' }); setTimeout(() => this.setData({ siv: v }), 60); },
  refresh() {
    const ym = this.data.ym;
    const [y, m] = ym.split('-').map(Number);
    const startDow = (new Date(y, m - 1, 1).getDay() + 6) % 7;
    const days = new Date(y, m, 0).getDate();
    const map = P.Checkin.dayMap(ym);
    const max = Math.max(...Object.values(map), 1);
    const t = P.today();
    const cells = [];
    for (let i = 0; i < startDow; i++) cells.push({ blank: true });
    for (let d = 1; d <= days; d++) {
      const date = `${y}-${P.pad(m)}-${P.pad(d)}`;
      const amt = map[date] || 0;
      cells.push({
        date, d, amt,
        cls: (amt ? 'h' + Math.min(4, Math.ceil(amt / max * 4)) : '') +
             (date === t ? ' today' : '') + (date > t ? ' future' : ''),
        amtShow: amt ? String(Math.round(amt / 100)) : ''
      });
    }
    // ===== 顶部目标选择 =====
    const goals = P.Goals.actives();
    let selIdx = this.data.selIdx || 0;
    if (selIdx > goals.length) selIdx = 0;
    if (!selIdx && this._pendingDefault) { selIdx = this._pendingDefault; this._pendingDefault = 0; }
    const selGoal = selIdx === 0 ? null : goals[selIdx - 1];
    const doneTodayAmt = map[t] || 0;
    const nudge = selGoal
      ? P.goalSuggestion(selGoal, doneTodayAmt)
      : (goals.length
        ? { icon: '💰', title: '今天随便存点？', sub: '选个目标，进度看得见，动力更足', sugs: [], pctW: false, barStyle: 'width:0%' }
        : { icon: '🌟', title: '先定一个小目标吧', sub: '有目标后每天提醒你离它更近', sugs: [], noGoal: true, pctW: false, barStyle: 'width:0%' });
    const wOpts = [{ id: '', label: '💼 不扣款' }].concat(P.Wallet.accounts().map(a => ({ id: a.id, label: a.icon + ' ' + a.name })));
    let wIdx = 0;
    { const i = wOpts.findIndex(o => o.id === (P.state.settings.lastPayWalletId || '')); if (i > 0) wIdx = i; }
    this.setData({
      selIdx,
      goalNames: ['💰 自由存钱'].concat(goals.map(g => g.icon + ' ' + g.name)),
      hasGoals: goals.length > 0,
      nudge,
      quicks: P.state.settings.quickAmounts.map(f => ({ f, txt: '¥' + (f / 100) })),
      wNames: wOpts.map(o => o.label), wIdx,
      yLabel: y + ' 年 ' + m + ' 月', cells,
      doneDays: Object.keys(map).length,
      monthTotalTxt: P.money(P.Checkin.monthTotal(ym)),
      streak: P.Checkin.streak(), longest: P.Checkin.longestStreak(),
      todayAmt: doneTodayAmt, todayAmtTxt: doneTodayAmt ? P.money(doneTodayAmt) : '',
      isCurMonth: ym === P.monthKey(t), canNext: ym < P.monthKey(t), todayStr: t,
      recent: P.state.checkins.slice().sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)).slice(0, 8)
        .map(c => {
          const g = P.Goals.byId(c.goalId);
          const w = c.fromWalletId ? P.Wallet.byId(c.fromWalletId) : null;
          return { id: c.id, date: c.date, name: g ? g.name : '自由存钱', icon: g ? g.icon : '💰',
            note: (c.note || '') + (w ? ((c.note ? ' · ' : ' ') + '自' + w.name) : ''),
            amtTxt: '+' + P.money(c.amount) };
        })
    });
  },
  // ===== 顶部选目标 =====
  onSelGoal(e) {
    const i = +e.detail.value;
    this.setData({ selIdx: i });
    if (i > 0) { const g = P.Goals.actives()[i - 1]; if (g) { P.state.lastGoalId = g.id; P.commit(); } }
    this._seenV = 0;   // 强制重渲染引导卡
    this.refresh();
  },
  goGoals() { this._pendingDefault = this.data.selIdx; wx.navigateTo({ url: '/pages/goals/goals' }); },
  // ===== 一键存（顶部快捷金额） =====
  quickSave(e) {
    const fen = +e.currentTarget.dataset.amount;
    const goals = P.Goals.actives();
    const goalId = this.data.selIdx === 0 ? '' : ((goals[this.data.selIdx - 1] || {}).id || '');
    const walletId = ((this.data.wIdx > 0 ? this.wAccounts()[this.data.wIdx - 1] : null) || {}).id || '';
    if (!P.Wallet.enough(walletId, fen)) {
      const w = P.Wallet.byId(walletId);
      return wx.showToast({ title: (w ? w.name : '该账户') + '余额不足，去「钱包」改余额或不扣款', icon: 'none' });
    }
    if (walletId) P.state.settings.lastPayWalletId = walletId;
    const res = P.Checkin.add({ goalId, amountFen: fen, note: '', fromWalletId: walletId });
    if (res.dup) { this._seenV = 0; this.refresh(); return; }   // 防连点：静默丢弃重复
    const justDone = res.justDone;
    this._seenV = 0; this.refresh();
    const name = goalId ? (P.Goals.byId(goalId) || {}).name : '自由存钱';
    wx.showToast({ title: name + ' +' + P.money(fen), icon: 'none' });
    if (justDone) setTimeout(() => wx.showModal({ title: '🎉 目标达成', content: '恭喜完成储蓄目标！', showCancel: false }), 400);
  },
  wAccounts() { return P.Wallet.accounts(); },
  onQuickWallet(e) {
    const i = +e.detail.value;
    const id = i > 0 ? ((P.Wallet.accounts()[i - 1] || {}).id || '') : '';
    if (id) P.state.settings.lastPayWalletId = id;
    this.setData({ wIdx: i });
  },
  // ===== 日历/弹窗 =====
  prev() { this.setData({ ym: P.addMonths(this.data.ym, -1) }); this.refresh(); },
  next() { if (this.data.canNext) { this.setData({ ym: P.addMonths(this.data.ym, 1) }); this.refresh(); } },
  pick(e) {
    const c = e.currentTarget.dataset.cell;
    if (c.blank || c.date > P.today()) return;
    this.openDep(c.date);
  },
  todayCheckin() { this.openDep(P.today()); },
  retroactive() {
    let date = P.today();
    if (!this.data.isCurMonth) {
      const [y, m] = this.data.ym.split('-').map(Number);
      date = `${this.data.ym}-${P.pad(new Date(y, m, 0).getDate())}`;
    }
    this.openDep(date);
  },
  openDep(date, presetAmtFen) {
    tbb.hide();
    this.setData({ showDep: true, depDate: date, depAmount: presetAmtFen ? String(presetAmtFen / 100) : '',
      depNote: '', depGoalIdx: this.data.selIdx, depWIdx: this.data.wIdx });
    sheet.open(this, '.sheet-inner');
  },
  nudgeQuick(e) {
    if (this.data.nudge && this.data.nudge.noGoal) return this.goGoals();
    this.openDep(P.today(), P.yuan2fen(+e.currentTarget.dataset.amt));
  },
  nudgeMore() { this.openDep(P.today()); },
  closeDep() { tbb.show(); this.setData({ showDep: false }); },
  onAmt(e) { this.setData({ depAmount: e.detail.value }); },
  onNote(e) { this.setData({ depNote: e.detail.value }); },
  onGoal(e) { this.setData({ depGoalIdx: +e.detail.value }); },
  onWallet(e) { this.setData({ depWIdx: +e.detail.value }); },
  onDate(e) { this.setData({ depDate: e.detail.value }); },
  submitDep() {
    const v = parseFloat(this.data.depAmount);
    if (!(v > 0)) return wx.showToast({ title: '请输入有效金额', icon: 'none' });
    if (this.data.depDate > P.today()) return wx.showToast({ title: '不能存未来哦', icon: 'none' });
    const goals = P.Goals.actives();
    const goalId = this.data.depGoalIdx === 0 ? '' : (goals[this.data.depGoalIdx - 1] || {}).id || '';
    const wId = this.data.depWIdx > 0 ? ((P.Wallet.accounts()[this.data.depWIdx - 1] || {}).id || '') : '';
    const fen = P.yuan2fen(v);
    if (!P.Wallet.enough(wId, fen)) {
      const w = P.Wallet.byId(wId);
      return wx.showToast({ title: (w ? w.name : '该账户') + '余额不足（' + (w ? P.money(w.balance) : '0') + '），换个账户或不扣款', icon: 'none' });
    }
    if (wId) P.state.settings.lastPayWalletId = wId;
    const res = P.Checkin.add({ goalId, amountFen: fen, note: this.data.depNote, date: this.data.depDate, fromWalletId: wId });
    tbb.show();
    this.setData({ showDep: false });
    if (res.dup) { this.refresh(); return; }   // 防连点：重复点击静默不另记
    this.refresh();
    wx.showToast({ title: '存入成功', icon: 'none' });
    if (res.justDone) setTimeout(() => wx.showModal({ title: '🎉 目标达成', content: '恭喜！', showCancel: false }), 400);
  },
  onShareAppMessage() {
    backup.unlockByShare(this);
    const img = getApp().globalData.shareImg;
    return { title: '我在用存钱罐每天存一点，连续打卡超有成就感', path: '/pages/home/home', imageUrl: img || undefined };
  },
  delRecent(e) {
    const id = e.currentTarget.dataset.id;
    wx.showModal({ title: '删除这条打卡？', content: '小荷包进度与扣款账户余额将同步回退', confirmColor: '#E5604D',
      success: r => { if (r.confirm) { P.Checkin.remove(id); this.refresh(); } } });
  }
});
