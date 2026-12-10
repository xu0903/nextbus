// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: deep-gray; icon-glyph: bus;

/*
 * 下一班 — iPhone 主畫面小工具（Scriptable）
 *
 * 第一次在 Scriptable 裡按 ▶︎ 執行：設定 TDX 金鑰、匯入清單。
 * 小工具的「Parameter」：空白＝附近的站牌（GPS）；填分頁名稱（例如 台中）＝那個分頁；填「自動」＝離你最近的分頁。
 * 資料：交通部 TDX。金鑰只存在這支手機的 Keychain。
 */

const VERSION = '1.3.0';   // 跟網頁版同一個版本號
const WEB_URL = 'https://xu0903.github.io/nextbus/';   // 點小工具會打開網頁版（沒架好也沒關係）
const API = 'https://tdx.transportdata.tw/api/basic';
const TOKEN_URL = 'https://tdx.transportdata.tw/auth/realms/TDXConnect/protocol/openid-connect/token';
const K = { id: 'nextbus.clientId', secret: 'nextbus.clientSecret', token: 'nextbus.token', list: 'nextbus.list' };

const BUS_STATUS = { 1: '尚未發車', 2: '交管不停靠', 3: '末班已過', 4: '今日未營運' };
const WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const AREA = { InterCity: '客運', 'City/Keelung': '基隆', 'City/Taipei': '台北', 'City/NewTaipei': '新北', 'City/Taoyuan': '桃園', 'City/Taichung': '台中', 'City/Tainan': '台南', 'City/Kaohsiung': '高雄' };
const METRO_SHORT = { TRTC: '北捷', NTMC: '新北', TYMC: '機捷', TMRT: '中捷', KRTC: '高捷', KLRT: '輕軌', NTDLRT: '淡海', NTALRT: '安坑' };
const LINE_COLOR = { 'TRTC.BL': '#0070bd', 'TRTC.BR': '#c48c31', 'TRTC.R': '#e3002c', 'TRTC.G': '#008659', 'TRTC.O': '#f8b61c', 'TRTC.Y': '#ffdb00',
  'NTMC.Y': '#ffdb00', 'TYMC.A': '#8246af', 'TMRT.G': '#8cc540', 'KRTC.R': '#e2211c', 'KRTC.O': '#faa73f', 'KLRT.C': '#7cbd52', 'NTDLRT.V': '#e4002b', 'NTALRT.K': '#c5a46a' };

// 雜誌風配色（深色模式自動切換）
const C = {
  bg: Color.dynamic(new Color('#f2efe8'), new Color('#1c211f')),
  text: Color.dynamic(new Color('#1c211f'), new Color('#f2efe8')),
  muted: Color.dynamic(new Color('#6f7166'), new Color('#a4a69a')),
  line: Color.dynamic(new Color('#1c211f', 0.14), new Color('#f2efe8', 0.16)),
  accent: new Color('#e5652a'),
};

const pad = n => String(n).padStart(2, '0');
const hhmm = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const ymd = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/* ── 儲存 ─────────────────────────── */
const kc = {
  get(k, d) { try { return Keychain.contains(k) ? JSON.parse(Keychain.get(k)) : d; } catch (e) { return d; } },
  set(k, v) { Keychain.set(k, JSON.stringify(v)); },
};
const fm = FileManager.local();
const cacheDir = fm.joinPath(fm.cacheDirectory(), 'nextbus');
if (!fm.fileExists(cacheDir)) fm.createDirectory(cacheDir, true);
async function cached(key, days, fn) {
  const p = fm.joinPath(cacheDir, key.replace(/[^\w.-]/g, '_') + '.json');
  if (fm.fileExists(p)) {
    try { const c = JSON.parse(fm.readString(p)); if (c.exp > Date.now()) return c.v; } catch (e) { }
  }
  const v = await fn();
  fm.writeString(p, JSON.stringify({ exp: Date.now() + days * 864e5, v }));
  return v;
}

