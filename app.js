'use strict';
/* 版本：每次更新都要改 VERSION、在 CHANGELOG 最前面加一筆，並同步 index.html 的 ?v= 和小工具的 VERSION */
const VERSION = '1.3.0';
const CHANGELOG = [
  { v: '1.3.0', date: '2026-12-10', notes: [
    '找到「TDX 太忙」的真正原因：免費金鑰每分鐘只能查 5 次，而且網頁和小工具共用這個額度',
    '同一區的公車站牌合併成一次查詢，查詢次數少很多',
    '網頁最快每 1 分鐘更新；15 分鐘沒碰就暫停自動更新，點一下畫面就繼續',
    '小工具：所有小工具加起來每分鐘最多查 3 次，2 分鐘內查過的資料彼此共用；最快 10 分鐘更新一次',
    '小工具：右上角會顯示版本號；查不到時顯示上次的時刻並標「幾點查的」',
    '設定裡可以看到這台裝置本月查了幾次',
  ] },
  { v: '1.2.0', date: '2026-12-09', notes: [
    '小工具：好幾個小工具同時更新時會彼此錯開查詢，比較不會被 TDX 擋',
    '小工具：真的查不到時，先顯示上一次查到的時刻並標「幾點的資料」，不再直接顯示查詢失敗',
    '小工具要更新：在設定按「複製小工具程式碼」，貼到 Scriptable 取代舊的',
  ] },
  { v: '1.1.0', date: '2026-12-09', notes: [
    '加上版本號：設定裡看得到，更新後第一次打開會跳出這個通知',
    '查詢改成排隊送出，被 TDX 擋下（太頻繁）時會自動等一下再重試',
  ] },
];
const FRESH_INSTALL = !localStorage.getItem('bb.items');   // 在寫入清單之前先看
/* 下一班：公車／客運／捷運／台鐵／高鐵／YouBike 到站看板（資料：交通部 TDX） */

const API = 'https://tdx.transportdata.tw/api/basic';
const TOKEN_URL = 'https://tdx.transportdata.tw/auth/realms/TDXConnect/protocol/openid-connect/token';

const BUS_AREAS = [
  ['InterCity', '公路客運／國道客運（1579、2088A…）', '客運'],
  ['City/Keelung', '基隆市', '基隆'], ['City/Taipei', '臺北市', '台北'], ['City/NewTaipei', '新北市', '新北'],
  ['City/Taoyuan', '桃園市', '桃園'], ['City/Hsinchu', '新竹市', '竹市'], ['City/HsinchuCounty', '新竹縣', '竹縣'],
  ['City/MiaoliCounty', '苗栗縣', '苗栗'], ['City/Taichung', '臺中市', '台中'], ['City/ChanghuaCounty', '彰化縣', '彰化'],
  ['City/NantouCounty', '南投縣', '南投'], ['City/YunlinCounty', '雲林縣', '雲林'], ['City/Chiayi', '嘉義市', '嘉市'],
  ['City/ChiayiCounty', '嘉義縣', '嘉縣'], ['City/Tainan', '臺南市', '台南'], ['City/Kaohsiung', '高雄市', '高雄'],
  ['City/PingtungCounty', '屏東縣', '屏東'], ['City/YilanCounty', '宜蘭縣', '宜蘭'], ['City/HualienCounty', '花蓮縣', '花蓮'],
  ['City/TaitungCounty', '臺東縣', '台東'], ['City/KinmenCounty', '金門縣', '金門'], ['City/PenghuCounty', '澎湖縣', '澎湖'],
  ['City/LienchiangCounty', '連江縣', '馬祖'],
];
const AREA_NAME = Object.fromEntries(BUS_AREAS.map(a => [a[0], a[2]]));
const QUICK_ROUTES = {
  'City/Keelung': ['103', '104'],
  'InterCity': ['1579', '2088A', '2088'],
  'City/Taichung': ['200', '61', '107', '108'],
};
const METRO = {
  TRTC: { name: '台北捷運', short: '北捷', lines: { BL: ['板南線', '#0070bd'], BR: ['文湖線', '#c48c31'], R: ['淡水信義線', '#e3002c'], G: ['松山新店線', '#008659'], O: ['中和新蘆線', '#f8b61c'], Y: ['環狀線', '#ffdb00'] } },
  NTMC: { name: '新北捷運（環狀線）', short: '新北', lines: { Y: ['環狀線', '#ffdb00'] } },
  TYMC: { name: '桃園機場捷運', short: '機捷', lines: { A: ['機場線', '#8246af'] } },
  TMRT: { name: '台中捷運', short: '中捷', lines: { G: ['綠線', '#8cc540'] }, headway: true },
  KRTC: { name: '高雄捷運', short: '高捷', lines: { R: ['紅線', '#e2211c'], O: ['橘線', '#faa73f'] } },
  KLRT: { name: '高雄輕軌', short: '高雄輕軌', lines: { C: ['環狀輕軌', '#7cbd52'] } },
  NTDLRT: { name: '淡海輕軌', short: '淡海', lines: { V: ['淡海輕軌', '#e4002b'] } },
  NTALRT: { name: '安坑輕軌', short: '安坑', lines: { K: ['安坑輕軌', '#c5a46a'] } },
};
const lineInfo = (sys, line) => {
  const s = METRO[sys] || { lines: {} };
  return s.lines[line] || Object.values(s.lines)[0] || [line || '', '#888'];
};
const BIKE_CITIES = [
  ['Taipei', '臺北市'], ['NewTaipei', '新北市'], ['Taoyuan', '桃園市'], ['Hsinchu', '新竹市'], ['HsinchuCounty', '新竹縣'],
  ['MiaoliCounty', '苗栗縣'], ['Taichung', '臺中市'], ['ChanghuaCounty', '彰化縣'], ['YunlinCounty', '雲林縣'],
  ['Chiayi', '嘉義市'], ['ChiayiCounty', '嘉義縣'], ['Tainan', '臺南市'], ['Kaohsiung', '高雄市'],
  ['PingtungCounty', '屏東縣'], ['HualienCounty', '花蓮縣'], ['TaitungCounty', '臺東縣'],
];
const BUS_STATUS = { 1: '尚未發車', 2: '交管不停靠', 3: '末班已過', 4: '今日未營運' };
const WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const hhmm = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const ymd = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const byId = (a, b) => a.id.localeCompare(b.id, 'en', { numeric: true });

