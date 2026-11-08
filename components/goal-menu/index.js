// components/goal-menu/index.js — 目标操作菜单共享组件（goals / goalDetail 两页复用）
// 页面内弹层实现，不用 showActionSheet→showModal 原生链（叠加会卡死）
const P = require('../../utils/core.js');
Component({
  properties: {
    kbH: { type: Number, value: 0 }
  },
  data: { show: false, showDel: false, g: null, n: 0, archived: false, sheetStyle: '' },
  methods: {
    open(id) {
      const g = P.Goals.byId(id);
      if (!g) return;
      const n = P.state.checkins.filter(c => c.goalId === id).length;
      this.setData({ show: true, showDel: false, g, n, archived: g.status === 'archived', id });
      const h = Math.floor(wx.getWindowInfo().windowHeight * 0.84);
      this.setData({ sheetStyle: 'height:auto;max-height:' + h + 'px' });
      this.triggerEvent('opened');
    },
    close() { this.setData({ show: false }); this.triggerEvent('closed'); },
    edit() { const g = this.data.g; this.close(); this.triggerEvent('edit', { goal: g }); },
    archive() {
      const g = P.Goals.byId(this.data.id);
      if (g) { g.status = 'archived'; P.commit(); }
      this.close(); this.triggerEvent('changed');
      wx.showToast({ title: '已归档', icon: 'none' });
    },
    restore() {
      const g = P.Goals.byId(this.data.id);
      if (g) { g.status = P.Goals.progress(g).isDone ? 'done' : 'active'; P.commit(); }
      this.close(); this.triggerEvent('changed');
      wx.showToast({ title: '已恢复', icon: 'none' });
    },
    askDelete() { this.setData({ showDel: true }); },
    cancelDelete() { this.setData({ showDel: false }); },
    doDelete() {
      P.Goals.remove(this.data.id);
      this.close(); this.triggerEvent('changed');
      wx.showToast({ title: '已删除', icon: 'none' });
    },
    noop() {}
  }
});