/* ── TDX ─────────────────────────── */
async function getToken(force) {
  const id = kc.get(K.id, ''), secret = kc.get(K.secret, '');
  if (!id || !secret) return null;
  const t = kc.get(K.token, null);
  if (!force && t && t.id === id && t.exp > Date.now() + 60e3) return t.access;
  const r = new Request(TOKEN_URL);
  r.method = 'POST';
  r.headers = { 'content-type': 'application/x-www-form-urlencoded' };
  r.body = `grant_type=client_credentials&client_id=${encodeURIComponent(id)}&client_secret=${encodeURIComponent(secret)}`;
  const j = await r.loadJSON();
  if (!j.access_token) throw new Error('TDX 金鑰不正確');
  kc.set(K.token, { id, access: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 });
  return j.access_token;
}
// TDX 免費會員：每把金鑰每分鐘最多 5 次查詢，每月點數也有限。
// 主畫面上好幾個小工具共用這個額度，所以用共用檔案記錄最近的查詢時間：
// 所有小工具加起來每分鐘最多 PER_MIN 次，超過就不查，改用剛剛查到的資料。
const PER_MIN = 3;
const T0 = Date.now();
const callFile = fm.joinPath(cacheDir, 'calls.json');
const sleep = ms => new Promise(r => Timer.schedule(ms, false, r));
function readCalls() { try { return JSON.parse(fm.readString(callFile)); } catch (e) { return { t: [], block: 0 }; } }
function writeCalls(c) { try { fm.writeString(callFile, JSON.stringify(c)); } catch (e) { } }
let queue = Promise.resolve();
function api(path, params = {}) {
  const run = queue.then(() => apiNow(path, params));
  queue = run.catch(() => { });
  return run;
}
async function takeSlot() {
  for (;;) {
    const c = readCalls(), now = Date.now();
    c.t = (c.t || []).filter(x => now - x < 60e3);
    let wait = 0;
    if (c.block > now) wait = c.block - now;
    else if (c.t.length >= PER_MIN) wait = c.t[0] + 60e3 - now + 200;
    if (wait <= 0) { c.t.push(now); writeCalls(c); return; }
    if (Date.now() - T0 + wait > 12e3) throw new Error('額度用完，等一下');   // 小工具只有大約 30 秒能跑
    await sleep(wait + Math.floor(Math.random() * 300));
  }
}
async function apiNow(path, params) {
  const q = Object.entries({ ...params, $format: 'JSON' }).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  let refreshed = false;
  for (let attempt = 0; attempt < 2; attempt++) {
    await takeSlot();
    const token = await getToken(refreshed);
    const r = new Request(`${API}/${path}?${q}`);
    if (token) r.headers = { authorization: 'Bearer ' + token };
    let j; try { j = await r.loadJSON(); } catch (e) { j = null; }
    const st = r.response && r.response.statusCode;
    if (st === 401 && token && !refreshed) { refreshed = true; continue; }
    if (st === 429) { const c = readCalls(); c.block = Date.now() + 60e3; writeCalls(c); throw new Error('TDX 額度用完，等一下'); }
    if (st && st >= 400) throw new Error(`TDX 錯誤 ${st}`);
    return j;
  }
  throw new Error('TDX 沒有回應');
}

// 公車到站資料：同一區的站牌合併成一次查詢，結果存 2 分鐘給其他小工具共用
const etaFile = fm.joinPath(cacheDir, 'eta.json');
const ETA_FRESH = 2 * 60e3;
async function etaRows(area, uids) {
  let all = {}; try { all = JSON.parse(fm.readString(etaFile)); } catch (e) { }
  const now = Date.now(), c = all[area] || {};
  const missing = uids.filter(u => !c[u] || now - c[u].t > ETA_FRESH);
  if (missing.length) {
    for (let i = 0; i < missing.length; i += 40) {
      const part = missing.slice(i, i + 40);
      const rows = await api(`v2/Bus/EstimatedTimeOfArrival/${area}`, {
        $filter: part.map(u => `StopUID eq '${u}'`).join(' or '),
        $select: 'StopUID,Direction,RouteName,SubRouteName,EstimateTime,StopStatus,NextBusTime,DataTime',
      });
      const t = Date.now();
      for (const u of part) c[u] = { t, rows: [] };
      for (const r of rows || []) if (c[r.StopUID]) c[r.StopUID].rows.push(r);
    }
    for (const u of Object.keys(c)) if (now - c[u].t > 30 * 60e3) delete c[u];
    all[area] = c;
    try { fm.writeString(etaFile, JSON.stringify(all)); } catch (e) { }
  }
  return uids.flatMap(u => (c[u] && c[u].rows) || []);
}

// 上一次查到的結果：這次查不到時先拿來用，不直接顯示「查詢失敗」
const goodFile = fm.joinPath(cacheDir, 'lastgood.json');
function readGood() { try { return JSON.parse(fm.readString(goodFile)); } catch (e) { return {}; } }
function saveGood(out) {
  const g = readGood(), now = Date.now();
  for (const [id, r] of Object.entries(out)) if (!r.failed) g[id] = { t: now, r: { ...r, at: r.at ? r.at.getTime() : null } };
  for (const id of Object.keys(g)) if (now - g[id].t > 864e5) delete g[id];
  try { fm.writeString(goodFile, JSON.stringify(g)); } catch (e) { }
}
function fallback(id, msg) {
  const g = readGood()[id], now = Date.now();
  if (g && now - g.t < 60 * 60e3) {
    const r = { ...g.r, at: g.r.at ? new Date(g.r.at) : null, stale: true };
    if (!r.at || r.at.getTime() > now - 60e3) return { ...r, sub: `${hhmm(new Date(g.t))} 查的` };
  }
  return { word: '查詢失敗', sub: msg, failed: true };
}

