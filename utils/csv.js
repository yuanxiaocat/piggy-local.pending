// utils/csv.js — 导出账单为真正的 Excel 文件（.xlsx，标准 zip+OOXML，纯 JS 无依赖）
// 原因：微信内置预览器能开真 xlsx，但拒绝 HTML/XML 伪装的 .xls；CSV 也无法预览
// 链路：真机 shareFileMessage 发文件 → openDocument xlsx 预览 → 降级 csv 发文件 → 剪贴板兜底
const P = require('./core.js');

const esc = x => String(x == null ? '' : x)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/* UTF-8 编码（部分旧基础库无 TextEncoder，手写兼容） */
function utf8(str) {
  const out = [];
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) { out.push(0xC0 | (c >> 6), 0x80 | (c & 63)); }
    else if (c >= 0xD800 && c <= 0xDBFF && i + 1 < str.length && str.charCodeAt(i + 1) >= 0xDC00) {
      c = 0x10000 + ((c - 0xD800) << 10) + (str.charCodeAt(++i) - 0xDC00);
      out.push(0xF0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    } else { out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63)); }
  }
  return Uint8Array.from(out);
}
const enc = (typeof TextEncoder !== 'undefined') ? new TextEncoder() : { encode: utf8 };

/* ===== 最简 ZIP（STORE 存储，无压缩，xlsx 合法允许） ===== */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(bytes) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function zipStore(files) {
  // files: [{name, data:Uint8Array}]
  const u16 = v => [v & 255, (v >> 8) & 255];
  const u32 = v => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255];
  const dosTime = ((2026 - 1980) << 9) | (1 << 5) | 1, dosDate = (1 << 11) | (1 << 5) | 1; // 2026-01-01
  const parts = [], central = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name), data = f.data, crc = crc32(data);
    const lh = [...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(dosTime), ...u16(dosDate),
      ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0)];
    parts.push(Uint8Array.from(lh), name, data);
    const ch = [...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(dosTime), ...u16(dosDate),
      ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0), ...u16(0),
      ...u16(0), ...u16(0), ...u32(0), ...u32(offset)];
    central.push(Uint8Array.from(ch), name);
    offset += 30 + name.length + data.length;
  }
  const cdStart = offset;
  let cdLen = 0;
  for (const c of central) cdLen += c.length;
  const tail = Uint8Array.from([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length),
    ...u32(cdLen), ...u32(cdStart), ...u16(0)]);
  const all = parts.concat(central, [tail]);
  let total = 0; all.forEach(a => total += a.length);
  const out = new Uint8Array(total); let p = 0;
  all.forEach(a => { out.set(a, p); p += a.length; });
  return out;
}

/* ===== 时间范围 ===== */
const RANGES = { this: '本月', '3': '近3个月', '6': '近6个月', '12': '近12个月', all: '全部' };
function monthsFor(range) {
  if (range === 'all') return null;
  if (range === 'this') return new Set([P.monthKey(P.today())]);
  return new Set(P.Stats.lastMonths(+range));
}
const inRange = (date, ks) => !ks || ks.has(P.monthKey(date));

/* ===== 取数（按范围过滤） ===== */
function allRows(ks) {
  ks = ks || null;
  const wm = id => { const w = P.Wallet.byId(id); return w ? w.name : '不动钱包'; };
  const rows = [];
  const byDate = (a, b) => a.date.localeCompare(b.date) || String(a.createdAt).localeCompare(String(b.createdAt));
  P.state.records.slice().sort(byDate).forEach(r => {
    if (!inRange(r.date, ks)) return;
    if (r.type === 'transfer') {
      const f = P.Wallet.byId(r.fromId), t = P.Wallet.byId(r.toId);
      rows.push([r.date, '转账', '转账', (f ? f.name : '已删账户') + ' → ' + (t ? t.name : '已删账户'), (r.amount / 100).toFixed(2), r.note || '']);
    } else {
      rows.push([r.date, r.type === 'income' ? '收入' : '支出', r.category, wm(r.walletId), (r.amount / 100).toFixed(2), r.note || '']);
    }
  });
  P.state.checkins.slice().sort(byDate).forEach(c => {
    if (!inRange(c.date, ks)) return;
    const g = P.Goals.byId(c.goalId);
    rows.push([c.date, '存入小荷包', g ? '存入「' + g.name + '」' : '自由存钱',
      c.fromWalletId ? wm(c.fromWalletId) : '不动钱包', (c.amount / 100).toFixed(2), c.note || '']);
  });
  return rows;
}
const HEAD = ['日期', '类型', '分类', '账户/去向', '金额(元)', '备注'];
const SUM_HEAD = ['项目', '数值'];