/* ── 儲存 ─────────────────────────── */
const store = {
  get(k, d) { try { const v = localStorage.getItem('bb.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('bb.' + k, JSON.stringify(v)); } catch { /* 空間滿了就算了 */ } },
  del(k) { localStorage.removeItem('bb.' + k); },
};
// 清掉過期的快取
try {
  for (const k of Object.keys(localStorage)) {
    if (!k.startsWith('bb.c.')) continue;
    const v = JSON.parse(localStorage.getItem(k));
    if (!v || !v.exp || v.exp < Date.now()) localStorage.removeItem(k);
  }
} catch { }

let cfg = Object.assign({ clientId: '', clientSecret: '', refresh: 60, autoTab: true, nearby: true, start: 'nearby' }, store.get('cfg', {}));
if (Number(cfg.refresh) && Number(cfg.refresh) < 60) cfg.refresh = 60;   // 1.3.0：免費金鑰每分鐘只能查 5 次，最快 1 分鐘更新一次
const NEAR = '__near';   // 「附近」分頁（依 GPS 自動找最近的站牌）
const nearOn = () => cfg.nearby !== false;
const tabList = () => (nearOn() ? [{ id: NEAR, name: '📍 附近' }] : []).concat(tabs);
let items = store.get('items', []);
// 舊版的捷運項目換成新格式
for (const it of items) {
  if (it.type === 'trtc') { it.type = 'metro'; it.sys = 'TRTC'; }
  if (it.type === 'tmrt') { it.type = 'metro'; it.sys = 'TMRT'; it.line = 'G'; }
}
let tabs = store.get('tabs', null);
let curTab = store.get('tab', '');
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const saveTabs = () => { store.set('tabs', tabs); store.set('tab', curTab); };
// 第一次用（或舊版沒有分頁）：依地區自動分成「基隆」「台中」
if (!Array.isArray(tabs) || !tabs.length) {
  const isTc = it => (it.type === 'bus' && it.area === 'City/Taichung') || it.sys === 'TMRT';
  const kl = { id: newId(), name: '基隆' }, tc = { id: newId() + 'b', name: '台中' };
  tabs = [kl, tc];
  for (const it of items) it.tab = isTc(it) ? tc.id : kl.id;
  curTab = kl.id;
  saveTabs();
}
if (!(curTab === NEAR && nearOn()) && !tabs.some(t => t.id === curTab)) curTab = tabs[0].id;
for (const it of items) if (!tabs.some(t => t.id === it.tab)) it.tab = tabs[0].id;
store.set('items', items);
const inTab = it => it.tab === curTab;
const results = {};          // id -> 顯示用資料
let lastSync = 0, lastAttempt = 0, syncing = false, editing = false, lastError = '';

const hasKey = () => !!(cfg.clientId && cfg.clientSecret);
const saveItems = () => store.set('items', items);

/* ── TDX 連線 ─────────────────────── */
class ApiError extends Error { constructor(msg, status) { super(msg); this.status = status; } }

let tokenWait = null;   // 同時好幾個查詢時只換一次通行證
function getToken(force) {
  if (!tokenWait || force) tokenWait = getTokenOnce(force).finally(() => { tokenWait = null; });
  return tokenWait;
}
async function getTokenOnce(force) {
  if (!hasKey()) return null;
  const t = store.get('token');
  if (!force && t && t.id === cfg.clientId && t.exp > Date.now() + 60e3) return t.access;
  const body = new URLSearchParams({ grant_type: 'client_credentials', client_id: cfg.clientId, client_secret: cfg.clientSecret });
  let r;
  try {
    r = await fetch(TOKEN_URL, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body });
  } catch { throw new ApiError('連不上 TDX，請檢查網路', 0); }
  if (!r.ok) {
    store.del('token');
    throw new ApiError(r.status === 400 || r.status === 401 ? 'TDX 金鑰不正確，請到「設定」檢查' : `取得 TDX 授權失敗（${r.status}）`, r.status);
  }
  const j = await r.json();
  store.set('token', { id: cfg.clientId, access: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 });
  return j.access_token;
}

// path 以 v2/ 或 v3/ 開頭
// TDX 免費會員：每把金鑰每分鐘最多 5 次查詢（手機小工具也共用同一把金鑰），每月點數也有限。
// 這裡自己控制：每分鐘最多 PER_MIN 次（同一個瀏覽器的所有分頁一起算），超過就排隊等。
const PER_MIN = store.get('perMin', 2);   // 測試時可以調高
const sleep = ms => new Promise(r => setTimeout(r, ms));
let chain = Promise.resolve();
function api(path, params = {}) {
  const run = chain.then(() => apiNow(path, params));
  chain = run.catch(() => { });
  return run;
}
let waitingSlot = 0;
async function takeSlot() {
  for (;;) {
    const c = store.get('calls', { t: [], block: 0 }), now = Date.now();
    c.t = (c.t || []).filter(x => now - x < 60e3);
    let wait = 0;
    if (c.block > now) wait = c.block - now;
    else if (c.t.length >= PER_MIN) wait = c.t[0] + 60e3 - now + 200;
    if (wait <= 0) {
      c.t.push(now); store.set('calls', c); waitingSlot = 0;
      const u = store.get('usage', {}), m = new Date().toISOString().slice(0, 7);
      store.set('usage', u.m === m ? { m, n: u.n + 1 } : { m, n: 1 });
      return;
    }
    waitingSlot = now + wait; renderSynced();
    await sleep(Math.min(wait, 5000));
  }
}
async function apiNow(path, params) {
  const q = Object.entries({ ...params, $format: 'JSON' }).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  const url = `${API}/${path}?${q}`;
  let refreshed = false;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (hasKey()) await takeSlot();
    const token = await getToken(refreshed);
    let r;
    try {
      r = await fetch(url, { headers: token ? { authorization: 'Bearer ' + token } : {} });
    } catch { throw new ApiError('連不上 TDX，請檢查網路', 0); }
    if (r.status === 401 && token && !refreshed) { refreshed = true; continue; }
    if (r.status === 429) {
      if (!hasKey()) throw new ApiError('今天的免金鑰查詢次數（20 次）用完了，請到「設定」填 TDX 金鑰', 429);
      const c = store.get('calls', { t: [], block: 0 }); c.block = Date.now() + 60e3; store.set('calls', c);   // 被擋：所有查詢停 1 分鐘
      if (attempt < 1) continue;
      throw new ApiError('TDX 說查詢太頻繁（免費金鑰每分鐘 5 次），稍後會自動再試', 429);
    }
    if (!r.ok) {
      let m = ''; try { m = (await r.json()).Message || ''; } catch { }
      throw new ApiError(`TDX 回應錯誤（${r.status}）${m ? '：' + m : ''}`, r.status);
    }
    return r.json();
  }
  throw new ApiError('TDX 暫時沒有回應', 0);
}

/* 快取：很少變的資料（站牌、車站、時刻表）存起來，省查詢次數 */
async function cached(key, days, fn) {
  const c = store.get('c.' + key);
  if (c && c.exp > Date.now()) return c.v;
  const v = await fn();
  store.set('c.' + key, { exp: Date.now() + days * 864e5, v });
  return v;
}

/* ── 各種資料 ─────────────────────── */
const posOf = p => (p && p.PositionLat ? [p.PositionLat, p.PositionLon] : null);

async function busStopsOfRoute(area, route) {
  return cached(`sor2.${area}.${route}`, 7, async () => {
    const rows = await api(`v2/Bus/StopOfRoute/${area}/${encodeURIComponent(route)}`);
    return rows.filter(r => r.RouteName?.Zh_tw === route).map(r => ({
      sub: r.SubRouteUID, subName: r.SubRouteName?.Zh_tw || route, dir: r.Direction,
      stops: (r.Stops || []).map(s => ({ uid: s.StopUID, name: s.StopName?.Zh_tw || '', pos: posOf(s.StopPosition) })),
    }));
  });
}

const metroStations = sys => cached(`m2.${sys}.st`, 30, async () =>
  (await api(`v2/Rail/Metro/Station/${sys}`, { $select: 'StationID,StationName,StationPosition' }))
    .map(s => ({ id: s.StationID, name: s.StationName?.Zh_tw || s.StationID, pos: posOf(s.StationPosition) })).sort(byId));

const metroTimetable = (sys, id) => cached(`m.${sys}.tt.${id}`, 7, async () =>
  (await api(`v2/Rail/Metro/StationTimeTable/${sys}`, { $filter: `StationID eq '${id}'` })).map(t => ({
    line: t.LineID, dir: t.Direction, dest: t.DestinationStationName?.Zh_tw || '', days: t.ServiceDay || {},
    times: (t.Timetables || []).map(x => x.DepartureTime || x.ArrivalTime).filter(Boolean),
  })));

const tmrtFrequency = () => cached('m.TMRT.freq', 7, async () =>
  (await api('v2/Rail/Metro/Frequency/TMRT')).map(f => ({
    days: f.ServiceDay || {}, start: f.OperationTime?.StartTime, end: f.OperationTime?.EndTime,
    heads: (f.Headways || []).map(h => ({ s: h.StartTime, e: h.EndTime, min: h.MinHeadwayMins, max: h.MaxHeadwayMins })),
  })));

const shortType = s => (s || '').replace(/\(.*$/, '').replace(/（.*$/, '').trim();
const traStations = () => cached('tra2.st', 30, async () =>
  ((await api('v3/Rail/TRA/Station')).Stations || [])
    .map(s => ({ id: s.StationID, name: s.StationName?.Zh_tw || s.StationID, pos: posOf(s.StationPosition) })).sort(byId));
const traTimetable = id => cached(`tra.tt.${id}.${ymd()}`, 1, async () => {
  const j = await api(`v3/Rail/TRA/DailyStationTimetable/Today/Station/${id}`);
  const out = [];
  for (const st of j.StationTimetables || []) for (const t of st.TimeTables || []) {
    if (t.SuspendedFlag === 1 || t.DestinationStationID === id) continue;   // 停駛、或在本站終點（只到站不發車）
    out.push({ dir: st.Direction, no: t.TrainNo, type: shortType(t.TrainTypeName?.Zh_tw), dest: t.DestinationStationName?.Zh_tw || '',
      time: t.DepartureTime || t.ArrivalTime });
  }
  return out;
});

const thsrStations = () => cached('thsr2.st', 30, async () =>
  (await api('v2/Rail/THSR/Station', { $select: 'StationID,StationName,StationPosition' }))
    .map(s => ({ id: s.StationID, name: s.StationName?.Zh_tw || s.StationID, pos: posOf(s.StationPosition) })).sort(byId));
const thsrTimetable = id => cached(`thsr.tt.${id}.${ymd()}`, 1, async () =>
  (await api(`v2/Rail/THSR/DailyTimetable/Station/${id}/${ymd()}`)).map(t => ({
    dir: t.Direction, no: t.TrainNo, dest: t.EndingStationName?.Zh_tw || '', time: (t.DepartureTime || t.ArrivalTime || '').slice(0, 5),
  })));

const bikeName = s => (s || '').replace(/^YouBike\s*\d(\.\d)?_?/i, '');
const bikeStations = city => cached(`bike2.st.${city}`, 7, async () =>
  (await api(`v2/Bike/Station/City/${city}`, { $select: 'StationUID,StationName,StationPosition' }))
    .map(s => ({ id: s.StationUID, name: bikeName(s.StationName?.Zh_tw) || s.StationUID, pos: posOf(s.StationPosition) })));

/* 公車站位（同一個位置的所有路線） */
const BEARING = { E: '東行', W: '西行', S: '南行', N: '北行', SE: '東南行', SW: '西南行', NE: '東北行', NW: '西北行' };
async function busStations(area, kw) {
  const q = kw.replace(/'/g, "''");
  const rows = await api(`v2/Bus/Station/${area}`, { $filter: `contains(StationName/Zh_tw,'${q}')`, $top: 60 });
  return rows.map(s => ({
    id: s.StationUID, name: s.StationName?.Zh_tw || '', pos: posOf(s.StationPosition), bearing: BEARING[s.Bearing] || '',
    stops: (s.Stops || []).map(x => ({ uid: x.StopUID, route: x.RouteName?.Zh_tw || '' })),
  }));
}
const distM = (a, b) => {
  const R = 6371e3, r = Math.PI / 180, dLat = (b[0] - a[0]) * r, dLon = (b[1] - a[1]) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

/* 時刻字串 → 今天的 Date（凌晨 0–3 點算當天深夜的班次） */
function timeToday(t, base = new Date()) {
  const [h, m] = t.split(':').map(Number);
  const d = new Date(base); d.setHours(h < 3 ? h + 24 : h, m, 0, 0);
  return d;
}
// 凌晨 0–3 點仍算前一天的營運日
function serviceDate() { const d = new Date(); if (d.getHours() < 3) d.setDate(d.getDate() - 1); d.setHours(12, 0, 0, 0); return d; }
const servesServiceDay = days => !!days[WEEK[serviceDate().getDay()]];

/* ── 更新 ─────────────────────────── */
async function refresh(manual) {
  if (syncing) return;
  if (curTab === NEAR) {
    syncing = true; lastAttempt = Date.now(); $('#btnRefresh').classList.add('spin');
    if (manual) { near.posAt = 0; }
    await refreshNearby();
    lastError = near.err && !/定位|位置/.test(near.err) ? near.err : '';
    if (!near.err) lastSync = Date.now();
    syncing = false; $('#btnRefresh').classList.remove('spin'); renderSynced();
    return;
  }
  const targets = items.filter(it => inTab(it) && (!it.hidden || $('#more').open));
  if (!targets.length) { render(); return; }
  syncing = true; lastAttempt = Date.now(); $('#btnRefresh').classList.add('spin');
  lastError = '';
  const jobs = [];
  const group = (list, key) => { const g = {}; for (const it of list) (g[key(it)] ||= []).push(it); return Object.values(g); };

  // 公車：同一區的所有站牌先合併成一次查詢，下面各項目直接用
  pre = {};
  const need = {};
  for (const it of targets) {
    if (it.type === 'bus') (need[it.area] ||= new Set()).add(it.stopUID);
    if (it.type === 'stop') for (const g of it.groups) for (const u of g.uids) (need[g.area] ||= new Set()).add(u);
  }
  for (const [area, set] of Object.entries(need)) { try { pre[area] = await etaByStops(area, [...set]); } catch (e) { } }
  for (const list of group(targets.filter(i => i.type === 'bus'), i => i.area + '|' + i.route)) jobs.push(guard(list, refreshBus));
  for (const list of group(targets.filter(i => i.type === 'metro'), i => i.sys)) jobs.push(guard(list, list[0].sys === 'TMRT' ? refreshTmrt : refreshMetro));
  for (const it of targets.filter(i => i.type === 'tra')) jobs.push(guard([it], refreshTra));
  for (const it of targets.filter(i => i.type === 'thsr')) jobs.push(guard([it], refreshThsr));
  for (const list of group(targets.filter(i => i.type === 'bike'), i => i.city)) jobs.push(guard(list, refreshBike));
  for (const it of targets.filter(i => i.type === 'stop')) jobs.push(guard([it], refreshStop));

  const out = await Promise.allSettled(jobs);
  const fail = out.find(o => o.status === 'rejected');
  if (fail) lastError = fail.reason?.message || String(fail.reason);
  if (out.some(o => o.status === 'fulfilled')) lastSync = Date.now();
  syncing = false; $('#btnRefresh').classList.remove('spin');
  render();
  if (manual && fail) showBanner(lastError);
}
// 失敗時保留舊資料並標記錯誤
async function guard(list, fn) {
  try { await fn(list); } catch (e) {
    for (const it of list) results[it.id] = { ...(results[it.id] || {}), error: e.message };
    throw e;
  }
}

let pre = {};   // 這一輪已經查好的公車到站資料（依區）
async function refreshBus(list) {
  const { area, route } = list[0];
  const uids = [...new Set(list.map(i => i.stopUID))];
  const rows = pre[area] || await etaByStops(area, uids);
  const now = Date.now();
  for (const it of list) {
    let m = rows.filter(r => r.StopUID === it.stopUID && r.RouteName?.Zh_tw === route && (!it.only || r.SubRouteName?.Zh_tw === it.only));
    const sameDir = m.filter(r => r.Direction === it.dir);
    if (sameDir.length) m = sameDir;
    // 同一站可能有好幾筆（不同車、區間車、舊資料）：用資料時間＋預估秒數換成到站時刻，丟掉已經過去的
    const arr = m.filter(r => r.EstimateTime != null && (r.StopStatus === 0 || r.StopStatus == null)).map(r => {
      const dt = Date.parse(r.DataTime); const base = isNaN(dt) || dt > now ? now : dt;
      return { at: base + r.EstimateTime * 1000, last: !!r.IsLastBus, sub: r.SubRouteName?.Zh_tw || '' };
    }).filter(x => x.at > now - 20e3).sort((x, y) => x.at - y.at)
      .filter((x, i, a) => !i || x.at - a[i - 1].at > 45e3);   // 去掉重複的同一台車
    if (arr.length) {
      const variant = x => (!it.only && x.sub && x.sub !== route ? x.sub : '');
      results[it.id] = { kind: 'count', at: arr[0].at, last: arr[0].last, variant: variant(arr[0]),
        next: arr[1] ? { at: arr[1].at, variant: variant(arr[1]) } : null };
    } else if (m.length) {
      const r = m.find(x => x.NextBusTime) || m[0];
      const st = r.StopStatus ?? 1;
      let sub = '';
      if (r.NextBusTime) { const d = new Date(r.NextBusTime); if (!isNaN(d)) sub = `下一班 ${hhmm(d)} 發車`; }
      results[it.id] = { kind: 'word', word: BUS_STATUS[st] || '暫無資料', sub, dim: st !== 1 || !sub };
    } else {
      results[it.id] = { kind: 'word', word: '暫無資料', dim: true };
    }
  }
}

async function refreshMetro(list) {
  const sys = list[0].sys;
  // 即時看板（一次查整個系統）。台北捷運只有「列車進站中」，高雄、機捷等有倒數分鐘
  let live = null;
  try { live = await api(`v2/Rail/Metro/LiveBoard/${sys}`, { $select: 'StationID,LineID,TripHeadSign,DestinationStationName,EstimateTime,ServiceStatus' }); } catch { }
  const errs = [];
  const base = serviceDate(), now = Date.now();
  for (const it of list) {
    try {
      const tts = (await metroTimetable(sys, it.stationID)).filter(t =>
        (!it.line || t.line === it.line) && (it.dir < 0 || t.dir === it.dir) && servesServiceDay(t.days));
      const deps = [];
      for (const t of tts) for (const s of t.times) {
        const d = timeToday(s, base).getTime();
        if (d >= now - 30e3) deps.push({ at: d, info: `表定 ${s.slice(0, 5)}` });
      }
      deps.sort((a, b) => a.at - b.at);
      const uniq = deps.filter((d, i) => !i || d.at !== deps[i - 1].at).slice(0, 3);
      const lv = (live || []).filter(l => l.StationID === it.stationID && (!it.line || !l.LineID || l.LineID === it.line) &&
        (it.dir < 0 || !(it.dests || []).length || it.dests.some(n => (l.TripHeadSign || '').includes(n) || l.DestinationStationName?.Zh_tw === n)));
      const lvOk = lv.filter(l => (l.ServiceStatus ?? 0) === 0 && l.EstimateTime != null).sort((a, b) => a.EstimateTime - b.EstimateTime);
      const liveMin = lvOk.length ? lvOk[0].EstimateTime : null;
      if (uniq.length || liveMin != null) results[it.id] = { kind: 'deps', deps: uniq, liveMin, liveAt: now };
      else if (lv.length && BUS_STATUS[lv[0].ServiceStatus]) results[it.id] = { kind: 'word', word: BUS_STATUS[lv[0].ServiceStatus], dim: true };
      else results[it.id] = { kind: 'word', word: '今日已收班', dim: true };
    } catch (e) {
      results[it.id] = { ...(results[it.id] || {}), error: e.message };
      errs.push(e);
    }
  }
  if (errs.length) throw errs[0];
}

async function refreshTmrt(list) {
  const freq = await tmrtFrequency();
  const f0 = freq.find(x => servesServiceDay(x.days)) || freq[0];
  const f = f0 && { ...f0, start: f0.start || '06:00', end: f0.end || '24:00' };
  const now = new Date();
  const cur = now.getHours() < 3 ? `${pad(now.getHours() + 24)}:${pad(now.getMinutes())}` : hhmm(now);
  for (const it of list) {
    if (!f) { results[it.id] = { kind: 'word', word: '暫無資料', dim: true }; continue; }
    const h = f.heads.find(x => cur >= x.s && cur < x.e);
    if (cur < f.start) results[it.id] = { kind: 'word', word: '尚未營運', sub: `首班 ${f.start}`, dim: true };
    else if (!h || cur >= f.end) results[it.id] = { kind: 'word', word: '今日已收班', sub: `末班約 ${f.end}`, dim: true };
    else results[it.id] = { kind: 'headway', min: h.min, max: h.max, sub: `表定班距 · 末班約 ${f.end === '24:00' ? '00:00' : f.end}` };
  }
}

async function refreshTra([it]) {
  const [tt, lbj] = await Promise.all([
    traTimetable(it.stationID),
    api(`v3/Rail/TRA/StationLiveBoard/Station/${it.stationID}`).catch(() => null),
  ]);
  const delay = {};
  for (const l of lbj?.StationLiveBoards || []) delay[l.TrainNo] = { d: l.DelayTime || 0, cancel: l.RunningStatus === 2 };
  const base = new Date(); base.setHours(12, 0, 0, 0);
  const now = Date.now();
  const deps = tt.filter(t => (it.dir < 0 || t.dir === it.dir) && t.time && !delay[t.no]?.cancel).map(t => {
    const sched = timeToday(t.time, base).getTime(), d = delay[t.no]?.d || 0;
    return { at: sched + d * 60e3, delay: d, info: `${t.type} ${t.no} 往${t.dest} ${t.time.slice(0, 5)}` };
  }).filter(x => x.at >= now - 30e3).sort((a, b) => a.at - b.at).slice(0, 3);
  results[it.id] = deps.length ? { kind: 'deps', deps } : { kind: 'word', word: '今日已無班次', dim: true };
}

async function refreshThsr([it]) {
  const tt = await thsrTimetable(it.stationID);
  const base = new Date(); base.setHours(12, 0, 0, 0);
  const now = Date.now();
  const deps = tt.filter(t => t.dir === it.dir && t.time).map(t => ({ at: timeToday(t.time, base).getTime(), info: `${t.no} 往${t.dest} ${t.time}` }))
    .filter(x => x.at >= now - 30e3).sort((a, b) => a.at - b.at).slice(0, 3);
  results[it.id] = deps.length ? { kind: 'deps', deps } : { kind: 'word', word: '今日已無班次', dim: true };
}

async function refreshBike(list) {
  const city = list[0].city;
  const rows = await api(`v2/Bike/Availability/City/${city}`, {
    $filter: list.map(i => `StationUID eq '${i.stationID}'`).join(' or '),
    $select: 'StationUID,ServiceStatus,AvailableRentBikes,AvailableReturnBikes,AvailableRentBikesDetail',
  });
  for (const it of list) {
    const r = rows.find(x => x.StationUID === it.stationID);
    if (!r) results[it.id] = { kind: 'word', word: '暫無資料', dim: true };
    else if (r.ServiceStatus !== 1) results[it.id] = { kind: 'word', word: r.ServiceStatus === 2 ? '暫停營運' : '停止營運', dim: true };
    else results[it.id] = { kind: 'bike', rent: r.AvailableRentBikes ?? 0, ret: r.AvailableReturnBikes ?? 0, ebike: r.AvailableRentBikesDetail?.ElectricBikes };
  }
}

// 站牌：一次查所有經過的路線
async function refreshStop([it]) { results[it.id] = await stopResult(it.groups, it.groups.every(g => pre[g.area]) ? pre : null); }
async function stopResult(groups, prefetched) {
  const now = Date.now(), per = {};
  for (const g of groups) {
    const rows = prefetched ? (prefetched[g.area] || []).filter(r => g.uids.includes(r.StopUID)) : await etaByStops(g.area, g.uids);
    for (const r of rows) {
      const route = r.RouteName?.Zh_tw || '';
      const sub = r.SubRouteName?.Zh_tw || '';
      const name = sub && sub.startsWith(route) && sub.length - route.length <= 2 ? sub : route;   // 2088A 這種副線分開列
      const e = per[name] ||= { name, at: [], status: null, next: null };
      if (r.EstimateTime != null && (r.StopStatus === 0 || r.StopStatus == null)) {
        const dt = Date.parse(r.DataTime); const base = isNaN(dt) || dt > now ? now : dt;
        const at = base + r.EstimateTime * 1000;
        if (at > now - 20e3) e.at.push(at);
      } else if (r.StopStatus != null) {
        if (e.status == null || r.StopStatus === 1) e.status = r.StopStatus;
        if (r.NextBusTime) { const d = Date.parse(r.NextBusTime); if (!isNaN(d) && d > now && (!e.next || d < e.next)) e.next = d; }
      }
    }
  }
  const routes = Object.values(per).map(e => ({ name: e.name, at: e.at.sort((a, b) => a - b)[0] || null, status: e.status, next: e.next }))
    .sort((a, b) => (a.at ?? (a.next ? a.next + 864e5 : Infinity)) - (b.at ?? (b.next ? b.next + 864e5 : Infinity)) || a.name.localeCompare(b.name, 'zh', { numeric: true }));
  return routes.length ? { kind: 'multi', routes } : { kind: 'word', word: '暫無資料', dim: true };
}
// 依站牌代碼查到站時間（太多就分批）
async function etaByStops(area, uids) {
  const out = [];
  for (let i = 0; i < uids.length; i += 40) {
    out.push(...await api(`v2/Bus/EstimatedTimeOfArrival/${area}`, {
      $filter: uids.slice(i, i + 40).map(u => `StopUID eq '${u}'`).join(' or '),
      $select: 'StopUID,Direction,RouteName,SubRouteName,EstimateTime,StopStatus,NextBusTime,IsLastBus,DataTime',
    }));
  }
  return out;
}

/* ── 附近站牌 ─────────────────────── */
// 粗略的縣市範圍（重疊沒關係，會多查一個縣市）
const CITY_BOX = {
  Keelung: [25.05, 25.21, 121.62, 121.83], Taipei: [24.96, 25.22, 121.45, 121.67], NewTaipei: [24.67, 25.30, 121.28, 122.01],
  Taoyuan: [24.59, 25.12, 120.98, 121.47], Hsinchu: [24.71, 24.86, 120.88, 121.03], HsinchuCounty: [24.43, 24.95, 120.90, 121.43],
  MiaoliCounty: [24.25, 24.75, 120.60, 121.27], Taichung: [23.99, 24.45, 120.46, 121.46], ChanghuaCounty: [23.78, 24.21, 120.23, 120.70],
  NantouCounty: [23.43, 24.26, 120.60, 121.35], YunlinCounty: [23.49, 23.84, 120.10, 120.73], Chiayi: [23.44, 23.52, 120.40, 120.50],
  ChiayiCounty: [23.22, 23.65, 120.10, 120.95], Tainan: [22.88, 23.42, 120.02, 120.66], Kaohsiung: [22.46, 23.48, 120.17, 121.05],
  PingtungCounty: [21.89, 22.88, 120.42, 120.91], YilanCounty: [24.30, 24.99, 121.30, 122.00], HualienCounty: [23.10, 24.40, 121.20, 121.72],
  TaitungCounty: [21.95, 23.45, 120.73, 121.57], KinmenCounty: [24.38, 24.53, 118.20, 118.50], PenghuCounty: [23.18, 23.80, 119.30, 119.75],
};
const near = { pos: null, at: 0, posAt: 0, stations: null, res: {}, err: '', loading: false };
function getPos(maxAge) {
  return new Promise((ok, no) => {
    if (!navigator.geolocation) return no(new Error('這個瀏覽器不能定位'));
    navigator.geolocation.getCurrentPosition(p => ok([p.coords.latitude, p.coords.longitude]),
      e => no(new Error(e.code === 1 ? '沒有定位權限：請在瀏覽器／iPhone 設定裡允許定位' : '抓不到目前位置')),
      { timeout: 12000, maximumAge: maxAge, enableHighAccuracy: true });
  });
}
async function nearbyStations(me) {
  const key = `near.${me[0].toFixed(3)}.${me[1].toFixed(3)}`;
  return cached(key, 3, async () => {
    const areas = Object.entries(CITY_BOX).filter(([, b]) => me[0] >= b[0] && me[0] <= b[1] && me[1] >= b[2] && me[1] <= b[3]).map(([c]) => 'City/' + c);
    areas.push('InterCity');
    const all = [];
    for (const radius of [400, 900]) {
      const lists = await Promise.all(areas.map(a => api(`v2/Bus/Station/${a}`, {
        $spatialFilter: `nearby(${me[0]},${me[1]},${radius})`, $select: 'StationUID,StationName,StationPosition,Bearing,Stops',
      }).then(rows => rows.map(s => ({ area: a, s })))));   // 查詢失敗就整個丟錯，不要把「沒有站牌」存起來
      all.push(...lists.flat());
      if (all.some(x => (x.s.Stops || []).length)) break;
    }
    // 同一個位置（60 公尺內、同方向、名稱相近）的市區公車和客運站牌併成一個
    const items = all.filter(x => x.s.StationPosition && (x.s.Stops || []).length).map(({ area, s }) => ({
      area, name: s.StationName?.Zh_tw || '', pos: posOf(s.StationPosition), bearing: BEARING[s.Bearing] || '',
      uids: [...new Set(s.Stops.map(x => x.StopUID))], routes: s.Stops.map(x => x.RouteName?.Zh_tw || ''),
    }));
    const clusters = [];
    for (const x of items) {
      const c = clusters.find(c => distM(c.pos, x.pos) < 60 && (!c.bearing || !x.bearing || c.bearing === x.bearing) &&
        (c.name.slice(0, 2) === x.name.slice(0, 2) || distM(c.pos, x.pos) < 25));
      if (c) {
        const g = c.groups.find(g => g.area === x.area);
        if (g) g.uids = [...new Set([...g.uids, ...x.uids])]; else c.groups.push({ area: x.area, uids: x.uids });
        c.routes = [...new Set([...c.routes, ...x.routes])];
        if (!c.bearing) c.bearing = x.bearing;
      } else clusters.push({ name: x.name, pos: x.pos, bearing: x.bearing, groups: [{ area: x.area, uids: x.uids }], routes: [...new Set(x.routes)] });
    }
    return clusters;
  });
}
async function refreshNearby() {
  near.loading = true; near.err = '';
  renderNearby();
  try {
    if (!near.pos || Date.now() - near.posAt > 60e3) {
      const p = await getPos(30e3);
      if (!near.pos || distM(p, near.pos) > 50) near.stations = null;
      near.pos = p; near.posAt = Date.now();
    }
    if (!near.stations) {
      near.stations = (await nearbyStations(near.pos)).map(c => ({ ...c, dist: distM(near.pos, c.pos) }))
        .sort((a, b) => a.dist - b.dist).slice(0, 6);
    }
    // 每個地區一次查完附近所有站牌的到站時間
    const byArea = {};
    for (const c of near.stations) for (const g of c.groups) byArea[g.area] ||= new Set();
    for (const c of near.stations) for (const g of c.groups) for (const u of g.uids) byArea[g.area].add(u);
    const pre = {};
    await Promise.all(Object.entries(byArea).map(async ([a, set]) => { pre[a] = await etaByStops(a, [...set]); }));
    for (const c of near.stations) near.res[nearKey(c)] = await stopResult(c.groups, pre);
    near.at = Date.now();
  } catch (e) { near.err = e.message; }
  near.loading = false;
  renderNearby();
}
const nearKey = c => c.name + c.bearing + c.pos;
function nearRowHtml(c, i) {
  const walk = Math.max(1, Math.round(c.dist / 75));
  return `<li class="item near-row" data-near="${i}">
    <span class="grip"></span>
    <div class="badge"><b class="small">${c.dist < 1000 ? Math.round(c.dist) + '<small>m</small>' : (c.dist / 1000).toFixed(1) + '<small>km</small>'}</b><span class="label">${i === 0 ? '最近・' : ''}走 ${walk} 分</span></div>
    <div class="where">
      <div class="stop" title="${esc(c.name)}">${esc(c.name)}</div>
      <div class="toward">${esc((c.bearing ? c.bearing + '・' : '') + c.routes.join('、'))}</div>
      <button type="button" class="save-near" data-save="${i}">＋ 存起來</button>
    </div>
    ${etaFromRes(near.res[nearKey(c)], '…')}
  </li>`;
}
function renderNearby() {
  if (curTab !== NEAR) return;
  $('#more').hidden = true; $('#listMore').innerHTML = ''; $('#empty').hidden = true;
  let html = '';
  if (near.err) html = `<li class="near-msg err">${esc(near.err)}<br><button type="button" data-act="near-retry">再試一次</button></li>`;
  else if (!near.stations) html = `<li class="near-msg">${near.loading ? '正在找你附近的站牌…' : '按「重新整理」找附近的站牌'}</li>`;
  else if (!near.stations.length) html = `<li class="near-msg">附近 900 公尺內找不到公車站牌。</li>`;
  else html = near.stations.map(nearRowHtml).join('');
  $('#list').innerHTML = html;
}
document.addEventListener('click', async e => {
  if (e.target.closest('[data-act="near-retry"]')) { near.pos = null; near.stations = null; return refreshNearby(); }
  const b = e.target.closest('[data-save]'); if (!b) return;
  const c = near.stations?.[b.dataset.save]; if (!c) return;
  // 存到最近的分頁（沒有就第一個）
  const tabId = nearestTab(c.pos) || tabs[0].id;
  items.push({ id: newId(), type: 'stop', tab: tabId, groups: c.groups, stationName: c.name, pos: c.pos,
    toward: (c.bearing ? c.bearing + '・' : '') + c.routes.join('、') });
  saveItems(); renderTabs();
  toast(`已存到「${tabs.find(t => t.id === tabId).name}」`);
});

/* ── 畫面 ─────────────────────────── */
function badgeHtml(it) {
  if (it.type === 'bus') {
    const name = it.only || it.route;
    return `<b class="${name.length > 4 ? 'small' : ''}">${esc(name)}</b><span class="label">${esc(AREA_NAME[it.area] || '')}${it.area === 'InterCity' ? '' : '公車'}</span>`;
  }
  if (it.type === 'metro') {
    const [name, color] = lineInfo(it.sys, it.line);
    return `<b class="small"><span class="line-dot" style="background:${color}"></span>${esc(it.stationID)}</b><span class="label">${esc(METRO[it.sys]?.short || it.sys)} ${esc(name.replace(/線$/, '').slice(0, 4))}</span>`;
  }
  if (it.type === 'tra') return `<b class="cjk">台鐵</b><span class="label">TRA</span>`;
  if (it.type === 'thsr') return `<b class="cjk">高鐵</b><span class="label">THSR</span>`;
  if (it.type === 'stop') return `<b class="cjk">站牌</b><span class="label">${esc(it.groups.map(g => AREA_NAME[g.area] || '').join('＋'))}</span>`;
  if (it.type === 'bike') return `<b class="tiny">YouBike</b><span class="label">${esc((BIKE_CITIES.find(c => c[0] === it.city) || [, ''])[1])}</span>`;
  return '';
}

function etaHtml(it) { return etaFromRes(results[it.id], it.hidden && !$('#more').open ? '' : '…'); }
function etaFromRes(r, placeholder) {
  if (!r) return `<div class="eta dim"><div class="word">${placeholder}</div></div>`;
  if (r.error && !r.kind) return `<div class="eta err"><div class="word">查詢失敗</div><div class="sub">${esc(shortErr(r.error))}</div></div>`;
  const stale = r.error ? `<div class="sub" title="${esc(r.error)}">（更新失敗，顯示舊資料）</div>` : '';
  const now = Date.now();
  if (r.kind === 'count') {
    const sec = Math.round((r.at - now) / 1000);
    const tags = (r.variant ? `<span class="tag">${esc(r.variant)}</span>` : '') + (r.last ? '<span class="tag">末班</span>' : '');
    const nm = r.next ? Math.max(0, Math.floor((r.next.at - now) / 60000)) : null;
    const nextTxt = r.next ? `再下班 ${nm} 分${r.next.variant ? '（' + esc(r.next.variant) + '）' : ''}` : '';
    if (sec < 60) return `<div class="eta soon"><div class="word">進站中${tags}</div><div class="sub">${nextTxt}</div>${stale}</div>`;
    const min = Math.floor(sec / 60);
    const word = nextTxt || (min <= 2 ? '即將到站' : `約 ${hhmm(new Date(r.at))} 到`);
    return `<div class="eta${min <= 3 ? ' soon' : ''}"><div class="big">${min}<small>分</small></div><div class="sub">${tags}${tags ? ' ' : ''}${word}</div>${stale}</div>`;
  }
  if (r.kind === 'deps') {
    const next = (r.deps || []).filter(d => d.at > now - 30e3);
    const later = next[1] ? `再下班 ${hhmm(new Date(next[1].at))}` : '';
    if (r.liveMin === 0) return `<div class="eta soon"><div class="word">列車進站中</div><div class="sub">${later}</div>${stale}</div>`;
    if (r.liveMin > 0) {
      const m = Math.max(0, Math.round(r.liveMin - (now - r.liveAt) / 60e3));
      return `<div class="eta${m <= 3 ? ' soon' : ''}"><div class="big">${m}<small>分</small></div><div class="sub"><span class="tag">即時</span> ${next[0] ? esc(next[0].info) : ''}</div>${stale}</div>`;
    }
    if (!next.length) return `<div class="eta dim"><div class="word">今日已收班</div></div>`;
    const sec = Math.round((next[0].at - now) / 1000);
    const late = next[0].delay ? `<span class="tag">晚 ${next[0].delay} 分</span> ` : (next[0].delay === 0 ? '<span class="tag ok">準點</span> ' : '');
    const sub = `${late}${esc(next[0].info)}`;
    if (sec < 60) return `<div class="eta soon"><div class="word">即將發車</div><div class="sub">${sub}</div>${stale}</div>`;
    const min = Math.floor(sec / 60);
    const big = min >= 100 ? `<div class="big">${hhmm(new Date(next[0].at))}</div>` : `<div class="big">${min}<small>分</small></div>`;
    return `<div class="eta${min <= 3 ? ' soon' : ''}">${big}<div class="sub">${sub}</div>${later ? `<div class="sub">${later}</div>` : ''}${stale}</div>`;
  }
  if (r.kind === 'multi') {
    const line = x => {
      if (x.at) {
        const m = Math.floor((x.at - now) / 60e3);
        return { soon: m <= 3, txt: m < 1 ? '進站中' : `${m} 分` };
      }
      if (x.next) return { txt: `${hhmm(new Date(x.next))} 發車`, dim: true };
      return { txt: BUS_STATUS[x.status] || '—', dim: true };
    };
    const first = r.routes[0], f = line(first);
    const rest = r.routes.slice(1, 5).map(x => { const l = line(x); return `<div class="mrow${l.soon ? ' soon' : ''}${l.dim ? ' dim' : ''}"><b>${esc(x.name)}</b><span>${l.txt}</span></div>`; }).join('');
    const more = r.routes.length > 5 ? `<div class="sub">還有 ${r.routes.length - 5} 條路線</div>` : '';
    const bigTxt = first.at ? (f.txt === '進站中' ? `<div class="word">進站中</div>` : `<div class="big">${Math.floor((first.at - now) / 60e3)}<small>分</small></div>`) : `<div class="word">${esc(f.txt)}</div>`;
    return `<div class="eta multi${f.soon ? ' soon' : ''}${f.dim ? ' dim' : ''}"><div class="mhead"><span class="tag">${esc(first.name)}</span>${bigTxt}</div>${rest ? `<div class="mlist">${rest}</div>` : ''}${more}${stale}</div>`;
  }
  if (r.kind === 'bike') {
    const eb = r.ebike ? `（電輔 ${r.ebike}）` : '';
    return `<div class="eta${r.rent === 0 ? ' dim' : ''}"><div class="big"><small>可借</small>${r.rent}</div><div class="sub">可還 ${r.ret} 位${eb}</div>${stale}</div>`;
  }
  if (r.kind === 'headway') {
    const v = r.min === r.max ? r.min : `${r.min}–${r.max}`;
    return `<div class="eta"><div class="big"><small>每</small>${v}<small>分</small></div><div class="sub">${esc(r.sub)}</div>${stale}</div>`;
  }
  return `<div class="eta${r.dim ? ' dim' : ''}"><div class="word">${esc(r.word)}</div>${r.sub ? `<div class="sub">${esc(r.sub)}</div>` : ''}${stale}</div>`;
}
const shortErr = m => m.length > 18 ? m.slice(0, 18) + '…' : m;

function itemHtml(it) {
  const stop = it.type === 'bus' ? it.stopName : it.stationName;
  return `<li class="item" data-id="${esc(it.id)}" draggable="${editing}">
    <span class="grip" title="拖曳排序">⠿</span>
    <div class="badge">${badgeHtml(it)}</div>
    <div class="where">
      ${it.nick ? `<div class="nick">${esc(it.nick)}</div>` : ''}
      <div class="stop" title="${esc(stop)}">${esc(stop)}</div>
      <div class="toward">${esc(it.toward || '')}</div>
    </div>
    ${etaHtml(it)}
    <div class="edit-tools">
      <button type="button" data-act="up" title="往上">↑</button>
      <button type="button" data-act="down" title="往下">↓</button>
      <button type="button" data-act="hide" title="${it.hidden ? '移回主清單' : '收合到下方'}">${it.hidden ? '顯示' : '收合'}</button>
      ${tabs.length > 1 ? `<select data-move="${esc(it.id)}" title="移到別的分頁"><option value="">移到…</option>${tabs.filter(t => t.id !== it.tab).map(t => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('')}</select>` : ''}
      <button type="button" data-act="del" title="刪除">✕</button>
    </div>
  </li>`;
}

function render() {
  renderTabs();
  document.body.classList.toggle('nearby', curTab === NEAR);
  if (curTab === NEAR) { renderNearby(); renderSynced(); return; }
  const mine = items.filter(inTab);
  const shown = mine.filter(i => !i.hidden), folded = mine.filter(i => i.hidden);
  $('#list').innerHTML = shown.map(itemHtml).join('');
  $('#listMore').innerHTML = folded.map(itemHtml).join('');
  $('#more').hidden = !folded.length;
  $('#moreCount').textContent = folded.length ? `${folded.length} 項` : '';
  $('#empty').hidden = mine.length > 0;
  renderSynced();
}

// 15 分鐘沒動就暫停自動更新（例如電腦上一直開著），省 TDX 額度
let lastInput = Date.now();
for (const ev of ['pointerdown', 'keydown', 'wheel', 'touchstart']) addEventListener(ev, () => { const was = idle(); lastInput = Date.now(); if (was) refresh(); }, { passive: true });
document.addEventListener('visibilitychange', () => { if (!document.hidden) lastInput = Date.now(); });
function idle() { return Date.now() - lastInput > 15 * 60e3; }
function renderSynced() {
  const el = $('#synced');
  if (waitingSlot > Date.now() && syncing) { el.className = 'synced'; el.textContent = `等 TDX 額度…（${Math.ceil((waitingSlot - Date.now()) / 1000)} 秒）`; return; }
  if (lastError) { el.textContent = '⚠ ' + lastError; el.title = lastError; el.className = 'synced err'; return; }
  el.className = 'synced'; el.title = '';
  if (!lastSync) { el.textContent = syncing ? '更新中…' : ''; return; }
  const s = Math.round((Date.now() - lastSync) / 1000);
  el.textContent = `更新於 ${hhmm(new Date(lastSync))}（${s < 5 ? '剛剛' : s < 60 ? s + ' 秒前' : Math.floor(s / 60) + ' 分前'}）${idle() && Number(cfg.refresh) ? '・已暫停自動更新，點一下畫面繼續' : ''}`;
}

function tick() {
  const d = new Date();
  $('#clock').textContent = hhmm(d);
  $('#today').textContent = `${d.getMonth() + 1}月${d.getDate()}日 週${'日一二三四五六'[d.getDay()]}`;
  if (!editing) {
    // 只更新倒數，不重畫整個清單
    for (const li of document.querySelectorAll('.item')) {
      let html;
      if (li.dataset.near != null) { const c = near.stations?.[li.dataset.near]; if (!c) continue; html = etaFromRes(near.res[nearKey(c)], '…'); }
      else { const it = items.find(i => i.id === li.dataset.id); if (!it) continue; html = etaHtml(it); }
      const old = li.querySelector('.eta');
      const tmp = document.createElement('div'); tmp.innerHTML = html;
      if (old && old.outerHTML !== tmp.firstElementChild.outerHTML) old.replaceWith(tmp.firstElementChild);
    }
  }
  renderSynced();
  const every = Number(cfg.refresh) * 1000;
  if (every && hasKey() && !document.hidden && !syncing && !idle() && (items.length || curTab === NEAR) && Date.now() - lastAttempt >= every) refresh();
}

function showBanner(html, isHtml) {
  const b = $('#banner');
  if (!html) { b.hidden = true; return; }
  b.hidden = false;
  if (isHtml) b.innerHTML = html; else b.textContent = html;
}
function keyBanner() {
  if (hasKey()) { showBanner(''); return; }
  showBanner('還沒設定 TDX 金鑰：免金鑰每天只能查 20 次，所以不會自動更新。<button type="button" data-act="settings">去設定</button>', true);
}

/* ── 清單操作 ─────────────────────── */
document.addEventListener('click', e => {
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const act = btn.dataset.act;
  if (act === 'add') return openAdd();
  if (act === 'settings') return openSettings();
  const li = btn.closest('.item'); if (!li) return;
  const idx = items.findIndex(i => i.id === li.dataset.id); if (idx < 0) return;
  const it = items[idx];
  if (act === 'del') {
    if (!confirm(`刪除「${it.type === 'bus' ? it.route + ' ' + it.stopName : it.stationName}」？`)) return;
    items.splice(idx, 1);
  } else if (act === 'hide') {
    it.hidden = !it.hidden;
  } else if (act === 'up' || act === 'down') {
    // 只在同一區（主清單／收合）裡移動
    const same = items.map((x, i) => [x, i]).filter(([x]) => x.tab === it.tab && !!x.hidden === !!it.hidden).map(([, i]) => i);
    const p = same.indexOf(idx), q = act === 'up' ? p - 1 : p + 1;
    if (q < 0 || q >= same.length) return;
    [items[idx], items[same[q]]] = [items[same[q]], items[idx]];
  }
  saveItems(); render();
});

// 拖曳排序
let dragId = null;
document.addEventListener('dragstart', e => {
  const li = e.target.closest?.('.item'); if (!li || !editing) return;
  dragId = li.dataset.id; li.classList.add('dragging');
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', dragId);
});
document.addEventListener('dragover', e => {
  const li = e.target.closest?.('.item'); if (!li || !dragId) return;
  e.preventDefault();
  document.querySelectorAll('.drop-before').forEach(x => x.classList.remove('drop-before'));
  li.classList.add('drop-before');
});
document.addEventListener('drop', e => {
  const li = e.target.closest?.('.item'); if (!li || !dragId) return;
  e.preventDefault();
  const from = items.findIndex(i => i.id === dragId);
  const [moved] = items.splice(from, 1);
  const target = items.findIndex(i => i.id === li.dataset.id);
  moved.hidden = !!items[target]?.hidden;
  if (items[target]) moved.tab = items[target].tab;
  items.splice(target < 0 ? items.length : target, 0, moved);
  saveItems(); render();
});
document.addEventListener('dragend', () => {
  dragId = null;
  document.querySelectorAll('.dragging,.drop-before').forEach(x => x.classList.remove('dragging', 'drop-before'));
  render();
});

$('#btnEdit').onclick = () => {
  editing = !editing;
  document.body.classList.toggle('editing', editing);
  $('#btnEdit').textContent = editing ? '完成' : '編輯';
  $('#btnEdit').classList.toggle('on', editing);
  render();
};
$('#btnRefresh').onclick = () => refresh(true);
$('#btnSettings').onclick = () => openSettings();
$('#more').addEventListener('toggle', () => { if ($('#more').open) refresh(); });
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && hasKey() && Number(cfg.refresh) && Date.now() - lastAttempt > 15e3) refresh();
});
document.addEventListener('keydown', e => {
  if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) && !document.querySelector('dialog[open]')) refresh(true);
});

