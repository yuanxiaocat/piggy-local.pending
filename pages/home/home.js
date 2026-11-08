// pages/home/home.js — 首页：总资产 / 进行中目标 / 数据备份与导出（纯本地模式）
const P = require('../../utils/core.js');
const kb = require('../../utils/keyboard.js');
const tbb = require('../../utils/tabbar.js');
const sheet = require('../../utils/sheet.js');
const backup = require('../../utils/backup.js');
const csv = require('../../utils/csv.js');
const shareimg = require('../../utils/shareimg.js');
Page({
  data: { act: [], showGuide: false, showSnaps: false, localSnaps: [], maxSnaps: 5 },
  onShow() {
    const tb = this.getTabBar && this.getTabBar();
    if (tb) tb.setData({ selected: 0 });
    kb.start(h => { if (!(this.data.showSnaps) || h === this.data.kbH) return; this.setData({ kbH: h }); sheet.open(this, '.sheet-inner'); });
    tbb.show();   // 兜底：回到本页时 TabBar 必可见
    this.refreshIfChanged();
    // 首次使用自动弹图文指引（只弹一次；可在备份卡/新手卡片重新打开）
    if (!P.state.settings.guideDone && !this.data.showGuide) this.setData({ showGuide: true });
  },
  onHide() { kb.stop(); },
  onUnload() { kb.stop(); },
  noop() {},
  onReady() {
    // 分享卡片图：首页就绪后生成一次，全局复用（失败则保持纯文字分享）
    const app = getApp();
    shareimg.generate(this).then(path => { if (path) app.globalData.shareImg = path; });
  },
  goStats() { wx.switchTab({ url: '/pages/stats/stats' }); },
  refreshIfChanged() { const v = P.getVersion(); if (this._seenV === v && this.data.inited) return; this._seenV = v; this.setData({ inited: true }); this.refresh(); },
  // ===== 使用指引 =====
  openGuide() { this.setData({ showGuide: true }); },
  closeGuide() {
    if (!P.state.settings.guideDone) { P.state.settings.guideDone = true; P.commit(); }
    this.setData({ showGuide: false });
  },
  refresh() {
    const d = P.state;
    const t = P.today();
    const total = d.checkins.reduce((s, c) => s + c.amount, 0);
    const st = P.Checkin.streak();
    const todayAmt = d.checkins.filter(c => c.date === t).reduce((s, c) => s + c.amount, 0);
    const act = P.Goals.actives().slice(0, 3).map(g => {
      const p = P.Goals.progress(g);
      return { id: g.id, name: g.name, icon: g.icon, color: g.color,
        pct: p.percent.toFixed(1), barStyle: 'width:' + p.percent.toFixed(1) + '%;background:' + g.color,
        savedTxt: P.money(p.saved), targetTxt: P.money(g.target),
        remainDays: g.deadline ? P.diffDays(t, g.deadline) : null };
    });
    this.setData({
      hide: d.profile.hideAmount,
      totalTxt: P.money(total), monthTxt: P.moneyC(P.Checkin.monthTotal(P.monthKey(t))),
      assetsTxt: P.moneyC(P.Wallet.total()),   // 短格式：¥13.75万，防横条截断
      streak: st, todayAmtTxt: todayAmt ? P.money(todayAmt) : '',
      act, hasGoals: d.goals.length > 0,
      todayAmt: todayAmt,
      broke: !todayAmt && st === 0 && d.checkins.length > 0,
      locked: !backup.isUnlocked(),
      snapCount: backup.listSnapMeta().length
    });
  },
  toggleHide() { P.state.profile.hideAmount = !P.state.profile.hideAmount; P.commit(); this.refresh(); },
  // ===== 数据管理：一键去重 / 清空重置 =====
  dedupeData() {
    const n = P.Checkin.dedupe();
    P.flush();
    this.refresh();
    wx.showToast({ title: n ? '已清理 ' + n + ' 条重复存钱记录' : '没有发现重复记录', icon: 'none' });
  },
  clearData() {
    wx.showModal({ title: '清空全部数据？', content: '目标、存钱记录、记账流水、账户余额将全部归零。建议先点「📊 导出账单」留档。确定继续？',
      confirmText: '继续', confirmColor: '#E5604D',
      success: r => {
        if (!r.confirm) return;
        wx.showModal({ title: '最终确认', editable: true, placeholderText: '请输入「清空」两字执行',
          success: r2 => {
            if (!r2.confirm || String(r2.content || '').trim() !== '清空') return;
            const ok = backup.addLocalSnap(P.state, '清空前自动备份');   // 最后一道后悔药
            P.resetAll();
            P.Wallet.add({ key: 'wechat' }); P.Wallet.add({ key: 'alipay' });
            P.flush();
            this.refresh();
            wx.showToast({ title: ok ? '已清空，旧数据存进了备份节点' : '已清空', icon: 'none' });
          } });
      } });
  },
  // 数据安全须知（卡片警告行点击）
  openCacheTip() {
    wx.showModal({ title: '数据安全须知', content: '本小程序完全本地化，数据不上传任何服务器。以下情况会清空数据：①微信「设置-通用-存储空间」清理小程序缓存 ②长按删除小程序 ③换手机未迁移。请务必：定期点「⟳ 备份」存本地节点，重大操作前先用「📊 导出账单」把 Excel 发给自己永久留档。', showCancel: false, confirmText: '我知道了' });
  },
  // ===== 数据备份与导出 =====
  backupNow() {
    if (backup.backupNow()) this.refresh();
  },
  exportBills() {
    if (!backup.isUnlocked()) { this.needUnlock('导出账单'); return; }
    csv.pickRange(r => csv.run(r));
  },
  needUnlock(feature) {
    wx.showModal({ title: '解锁' + feature, content: '把存钱罐分享给一位朋友（或发给自己），回来即可解锁本地备份节点与账单导出。', confirmText: '去分享', cancelText: '以后再说',
      success: res => { if (res.confirm) wx.showShareMenu && this.triggerShare(); } });
  },
  triggerShare() {
    // showModal 里无法直接拉起转发，引导用户点右上角胶囊「…」或卡片里的分享按钮
    wx.showToast({ title: '点下方「📤 分享好友」即可解锁', icon: 'none' });
  },
  editQuicks() {
    const cur = P.state.settings.quickAmounts.map(f => f / 100).join(',');
    wx.showModal({ title: '快捷存钱金额', editable: true, placeholderText: '逗号分隔，如 10,20,50', content: cur,
      success: r => {
        if (!r.confirm) return;
        const arr = String(r.content || '').split(/[,，]/).map(s => parseFloat(s)).filter(v => v > 0).slice(0, 4).map(v => P.yuan2fen(v));
        if (!arr.length) return wx.showToast({ title: '没有有效金额', icon: 'none' });
        P.state.settings.quickAmounts = arr; P.commit();
        wx.showToast({ title: '已保存 ⚡', icon: 'none' });
      } });
  },
  // ===== 本地历史节点 =====
  openSnaps() {
    if (!backup.isUnlocked()) { this.needUnlock('本地备份'); return; }
    tbb.hide();
    this.setData({ showSnaps: true });
    sheet.open(this, '.sheet-inner');
    this.reloadSnaps();
  },
  closeSnaps() { tbb.show(); this.setData({ showSnaps: false }); },
  reloadSnaps() {
    const fmt = list => list.map(s => ({ id: s.id, time: P.fmtClock(s.snapAt), label: s.label }));
    this.setData({ localSnaps: fmt(backup.listSnapMeta()), maxSnaps: backup.MAX_SNAPS });
  },
  snapRestoreLocal(e) {
    const id = e.currentTarget.dataset.id;
    const s = backup.listSnapMeta().find(x => x.id === id);
    wx.showModal({ title: '从本地节点恢复？', content: `${P.fmtClock(s.snapAt)} · ${s.label}，当前数据会先存为新节点`, confirmText: '恢复',
      success: r => { if (r.confirm) { backup.restoreLocalSnap(id, this); this.reloadSnaps(); this.refresh(); } } });
  },
  snapDeleteLocal(e) {
    wx.showModal({ title: '删除该本地节点？', confirmColor: '#E5604D',
      success: r => { if (r.confirm) { backup.deleteLocalSnap(e.currentTarget.dataset.id); this.reloadSnaps(); this.refresh(); } } });
  },
  // ===== 分享 =====
  onShareAppMessage() {
    const was = backup.unlockByShare(this);
    if (was) setTimeout(() => this.refresh(), 800);
    const img = getApp().globalData.shareImg;
    return { title: '存钱罐 · 每天存一点的小习惯', path: '/pages/home/home', imageUrl: img || undefined };
  },
  onShareTimeline() {
    const img = getApp().globalData.shareImg;
    return { title: '存钱罐 · 每天存一点的仪式感', imageUrl: img || undefined };
  },
  goGoals() { wx.navigateTo({ url: '/pages/goals/goals' }); },
  goGoal(e) { wx.navigateTo({ url: '/pages/goalDetail/goalDetail?id=' + e.currentTarget.dataset.id }); },
  goCheckin() { wx.switchTab({ url: '/pages/checkin/checkin' }); }
});
