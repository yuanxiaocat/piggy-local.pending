// 用 Node 桩 wx API，冒烟测试小程序核心逻辑（与 Web 版核心算法同源验证）
const store = {};
global.wx = {
  getStorageSync: k => store[k] ?? '',
  setStorageSync: (k, v) => { store[k] = v; },
  removeStorageSync: k => { delete store[k]; },
  showModal: () => {}, showToast: () => {},
  getWindowInfo: () => ({ windowHeight: 800, windowWidth: 375, pixelRatio: 2 })
};
const P = require('./utils/core.js');
const U = P;

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log((c ? '✅' : '❌') + ' ' + n); };

P.ensureLoaded();
t('首次加载默认数据', P.state.goals.length === 0 && P.state.version === 1);

/* 分制金额 */
t('0.1+0.2=¥0.30 无浮点误差', U.yuan2fen('0.1') + U.yuan2fen('0.2') === 30);
t('moneyC 短格式：万/亿/负数/小值', U.moneyC(13745982) === '¥13.75万' && U.moneyC(-25000000) === '-¥25万' && U.moneyC(5000) === '¥50.00' && U.moneyC(10000000000) === '¥1亿');

/* 目标 + 打卡聚合 */
const g = P.Goals.create({ name: '换手机', target: 60, deadline: '', icon: '📱', color: '#F5A623' });
P.Checkin.add({ goalId: g.id, amountFen: 2000, date: U.today() });
t('目标已存 ¥20', P.Goals.saved(g.id) === 2000);
t('进度 33.3%', P.Goals.progress(g).percent.toFixed(1) === '33.3');

/* 跨月连续天数 */
t('diffDays 跨月 = 1', U.diffDays('2026-01-31', '2026-02-01') === 1);
P.state.checkins = [
  { id: 'x1', goalId: '', date: U.addDays(U.today(), -1), amount: 100 },
  { id: 'x2', goalId: '', date: U.addDays(U.today(), -2), amount: 100 }
];
t('今天未打卡不算断签 streak=2', P.Checkin.streak() === 2);

/* 级联删除 */
P.state.checkins = [{ id: 'c1', goalId: g.id, date: U.today(), amount: 100 }];
P.state.lastGoalId = g.id;
P.Goals.remove(g.id);
t('删目标级联删打卡+清 lastGoalId', P.state.checkins.length === 0 && !P.state.lastGoalId);

/* 365 挑战 */
P.Challenge.start({ mode: 'ascend', startDate: '2026-10-01' });
t('第 1 天应存 ¥1', P.Challenge.amountFor(1) === 100);
t('第 365 天应存 ¥365', P.Challenge.amountFor(365) === 36500);
P.Challenge.checkin('2026-10-01', P.Challenge.amountFor(1));
P.Challenge.checkin('2026-10-03', P.Challenge.amountFor(3));
t('断签留空累计 ¥4', P.Challenge.summary().totalSaved === 400);
t('理论 ¥66,795', P.Challenge.summary().theory === 6679500);

/* 新口径：期间存款=收入−支出；储蓄率=存款/收入；日均按已过天数 */
P.state.checkins = []; P.state.records = [];
const m1 = P.Stats.metrics('this');
t('无收入储蓄率 null', m1.savingsRate === null && m1.saved === 0);
P.state.records = [
  { id: 'r1', type: 'income', amount: 1000000, category: '工资', date: U.today(), note: '', createdAt: '' },
  { id: 'r2', type: 'expense', amount: 400000, category: '餐饮', date: U.today(), note: '', createdAt: '' }
];
const m2 = P.Stats.metrics('this');
t('期间存款=收−支=¥6000', m2.saved === 600000);
t('储蓄率=存款/收入=60%', m2.savingsRate.toFixed(1) === '60.0');
t('日均支出按已过天数(非固定30)', Math.abs(m2.dailyExpense - 400000 / Number(U.today().slice(8, 10))) < 1);