/* ── 時間 ─────────────────────────── */
function timeToday(t, base) {
  const [h, m] = t.split(':').map(Number);
  const d = new Date(base); d.setHours(h < 3 ? h + 24 : h, m, 0, 0);
  return d;
}
function serviceDate() { const d = new Date(); if (d.getHours() < 3) d.setDate(d.getDate() - 1); d.setHours(12, 0, 0, 0); return d; }
const servesServiceDay = days => !!(days || {})[WEEK[serviceDate().getDay()]];

/* ── 各種資料 → { at: Date, word, sub, live } ───── */
async function busResults(list) {
  const { area, route } = list[0];
  const rows = await etaRows(area, [...new Set(list.map(i => i.stopUID))]);
  const now = Date.now(), out = {};
  for (const it of list) {
    let m = rows.filter(r => r.StopUID === it.stopUID && r.RouteName && r.RouteName.Zh_tw === route && (!it.only || (r.SubRouteName && r.SubRouteName.Zh_tw === it.only)));
    const same = m.filter(r => r.Direction === it.dir); if (same.length) m = same;
    const arr = m.filter(r => r.EstimateTime != null && (r.StopStatus === 0 || r.StopStatus == null)).map(r => {
      const dt = Date.parse(r.DataTime); const base = isNaN(dt) || dt > now ? now : dt;
      return base + r.EstimateTime * 1000;
    }).filter(x => x > now - 20e3).sort((a, b) => a - b);
    if (arr.length) out[it.id] = { at: new Date(arr[0]), sub: arr[1] ? `再下班 ${hhmm(new Date(arr[1]))}` : '', live: true };
    else if (m.length) {
      const r = m.find(x => x.NextBusTime) || m[0];
      const st = r.StopStatus == null ? 1 : r.StopStatus;
      out[it.id] = { word: BUS_STATUS[st] || '暫無資料', sub: r.NextBusTime ? `${hhmm(new Date(r.NextBusTime))} 發車` : '' };
    } else out[it.id] = { word: '暫無資料' };
  }
  return out;
}

async function metroResults(list) {
  const sys = list[0].sys, out = {};
  if (sys === 'TMRT') {
    const freq = await cached('m.TMRT.freq', 7, () => api('v2/Rail/Metro/Frequency/TMRT'));
    const f = freq.find(x => servesServiceDay(x.ServiceDay)) || freq[0];
    const now = new Date();
    const cur = now.getHours() < 3 ? `${now.getHours() + 24}:${pad(now.getMinutes())}` : hhmm(now);
    const h = f && (f.Headways || []).find(x => cur >= x.StartTime && cur < x.EndTime);
    for (const it of list) out[it.id] = h ? { word: `每 ${h.MinHeadwayMins === h.MaxHeadwayMins ? h.MinHeadwayMins : h.MinHeadwayMins + '–' + h.MaxHeadwayMins} 分`, sub: '表定班距' } : { word: '已收班' };
    return out;
  }
  let live = [];
  try { live = await api(`v2/Rail/Metro/LiveBoard/${sys}`, { $select: 'StationID,LineID,TripHeadSign,EstimateTime,ServiceStatus' }); } catch (e) { }
  const base = serviceDate(), now = Date.now();
  for (const it of list) {
    const tts = await cached(`m.${sys}.tt.${it.stationID}`, 7, () => api(`v2/Rail/Metro/StationTimeTable/${sys}`, { $filter: `StationID eq '${it.stationID}'` }));
    const deps = [];
    for (const t of tts) {
      if ((it.line && t.LineID !== it.line) || (it.dir >= 0 && t.Direction !== it.dir) || !servesServiceDay(t.ServiceDay)) continue;
      for (const x of t.Timetables || []) { const s = x.DepartureTime || x.ArrivalTime; if (s) { const d = timeToday(s, base).getTime(); if (d >= now - 30e3) deps.push(d); } }
    }
    deps.sort((a, b) => a - b);
    const lv = live.filter(l => l.StationID === it.stationID && (!it.line || !l.LineID || l.LineID === it.line) &&
      (it.dir < 0 || !(it.dests || []).length || it.dests.some(n => (l.TripHeadSign || '').includes(n))) && (l.ServiceStatus || 0) === 0)
      .sort((a, b) => a.EstimateTime - b.EstimateTime);
    if (lv.length && lv[0].EstimateTime === 0) out[it.id] = { word: '進站中', soon: true, sub: deps[1] ? `再下班 ${hhmm(new Date(deps[1]))}` : '' };
    else if (lv.length && lv[0].EstimateTime > 0) out[it.id] = { at: new Date(now + lv[0].EstimateTime * 60e3), sub: '即時', live: true };
    else if (deps.length) out[it.id] = { at: new Date(deps[0]), sub: `表定${deps[1] ? '・再下班 ' + hhmm(new Date(deps[1])) : ''}` };
    else out[it.id] = { word: '已收班' };
  }
  return out;
}

