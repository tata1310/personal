// Dữ liệu: bản trên máy (IndexedDB) là bản để đọc và ghi, Supabase để các máy gặp nhau.
import { URL as API, KEY } from './config.js';
import { createClient } from './vendor.js';

export const rows = new Map();
const meta = { since: 0, user: '' };
export const status = { err: '', at: 0, busy: false, rejected: new Map() };
export const sb = createClient(API, KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, flowType: 'pkce' } });

/* ---------- Trộn ---------- */
const canon = v => JSON.stringify(v ?? null, (k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a < b ? -1 : 1)) : x);
const same = (a, b) => canon(a) === canon(b);
const content = r => r && { day: r.day ?? null, data: r.data, source: r.source, status: r.status, deleted: !!r.deleted };
// Mỗi lần ghi là một dòng mới, không sửa dòng cũ, nên nhớ kết quả so sánh được. Không nhớ thì gõ mỗi chữ phải so lại cả sổ.
const checked = new WeakMap();
export const dirty = r => { let d = checked.get(r); if (d === undefined) checked.set(r, d = !r.base || !same(content(r), content(r.base))); return d; };
const TEXT = ['body', 'quotes', 'idea'];
// Hai máy cùng sửa một đoạn chữ: giữ cả hai, không bỏ câu nào.
const both = (mine, theirs) => mine.includes(theirs) ? mine : theirs.includes(mine) ? theirs : `${theirs}\n\n---\n\nBản ghi trên máy khác:\n\n${mine}`;
export function merge(base, mine, theirs) {
  const b = content(base) || { data: {} }, m = content(mine), t = content(theirs), data = {};
  for (const k of new Set([...Object.keys(m.data), ...Object.keys(t.data)])) {
    const x = same(b.data[k], m.data[k]) ? t.data[k] : same(b.data[k], t.data[k]) ? m.data[k]
      : TEXT.includes(k) && m.data[k] && t.data[k] ? both(m.data[k], t.data[k]) : m.data[k];
    if (x !== undefined) data[k] = x;
  }
  const pick = k => same(b[k], m[k]) ? t[k] : m[k];
  let deleted = pick('deleted');
  // Một máy xóa, máy kia vừa sửa: giữ lại phần vừa sửa.
  if (deleted && m.deleted !== t.deleted && !same(b.data, (m.deleted ? t : m).data)) deleted = false;
  return { ...theirs, day: pick('day'), data, source: pick('source'), status: pick('status'), deleted };
}