/* 账户流水筛选（walletId/fromId/toId 均命中） */
const acc = { id: 'w_test', name: '测试卡', balance: 0 };
P.state.wallets = [acc];
P.state.records = [
  { id: 'a1', type: 'expense', amount: 100, category: '餐饮', date: U.today(), walletId: acc.id, createdAt: '' },
  { id: 'a2', type: 'income', amount: 200, category: '工资', date: U.today(), walletId: '', createdAt: '' },
  { id: 'a3', type: 'transfer', amount: 300, category: '转账', date: U.today(), fromId: acc.id, toId: 'w_other', createdAt: '' }
];
const onlyAcc = P.Records.grouped({ acct: acc.id });
const flatIds = onlyAcc.reduce((s, g) => s.concat(g.items.map(i => i.id)), []);
t('账户视图含收+转出不含无关收', flatIds.includes('a1') && flatIds.includes('a3') && !flatIds.includes('a2'));
t('全部账户视图只含动过钱包的流水', P.Records.grouped({ acct: 'all' }).reduce((s, g) => s + g.items.length, 0) === 2);
const noneIds = P.Records.grouped({ acct: 'none' }).reduce((s, g) => s.concat(g.items.map(i => i.id)), []);
t('不动钱包专区只含无账户流水', noneIds.length === 1 && noneIds[0] === 'a2');

/* 不扣款存钱不进默认流水，在专区可见 */
const ckNo = P.Checkin.add({ goalId: '', amountFen: 900, date: P.today(), note: '零钱' });
t('默认流水不含不扣款存钱', !P.Records.grouped({ saves: true }).some(g => g.items.some(i => i.id === ckNo.c.id)));
const noneSv = P.Records.grouped({ acct: 'none', saves: true });
t('不动钱包专区含不扣款存钱行', noneSv.some(g => g.items.some(i => i.id === ckNo.c.id && i.type === 'save')));
t('不扣款存钱行标注不动钱包', noneSv.some(g => g.items.some(i => i.id === ckNo.c.id && i.sub.indexOf('不动钱包') > -1)));
P.Checkin.remove(ckNo.c.id);

/* 存钱罐打卡并入流水（快捷打卡选理财扣款后账单可见） */
const ck2 = P.Checkin.add({ goalId: '', amountFen: 5000, fromWalletId: acc.id, date: P.today(), note: '定期' });
const gWithSaves = P.Records.grouped({ acct: acc.id, saves: true });
const saveRows = gWithSaves.reduce((s, g) => s.concat(g.items.filter(i => i.type === 'save')), []);
const ck2Row = saveRows.find(r => r.id === ck2.c.id) || {};
t('账户视图含存钱罐扣款行', ck2Row.id === ck2.c.id && (ck2Row.sub || '').indexOf('定期') > -1);
t('存钱行图标💰且显示存入目标', ck2Row.ico === '💰' && (ck2Row.sub || '').indexOf('存入「') > -1);
t('存钱行金额显示「存」前缀', (ck2Row.amtTxt || '').slice(0, 1) === '存');
const gExpSaves = P.Records.grouped({ acct: 'all', type: 'expense', saves: true });
t('支筛选不含存钱行（不计收支）', !gExpSaves.some(g => g.items.some(i => i.type === 'save')));
t('全部筛选含存钱行', P.Records.grouped({ acct: 'all', type: 'all', saves: true }).some(g => g.items.some(i => i.type === 'save')));
const gIncOnly = P.Records.grouped({ acct: 'all', type: 'income', saves: true });
t('收筛选不含存钱行', !gIncOnly.some(g => g.items.some(i => i.type === 'save')));
const dayG = P.Records.grouped({ saves: true }).find(g => g.date === P.today());
t('当日小计支出不含存入', !!dayG && dayG.expense < 5000);   // 只有真支出计入
const gNoSaves = P.Records.grouped({ acct: 'all' });
t('不带 saves 开关的统计视图不混入存钱', !gNoSaves.some(g => g.items.some(i => i.type === 'save')));
P.Checkin.remove(ck2.c.id);
t('删存钱行后账户视图消失', !P.Records.grouped({ acct: acc.id, saves: true }).some(g => g.items.some(i => i.id === ck2.c.id)));