/* ── 新增 ─────────────────────────── */
let addKind = 'bus', busData = null;
const addMsg = (m, err) => { const el = $('#addMsg'); el.textContent = m || ''; el.classList.toggle('err', !!err); };
const show = (el, on) => { (el.closest('.field') || el).hidden = !on; };

$('#busArea').innerHTML = $('#stopArea').innerHTML = BUS_AREAS.map(a => `<option value="${a[0]}">${esc(a[1])}</option>`).join('');
$('#metroSys').innerHTML = Object.entries(METRO).map(([k, v]) => `<option value="${k}">${esc(v.name)}</option>`).join('');
$('#bikeCity').innerHTML = BIKE_CITIES.map(c => `<option value="${c[0]}">${esc(c[1])}</option>`).join('');

function openAdd() {
  if (editing) $('#btnEdit').click();
  $('#addNick').value = ''; addMsg('');
  setKind(addKind);
  $('#dlgAdd').showModal();
}
document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => setKind(b.dataset.kind));

function setKind(k) {
  addKind = k;
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.kind === k));
  document.querySelectorAll('[data-pane]').forEach(p => p.hidden = p.dataset.pane !== k);
  addMsg('');
  if (k === 'bus') renderChips();
  if (pickers[k]) pickers[k].load();
  updateAddOk();
}