async function traResult(it) {
  const j = await cached(`tra.tt.${it.stationID}.${ymd()}`, 1, () => api(`v3/Rail/TRA/DailyStationTimetable/Today/Station/${it.stationID}`));
  let lb = null; try { lb = await api(`v3/Rail/TRA/StationLiveBoard/Station/${it.stationID}`); } catch (e) { }
  const delay = {}; for (const l of (lb && lb.StationLiveBoards) || []) delay[l.TrainNo] = l;
  const base = new Date(); base.setHours(12, 0, 0, 0);
  const now = Date.now(), deps = [];
  for (const st of j.StationTimetables || []) {
    if (it.dir >= 0 && st.Direction !== it.dir) continue;
    for (const t of st.TimeTables || []) {
      if (t.SuspendedFlag === 1 || t.DestinationStationID === it.stationID) continue;
      const lv = delay[t.TrainNo]; if (lv && lv.RunningStatus === 2) continue;
      const d = (lv && lv.DelayTime) || 0, time = t.DepartureTime || t.ArrivalTime;
      const at = timeToday(time, base).getTime() + d * 60e3;
      if (at >= now - 30e3) deps.push({ at, d, info: `${((t.TrainTypeName && t.TrainTypeName.Zh_tw) || '').replace(/\(.*$/, '')} 往${(t.DestinationStationName && t.DestinationStationName.Zh_tw) || ''}` });
    }
  }
  deps.sort((a, b) => a.at - b.at);
  return deps.length ? { at: new Date(deps[0].at), sub: `${deps[0].info}${deps[0].d ? ` 晚${deps[0].d}分` : ''}`, late: deps[0].d > 0 } : { word: '今日已無班次' };
}

async function thsrResult(it) {
  const rows = await cached(`thsr.tt.${it.stationID}.${ymd()}`, 1, () => api(`v2/Rail/THSR/DailyTimetable/Station/${it.stationID}/${ymd()}`));
  const base = new Date(); base.setHours(12, 0, 0, 0);
  const now = Date.now();
  const deps = rows.filter(t => t.Direction === it.dir).map(t => ({ at: timeToday((t.DepartureTime || '').slice(0, 5), base).getTime(), no: t.TrainNo }))
    .filter(x => x.at >= now - 30e3).sort((a, b) => a.at - b.at);
  return deps.length ? { at: new Date(deps[0].at), sub: `${deps[0].no} 次・表定` } : { word: '今日已無班次' };
}

async function bikeResults(list) {
  const rows = await api(`v2/Bike/Availability/City/${list[0].city}`, {
    $filter: list.map(i => `StationUID eq '${i.stationID}'`).join(' or '),
    $select: 'StationUID,ServiceStatus,AvailableRentBikes,AvailableReturnBikes',
  });
  const out = {};
  for (const it of list) {
    const r = rows.find(x => x.StationUID === it.stationID);
    out[it.id] = !r ? { word: '暫無資料' } : r.ServiceStatus !== 1 ? { word: '暫停營運' } : { word: `借 ${r.AvailableRentBikes}`, sub: `還 ${r.AvailableReturnBikes}`, dim: r.AvailableRentBikes === 0 };
  }
  return out;
}

// 站牌：經過的所有路線，最快到的排前面
async function stopResult(it) {
  const now = Date.now(), per = {};
  for (const g of it.groups) {
    const rows = await etaRows(g.area, g.uids);
    for (const r of rows) {
      const route = (r.RouteName && r.RouteName.Zh_tw) || '', sub = (r.SubRouteName && r.SubRouteName.Zh_tw) || '';
      const name = sub && sub.startsWith(route) && sub.length - route.length <= 2 ? sub : route;
      if (r.EstimateTime == null || !(r.StopStatus === 0 || r.StopStatus == null)) { per[name] = per[name] || null; continue; }
      const dt = Date.parse(r.DataTime); const base = isNaN(dt) || dt > now ? now : dt;
      const at = base + r.EstimateTime * 1000;
      if (at > now - 20e3 && (!per[name] || at < per[name])) per[name] = at;
    }
  }
  const list = Object.entries(per).filter(e => e[1]).sort((a, b) => a[1] - b[1]);
  if (!list.length) return { word: '暫無車', sub: Object.keys(per).join('、') };
  const m = at => Math.max(0, Math.floor((at - now) / 60e3));
  return { at: new Date(list[0][1]), route: list[0][0], sub: list.slice(1, 4).map(e => `${e[0]} ${m(e[1])}分`).join('・') };
}