/* ---------- Trên máy ---------- */
let db;
const chan = 'BroadcastChannel' in self ? new BroadcastChannel('planner') : null;
const listeners = new Set();
export const onChange = f => listeners.add(f);
const emit = why => listeners.forEach(f => f(why));
const persist = (list, m) => new Promise((ok, no) => {
  const t = db.transaction(['rows', 'meta'], 'readwrite');
  for (const r of list) t.objectStore('rows').put(r);
  if (m) t.objectStore('meta').put({ ...meta }, 'meta');
  t.oncomplete = ok; t.onerror = t.onabort = () => no(t.error);
});
export async function open() {
  db = await new Promise((ok, no) => {
    const q = indexedDB.open('planner-2027', 1);
    q.onupgradeneeded = () => { q.result.createObjectStore('rows', { keyPath: 'id' }); q.result.createObjectStore('meta'); };
    q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error);
  });
  const read = (s, f) => new Promise((ok, no) => { const q = f(db.transaction(s).objectStore(s)); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
  for (const r of await read('rows', s => s.getAll())) rows.set(r.id, r);
  Object.assign(meta, await read('meta', s => s.get('meta')));
  navigator.storage?.persist?.();
  if (chan) chan.onmessage = e => { if (e.data === 'out') return location.reload(); e.data.forEach(r => rows.set(r.id, r)); emit('sync'); };
}
export const get = id => { const r = rows.get(id); return r && !r.deleted ? r : undefined; };
export const list = kind => [...rows.values()].filter(r => r.kind === kind && !r.deleted);
export const user = () => meta.user;

// Ghi một dòng: data được trộn vào dữ liệu đang có.
export function put(id, data, more = {}) {
  const old = rows.get(id), kind = id.slice(0, id.indexOf(':'));
  const r = { id, kind, day: null, status: 'final', rev: 0, base: null, ...old, source: 'tata', deleted: false, ...more, data: { ...old?.data, ...data } };
  rows.set(id, r);
  persist([r]).catch(() => { status.err = 'Máy hết chỗ lưu, phần vừa ghi có thể mất. Dọn bớt bộ nhớ rồi ghi lại'; emit('status'); });
  chan?.postMessage([r]);
  later();
  return r;
}
export const remove = id => put(id, {}, { deleted: true });

/* ---------- Đồng bộ ---------- */
let timer, running, again, composing = false;
addEventListener('compositionstart', () => composing = true); addEventListener('compositionend', () => composing = false);
const later = (ms = 1500) => { clearTimeout(timer); timer = setTimeout(sync, ms); emit('status'); };
export const pending = () => [...rows.values()].filter(dirty).length;
export function sync() {
  clearTimeout(timer);
  if (running) { again = true; return running; }
  return running = run().finally(() => { running = null; if (again) { again = false; later(300); } });
}
async function run() {
  if (!meta.user) return;
  status.busy = true;
  try {
    const { data: { session }, error: gone } = await sb.auth.getSession();
    if (!session) { status.err = navigator.onLine && !/fetch|network|load failed/i.test(gone?.message) ? 'Cần đăng nhập lại' : 'Đang mất mạng'; return; }
    for (let turn = 0; turn < 50; turn++) {
      const sent = new Map([...rows.values()].filter(r => dirty(r) && status.rejected.get(r.id) !== canon(content(r))).slice(0, 200).map(r => [r.id, r]));
      if (turn && !sent.size) break;
      const { data, error } = await sb.rpc('sync', { p_since: meta.since, p_rows: [...sent.values()].map(({ base, ...r }) => ({ ...r, rev: base?.rev ?? 0 })) });
      if (error) throw error;
      while (composing) await new Promise(ok => setTimeout(ok, 200));   // đang gõ dở dấu tiếng Việt thì chờ
      const changed = [];
      for (const s of data.rows) {
        const mine = rows.get(s.id), was = sent.get(s.id);
        if (mine?.base?.rev >= s.rev) continue;
        // Máy chủ nhận đúng bản vừa gửi thì phần khác nhau chỉ là chữ gõ thêm trong lúc chờ.
        const accepted = was && same(content(was), content(s));
        if (accepted) status.rejected.delete(s.id);
        const next = !mine ? s : accepted ? { ...mine, rev: s.rev } : dirty(mine) ? merge(mine.base, mine, s) : s;
        const r = { ...next, base: s };
        rows.set(r.id, r); changed.push(r);
      }
      for (const x of data.rejected) { const r = sent.get(x.id); if (r) status.rejected.set(x.id, canon(content(r))); console.warn('rejected', x); }
      meta.since = data.rev;
      await persist(changed, true);
      if (changed.length) { chan?.postMessage(changed); emit('sync'); }
    }
    status.err = status.rejected.size ? `${status.rejected.size} mục chưa đồng bộ được` : ''; status.at = Date.now();
  } catch (e) {
    console.warn('sync', e);
    status.err = !navigator.onLine || /fetch|network|load failed/i.test(e.message) ? 'Đang mất mạng' : e.code === '42501' ? 'Tài khoản này không phải chủ sổ' : 'Chưa đồng bộ được';
  } finally { status.busy = false; emit('status'); }
}
export function watch() {
  document.addEventListener('visibilitychange', () => document.hidden ? pending() && sync() : sync());
  addEventListener('online', () => sync());
  setInterval(() => { if (!document.hidden) sync(); }, 60000);
  sync();
}

/* ---------- Tài khoản ---------- */
export async function login(email, password) {
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) return /fetch|network|load failed/i.test(error.message) ? 'Đang mất mạng. Lần đầu đăng nhập cần có mạng.' : error.status === 400 ? 'Email hoặc mật khẩu chưa đúng.' : 'Chưa đăng nhập được, thử lại sau ít phút.';
  return enter(data);
}
// Google: rời trang sang Google, xong quay về kèm ?code.
export async function google() {
  if (!navigator.onLine) return 'Đang mất mạng. Lần đầu đăng nhập cần có mạng.';
  const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + '/', queryParams: { prompt: 'select_account' } } });
  return error && 'Chưa mở được trang Google, thử lại sau ít phút.';
}
export async function back() {
  const q = new URLSearchParams(location.search), code = q.get('code'), no = q.get('error');
  if (!code && !no) return;
  history.replaceState(null, '', location.pathname + location.hash);
  if (meta.user) return;
  if (no) return /signup|sign up/i.test(q.get('error_description')) ? 'Tài khoản Google này không phải chủ sổ.' : 'Chưa đăng nhập bằng Google được, thử lại nhé.';
  const { data, error } = await sb.auth.exchangeCodeForSession(code);
  return error ? 'Chưa đăng nhập bằng Google được, thử lại nhé.' : enter(data);
}
async function enter(data) {
  if (meta.user && meta.user !== data.user.id) { await sb.auth.signOut({ scope: 'local' }); return 'Máy này đang giữ sổ của tài khoản khác. Đăng xuất tài khoản đó trước.'; }
  meta.user = data.user.id;
  await persist([], true);
  await sync();
  if (status.err === 'Tài khoản này không phải chủ sổ') { meta.user = ''; await persist([], true); await sb.auth.signOut({ scope: 'local' }); return status.err + '.'; }
}
// Chỉ dọn máy khi mọi thứ đã lên mây.
export async function logout() {
  await sync();
  if (status.err || pending()) return 'Chưa đồng bộ xong nên chưa đăng xuất. Thử lại khi có mạng.';
  await sb.auth.signOut({ scope: 'local' });
  await new Promise((ok, no) => { const t = db.transaction(['rows', 'meta'], 'readwrite'); t.objectStore('rows').clear(); t.objectStore('meta').clear(); t.oncomplete = ok; t.onerror = () => no(t.error); });
  chan?.postMessage('out');
  location.reload();
}