/* 公車 */
function renderChips() {
  const area = $('#busArea').value;
  $('#busChips').innerHTML = (QUICK_ROUTES[area] || []).map(r => `<button type="button" data-route="${r}">${r}</button>`).join('');
}
$('#busChips').onclick = e => { const b = e.target.closest('[data-route]'); if (b) { $('#busRoute').value = b.dataset.route; queryBus(); } };
$('#busArea').onchange = () => { renderChips(); resetBus(); };
$('#busRoute').addEventListener('input', resetBus);
$('#busRoute').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); queryBus(); } });
$('#busQuery').onclick = queryBus;

function resetBus() { busData = null; show($('#busDir'), false); show($('#busStop'), false); $('#busOnlySub').closest('label').hidden = true; updateAddOk(); }

async function queryBus() {
  const area = $('#busArea').value, typed = $('#busRoute').value.trim().toUpperCase();
  if (!typed) return;
  resetBus(); addMsg('查詢路線中…');
  try {
    let route = typed, data = await busStopsOfRoute(area, typed), want = '';
    // 2088A、1579B 這種是主路線底下的副線：查主路線，只留那條副線
    const base = typed.replace(/[^0-9]+$/, '');
    if (!data.length && base && base !== typed) {
      const all = await busStopsOfRoute(area, base);
      const subs = all.filter(x => x.subName.toUpperCase() === typed);
      if (subs.length) { route = base; data = subs; want = typed; }
    }
    if (!data.length) { addMsg(`找不到「${typed}」，換個地區試試（國道客運請選「公路客運」）`, true); return; }
    busData = { area, route, subs: data, want };
    const labels = data.map(s => `往 ${s.stops[s.stops.length - 1]?.name || ''}${s.subName !== route ? `（${s.subName}）` : ''}`);
    $('#busDir').innerHTML = data.map((s, i) => {
      let label = labels[i];
      if (labels.filter(l => l === label).length > 1) label += `（${s.stops[0]?.name || ''} 發車，${s.stops.length} 站）`;
      return `<option value="${i}">${esc(label)}</option>`;
    }).join('');
    show($('#busDir'), true);
    $('#busOnlySub').checked = !!busData.want;
    fillBusStops(); updateOnlySub();
    addMsg('');
  } catch (e) { addMsg(e.message, true); }
}
$('#busDir').onchange = () => { fillBusStops(); updateOnlySub(); };
function updateOnlySub() {
  const box = $('#busOnlySub'); const s = busData?.subs[$('#busDir').value];
  const on = !!(s && s.subName !== busData.route);
  box.closest('label').hidden = !on;
  if (on) { $('#busOnlySubName').textContent = s.subName; box.checked = !!busData.want || box.checked; }
}
$('#busStopFilter').addEventListener('input', fillBusStops);
function fillBusStops() {
  if (!busData) return;
  const s = busData.subs[$('#busDir').value];
  const f = $('#busStopFilter').value.trim();
  $('#busStop').innerHTML = s.stops.map((x, i) => [x, i]).filter(([x]) => !f || x.name.includes(f))
    .map(([x, i]) => `<option value="${i}">${i + 1}. ${esc(x.name)}</option>`).join('');
  show($('#busStop'), true);
  updateAddOk();
}
$('#busStop').onchange = updateAddOk;