async function loadResults(list) {
  const out = {}, jobs = [];
  const group = (arr, key) => { const g = {}; for (const it of arr) (g[key(it)] = g[key(it)] || []).push(it); return Object.values(g); };
  const run = async (arr, fn) => { try { Object.assign(out, await fn(arr)); } catch (e) { for (const it of arr) out[it.id] = fallback(it.id, String(e.message || e).slice(0, 16)); } };
  // 先把同一區所有站牌一次查好（放進共用快取），下面各項目再從快取拿
  const need = {};
  for (const it of list) {
    if (it.type === 'bus') (need[it.area] = need[it.area] || new Set()).add(it.stopUID);
    if (it.type === 'stop') for (const g of it.groups) for (const u of g.uids) (need[g.area] = need[g.area] || new Set()).add(u);
  }
  for (const [area, set] of Object.entries(need)) { try { await etaRows(area, [...set]); } catch (e) { } }
  for (const g of group(list.filter(i => i.type === 'bus'), i => i.area + '|' + i.route)) jobs.push(run(g, busResults));
  for (const g of group(list.filter(i => i.type === 'metro'), i => i.sys)) jobs.push(run(g, metroResults));
  for (const it of list.filter(i => i.type === 'tra')) jobs.push(run([it], async a => ({ [a[0].id]: await traResult(a[0]) })));
  for (const it of list.filter(i => i.type === 'thsr')) jobs.push(run([it], async a => ({ [a[0].id]: await thsrResult(a[0]) })));
  for (const g of group(list.filter(i => i.type === 'bike'), i => i.city)) jobs.push(run(g, bikeResults));
  for (const it of list.filter(i => i.type === 'stop')) jobs.push(run([it], async a => ({ [a[0].id]: await stopResult(a[0]) })));
  await Promise.all(jobs);
  saveGood(out);
  return out;
}

/* ── 小工具畫面 ─────────────────────── */
function badgeOf(it) {
  if (it.near) return { t: it.near.dist < 1000 ? `${Math.round(it.near.dist)}m` : `${(it.near.dist / 1000).toFixed(1)}km`, s: `走 ${Math.max(1, Math.round(it.near.dist / 75))} 分` };
  if (it.type === 'bus') return { t: it.only || it.route, s: AREA[it.area] || '公車' };
  if (it.type === 'metro') return { t: it.stationID, s: METRO_SHORT[it.sys] || it.sys, color: LINE_COLOR[`${it.sys}.${it.line}`] };
  if (it.type === 'tra') return { t: '台鐵', s: 'TRA' };
  if (it.type === 'thsr') return { t: '高鐵', s: 'THSR' };
  if (it.type === 'bike') return { t: 'YB', s: 'YouBike' };
  if (it.type === 'stop') return { t: '站牌', s: '所有路線' };
  return { t: '', s: '' };
}