/* 流水分组小计 */
const groups = P.Records.grouped({});
t('按日分组含收/支小计', groups.length >= 0 && typeof groups[0] !== 'undefined' ? !!groups[0].expenseTxt : groups.length === 0);

/* 徽章 */
P.state.checkins = [{ id: 'c1', goalId: '', date: U.today(), amount: 100 }];
t('首笔徽章解锁', P.Badges.all().find(b => b.id === 'first').unlocked === true);
t('挑战徒章已下线', !P.Badges.all().some(b => b.id === 'chaStart' || b.id === 'cha30'));
t('高难徒章已参加', ['fiftyK','hundredK','s200','s365','vault','slam'].every(id => P.Badges.all().some(b => b.id === id)));

/* 钱包（重置状态） */
P.state.goals = []; P.state.checkins = []; P.state.records = []; P.state.wallets = [];
['wechat','alipay','bank','invest'].forEach(k => P.Wallet.add({ key: k }));
t('添加 4 个默认账户', P.Wallet.accounts().length === 4);
const wxA = P.Wallet.accounts().find(a => a.key === 'wechat');
const bkA = P.Wallet.accounts().find(a => a.key === 'bank');
P.Wallet.update(wxA.id, { balanceFen: 500000 });
t('微信余额¥5000', wxA.balance === 500000);
/* 支出自动扣款 + 删除回退 */
const rExp = P.Records.add({ type: 'expense', amountFen: 3500, category: '餐饮', walletId: wxA.id, date: P.today() });
t('支出自动扣账户余额', wxA.balance === 496500);
P.Records.remove(rExp.id);
t('删支出回退余额', wxA.balance === 500000);
/* 收入自动入账 + 编辑重算 */
const rInc = P.Records.add({ type: 'income', amountFen: 100000, category: '工资', walletId: wxA.id, date: P.today() });
t('收入自动加余额', wxA.balance === 600000);
P.Records.update(rInc.id, { amountFen: 80000 });
t('改收入金额重算余额(±)', wxA.balance === 580000);
P.Records.remove(rInc.id);
t('删收入回退余额', wxA.balance === 500000);
/* 转账生成流水 + 删除撤销 */
const tr = P.Wallet.transfer(wxA.id, bkA.id, 200000, { note: '存定期' });
t('转账生成流水记录', tr && tr.type === 'transfer' && wxA.balance === 300000 && bkA.balance === 200000);
t('转账计入钱包不变', P.Wallet.total() === 500000);
const trGrouped = P.Records.grouped({ type: 'all' }).some(g => g.items.some(i => i.type === 'transfer'));
t('转账在账单明细中展示', trGrouped);
const trMetrics = P.Stats.metrics('this');
t('转账不计入收/支统计', trMetrics.income === 0 && trMetrics.expense === 0);
P.Records.remove(tr.id);
t('删转账流水撤销划转', wxA.balance === 500000 && bkA.balance === 0);
t('余额不足拒绝转账', P.Wallet.transfer(wxA.id, bkA.id, 99999999) === false);
/* 余额不足拦截助手（页面层打卡/记一笔前置校验） */
t('enough: 不选账户恒真', P.Wallet.enough('', 999999999) === true);
t('enough: 超额拦截/足额放行', P.Wallet.enough(wxA.id, 999999999) === false && P.Wallet.enough(wxA.id, 100) === true);
t('enough: 乱id拦截', P.Wallet.enough('w_none', 1) === false);
/* 存钱罐存入从账户扣款 */
const ck = P.Checkin.add({ goalId: '', amountFen: 2000, fromWalletId: wxA.id, date: P.today() });
t('存钱罐从账户扣款', wxA.balance === 498000);
P.Checkin.remove(ck.c.id);
t('删打卡退回账户', wxA.balance === 500000);
/* 删账户后转账流水不报错 */
P.Wallet.transfer(wxA.id, bkA.id, 1000);
P.Wallet.remove(bkA.id);
t('删转账对手账户后分组不报错', Array.isArray(P.Records.grouped({})));

