// utils/tabbar.js — 弹窗时隐藏自定义 TabBar
// ⚠️ 不要调用 wx.hideTabBar/wx.showTabBar：custom:true 时这些 API 操作的是原生层，
// 会把原生 tabBar 唤出来和自定义组件叠成两排。只改组件自身的 hidden 状态。
let hidden = false;
function syncPage() {
  const pages = getCurrentPages();
  const page = pages[pages.length - 1];
  if (page && typeof page.getTabBar === 'function') {
    const tb = page.getTabBar();
    if (tb) tb.setData({ hidden });
  }
}
function hide() { if (hidden) return; hidden = true; syncPage(); }
function show() { if (!hidden) return; hidden = false; syncPage(); }
module.exports = { hide, show };