function buildWidget(tabName, list, res, err) {
  const fam = config.widgetFamily || 'large';
  const max = { small: 3, medium: 3, large: 7, extraLarge: 7 }[fam] || 3;
  const compact = fam === 'small';
  const w = new ListWidget();
  w.backgroundColor = C.bg;
  w.setPadding(compact ? 12 : 14, 14, compact ? 10 : 12, 14);
  w.url = WEB_URL;
  w.refreshAfterDate = new Date(Date.now() + 10 * 60e3);   // 省 TDX 額度：最快 10 分鐘更新一次

  const head = w.addStack(); head.centerAlignContent();
  const h1 = head.addText('下一班'); h1.font = new Font('Georgia-Bold', compact ? 14 : 16); h1.textColor = C.text;
  head.addSpacer(6);
  const tn = head.addText(tabName || ''); tn.font = Font.semiboldSystemFont(compact ? 11 : 12); tn.textColor = C.accent;
  head.addSpacer();
  const up = head.addText(`${hhmm(new Date())}・v${VERSION}`); up.font = Font.systemFont(10); up.textColor = C.muted;
  w.addSpacer(compact ? 4 : 6);

  if (err) {
    const t = w.addText(err); t.font = Font.systemFont(12); t.textColor = C.muted;
    w.addSpacer(); return w;
  }
  if (!list.length) {
    const t = w.addText('這個分頁沒有項目。在 Scriptable 執行一次這個腳本，選「匯入清單」。'); t.font = Font.systemFont(12); t.textColor = C.muted;
    w.addSpacer(); return w;
  }

  list.slice(0, max).forEach((it, i) => {
    if (i) { const hr = w.addStack(); hr.size = new Size(0, 0.5); hr.backgroundColor = C.line; hr.addSpacer(); w.addSpacer(compact ? 3 : 4); }
    const r = res[it.id] || { word: '…' };
    const row = w.addStack(); row.centerAlignContent();

    const b = badgeOf(it);
    if (!compact) {
      const bs = row.addStack(); bs.layoutVertically(); bs.size = new Size(54, 0);
      const bt = bs.addText(b.t); bt.font = new Font('Georgia-Bold', b.t.length > 4 ? 13 : 16); bt.textColor = b.color ? new Color(b.color) : C.text; bt.lineLimit = 1;
      const bl = bs.addText(b.s); bl.font = Font.mediumSystemFont(8.5); bl.textColor = C.muted;
      row.addSpacer(6);
    }
    const mid = row.addStack(); mid.layoutVertically();
    const name = mid.addText(compact ? `${b.t} ${it.nick || it.stopName || it.stationName}` : (it.nick ? `${it.nick}・` : '') + (it.stopName || it.stationName));
    name.font = Font.semiboldSystemFont(compact ? 11 : 13); name.textColor = C.text; name.lineLimit = 1;
    if (!compact) { const tw = mid.addText(it.toward || ''); tw.font = Font.systemFont(10); tw.textColor = C.muted; tw.lineLimit = 1; }
    row.addSpacer();

    const right = row.addStack(); right.layoutVertically();
    const ra = right.addStack(); ra.addSpacer();
    if (r.at) {
      const mins = (r.at.getTime() - Date.now()) / 60e3;
      if (mins < 1) { const t = ra.addText('進站中'); t.font = Font.boldSystemFont(compact ? 13 : 15); t.textColor = C.accent; }
      else if (mins >= 90) { const t = ra.addText(hhmm(r.at)); t.font = new Font('Georgia-Bold', compact ? 15 : 18); t.textColor = C.text; }
      else {
        // 大字放「幾點到」：小工具每 5–15 分鐘才更新，時刻不會過期；分鐘數放小字
        const t = ra.addText(hhmm(r.at)); t.font = new Font('Georgia-Bold', compact ? 15 : 18);
        t.textColor = mins <= 3 || r.late ? C.accent : C.text;
      }
    } else {
      const t = ra.addText(r.word || ''); t.font = Font.boldSystemFont(compact ? 12 : 14); t.textColor = r.soon ? C.accent : (r.dim ? C.muted : C.text); t.lineLimit = 1;
    }
    if (!compact) {
      const rb = right.addStack(); rb.addSpacer();
      const mins = r.at ? Math.floor((r.at.getTime() - Date.now()) / 60e3) : null;
      const left = mins != null && mins >= 1 && mins < 90 ? `約 ${mins} 分` : '';
      const sub = r.route ? `${r.route}${left ? ' ' + left : ' 先到'}${r.sub ? '・' + r.sub : ''}` : [left, r.sub].filter(Boolean).join('・');
      const t = rb.addText(sub); t.font = Font.systemFont(9.5); t.textColor = r.late ? C.accent : C.muted; t.lineLimit = 1;
    }
    w.addSpacer(compact ? 3 : 4);
  });
  w.addSpacer();
  return w;
}

