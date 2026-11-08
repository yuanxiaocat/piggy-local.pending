// utils/keyboard.js — 键盘高度监听：弹窗 sheet 用 margin-bottom 顶起，避免保存按钮被键盘遮挡
let handler = null;
function start(cb) {
  stop();
  handler = res => cb(res && res.height ? res.height : 0);
  wx.onKeyboardHeightChange(handler);
}
function stop() {
  if (handler) { wx.offKeyboardHeightChange(handler); handler = null; }
}
module.exports = { start, stop };
