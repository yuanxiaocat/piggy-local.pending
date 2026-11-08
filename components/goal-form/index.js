// components/goal-form/index.js — 新建/编辑目标共享组件（goals / goalDetail 复用）
const P = require('../../utils/core.js');
Component({
  properties: {
    kbH: {
      type: Number, value: 0,
      observer(k) { if (this.data.show) this._measure(); }
    }
  },
  data: {
    show: false, id: '', name: '', target: '', deadline: '',
    iconIdx: 11, colorIdx: 0, icons: P.ICONS, colors: P.COLORS, sheetStyle: ''
  },
  methods: {
    open(goal) {
      const d = {
        show: true,
        id: goal ? goal.id : '',
        name: goal ? goal.name : '',
        target: goal ? String(goal.target / 100) : '',
        deadline: goal ? goal.deadline : '',
        iconIdx: goal ? Math.max(0, P.ICONS.indexOf(goal.icon)) : 11,
        colorIdx: goal ? Math.max(0, P.COLORS.indexOf(goal.color)) : 0
      };
      this.setData(d);
      this._measure();
      this.triggerEvent('opened');
    },
    _measure() {
      const win = wx.getWindowInfo();
      const maxH = Math.floor(win.windowHeight * 0.84 - (this.data.kbH || 0) - 10);
      this.setData({ sheetStyle: 'margin-bottom:' + (this.data.kbH || 0) + 'px;height:' + maxH + 'px' });
      const q = wx.createSelectorQuery().in(this);
      q.select('.gf-inner').boundingClientRect(r => {
        if (!r || !r.height) return;
        const padPx = Math.round(90 * win.windowWidth / 750);
        const want = Math.ceil(r.height) + padPx;
        const h = Math.min(want, maxH);
        this.setData({ sheetStyle: 'margin-bottom:' + (this.data.kbH || 0) + 'px;height:' + h + 'px' });
      }).exec();
    },
    onKbH(kbH) { if (this.data.show) { this.setData({ kbH }); this._measure(); } },
    onName(e) { this.setData({ name: e.detail.value }); },
    onTarget(e) { this.setData({ target: e.detail.value }); },
    onDeadline(e) { this.setData({ deadline: e.detail.value }); },
    onIcon(e) { this.setData({ iconIdx: +e.currentTarget.dataset.idx }); },
    onColor(e) { this.setData({ colorIdx: +e.currentTarget.dataset.idx }); },
    close() { this.setData({ show: false }); this.triggerEvent('closed'); },
    save() {
      const name = (this.data.name || '').trim();
      const target = parseFloat(this.data.target);
      if (!name) return wx.showToast({ title: '名称必填', icon: 'none' });
      if (!(target > 0)) return wx.showToast({ title: '请输入大于 0 的金额', icon: 'none' });
      const patch = {
        name, target, deadline: this.data.deadline,
        icon: this.data.icons[this.data.iconIdx],
        color: this.data.colors[this.data.colorIdx]
      };
      if (this.data.id) P.Goals.update(this.data.id, patch);
      else P.Goals.create(patch);
      this.close();
      this.triggerEvent('saved', { id: this.data.id });
    },
    noop() {}
  }
});
