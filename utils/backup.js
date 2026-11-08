// utils/backup.js — 纯本地备份：历史节点（本机存储）+ 分享解锁 + 导出闸门
// 数据只存本机 wx.storage；清缓存/删小程序会丢失，靠本地节点与导出账单自救。
const P = require('./core.js');

const SNAP_META_KEY = '***' + 'gy.snaps.meta';
const SNAP_PFX = 'piggy.snap.';
const UNLOCK_KEY = '***' + 'ck.unlocked';
const MAX_SNAPS = 5;

/* ===== 分享解锁（解锁本地备份节点 + 导出账单） ===== */
function isUnlocked() { try { return !!wx.getStorageSync(UNLOCK_KEY); } catch (e) { return false; } }
function unlock() {
  try { wx.setStorageSync(UNLOCK_KEY, 1); } catch (e) {}
  // 快照异步补存：分享面板点击瞬间绝不做重序列化，否则面板弹不出来
  setTimeout(() => { try { addLocalSnap(P.state, '解锁备份'); } catch (e) {} }, 150);
  return true;
}
function unlockByShare(page) {
  if (isUnlocked()) return false;
  unlock();
  wx.showToast({ title: '分享成功，已解锁本地备份与导出 ✨', icon: 'none' });
  if (page && page.refresh) setTimeout(() => page.refresh(), 1500);
  return true;
}

/* ===== 本机历史节点：环形保留最近 5 份 =====
   元数据（小）与快照体（大）分 key 存：写 1 条新备份不再连带序列化另外 4 条，大数据量下不卡 */
function addLocalSnap(payload, label) {
  let arr = listSnapMeta();
  if (arr.length && arr[0].pv === payload.updatedAt) return true;   // 同版本不重复存
  // 必须深拷贝落盘：存引用会让所有历史节点随当前数据一起变，备份形同虚设
  let copy;
  try { copy = JSON.parse(JSON.stringify(payload)); } catch (e) { return false; }
  const id = P.uid('s');
  try { wx.setStorageSync(SNAP_PFX + id, JSON.stringify(copy)); }
  catch (e) { return false; }   // 存不下就不建节点，主数据不受影响
  arr.unshift({ id, snapAt: new Date().toISOString(), label: label || '手动备份', pv: payload.updatedAt });
  while (arr.length > MAX_SNAPS) {
    const gone = arr.pop();
    try { wx.removeStorageSync(SNAP_PFX + gone.id); } catch (e) {}
  }
  try { wx.setStorageSync(SNAP_META_KEY, JSON.stringify(arr)); }
  catch (e) {
    // meta 写入失败：丢弃刚存的快照体保持干净
    try { wx.removeStorageSync(SNAP_PFX + id); } catch (_) {}
    return false;
  }
  return true;
}
function listSnapMeta() {
  try { return JSON.parse(wx.getStorageSync(SNAP_META_KEY) || '[]') || []; } catch (e) { return []; }
}
function getSnapshotPayload(id) {
  try { return JSON.parse(wx.getStorageSync(SNAP_PFX + id) || 'null'); } catch (e) { return null; }
}
function deleteLocalSnap(id) {
  const arr = listSnapMeta().filter(s => s.id !== id);
  try { wx.removeStorageSync(SNAP_PFX + id); } catch (e) {}
  try { wx.setStorageSync(SNAP_META_KEY, JSON.stringify(arr)); } catch (e) {}
}
/* 存储满时由 core.writeNow 调用：丢最旧的 n 个节点腾空间 */
function trimOldestSnapshots(n) {
  const arr = listSnapMeta();
  if (!arr.length) return false;
  const victims = arr.slice(Math.max(0, arr.length - (n || 1)));
  victims.forEach(s => { try { wx.removeStorageSync(SNAP_PFX + s.id); } catch (e) {} });
  const kept = arr.slice(0, Math.max(0, arr.length - victims.length));
  try { wx.setStorageSync(SNAP_META_KEY, JSON.stringify(kept)); } catch (e) {}
  return victims.length > 0;
}
function restoreLocalSnap(id, page) {
  const s = listSnapMeta().find(x => x.id === id);
  const payload = s && getSnapshotPayload(id);
  if (!s || !payload) { wx.showToast({ title: '节点数据丢失', icon: 'none' }); return; }
  addLocalSnap(P.state, '恢复前自动备份');   // 先存当前数据，防恢复错后悔
  P.replaceState(payload); P.flush();
  if (page && page.refresh) page.refresh();
  wx.showToast({ title: '已恢复到 ' + P.fmtClock(s.snapAt), icon: 'none' });
}

/* ===== 立即备份（本地节点） ===== */
function backupNow() {
  if (!isUnlocked()) { wx.showToast({ title: '先分享解锁备份功能', icon: 'none' }); return false; }
  const ok = addLocalSnap(P.state, '手动备份');
  wx.showToast({ title: ok ? '已存入本地备份节点 ✅' : '存储空间不足，请先导出账单', icon: ok ? 'none' : 'error' });
  return ok;
}

module.exports = { isUnlocked, unlock, unlockByShare, backupNow,
  addLocalSnap, listSnapMeta, getSnapshotPayload, deleteLocalSnap, restoreLocalSnap, trimOldestSnapshots, MAX_SNAPS };