/* 站牌（所有路線） */
let stopList = null;
const routeNames = st => [...new Set(st.stops.map(x => x.route))].sort((a, b) => a.localeCompare(b, 'zh', { numeric: true }));
async function queryStop() {
  const area = $('#stopArea').value, kw = $('#stopKw').value.trim();
  if (!kw) return;
  stopList = null; $('#stopStation').innerHTML = ''; updateAddOk();
  addMsg('查詢站牌中…');
  try {
    stopList = (await busStations(area, kw)).filter(s => s.stops.length);
    if (!stopList.length) { addMsg(`找不到名稱有「${kw}」的站牌`, true); return; }
    $('#stopStation').innerHTML = stopList.map((s, i) =>
      `<option value="${i}">${esc(s.name)}${s.bearing ? '・' + s.bearing : ''}　${esc(routeNames(s).join('、'))}</option>`).join('');
    addMsg(stopList.length > 1 ? '同名站牌通常是馬路兩側（不同方向），看經過的路線或方位來選' : '');
  } catch (e) { addMsg(e.message, true); }
}
$('#stopQuery').onclick = queryStop;
$('#stopKw').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); queryStop(); } });
$('#stopArea').onchange = () => { stopList = null; $('#stopStation').innerHTML = ''; updateAddOk(); };
$('#stopStation').onchange = updateAddOk;