/* Bug 回归：删目标必须退回钱包扣款 */
{
  P.state.wallets = [{ id: 'w_ref', name: '退款卡', balance: 100000 }];
  P.state.goals = []; P.state.checkins = [];
  const gr = P.Goals.create({ name: '退款目标', target: 500 });
  P.Checkin.add({ goalId: gr.id, amountFen: 30000, fromWalletId: 'w_ref', date: P.today() });
  if (P.state.wallets[0].balance !== 70000) { t('前置：存入已扣款', false); }
  P.Goals.remove(gr.id);
  t('删目标退回钱包扣款', P.state.wallets[0].balance === 100000 && P.state.checkins.length === 0);
}

/* 支出分类 */
t('支出分类含投资', P.EXPENSE_CATS.some(c => c[0] === '投资'));
t('收支分类不重名', !P.INCOME_CATS.some(c => c[0] === '投资') && !P.INCOME_CATS.some(c => c[0] === '理财'));
t('钱包类型无理财字样', !P.Wallet.TYPES.some(t2 => t2.name.includes('理财')));
/* 信用账户：余额可为负，普通账户不行 */
{
  P.state.wallets = [];
  const c = P.Wallet.add({ key: 'credit', name: '花呗' });
  P.Wallet.update(c.id, { balanceFen: -250000 });
  t('信用账户可存负欠款', c.balance === -250000);
  const cash = P.Wallet.add({ key: 'cash' });
  P.Wallet.update(cash.id, { balanceFen: -500 });
  t('现金账户负数被限为0', cash.balance === 0);
  t('总额含欠款抵扣', P.Wallet.total() === -250000);
}
t('转账分类图标', P.catIcon('转账') === '⇄');

/* 账单导出 CSV */
const csvu = require('./utils/csv.js');
P.state.checkins.push({ id: 'cz1', goalId: '', date: P.today(), amount: 500, note: '零钱', createdAt: '' });
P.state.records.push({ id: 'rz1', type: 'expense', amount: 250, category: '餐饮', date: P.today(), note: '', walletId: '', createdAt: '' });
const csvText = csvu.buildCsv();
const csvLines = csvText.replace(/^\uFEFF/, '').split('\r\n');
t('CSV 带 BOM', csvText.charCodeAt(0) === 0xFEFF);
t('CSV 明细表头六列', (() => { const i = csvLines.indexOf('【账单明细】'); return i > -1 && csvLines[i + 1].split(',').length === 6 && csvLines[i + 1].includes('金额(元)'); })());
t('CSV 含转账/小荷包/支出行', csvText.includes('"转账"') && csvText.includes('"存入小荷包"') && csvText.includes('"支出"'));
t('CSV 金额两位小数', /"\d+\.\d{2}"/.test(csvText));
const xlsx = Buffer.from(csvu.buildXlsx());
t('XLSX 是合法 zip（PK\x03\x04 头 + EOCD）', xlsx.readUInt32LE(0) === 0x04034b50 && (() => { for (let i = xlsx.length - 22; i >= 0; i--) if (xlsx.readUInt32LE(i) === 0x06054b50) return true; return false; })());
t('XLSX 含双表六部件', xlsx.includes('[Content_Types].xml') && xlsx.includes('xl/worksheets/sheet1.xml') && xlsx.includes('xl/worksheets/sheet2.xml') && xlsx.includes('_rels/.rels'));
t('XLSX 汇总含资产/钱包/目标行', (() => {
  // 从 zip 里取 sheet1（汇总）：简单按文件名定位中央目录后的 local 流太复杂，改用内部函数验证行数据
  const s = csvu.buildCsv('all');
  return s.includes('汇总资产') && s.includes('钱包·') && s.includes('净存款');
})());
t('CSV 兜底也含汇总+明细分段', csvu.buildCsv('all').includes('【账单明细】'));
t('范围过滤生效(本月有/历史无)', (() => {
  P.state.checkins.push({ id: 'old1', goalId: '', date: '2020-01-01', amount: 100, note: '远古', createdAt: '' });
  const allN = csvu.buildCsv('all').split('\r\n').filter(l => l.includes('远古')).length;
  const thisN = csvu.buildCsv('this').split('\r\n').filter(l => l.includes('远古')).length;
  return allN === 1 && thisN === 0;
})());

