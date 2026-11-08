// pages/goals/goals.js — 目标页：列表 + 新建/编辑/归档/恢复/删除
// 注：操作菜单/删除确认全部页面内实现，不用 showActionSheet→showModal 原生链（叠加会卡死）
const P = require('../../utils/core.js');
const kb = require('../../utils/keyboard.js');
const tbb = require('../../utils/tabbar.js');
const sheet = require('../../utils/sheet.js');
Page({
  data: { list: [], arch: [] },
  onShow() {
    const tb = this.getTabBar && this.getTabBar();
    if (tb) tb.setData({ selected: 1 });
    kb.start(h => { if (!(this.data.showForm || this.data.showMenu) || h === this.data.kbH) return; this.setData({ kbH: h }); sheet.open(this, '.sheet-inner'); setTimeout(() => this._resyncLater(), 160); });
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
    const all = P.state.goals;
    this.setData({
      list: all.filter(g => g.status !== 'archived').map(g => {
        const p = P.Goals.progress(g);
        return { id: g.id, name: g.name, icon: g.icon, color: g.color, status: g.status,
          pct: p.percent.toFixed(1), pctW: p.percent.toFixed(1) + '%', barStyle: 'width:' + p.percent.toFixed(1) + '%;background:' + g.color,
          savedTxt: P.money(p.saved), targetTxt: P.money(g.target),
          doneBadge: g.status === 'done' };
      }),
      arch: all.filter(g => g.status === 'archived').map(g => ({ id: g.id, name: g.name, icon: g.icon })),
      hasData: all.length > 0
    });
  },
  goDetail(e) { wx.navigateTo({ url: '/pages/goalDetail/goalDetail?id=' + e.currentTarget.dataset.id }); },

  // ===== 操作菜单（页面内弹层，替代原生 showActionSheet） =====
  openMenuBtn(e) { this.openMenu(e.currentTarget.dataset.id); },
  longPress(e) { this.openMenu(e.currentTarget.dataset.id); },
  openMenu(id) {
    const g = P.Goals.byId(id);
    if (!g) return;
    const n = P.state.checkins.filter(c => c.goalId === id).length;
    tbb.hide();
    this.setData({
      showMenu: true, showDel: false, menuId: id, menuName: g.name, menuIcon: g.icon,
      menuArchived: g.status === 'archived', menuN: n
    });
    sheet.open(this, '.sheet-inner');
  },
  closeMenu() { tbb.show(); this.setData({ showMenu: false }); },
  doArchive() {
    const g = P.Goals.byId(this.data.menuId);
    if (g) { g.status = 'archived'; P.commit(); }
    this.closeMenu(); this.refresh();
    wx.showToast({ title: '已归档', icon: 'none' });
  },
  doRestore() {
    const g = P.Goals.byId(this.data.menuId);
    if (g) { g.status = g.status === 'done' ? 'done' : 'active'; P.commit(); }
    this.closeMenu(); this.refresh();
    wx.showToast({ title: '已恢复', icon: 'none' });
  },
  askDelete() { this.setData({ showDel: true }); },
  cancelDelete() { this.setData({ showDel: false }); },
  doDelete() {
    P.Goals.remove(this.data.menuId);
    this.closeMenu(); this.refresh();
    wx.showToast({ title: '已删除', icon: 'none' });
  },
  editFromMenu() {
    const g = P.Goals.byId(this.data.menuId);
    this.setData({ showMenu: false });
    if (g) this.openForm(g);   // openForm 自己会 tbb.hide
  },

  // ===== 新建/编辑表单 =====
  newGoal() { this.openForm(null); },
  openForm(g) {
    tbb.hide();
    this.setData({
      showForm: true,
      fId: g ? g.id : '',
      fName: g ? g.name : '',
      fTarget: g ? String(g.target / 100) : '',
      fDeadline: g ? g.deadline : '',
      fIconIdx: g ? Math.max(0, P.ICONS.indexOf(g.icon)) : 11,
      fColorIdx: g ? Math.max(0, P.COLORS.indexOf(g.color)) : 0,
      icons: P.ICONS, colors: P.COLORS
    });
    sheet.open(this, '.sheet-inner');
  },
  onName(e) { this.setData({ fName: e.detail.value }); },
  onTarget(e) { this.setData({ fTarget: e.detail.value }); },
  onDeadline(e) { this.setData({ fDeadline: e.detail.value }); },
  onIcon(e) { this.setData({ fIconIdx: +e.currentTarget.dataset.idx }); },
  onColor(e) { this.setData({ fColorIdx: +e.currentTarget.dataset.idx }); },
  closeForm() { tbb.show(); this.setData({ showForm: false }); },
  saveGoal() {
    const name = (this.data.fName || '').trim();
    const target = parseFloat(this.data.fTarget);
    if (!name) return wx.showToast({ title: '名称必填', icon: 'none' });
    if (!(target > 0)) return wx.showToast({ title: '请输入大于 0 的金额', icon: 'none' });
    const icon = this.data.icons[this.data.fIconIdx];
    const color = this.data.colors[this.data.fColorIdx];
    if (this.data.fId) P.Goals.update(this.data.fId, { name, target, deadline: this.data.fDeadline, icon, color });
    else P.Goals.create({ name, target, deadline: this.data.fDeadline, icon, color });
    tbb.show();
    this.setData({ showForm: false });
    this.refresh();
  }
});
