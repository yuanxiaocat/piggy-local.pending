// app.js — 全局：纯本地存储模式（无云端）+ 分享菜单
const P = require('./utils/core.js');

App({
  onLaunch() {
    P.ensureLoaded();
    // 新用户默认：储蓄·微信钱包 + 储蓄·支付宝（余额均 0.00）
    if (!P.Wallet.accounts().length) { P.Wallet.add({ key: 'wechat' }); P.Wallet.add({ key: 'alipay' }); }
    // 旧版云时代遗留垃圾清理（合并快照/云解锁标记占配额）
    P.cleanupLegacy();
    // 右上角胶囊「…」里开启 发送给朋友 + 分享到朋友圈
    wx.showShareMenu({ menus: ['shareAppMessage', 'shareTimeline'] });
  },
  onHide() { P.flush(); },   // 切后台立即落盘，防防抖窗口内被杀进程丢最后一次修改
  globalData: { P, shareImg: '' }
});