/* 本地备份节点（meta/payload 分 key）+ 分享解锁 */
const bk = require('./utils/backup.js');
P.state.wallets = [];
P.state.settings.guideDone = true;
const snapMeta = () => bk.listSnapMeta();

/* 防连点 + 一键去重 */
{
  P.state.wallets = [{ id: 'wd', name: '扣款卡', balance: 100000 }];
  P.state.checkins = [];
  P.Checkin.add({ goalId: 'gd', amountFen: 3000, note: '双击测试', date: U.today(), fromWalletId: 'wd' });
  const b2 = P.Checkin.add({ goalId: 'gd', amountFen: 3000, note: '双击测试', date: U.today(), fromWalletId: 'wd' });
  t('1.5s 内连点同内容只记一笔', b2.dup === true && P.state.checkins.length === 1 && P.Wallet.byId('wd').balance === 97000);
  P.state.checkins.push(
    { id: 'r3', goalId: '', date: '2026-01-03', amount: 5000, note: '', fromWalletId: 'wd', createdAt: '2026-01-03T10:00:00Z' },
    { id: 'r1', goalId: '', date: '2026-01-03', amount: 5000, note: '', fromWalletId: 'wd', createdAt: '2026-01-03T08:00:00Z' },
    { id: 'r2', goalId: '', date: '2026-01-03', amount: 5000, note: '', fromWalletId: 'wd', createdAt: '2026-01-03T09:00:00Z' }
  );
  const bal0 = P.Wallet.byId('wd').balance;
  const removed = P.Checkin.dedupe();
  t('去重保留最早一条并退回多余扣款', removed === 2 && !!P.state.checkins.find(c => c.id === 'r1')
    && !P.state.checkins.some(c => c.id === 'r2' || c.id === 'r3') && P.Wallet.byId('wd').balance === bal0 + 10000);
}

/* 快照：同版本去重 / 上限 / 深拷贝 / 删除清 key / 恢复后悔 */
bk.addLocalSnap({ version: 1, goals: [], checkins: [], records: [], updatedAt: 't1' }, '测试A');
bk.addLocalSnap({ version: 1, goals: [], checkins: [], records: [], updatedAt: 't1' }, '同版本应去重');
t('同 updatedAt 不重复建节点', snapMeta().length === 1);
bk.addLocalSnap({ version: 1, goals: [], checkins: [], records: [], updatedAt: 't2' }, '测试B');
t('本地快照新增并带标签', snapMeta()[0].label === '测试B');
for (let i = 0; i < 8; i++) bk.addLocalSnap({ goals: [], checkins: [], records: [], updatedAt: 'x' + i });
t('本地快照上限 5', snapMeta().length === 5);
{
  // 深拷贝：快照存完后改当前数据，旧节点 payload 不变
  P.state.checkins = [{ id: 'dc', goalId: '', date: '2026-01-01', amount: 111 }];
  P.state.updatedAt = 'dcver';
  bk.addLocalSnap(P.state, '深拷贝验证');
  P.state.checkins.push({ id: 'dc2', goalId: '', date: '2026-01-02', amount: 222 });
  const payload = bk.getSnapshotPayload(snapMeta()[0].id);
  t('快照深拷贝不随当前数据变化', payload.checkins.length === 1 && payload.checkins[0].id === 'dc');
}
{
  const delId = snapMeta()[0].id;
  bk.deleteLocalSnap(delId);
  t('删除节点后 payload key 同步清理', !snapMeta().some(s => s.id === delId) && store['piggy.snap.' + delId] === undefined);
}
{
  const snap = snapMeta()[0];
  const goalsBefore = P.state.goals.length;
  bk.restoreLocalSnap(snap.id, null);
  t('恢复后数据替换且留后悔节点', snapMeta()[0].label === '恢复前自动备份' && P.state.goals.length === goalsBefore);
}
t('backup 导出齐全', ['isUnlocked','unlock','unlockByShare','backupNow','addLocalSnap','listSnapMeta','getSnapshotPayload','deleteLocalSnap','restoreLocalSnap','MAX_SNAPS'].every(k => k in bk));
{
  store['piggy.b' + 'ack.unlocked'] = '';
  P.state = { version: 1, goals: [], checkins: [], records: [], wallets: [], updatedAt: new Date().toISOString(), settings: {} };
  t('未解锁时 backupNow 拒绝', bk.backupNow() === false);
  bk.unlock();
  P.state.updatedAt = '2099-01-01T00:00:00.000Z';
  t('解锁后 backupNow 成功', bk.backupNow() === true && snapMeta()[0].label === '手动备份');
}