/* 車站類（捷運、台鐵、高鐵、YouBike）共用的「篩選＋清單」選擇器 */
function makePicker({ prefix, source, showId = true, onPick }) {
  const filter = $(`#${prefix}Filter`), sel = $(`#${prefix}Station`);
  const p = { list: null, key: null, dirs: null };
  const fill = () => {
    const f = (filter?.value || '').trim().toLowerCase();
    sel.innerHTML = (p.list || []).filter(s => !f || s.name.toLowerCase().includes(f) || s.id.toLowerCase().startsWith(f))
      .slice(0, 400).map(s => `<option value="${esc(s.id)}">${showId ? esc(s.id) + '　' : ''}${esc(s.name)}</option>`).join('');
  };
  p.load = async () => {
    const [key, fn] = source();
    if (p.key === key && p.list) return fill();
    p.list = null; p.key = key; p.dirs = null; sel.innerHTML = ''; onPick && onPick(null, p);
    addMsg('載入車站中…');
    try { const list = await fn(); if (p.key !== key) return; p.list = list; addMsg(''); fill(); }
    catch (e) { addMsg(e.message, true); }
  };
  p.station = () => (p.list || []).find(s => s.id === sel.value);
  filter && filter.addEventListener('input', fill);
  sel.addEventListener('change', async () => { p.dirs = null; updateAddOk(); if (onPick) { await onPick(p.station(), p); updateAddOk(); } });
  return p;
}

