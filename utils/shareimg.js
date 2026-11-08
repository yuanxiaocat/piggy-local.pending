// utils/shareimg.js — 分享卡片图：Canvas 2d 画 5:4 主视觉，home onReady 生成一次全局复用
// 用法：shareimg.generate(page).then(path => app.globalData.shareImg = path)
//       各页 onShareAppMessage 返回 imageUrl: app.globalData.shareImg（未就绪则降级纯文字）

const W = 500, H = 400;   // 5:4，微信分享图推荐比例

function rr(ctx, x, y, w, h, r) {
  if (ctx.roundRect) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); return true; }
  ctx.beginPath(); ctx.rect(x, y, w, h); return false;
}

function draw(canvas) {
  const ctx = canvas.getContext('2d');
  const dpr = 2;
  canvas.width = W * dpr; canvas.height = H * dpr;
  ctx.scale(dpr, dpr);
  // 背景：品牌渐变
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#F5A623'); g.addColorStop(1, '#FF8A5C');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // 装饰圆
  ctx.fillStyle = 'rgba(255,255,255,.12)';
  ctx.beginPath(); ctx.arc(440, 40, 90, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.arc(40, 380, 70, 0, 7); ctx.fill();
  // 主卡片
  ctx.fillStyle = 'rgba(255,255,255,.95)';
  rr(ctx, 36, 76, W - 72, 248, 20); ctx.fill();
  // 金币 icon + 标题
  ctx.textAlign = 'center';
  ctx.font = '64px sans-serif';
  ctx.fillText('💰', W / 2, 152);
  ctx.fillStyle = '#2C2A28';
  ctx.font = 'bold 40px sans-serif';
  ctx.fillText('存钱罐', W / 2, 212);
  ctx.fillStyle = '#6B6560';
  ctx.font = '20px sans-serif';
  ctx.fillText('每天存一点的小习惯', W / 2, 250);
  // 三个卖点小胶囊
  const tags = ['🎯 目标打卡', '💼 钱包账本', '🔐 本地备份'];
  ctx.font = '16px sans-serif';
  const tw = 128, gap = 12;
  let x = (W - (tw * 3 + gap * 2)) / 2;
  tags.forEach(t => {
    ctx.fillStyle = 'rgba(245,166,35,.14)';
    rr(ctx, x, 274, tw, 34, 17); ctx.fill();
    ctx.fillStyle = '#B26A00';
    ctx.textAlign = 'center';
    ctx.fillText(t, x + tw / 2, 297);
    x += tw + gap;
  });
  // 底部引导
  ctx.fillStyle = 'rgba(255,255,255,.95)';
  ctx.font = '18px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('微信搜一搜「存钱罐」，收支记账 · 钱包资产 · 每天存一点', W / 2, 366);
  return true;
}

function generate(page) {
  return new Promise(resolve => {
    wx.createSelectorQuery().in(page).select('#shareCv').fields({ node: true, size: true }).exec(res => {
      if (!res || !res[0] || !res[0].node) return resolve('');
      const canvas = res[0].node;
      try {
        draw(canvas);
        wx.canvasToTempFilePath({
          canvas, x: 0, y: 0, width: W * 2, height: H * 2, destWidth: W * 2, destHeight: H * 2,
          success: r => resolve(r.tempFilePath),
          fail: () => resolve('')
        });
      } catch (e) { resolve(''); }
    });
  });
}

module.exports = { generate, W, H };
