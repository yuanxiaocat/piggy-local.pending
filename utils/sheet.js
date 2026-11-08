// utils/sheet.js — 弹窗 scroll-view 必须“固定高度”才能纵向滚动（max-height 无效，微信与 H5 的差异）
// 且 style 里避免 {{x}}px 混写字面量（编辑器 CSS 校验会报 semi-colon expected），
// 统一在 JS 拼好完整 sheetStyle 字符串，wxml 只写 style="{{sheetStyle}}"
//
// 策略（修复安卓慢渲染裁切 bug）：
// 打开先给满 maxH（即刻可滚可看全）；后续 80/350/800ms 三次测量取最大值，
// 仅用于把“确实内容少”的弹窗收拢；早期量到半截不怕，后续量到全高会撑回去，只增不误裁。
function win() { return wx.getWindowInfo(); }
function maxH(kbH) {
  return Math.floor(win().windowHeight * 0.84 - (kbH || 0) - 10);
}
function padPx() {
  return Math.round(90 * win().windowWidth / 750); // sheet 上下 padding 合计
}
function applyH(page, h) {
  const kb = page.data.kbH || 0;
  page.setData({ sheetH: h, sheetStyle: 'margin-bottom:' + kb + 'px;height:' + h + 'px' });
}
function refit(page, innerSel) {
  const q = wx.createSelectorQuery().in(page);
  q.select(innerSel).boundingClientRect(r => {
    if (!r || !r.height) return;
    const want = Math.ceil(r.height) + padPx();
    // 三次测量取最大值：慢设备早期量到半截不会定死高度，后续量到全高再收拢
    page._sheetWant = Math.max(page._sheetWant || 0, want);
    applyH(page, Math.min(page._sheetWant, maxH(page.data.kbH || 0)));
  }).exec();
}
function open(page, innerSel) {
  page._sheetWant = 0;                       // 每次打开重新测量
  applyH(page, maxH(page.data.kbH || 0));    // 满高开场，慢设备也不裁切
  setTimeout(() => refit(page, innerSel), 80);
  setTimeout(() => refit(page, innerSel), 350);
  setTimeout(() => refit(page, innerSel), 800);
}
module.exports = { open, refit, maxH };