// 從時刻表整理出「方向」選項
async function metroDirs(st, p) {
  const sys = $('#metroSys').value;
  show($('#metroDir'), false);
  if (!st) return;
  if (METRO[sys].headway) {
    p.dirs = [{ line: 'G', dir: 0, label: '往 高鐵臺中站' }, { line: 'G', dir: 1, label: '往 北屯總站' }];
  } else {
    addMsg('載入方向中…');
    try {
      const tts = await metroTimetable(sys, st.id);
      const groups = {};
      for (const t of tts) {
        const g = groups[t.line + '|' + t.dir] ||= { line: t.line, dir: t.dir, dests: [] };
        if (t.dest && !g.dests.includes(t.dest)) g.dests.push(t.dest);
      }
      p.dirs = Object.values(groups).map(g => ({ ...g, label: `${lineInfo(sys, g.line)[0]} 往 ${g.dests.join('／')}` }));
      if (!p.dirs.length) p.dirs = [{ line: '', dir: -1, dests: [], label: '所有方向（這站沒有時刻表，只顯示即時資料）' }];
      addMsg('');
    } catch (e) { addMsg(e.message, true); return; }
  }
  $('#metroDir').innerHTML = p.dirs.map((d, i) => `<option value="${i}">${esc(d.label)}</option>`).join('');
  show($('#metroDir'), true);
}
async function traDirs(st, p) {
  show($('#traDir'), false);
  if (!st) return;
  addMsg('載入方向中…');
  try {
    const tt = await traTimetable(st.id);
    const groups = {};
    for (const t of tt) { const g = groups[t.dir] ||= { dir: t.dir, n: {} }; g.n[t.dest] = (g.n[t.dest] || 0) + 1; }
    p.dirs = Object.values(groups).map(g => {
      const top = Object.entries(g.n).sort((a, b) => b[1] - a[1]).slice(0, 3).map(x => x[0]);
      return { dir: g.dir, label: `${g.dir === 0 ? '順行' : '逆行'}（往 ${top.join('、')}…）`, short: `往 ${top.slice(0, 2).join('、')}方向` };
    });
    if (!p.dirs.length) { addMsg('這站今天沒有班次資料', true); return; }
    p.dirs.push({ dir: -1, label: '兩個方向都顯示', short: '雙向' });
    $('#traDir').innerHTML = p.dirs.map((d, i) => `<option value="${i}">${esc(d.label)}</option>`).join('');
    show($('#traDir'), true); addMsg('');
  } catch (e) { addMsg(e.message, true); }
}

const pickers = {
  metro: makePicker({ prefix: 'metro', source: () => { const s = $('#metroSys').value; return [s, () => metroStations(s)]; }, onPick: metroDirs }),
  tra: makePicker({ prefix: 'tra', source: () => ['tra', traStations], showId: false, onPick: traDirs }),
  thsr: makePicker({ prefix: 'thsr', source: () => ['thsr', thsrStations], showId: false }),
  bike: makePicker({ prefix: 'bike', source: () => { const c = $('#bikeCity').value; return [c, () => bikeStations(c)]; }, showId: false }),
};
$('#metroSys').onchange = () => {
  $('#metroFilter').value = '';
  $('#metroNote').hidden = !METRO[$('#metroSys').value].headway;
  pickers.metro.load(); updateAddOk();
};
$('#bikeCity').onchange = () => { $('#bikeFilter').value = ''; pickers.bike.load(); updateAddOk(); };

function updateAddOk() {
  let ok = false;
  if (addKind === 'bus') ok = !!(busData && $('#busStop').value !== '' && !$('#busStop').closest('.field').hidden);
  else if (addKind === 'stop') ok = !!(stopList && $('#stopStation').value !== '');
  else if (addKind === 'metro' || addKind === 'tra') ok = !!(pickers[addKind].station() && pickers[addKind].dirs);
  else if (pickers[addKind]) ok = !!pickers[addKind].station();
  $('#addOk').disabled = !ok;
}