/* ── 設定（在 Scriptable App 裡執行時） ───── */
async function setup() {
  const data = kc.get(K.list, null);
  const a = new Alert();
  a.title = `下一班 小工具 v${VERSION}`;
  a.message = `金鑰：${kc.get(K.id, '') ? '已設定' : '還沒設定'}\n清單：${data ? `${data.tabs.length} 個分頁、${data.items.length} 個項目` : '還沒匯入'}`;
  a.addAction('設定 TDX 金鑰');
  a.addAction('匯入清單（先在網頁版／電腦版複製備份）');
  a.addAction('預覽：大');
  a.addAction('預覽：中');
  a.addAction('預覽：小');
  a.addCancelAction('結束');
  const i = await a.presentSheet();
  if (i === 0) {
    const k = new Alert(); k.title = 'TDX 金鑰';
    k.message = '在 TDX「會員中心 → 資料服務 → API 金鑰」複製。';
    k.addTextField('Client Id', kc.get(K.id, ''));
    k.addSecureTextField('Client Secret', kc.get(K.secret, ''));
    k.addAction('儲存'); k.addCancelAction('取消');
    if ((await k.present()) === 0) {
      kc.set(K.id, k.textFieldValue(0).trim()); kc.set(K.secret, k.textFieldValue(1).trim());
      if (Keychain.contains(K.token)) Keychain.remove(K.token);
      try { await getToken(true); await notice('金鑰可以用 ✓'); } catch (e) { await notice('金鑰測試失敗：' + e.message); }
    }
    return setup();
  }
  if (i === 1) {
    const k = new Alert(); k.title = '匯入清單';
    k.message = '在電腦版或網頁版按「設定 → 備份／搬到另一台裝置 → 複製」，傳到手機後拷貝，再回來按「從剪貼簿匯入」。';
    k.addAction('從剪貼簿匯入'); k.addCancelAction('取消');
    if ((await k.present()) === 0) {
      try {
        let v = JSON.parse(Pasteboard.paste() || ''), tabs;
        if (Array.isArray(v)) { tabs = [{ id: 't', name: '全部' }]; v.forEach(x => x.tab = 't'); }
        else { tabs = v.tabs; v = v.items; }
        if (!Array.isArray(v) || !Array.isArray(tabs) || !tabs.length) throw new Error();
        for (const it of v) {
          if (it.type === 'trtc') { it.type = 'metro'; it.sys = 'TRTC'; }
          if (it.type === 'tmrt') { it.type = 'metro'; it.sys = 'TMRT'; it.line = 'G'; }
        }
        kc.set(K.list, { tabs, items: v });
        const noPos = v.filter(x => !x.pos).length;
        await notice(`已匯入 ${tabs.length} 個分頁、${v.length} 個項目。\n分頁：${tabs.map(t => t.name).join('、')}` +
          (noPos ? `\n\n有 ${noPos} 個項目還沒有座標，「依位置切分頁」會不準：在網頁版打開一次，等幾秒，再重新複製備份匯入。` : ''));
        // 先要一次定位權限，小工具才能依位置切分頁
        try { await Location.current(); } catch (e) { }
      } catch (e) { await notice('剪貼簿裡不是備份文字，請重新複製。'); }
    }
    return setup();
  }
  if (i >= 2 && i <= 4) {
    try { await Location.current(); } catch (e) { }
    const fam = ['large', 'medium', 'small'][i - 2];
    const w = await makeWidget(fam);
    if (fam === 'large') await w.presentLarge(); else if (fam === 'medium') await w.presentMedium(); else await w.presentSmall();
    return setup();
  }
}
function distM(a, b) {
  const R = 6371e3, r = Math.PI / 180, dLat = (b[0] - a[0]) * r, dLon = (b[1] - a[1]) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
async function nearestTab(data) {
  if (data.tabs.length < 2 || !data.items.some(i => i.pos)) return null;
  try {
    Location.setAccuracyToThreeKilometers();
    const p = await Location.current();
    const me = [p.latitude, p.longitude];
    let best = null, bd = Infinity;
    for (const it of data.items) if (it.pos) { const d = distM(me, it.pos); if (d < bd) { bd = d; best = it.tab; } }
    return data.tabs.find(t => t.id === best) || null;
  } catch (e) { return null; }
}
/* ── 附近站牌 ─────────────────────── */
const BEARING = { E: '東行', W: '西行', S: '南行', N: '北行', SE: '東南行', SW: '西南行', NE: '東北行', NW: '西北行' };
const CITY_BOX = {
  Keelung: [25.05, 25.21, 121.62, 121.83], Taipei: [24.96, 25.22, 121.45, 121.67], NewTaipei: [24.67, 25.30, 121.28, 122.01],
  Taoyuan: [24.59, 25.12, 120.98, 121.47], Hsinchu: [24.71, 24.86, 120.88, 121.03], HsinchuCounty: [24.43, 24.95, 120.90, 121.43],
  MiaoliCounty: [24.25, 24.75, 120.60, 121.27], Taichung: [23.99, 24.45, 120.46, 121.46], ChanghuaCounty: [23.78, 24.21, 120.23, 120.70],
  NantouCounty: [23.43, 24.26, 120.60, 121.35], YunlinCounty: [23.49, 23.84, 120.10, 120.73], Chiayi: [23.44, 23.52, 120.40, 120.50],
  ChiayiCounty: [23.22, 23.65, 120.10, 120.95], Tainan: [22.88, 23.42, 120.02, 120.66], Kaohsiung: [22.46, 23.48, 120.17, 121.05],
  PingtungCounty: [21.89, 22.88, 120.42, 120.91], YilanCounty: [24.30, 24.99, 121.30, 122.00], HualienCounty: [23.10, 24.40, 121.20, 121.72],
  TaitungCounty: [21.95, 23.45, 120.73, 121.57], KinmenCounty: [24.38, 24.53, 118.20, 118.50], PenghuCounty: [23.18, 23.80, 119.30, 119.75],
};
async function nearbyItems(max) {
  Location.setAccuracyToHundredMeters();
  let p; try { p = await Location.current(); } catch (e) { const x = new Error('抓不到位置'); x.loc = true; throw x; }
  const me = [p.latitude, p.longitude];
  // 150 公尺內查過的就直接用，不再查站牌（省額度）
  const idxFile = fm.joinPath(cacheDir, 'nearidx.json');
  let idx = []; try { idx = JSON.parse(fm.readString(idxFile)); } catch (e) { }
  idx = idx.filter(x => Date.now() - x.t < 3 * 864e5);
  const hit = idx.find(x => distM(x.c, me) < 150);
  const key = hit ? hit.key : `near.${me[0].toFixed(4)}.${me[1].toFixed(4)}`;
  const clusters = await cached(key, 3, async () => {
    const areas = Object.entries(CITY_BOX).filter(([, b]) => me[0] >= b[0] && me[0] <= b[1] && me[1] >= b[2] && me[1] <= b[3]).map(([c]) => 'City/' + c);
    areas.push('InterCity');
    let all = [];
    for (const radius of [400, 900]) {
      const lists = await Promise.all(areas.map(a => api(`v2/Bus/Station/${a}`, {
        $spatialFilter: `nearby(${me[0]},${me[1]},${radius})`, $select: 'StationUID,StationName,StationPosition,Bearing,Stops',
      }).then(rows => rows.map(s => ({ area: a, s })))));   // 查詢失敗就整個丟錯，不要把「沒有站牌」存起來
      all = all.concat(...lists);
      if (all.some(x => (x.s.Stops || []).length)) break;
    }
    const out = [];
    for (const { area, s } of all) {
      if (!s.StationPosition || !(s.Stops || []).length) continue;
      const x = { name: (s.StationName && s.StationName.Zh_tw) || '', pos: [s.StationPosition.PositionLat, s.StationPosition.PositionLon], bearing: BEARING[s.Bearing] || '',
        uids: [...new Set(s.Stops.map(t => t.StopUID))], routes: s.Stops.map(t => (t.RouteName && t.RouteName.Zh_tw) || '') };
      const c = out.find(c => distM(c.pos, x.pos) < 60 && (!c.bearing || !x.bearing || c.bearing === x.bearing) && (c.name.slice(0, 2) === x.name.slice(0, 2) || distM(c.pos, x.pos) < 25));
      if (c) {
        const g = c.groups.find(g => g.area === area);
        if (g) g.uids = [...new Set(g.uids.concat(x.uids))]; else c.groups.push({ area, uids: x.uids });
        c.routes = [...new Set(c.routes.concat(x.routes))];
      } else out.push({ name: x.name, pos: x.pos, bearing: x.bearing, groups: [{ area, uids: x.uids }], routes: [...new Set(x.routes)] });
    }
    return out;
  });
  if (!hit) { idx.push({ c: me, key, t: Date.now() }); try { fm.writeString(idxFile, JSON.stringify(idx.slice(-50))); } catch (e) { } }
  return clusters.map((c, i) => ({ id: 'n:' + c.groups.map(g => g.uids.join(',')).join('|'), type: 'stop', groups: c.groups, stationName: c.name,
    toward: (c.bearing ? c.bearing + '・' : '') + c.routes.join('、'), near: { dist: distM(me, c.pos) } }))
    .sort((a, b) => a.near.dist - b.near.dist).slice(0, max);
}

async function notice(msg) { const n = new Alert(); n.message = msg; n.addAction('好'); await n.present(); }

async function makeWidget(famOverride) {
  if (famOverride) config.widgetFamily = config.widgetFamily || famOverride;
  const data = kc.get(K.list, null) || { tabs: [], items: [] };
  const want = (args.widgetParameter || '').trim();
  const max = { small: 3, medium: 3, large: 7, extraLarge: 7 }[config.widgetFamily || famOverride] || 7;
  // Parameter 空白或「附近」：用 GPS 找最近的站牌
  if (!want || want === '附近') {
    if (!kc.get(K.id, '')) return buildWidget('📍 附近', [], {}, '還沒設定 TDX 金鑰：在 Scriptable 執行一次這個腳本。');
    try {
      const list = await nearbyItems(max);
      if (!list.length) return buildWidget('📍 附近', [], {}, '附近 900 公尺內找不到公車站牌。');
      return buildWidget('📍 附近', list, await loadResults(list), '');
    } catch (e) {
      if (!e.loc) return buildWidget('📍 附近', [], {}, '找附近站牌時被 TDX 擋了（額度用完），等幾分鐘會自己更新。');
      return buildWidget('📍 附近', [], {}, '抓不到位置：請在 iPhone 設定 → Scriptable → 位置，選「使用 App 期間」或「永遠」。'); }
  }
  if (!data.tabs.length) return buildWidget('', [], {}, '在 Scriptable 執行一次這個腳本，設定金鑰並匯入清單。');
  let tab = data.tabs.find(t => t.name === want);
  if (!tab) tab = (await nearestTab(data)) || data.tabs[0];   // 「自動」或找不到名稱：依目前位置選最近的分頁
  const list = data.items.filter(it => it.tab === tab.id && !it.hidden);
  let res = {}, err = '';
  if (!kc.get(K.id, '')) err = '還沒設定 TDX 金鑰：在 Scriptable 執行一次這個腳本。';
  else { try { res = await loadResults(list.slice(0, max)); } catch (e) { err = '更新失敗：' + e.message; } }
  return buildWidget(tab.name, list, res, err);
}

if (config.runsInWidget) {
  await sleep(Math.floor(Math.random() * 2000));   // 好幾個小工具同時更新時，錯開起跑
  Script.setWidget(await makeWidget());
} else {
  await setup();
}
Script.complete();
