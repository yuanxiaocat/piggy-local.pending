// custom-tab-bar/index.js — 自定义 TabBar（原生不支持改字号，改用组件实现）
Component({
  data: {
    selected: 0,
    hidden: false,
    list: [
      { pagePath: '/pages/home/home', icon: '🏠', text: '首页' },
      { pagePath: '/pages/checkin/checkin', icon: '💰', text: '存钱' },
      { pagePath: '/pages/bills/bills', icon: '🧾', text: '记账' },
      { pagePath: '/pages/stats/stats', icon: '💼', text: '钱包' }
    ]
  },
  methods: {
    switchTab(e) {
      const item = this.data.list[e.currentTarget.dataset.index];
      wx.switchTab({ url: item.pagePath });
    }
  }
});