/* 汇总工作表行：资产/钱包/收支/存钱罐 */
function summaryRows(range) {
  const ks = monthsFor(range);
  const d = P.state;
  const rows = [['导出时间', new Date().toLocaleString('zh-CN')], ['统计范围', RANGES[range] || '全部']];
  const walletTotal = P.Wallet.total();
  const saved = d.checkins.reduce((s, c) => s + c.amount, 0);
  rows.push(['汇总资产（钱包）', (walletTotal / 100).toFixed(2)], ['小荷包累计已存', (saved / 100).toFixed(2)], ['总财富（钱包+小荷包）', ((walletTotal + saved) / 100).toFixed(2)], []);
  P.Wallet.accounts().forEach(w => rows.push(['钱包·' + w.name, ((w.balance || 0) / 100).toFixed(2)]));  // 走 accounts() 防旧备份 wallets 为 null
  // 进行中目标
  d.goals.filter(g => g.status !== 'archived').forEach(g => {
    const p = P.Goals.progress(g);
    rows.push(['目标·' + g.name, (p.saved / 100).toFixed(2) + ' / ' + (g.target / 100).toFixed(2) + '（' + p.percent.toFixed(1) + '%）']);
  });
  // 范围内收支
  const recs = d.records.filter(r => inRange(r.date, ks));
  const income = recs.filter(r => r.type === 'income').reduce((s, r) => s + r.amount, 0);
  const expense = recs.filter(r => r.type === 'expense').reduce((s, r) => s + r.amount, 0);
  const saves = d.checkins.filter(c => inRange(c.date, ks)).reduce((s, c) => s + c.amount, 0);
  rows.push([], ['范围收入', (income / 100).toFixed(2)], ['范围支出', (expense / 100).toFixed(2)],
    ['净存款（收−支）', ((income - expense) / 100).toFixed(2)], ['范围存入小荷包', (saves / 100).toFixed(2)],
    [], ['🔥 当前连续打卡', P.Checkin.streak() + ' 天'],
    ['🏅 已点亮徽章', P.Badges.all().filter(b => b.unlocked).length + ' / ' + P.Badges.all().length]);
  return rows;
}

/* ===== 真 XLSX（汇总 + 明细 双表） ===== */
function buildXlsx(range) {
  range = range || 'all';
  const ks = monthsFor(range);
  const cellXml = v => `<c t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
  const rowXml = arr => '<row>' + arr.map(cellXml).join('') + '</row>';
  const sheetXml = (cols, rows) => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<cols>' + cols + '</cols><sheetData>' + rows.map(rowXml).join('') + '</sheetData></worksheet>';
  const sumSheet = sheetXml('<col min="1" max="1" width="24"/><col min="2" max="2" width="28"/>', [SUM_HEAD].concat(summaryRows(range)));
  const detSheet = sheetXml('<col min="1" max="1" width="12"/><col min="2" max="3" width="13"/><col min="4" max="4" width="24"/><col min="5" max="5" width="10"/><col min="6" max="6" width="22"/>', [HEAD].concat(allRows(ks)));
  const files = [
    { name: '[Content_Types].xml', data: enc.encode('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>') },
    { name: '_rels/.rels', data: enc.encode('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>') },
    { name: 'xl/workbook.xml', data: enc.encode('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<sheets><sheet name="汇总" sheetId="1" r:id="rId1"/><sheet name="账单明细" sheetId="2" r:id="rId2"/></sheets></workbook>') },
    { name: 'xl/_rels/workbook.xml.rels', data: enc.encode('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/></Relationships>') },
    { name: 'xl/worksheets/sheet1.xml', data: enc.encode(sumSheet) },
    { name: 'xl/worksheets/sheet2.xml', data: enc.encode(detSheet) }
  ];
  return zipStore(files);
}

/* ===== CSV 兜底（也带汇总段） ===== */
function buildCsv(range) {
  range = range || 'all';
  const ks = monthsFor(range);
  const cell = x => '"' + String(x == null ? '' : x).replace(/"/g, '""') + '"';
  const lines = ['【汇总】', SUM_HEAD.map(cell).join(',')];
  summaryRows(range).forEach(r => lines.push(r.map(cell).join(',')));
  lines.push('', '【账单明细】', HEAD.map(cell).join(','));
  allRows(ks).forEach(r => lines.push(r.map(cell).join(',')));
  return '\uFEFF' + lines.join('\r\n');
}

function pickRange(cb) {
  const keys = ['this', '3', '6', '12', 'all'];
  wx.showActionSheet({
    itemList: keys.map(k => '导出 ' + RANGES[k]),
    success: res => cb(keys[res.tapIndex]),
    fail: () => {}
  });
}

function run(range) {
  range = range || 'all';
  const stamp = P.today().replace(/-/g, '');
  const base = '存钱罐账单_' + (RANGES[range] || '全部') + '_' + stamp;
  const toClip = () => wx.setClipboardData({
    data: buildCsv(),
    success: () => wx.showModal({ title: '已复制表格文本', content: 'CSV 内容已复制到剪贴板，可粘贴到备忘录/微信后用工具转 Excel。', showCancel: false })
  });
  const openDoc = (path, type) => wx.openDocument({
    filePath: path, fileType: type, showMenu: true,
    success: () => wx.showToast({ title: '已打开表格，右上角可转发保存', icon: 'none' }),
    fail: toClip
  });
  const fsMgr = wx.getFileSystemManager();
  const xlsxPath = wx.env.USER_DATA_PATH + '/' + base + '.xlsx';
  const shareOrOpen = (path, fileName, type) => {
    if (wx.shareFileMessage) wx.shareFileMessage({ filePath: path, fileName, fail: () => openDoc(path, type) });
    else openDoc(path, type);
  };
  try {
    fsMgr.writeFile({
      filePath: xlsxPath, data: buildXlsx(range).buffer,   // writeFile 要求 ArrayBuffer
      success: () => shareOrOpen(xlsxPath, base + '.xlsx', 'xlsx'),
      fail: () => {
        // xlsx 写入失败 → 降级 csv 文件
        const csvPath = wx.env.USER_DATA_PATH + '/' + base + '.csv';
        fsMgr.writeFile({
          filePath: csvPath, data: buildCsv(), encoding: 'utf8',
          success: () => shareOrOpen(csvPath, base + '.csv', 'csv'),
          fail: toClip
        });
      }
    });
  } catch (e) { toClip(); }
}

module.exports = { buildXlsx, buildCsv, run, pickRange, RANGES };