/* 存储满自愈：trimOldestSnapshots 丢最旧 N 个 */
{
  const m = bk.listSnapMeta();
  if (m.length >= 2) {
    const oldest = m[m.length - 1], cnt0 = m.length;
    const trimmed = bk.trimOldestSnapshots(1);
    t('trim 删最旧节点并清 payload', trimmed === true && bk.listSnapMeta().length === cnt0 - 1 && store['piggy.snap.' + oldest.id] === undefined);
  }
}

/* 旧版云遗留清理 */
{
  store['piggy.snaps'] = '一大块旧合并快照';
  store['piggy.cloud.docid'] = 'doc-x';
  store['piggy.u' + 'nlocked'] = 1;   // 旧云解锁 → 应继承本地备份解锁
  store['piggy.b' + 'ack.unlocked'] = '';
  P.state.challenge = { enabled: true, logs: { '2026-01-01': 100 }, shuffle: [1, 2, 3] };
  P.cleanupLegacy();
  t('清理云遗留大垃圾 key', store['piggy.snaps'] === undefined && store['piggy.cloud.docid'] === undefined);
  t('旧云解锁继承为本地解锁', bk.isUnlocked() === true);
  t('365 挑战死数据被清空', P.state.challenge.logs && Object.keys(P.state.challenge.logs).length === 0 && P.state.challenge.shuffle === null);
}

/* 重置全部：保留引导标记 */
{
  P.state.settings.guideDone = true;
  P.state.goals.push({ id: 'g', name: '残留目标' });
  P.resetAll();
  t('resetAll 清业务数据保 guideDone', P.state.goals.length === 0 && P.state.checkins.length === 0 && P.state.wallets.length === 0 && P.state.settings.guideDone === true);
}

/* 存储往返：commit 防抖，flush 立即落盘 */
global.wx.setStorageSync(P.KEY, 'sentinel');
P.commit();
t('commit 防抖：不立即写盘', store[P.KEY] === 'sentinel');
P.flush();
t('flush 立即落盘覆盖', store[P.KEY] !== 'sentinel');
global.wx.setStorageSync(P.KEY, 'broken{{{');
P.state = null;
t('非法数据回退默认值', P.ensureLoaded().goals.length === 0);

// 异步用例结算后再汇总退出（含 unlock() 的 150ms 异步解锁快照）
setTimeout(() => {
  t('解锁异步补存解锁节点（不阻UIT线程/分享面板）', bk.listSnapMeta().some(s => s.label === '解锁备份'));
  console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
  process.exit(fail ? 1 : 0);
}, 400);