$('#addOk').onclick = async () => {
  const id = newId();
  const nick = $('#addNick').value.trim();
  let it;
  if (addKind === 'bus') {
    const s = busData.subs[$('#busDir').value], stop = s.stops[$('#busStop').value];
    it = { id, type: 'bus', area: busData.area, route: busData.route, dir: s.dir, sub: s.sub, stopUID: stop.uid,
      stopName: stop.name, toward: `往 ${s.stops[s.stops.length - 1]?.name || ''}` };
    if (s.subName !== busData.route && $('#busOnlySub').checked) it.only = s.subName;
    it.pos = stop.pos;
  } else if (addKind === 'stop') {
    const area = $('#stopArea').value, st = stopList[$('#stopStation').value];
    const groups = [{ area, uids: st.stops.map(x => x.uid) }];
    let routes = routeNames(st);
    // 市區公車站牌：同一個位置的客運站牌也一起併進來（例如海大的 1579、2088）
    if (area !== 'InterCity' && st.pos) {
      $('#addOk').disabled = true; addMsg('合併附近的客運站牌…');
      try {
        const base = st.name.replace(/[（(].*$/, '').slice(0, 6) || st.name;
        const near = (await busStations('InterCity', base)).filter(x => x.pos && distM(x.pos, st.pos) < 120 && (!st.bearing || !x.bearing || x.bearing === st.bearing));
        const uids = [...new Set(near.flatMap(x => x.stops.map(y => y.uid)))];
        if (uids.length) { groups.push({ area: 'InterCity', uids }); routes = [...routes, ...new Set(near.flatMap(routeNames))]; }
      } catch (e) { /* 合併失敗就只用市區公車 */ }
    }
    it = { id, type: 'stop', groups, stationName: st.name, pos: st.pos,
      toward: `${st.bearing ? st.bearing + '・' : ''}${[...new Set(routes)].join('、')}` };
  } else if (addKind === 'metro') {
    const p = pickers.metro, st = p.station(), d = p.dirs[$('#metroDir').value], sys = $('#metroSys').value;
    it = { id, type: 'metro', sys, stationID: st.id, stationName: st.name, line: d.line, dir: d.dir, dests: d.dests || [],
      toward: METRO[sys].headway ? `綠線 ${d.label}` : d.label, pos: st.pos };
  } else if (addKind === 'tra') {
    const p = pickers.tra, st = p.station(), d = p.dirs[$('#traDir').value];
    it = { id, type: 'tra', stationID: st.id, stationName: st.name, dir: d.dir, toward: d.short, pos: st.pos };
  } else if (addKind === 'thsr') {
    const st = pickers.thsr.station(), dir = Number($('#thsrDir').value);
    it = { id, type: 'thsr', stationID: st.id, stationName: st.name, dir, toward: dir === 0 ? '南下' : '北上', pos: st.pos };
  } else if (addKind === 'bike') {
    const st = pickers.bike.station();
    it = { id, type: 'bike', city: $('#bikeCity').value, stationID: st.id, stationName: st.name, toward: 'YouBike 站', pos: st.pos };
  }
  if (!it) return;
  if (!it.pos) delete it.pos;
  if (nick) it.nick = nick;
  it.tab = curTab === NEAR ? (it.pos && nearestTab(it.pos)) || tabs[0].id : curTab;
  items.push(it); saveItems();
  $('#dlgAdd').close();
  render();
  refresh();
};

/* ── 設定 ─────────────────────────── */
const setMsg = (m, err) => { const el = $('#setMsg'); el.textContent = m || ''; el.classList.toggle('err', !!err); };
function openSettings() {
  { const u = store.get('usage', {}); $('#cfgUsage').textContent = `這台裝置本月查了 ${u.m === new Date().toISOString().slice(0, 7) ? u.n : 0} 次`; }
  $('#cfgId').value = cfg.clientId; $('#cfgSecret').value = cfg.clientSecret;
  $('#cfgRefresh').value = String(cfg.refresh);
  $('#cfgStart').value = cfg.start || 'nearby';
  $('#cfgNearby').checked = nearOn();
  $('#cfgBackup').value = JSON.stringify({ tabs, items });
  setMsg('');
  $('#dlgSettings').showModal();
}
function readCfgForm() {
  return { clientId: $('#cfgId').value.trim(), clientSecret: $('#cfgSecret').value.trim(), refresh: Number($('#cfgRefresh').value), start: $('#cfgStart').value, nearby: $('#cfgNearby').checked };
}
$('#cfgTest').onclick = async () => {
  const prev = cfg; cfg = readCfgForm();
  if (!hasKey()) { cfg = prev; return setMsg('請先填 Client Id 和 Client Secret', true); }
  setMsg('測試中…');
  try { await getToken(true); setMsg('金鑰可以用 ✓'); } catch (e) { setMsg(e.message, true); } finally { cfg = prev; }
};
$('#cfgSave').onclick = () => {
  const n = readCfgForm();
  if (n.clientId !== cfg.clientId || n.clientSecret !== cfg.clientSecret) store.del('token');
  cfg = n; store.set('cfg', cfg);
  $('#dlgSettings').close();
  keyBanner(); lastError = ''; refresh();
  if (!nearOn() && curTab === NEAR) curTab = tabs[0].id;
  if (cfg.start === 'nearby' && nearOn()) { manualAt = 0; switchTab(NEAR, true); }
  if (cfg.start === 'auto') { manualAt = 0; autoTab(true); }
  render(); backfillPos();
};
$('#cfgCopy').onclick = async () => {
  try { await navigator.clipboard.writeText($('#cfgBackup').value); setMsg('已複製'); }
  catch { $('#cfgBackup').select(); setMsg('請按 Ctrl+C 複製'); }
};
$('#cfgWidget').onclick = async () => {
  try {
    const r = await fetch('widget/NextBus.js', { cache: 'no-store' });
    if (!r.ok) throw 0;
    await navigator.clipboard.writeText(await r.text());
    setMsg('已複製，打開 Scriptable 貼上');
  } catch { setMsg('請在手機上用網頁版（xu0903.github.io/nextbus）按這個按鈕', true); }
};
$('#cfgImport').onclick = () => {
  try {
    let v = JSON.parse($('#cfgBackup').value), t = null;
    if (v && !Array.isArray(v)) { t = v.tabs; v = v.items; }
    if (!Array.isArray(v) || v.some(x => !x || !x.id || !['bus', 'stop', 'metro', 'trtc', 'tmrt', 'tra', 'thsr', 'bike'].includes(x.type))) throw 0;
    if (t && (!Array.isArray(t) || !t.length || t.some(x => !x || !x.id))) throw 0;
    if (!confirm(`用匯入的 ${t ? t.length + ' 個分頁、' : ''}${v.length} 個項目取代現在的清單？`)) return;
    if (t) tabs = t;
    for (const it of v) if (!tabs.some(x => x.id === it.tab)) it.tab = tabs[0].id;
    if (!tabs.some(x => x.id === curTab)) curTab = tabs[0].id;
    for (const it of v) {
      if (it.type === 'trtc') { it.type = 'metro'; it.sys = 'TRTC'; }
      if (it.type === 'tmrt') { it.type = 'metro'; it.sys = 'TMRT'; it.line = 'G'; }
    }
    items = v; saveTabs(); saveItems(); render(); refresh(); setMsg(`已匯入 ${v.length} 項`);
  } catch { setMsg('格式不對，請貼上完整的備份文字', true); }
};

/* ── 分頁 ─────────────────────────── */
function renderTabs() {
  const cur = tabs.find(t => t.id === curTab);
  $('#tabbar').innerHTML = tabList().map(t => {
    const n = t.id === NEAR ? '' : items.filter(i => i.tab === t.id && !i.hidden).length;
    return `<button type="button" role="tab" data-tab="${esc(t.id)}" aria-selected="${t.id === curTab}" class="${t.id === curTab ? 'on' : ''}">${esc(t.name)}<sup>${n}</sup></button>`;
  }).join('') + `<button type="button" class="tab-add" data-tabact="new" title="新增分頁">＋</button>`;
  $('#tabTools').innerHTML = cur ? `<span class="label">分頁「${esc(cur.name)}」</span>
    <button type="button" data-tabact="left" title="往左移">←</button>
    <button type="button" data-tabact="right" title="往右移">→</button>
    <button type="button" data-tabact="rename">改名</button>
    <button type="button" data-tabact="delete" ${tabs.length < 2 ? 'disabled' : ''}>刪除分頁</button>` : '';
}
let manualAt = 0, lastGeo = 0;
function switchTab(id, auto) {
  if (!auto) manualAt = Date.now();
  if (id === curTab) return;
  curTab = id; saveTabs();
  $('#more').open = false;
  render(); refresh();
}
$('#tabbar').addEventListener('click', e => {
  const b = e.target.closest('[data-tab]'); if (b) switchTab(b.dataset.tab);
});
document.addEventListener('click', e => {
  const b = e.target.closest('[data-tabact]'); if (!b) return;
  const act = b.dataset.tabact, i = tabs.findIndex(t => t.id === curTab), cur = tabs[i];
  if (act === 'new') {
    const name = (prompt('新分頁的名稱（例如 基隆、台中、台北）') || '').trim().slice(0, 12);
    if (!name) return;
    const t = { id: newId(), name }; tabs.push(t); curTab = t.id;
    saveTabs(); render();
    if (!editing) $('#btnEdit').click();
    return;
  }
  if (!cur) return;
  if (act === 'rename') {
    const name = (prompt('分頁名稱', cur.name) || '').trim().slice(0, 12);
    if (name) cur.name = name;
  } else if (act === 'left' || act === 'right') {
    const j = act === 'left' ? i - 1 : i + 1;
    if (j < 0 || j >= tabs.length) return;
    [tabs[i], tabs[j]] = [tabs[j], tabs[i]];
  } else if (act === 'delete') {
    if (tabs.length < 2) return;
    const n = items.filter(x => x.tab === cur.id).length;
    if (!confirm(`刪除分頁「${cur.name}」${n ? `和裡面的 ${n} 個項目` : ''}？`)) return;
    items = items.filter(x => x.tab !== cur.id); saveItems();
    tabs.splice(i, 1); curTab = tabs[Math.max(0, i - 1)].id;
  }
  saveTabs(); render();
});
// 把項目移到別的分頁
document.addEventListener('change', e => {
  const sel = e.target.closest('select[data-move]'); if (!sel || !sel.value) return;
  const it = items.find(x => x.id === sel.dataset.move); if (!it) return;
  it.tab = sel.value;
  // 放到那個分頁的最後面
  items = items.filter(x => x !== it); items.push(it);
  saveItems(); render();
});
// 手機：左右滑動切換分頁
let touchX = null, touchY = null;
$('main').addEventListener('touchstart', e => { if (!editing && e.touches.length === 1) { touchX = e.touches[0].clientX; touchY = e.touches[0].clientY; } }, { passive: true });
$('main').addEventListener('touchend', e => {
  if (touchX == null) return;
  const dx = e.changedTouches[0].clientX - touchX, dy = e.changedTouches[0].clientY - touchY;
  touchX = null;
  if (Math.abs(dx) < 70 || Math.abs(dy) > Math.abs(dx) * 0.6) return;
  const tl = tabList(), i = tl.findIndex(t => t.id === curTab), j = dx < 0 ? i + 1 : i - 1;
  if (j >= 0 && j < tl.length) switchTab(tl[j].id);
}, { passive: true });

/* ── 依位置自動切分頁 ─────────────── */
// 舊項目沒有座標：從快取的站牌／車站資料補上
async function backfillPos() {
  if (!hasKey()) return;
  let changed = false;
  for (const it of items) {
    if (it.pos) continue;
    try {
      let p = null;
      if (it.type === 'bus') {
        for (const sub of await busStopsOfRoute(it.area, it.route)) { const f = sub.stops.find(x => x.uid === it.stopUID); if (f?.pos) { p = f.pos; break; } }
      } else if (it.type === 'metro') p = (await metroStations(it.sys)).find(x => x.id === it.stationID)?.pos;
      else if (it.type === 'tra') p = (await traStations()).find(x => x.id === it.stationID)?.pos;
      else if (it.type === 'thsr') p = (await thsrStations()).find(x => x.id === it.stationID)?.pos;
      else if (it.type === 'bike') p = (await bikeStations(it.city)).find(x => x.id === it.stationID)?.pos;
      if (p) { it.pos = p; changed = true; }
    } catch { }
  }
  if (changed) { saveItems(); autoTab(true); }
}
function nearestTab(me) {
  let best = null, bd = Infinity;
  for (const it of items) {
    if (!it.pos) continue;
    const d = distM(me, it.pos);
    if (d < bd && tabs.some(t => t.id === it.tab)) { bd = d; best = it.tab; }
  }
  return best;
}
function autoTab(force) {
  if (cfg.start !== 'auto' || !navigator.geolocation || tabs.length < 2) return;
  if (Date.now() - manualAt < 30 * 60e3 || (!force && Date.now() - lastGeo < 5 * 60e3)) return;
  lastGeo = Date.now();
  navigator.geolocation.getCurrentPosition(p => {
    const id = nearestTab([p.coords.latitude, p.coords.longitude]);
    if (id && id !== curTab && Date.now() - manualAt > 30 * 60e3) {
      switchTab(id, true);
      toast(`📍 依你的位置切到「${tabs.find(t => t.id === id).name}」`);
    }
  }, () => { }, { timeout: 10000, maximumAge: 10 * 60e3, enableHighAccuracy: false });
}
let toastTimer = null;
function toast(msg) {
  const el = $('#toast'); el.textContent = msg; el.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, 3500);
}
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  // 離開超過 10 分鐘再回來：照「打開時顯示」的設定重新選分頁
  if (Date.now() - hiddenAt > 10 * 60e3) {
    if (cfg.start === 'nearby' && nearOn() && Date.now() - manualAt > 30 * 60e3) { near.posAt = 0; if (curTab !== NEAR) switchTab(NEAR, true); else refresh(); }
    else autoTab();
  }
});

/* ── 版本與更新通知 ─────────────────── */
function verCmp(a, b) { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); return 0; }
function showNews(since) {
  const list = CHANGELOG.filter(c => !since || verCmp(c.v, since) > 0);
  if (!list.length) return;
  $('#newsVer').textContent = 'v' + VERSION;
  $('#newsBody').innerHTML = list.map(c => `<section><h3>v${c.v}　${c.date}</h3><ul>${c.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul></section>`).join('');
  $('#dlgNews').showModal();
}
function checkVersion() {
  const seen = localStorage.getItem('bb.ver');
  localStorage.setItem('bb.ver', VERSION);
  if (seen === VERSION) return;
  if (!seen && FRESH_INSTALL) return;   // 全新安裝不用跳通知
  showNews(seen);
}
$('#cfgVer').innerHTML = `版本 v${VERSION}・<a href="#" id="cfgNews">更新紀錄</a>・<span id="cfgUsage"></span>`;
$('#cfgNews').onclick = e => { e.preventDefault(); $('#dlgSettings').close(); showNews(null); };

/* ── 開始 ─────────────────────────── */
keyBanner();
if (cfg.start === 'nearby' && nearOn()) curTab = NEAR;
if (curTab === NEAR && !nearOn()) curTab = tabs[0].id;
render();
tick();
setInterval(tick, 1000);
refresh();
autoTab(true);
setTimeout(backfillPos, 4000);
checkVersion();
