// Chạy: xem README, mục Kiểm thử. Dùng Postgres thật để thử đúng luật khóa, chỉ giả phần đăng nhập.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const need = createRequire(new URL('../tools/', import.meta.url)), pg = need('pg');
const { chromium } = createRequire(import.meta.url)('playwright');
const root = new URL('../', import.meta.url).pathname, base = process.env.PG || 'postgres://postgres@localhost:5499/', SHOTS = process.env.SHOTS;
const ME = 'tata@example.com';
let db, web, browser, url, build = 'a';

before(async () => {
  const admin = new pg.Client(base + 'postgres'); await admin.connect();
  await admin.query('drop database if exists planner_test'); await admin.query('create database planner_test'); await admin.end();
  db = new pg.Pool({ connectionString: base + 'planner_test', max: 4 });
  for (const f of ['tests/setup.sql', ...fs.readdirSync(root + 'supabase/migrations').sort().map(f => 'supabase/migrations/' + f)]) await db.query(fs.readFileSync(root + f, 'utf8'));
  await db.query('insert into private.owner (email) values ($1)', [ME]);
  const headers = JSON.parse(fs.readFileSync(root + 'vercel.json')).headers[0].headers, type = { js: 'text/javascript', css: 'text/css', html: 'text/html', woff2: 'font/woff2', png: 'image/png' };
  web = http.createServer((q, r) => { const f = root + (q.url.slice(1).split('?')[0] || 'index.html'); if (!fs.existsSync(f)) { r.statusCode = 404; return r.end(); } for (const h of headers) r.setHeader(h.key, h.value); r.setHeader('etag', build); r.setHeader('content-type', type[f.split('.').pop()] || 'application/json'); r.end(fs.readFileSync(f)); }).listen(0);
  url = `http://localhost:${web.address().port}/`;
  browser = await chromium.launch();
});
after(async () => { await browser.close(); web.close(); await db.end(); });

async function as(claims, role, sql, args) {
  const c = await db.connect();
  try { await c.query('begin'); await c.query(`set local role ${role}`); await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]); const r = await c.query(sql, args); await c.query('commit'); return r.rows; }
  catch (e) { await c.query('rollback'); throw e; } finally { c.release(); }
}
const call = (claims, since, rows) => as(claims, 'authenticated', 'select public.sync($1, $2) as r', [since, JSON.stringify(rows)]).then(r => r[0].r);
const own = { email: ME, sub: 'u1' };
const row = (id, data, x = {}) => ({ id, kind: id.split(':')[0], day: null, data, source: 'tata', status: 'final', deleted: false, rev: 0, ...x });

async function device(opt = {}) {
  const c = await browser.newContext({ viewport: { width: 1180, height: 820 }, ...opt }), p = await c.newPage(), d = { c, p, online: true, drop: false, errors: [] };
  p.setDefaultTimeout(8000); p.on('pageerror', e => d.errors.push(e.message)); p.on('console', m => { if (/Content Security|rejected/.test(m.text())) d.errors.push(m.text()); });
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  await c.route('https://*.supabase.co/**', async r => {
    const q = r.request(); if (!d.online) return r.abort();
    if (q.method() === 'OPTIONS') return r.fulfill({ status: 200, headers: cors });
    const json = (status, b) => r.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(b) });
    if (q.url().includes('/auth/v1/token')) {
      const b = q.postDataJSON(); if (b.password && b.password !== 'dung') return json(400, { code: 'invalid_credentials', msg: 'Invalid login credentials' });
      const e = x => Buffer.from(JSON.stringify(x)).toString('base64url'), email = b.email || ME;
      return json(200, { access_token: `${e({ alg: 'HS256', typ: 'JWT' })}.${e({ sub: email, email, exp: Date.now() / 1000 + 3600 | 0 })}.c2ln`, token_type: 'bearer', expires_in: 3600, refresh_token: 'r', user: { id: email, email, aud: 'authenticated' } });
    }
    if (q.url().includes('/auth/v1/authorize')) { const to = new URL(q.url()).searchParams.get('redirect_to'); return r.fulfill({ contentType: 'text/html', body: `<script>location.replace(${JSON.stringify(to + (d.google || '?code=abc'))})</script>` }); }
    if (q.url().endsWith('/rpc/sync')) {
      const b = q.postDataJSON(), claims = JSON.parse(Buffer.from(q.headers().authorization.split('.')[1], 'base64url'));
      try { const x = await call(claims, b.p_since, b.p_rows); if (d.drop) { d.drop = false; return r.abort(); } return json(200, x); } catch (e) { return json(e.code === '42501' ? 403 : 400, { code: e.code, message: e.message }); }
    }
    return json(200, {});
  });
  d.login = async (email = ME, pw = 'dung', at = '#/ngay') => { await p.goto(url + at); await p.fill('[name=email]', email); await p.fill('[name=password]', pw); await p.click('text=Mở sổ'); };
  d.sync = async () => { await p.evaluate(async () => { const s = await import('./store.js'); await s.sync(); await s.sync(); }); await p.waitForTimeout(80); };
  d.pending = () => p.evaluate(async () => (await import('./store.js')).pending());
  d.shot = async n => { if (SHOTS) { await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(250); await p.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true }); } };
  return d;
}
const go = async (d, h) => { await d.p.evaluate(x => { location.hash = x; }, h); await d.p.waitForTimeout(120); };

test('chỉ chủ sổ đọc ghi được, không ai xóa được', async () => {
  await assert.rejects(call({ email: 'la@example.com' }, 0, []), { code: '42501' });
  await assert.rejects(call({ ...own, client_id: 'claude' }, 0, []), { code: '42501' }, 'token của Claude chưa được vào');
  await assert.rejects(as({}, 'anon', "select public.sync(0, '[]')"), { code: '42501' });
  await assert.rejects(as({}, 'anon', 'select * from public.items'), { code: '42501' });
  await assert.rejects(as(own, 'authenticated', 'delete from public.items'), { code: '42501' });
  await assert.rejects(as(own, 'authenticated', 'select * from private.owner'), { code: '42501' });
  await call(own, 0, [row('diary:2026-01-01', { body: 'riêng' }, { day: '2026-01-01' }), row('weight:2026-01-01', { v: 52 }, { day: '2026-01-01' })]);
  for (const t of ['items', 'metrics']) { assert.equal((await as({ ...own, client_id: 'claude' }, 'authenticated', `select * from public.${t}`)).length, 0); assert.equal((await as({ email: 'la@example.com' }, 'authenticated', `select * from public.${t}`)).length, 0); }
});

test('dữ liệu sai bị trả lại, dòng đúng cùng lượt vẫn vào', async () => {
  const r = await call(own, 0, [row('weight:2026-01-02', { v: 900 }, { day: '2026-01-02' }), row('habit:x', { name: 'A', goal: 9 }), row('book:x', { title: 'S', state: 'doing', total: 'abc' }), row('diary:2026-01-03', { body: 'x' }, { day: '2026-01-04' }), row('lung:1', {}), row('habit:tot', { name: 'Tốt', goal: 3 })]);
  assert.equal(r.rejected.length, 5); assert.ok(r.rows.some(x => x.id === 'habit:tot'));
  await call(own, 0, [row('habit:tot', { name: 'Tốt', goal: 3 }, { rev: r.rows.find(x => x.id === 'habit:tot').rev, deleted: true })]);
});

test('phím tắt cân nặng vẫn chạy, số nhập tay vẫn thắng', async () => {
  const key = (await db.query('select private.new_health_key() k')).rows[0].k, today = (await db.query("select ((now() at time zone 'Asia/Ho_Chi_Minh')::date)::text d")).rows[0].d;
  const [x] = await as({}, 'anon', 'select public.log_weight($1, $2, $3) t', [key, '53,4 kg', '2026-01-05']); assert.match(x.t, /Đã ghi 53,4/);
  const s = await call(own, 0, []), w = s.rows.find(r => r.id === 'weight:2026-01-05'); assert.equal(w.source, 'health'); assert.equal(w.data.v, 53.4);
  await call(own, 0, [row('weight:2026-01-05', { v: 53 }, { day: '2026-01-05', rev: w.rev })]);
  const [y] = await as({}, 'anon', 'select public.log_weight($1, $2, $3) t', [key, '55', '2026-01-05']); assert.match(y.t, /Giữ số/); assert.ok(today);
});

test('phím tắt sức khỏe: gộp theo ngày, ngủ không đếm trùng, số nhập tay vẫn thắng', async () => {
  const key = (await db.query('select private.new_health_key() k')).rows[0].k, D = (await db.query("select array(select ((now() at time zone 'Asia/Ho_Chi_Minh')::date - n)::text from generate_series(0, 8) n) d")).rows[0].d;
  const send = (o, k = key) => { const f = Object.entries({ key: k, ...o }); return as({}, 'anon', `select public.log_health(${f.map(([n], i) => `p_${n} => $${i + 1}`)}) t`, f.map(x => x[1])).then(r => r[0].t); };
  const at = (d, t) => `${d}T${t}:00+07:00`, val = async id => (await call(own, 0, [])).rows.find(r => r.id === id)?.data.v;
  await assert.rejects(send({ steps_day: D[0], steps: '5' }, 'sai'), { code: '42501' });
  await assert.rejects(send({ steps_day: '14 thg 1, 2027', steps: '5' }), /ISO 8601/);
  await assert.rejects(send({ steps_day: D[0], steps: '5\n6' }), /chưa khớp/);
  await assert.rejects(send({ sleep_start: D[0], sleep_end: D[0], sleep_kind: 'REM' }), /ISO 8601/);
  assert.equal(await send({}), 'Không có số nào từ Sức khỏe');
  const t = await send({ steps_day: [D[8], D[1], D[0], D[0]].map(d => at(d, '00:00')).join('\n'), steps: '900\n6.432\n1200 bước\n34,4', exercise_day: at(D[1], '00:00'), exercise: '32 phút',
    sleep_start: [at(D[1], '23:00'), at(D[0], '00:30'), at(D[1], '23:30'), at(D[1], '22:30'), at(D[0], '03:00')].join('\n'), sleep_end: [at(D[0], '00:30'), at(D[0], '02:00'), at(D[0], '01:00'), at(D[0], '07:00'), at(D[0], '03:30')].join('\n'), sleep_kind: 'Core\nREM\nAsleep\nTrên giường\nAwake',
    weight_day: at(D[0], '07:00'), weight: '43,25 kg' });
  assert.match(t, /bước chân 2 ngày, tập luyện 1 ngày, cân nặng 1 ngày, giấc ngủ 1 ngày/);
  assert.deepEqual(await Promise.all(['steps:' + D[1], 'steps:' + D[0], 'steps:' + D[8], 'exercise:' + D[1], 'sleep:' + D[0], 'weight:' + D[0]].map(val)), [6432, 1234, undefined, 32, 180, 43.3]);
  assert.match(await send({ steps_day: D[1], steps: '6432' }), /0 ngày/, 'gửi lại không đổi gì');
  const w = (await call(own, 0, [])).rows.find(r => r.id === 'weight:' + D[0]); await call(own, 0, [row(w.id, { v: 44 }, { day: D[0], rev: w.rev })]);
  await send({ weight_day: D[0], weight: '50' }); assert.equal(await val(w.id), 44);
  const d = await device(); await d.login(); await d.p.waitForSelector('.health'); assert.match(await d.p.textContent('.health'), /1\.234 bước.*3 giờ/s);
  await go(d, '#/theo-doi'); assert.match(await d.p.textContent('#view'), /Bước chân.*Trung bình/s); assert.deepEqual(d.errors, []);
  await db.query('delete from public.metrics');
});

test('đăng nhập bằng Google', async () => {
  const d = await device(), p = d.p; d.google = '?error=access_denied&error_description=Signups+not+allowed';
  await p.goto(url); await p.click('text=Đăng nhập bằng Google'); await p.waitForSelector('.err:has-text("không phải chủ sổ")'); assert.equal(new URL(p.url()).search, ''); await d.shot('google');
  d.google = ''; await p.click('text=Đăng nhập bằng Google'); await p.waitForSelector('[data-v=theo-doi] h1'); assert.equal(new URL(p.url()).search, '');
  await p.reload(); await p.waitForSelector('[data-v=theo-doi] h1'); assert.deepEqual(d.errors, []);
});

test('ghi một ngày lúc mất mạng trên điện thoại, mở Mac thấy đủ', async () => {
  const a = await device({ viewport: { width: 390, height: 844 } });
  await a.login(ME, 'sai'); await a.p.waitForSelector('.err:has-text("chưa đúng")');
  await a.login(); await a.p.waitForSelector('h2:has-text("Thói quen")');
  a.online = false;
  await a.p.click('[data-do=quick] >> nth=0'); await a.p.click('[data-do=quick], [data-do=habit][data-id=""]');
  await a.p.fill('dialog [name=name]', 'Uống nước <b>'); await a.p.selectOption('dialog [name=goal]', '7'); await a.p.click('dialog .grid label >> nth=11'); await a.p.click('dialog [type=submit]');
  await a.p.click('.cell.sel >> nth=0'); assert.equal(await a.p.getAttribute('.cell.sel >> nth=0', 'aria-pressed'), 'true');
  await a.p.click('.cell.sel >> nth=1'); await a.p.click('.cell.sel >> nth=1');
  await a.p.click('[data-do=leaf][data-n="1"]'); assert.equal(await a.p.isVisible('.led'), false); await a.p.click('[data-do=weight]'); await a.p.fill('dialog [name=v]', '52,6'); await a.p.click('dialog [type=submit]'); assert.equal(await a.p.textContent('#wout'), '52,6');
  await a.p.click('[data-do=energy] >> nth=3'); await a.p.click('[data-do=leaf][data-n="0"]'); await a.p.click('[data-do=study][data-n="15"]'); await a.p.click('[data-do=study][data-n="15"]');
  await a.p.click('[data-do=item]'); await a.p.fill('dialog [name=title]', 'Atomic Habits'); await a.p.fill('dialog [name=total]', '320'); await a.p.click('dialog [type=submit]');
  await a.p.click('[data-do=step]'); await a.p.click('[data-do=pos]'); await a.p.fill('dialog [name=n]', '142'); await a.p.click('dialog [type=submit]');
  await a.p.click('[data-do=leaf][data-n="1"]'); await a.p.fill('[data-body^=diary]', 'Ngày vui\nthật');
  await a.p.click('.tiptap'); await a.p.keyboard.type('/danh sach'); await a.p.waitForSelector('.menu'); await a.p.keyboard.press('Enter'); await a.p.keyboard.type('thử ghi [[Atom'); await a.p.waitForSelector('.menu'); await a.p.keyboard.press('Enter');
  assert.ok(await a.pending() > 5); await a.p.waitForTimeout(300); await a.p.reload({ waitUntil: 'load' }).catch(() => {}); await a.p.waitForSelector('.led');
  assert.equal(await a.p.inputValue('[data-body^=diary]'), 'Ngày vui\nthật', 'còn nguyên sau khi tải lại lúc mất mạng');
  await a.p.waitForSelector('#status:has-text("mất mạng")');
  a.online = true; await a.sync(); assert.equal(await a.pending(), 0);
  const b = await device({ viewport: { width: 1440, height: 900 } }); await b.login(); await b.p.waitForSelector('.led');
  assert.equal(await b.p.inputValue('[data-body^=diary]'), 'Ngày vui\nthật'); assert.equal(await b.p.textContent('#wout'), '52,6');
  assert.match(await b.p.textContent('#view'), /142\/320/); assert.match(await b.p.textContent('#view'), /30 phút/); assert.match(await b.p.textContent('.led'), /Uống nước <b>/);
  assert.equal(await b.p.locator('.cell.on').count(), 1); assert.equal(await b.p.locator('.tiptap ul li').count(), 1); assert.equal(await b.p.textContent('.tiptap .link'), '[[Atomic Habits]]');
  await b.p.click('.tiptap .link'); await b.p.waitForSelector('h1:has-text("Atomic Habits")');
  // Mục việc cần làm đã bỏ, ghi chú cũ có ô tích vẫn hiện đúng.
  await b.p.evaluate(async () => (await import('./store.js')).put('note:cu', { title: 'Cũ', body: '- [x] xong\n- [ ] chưa' })); await go(b, '#/note/note:cu'); await b.p.waitForSelector('.tiptap li[data-checked]'); assert.equal(await b.p.locator('.tiptap li[data-checked]').count(), 2);
  assert.deepEqual([...a.errors, ...b.errors], []); await a.c.close(); await b.c.close();
});

test('hai máy cùng sửa: khác mục thì gộp, cùng đoạn thì giữ cả hai', async () => {
  const [a, b] = [await device(), await device()]; for (const d of [a, b]) { await d.login(); await d.p.waitForSelector('.led'); }
  await a.p.fill('[data-body^=diary]', 'gốc'); await a.p.locator('h1').first().click(); await a.sync(); await b.sync();
  a.online = b.online = false;
  await a.p.fill('[data-body^=diary]', 'gốc, ý của điện thoại'); await b.p.fill('[data-body^=diary]', 'gốc, ý của Mac'); await b.p.click('[data-do=energy] >> nth=1');
  a.online = b.online = true; await a.sync(); await b.sync(); await a.sync();
  for (const d of [a, b]) { const t = await d.p.inputValue('[data-body^=diary]'); assert.match(t, /điện thoại/); assert.match(t, /Mac/); assert.equal(await d.pending(), 0); }
  // máy chủ đã nhận nhưng trả lời bị rớt: không nhân đôi, chữ gõ thêm còn nguyên
  await a.p.fill('[data-body^=diary]', 'một'); a.drop = true; await a.sync(); await a.p.fill('[data-body^=diary]', 'một hai'); await a.sync(); assert.equal(await a.p.inputValue('[data-body^=diary]'), 'một hai');
  // máy kia đang mở ô nhật ký: nhận chữ mới mà không mất chỗ gõ
  await b.p.click('[data-body^=diary]'); await b.sync(); assert.equal(await b.p.inputValue('[data-body^=diary]'), 'một hai'); await b.p.keyboard.press('Control+End'); await b.p.keyboard.type(' ba'); await b.sync(); await a.sync(); assert.equal(await a.p.inputValue('[data-body^=diary]'), 'một hai ba');
  // hai máy cùng đọc thêm: số trang cộng dồn
  await go(a, '#/ngay'); await go(b, '#/ngay'); a.online = b.online = false; await a.p.click('[data-do=step]'); await b.p.click('[data-do=step]'); a.online = b.online = true; await a.sync(); await b.sync(); await a.sync(); assert.match(await a.p.textContent('#view'), /162\/320/);
  assert.deepEqual([...a.errors, ...b.errors], []); await a.c.close(); await b.c.close();
});

test('tuần, mục tiêu, note, xóa và hoàn tác, tải dữ liệu, đăng xuất', async () => {
  const d = await device(), p = d.p; await d.login(); await p.waitForSelector('.led');
  await go(d, '#/tuan'); await p.fill('[data-body^=plan]', 'Đọc nốt'); await p.fill('[data-body^=review]', 'Ổn'); await p.locator('h1').first().click(); await p.click('[data-do=review]'); assert.equal(await p.getAttribute('[data-body^=review]', 'readonly'), ''); await p.click('[data-do=review]');
  await go(d, '#/thang'); await p.click('[data-do=goal]'); await p.fill('dialog [name=title]', 'Đọc đều'); await p.selectOption('dialog [name=link]', { index: 1 }); await p.fill('dialog [name=target]', '4'); await p.click('dialog [type=submit]'); assert.match(await p.textContent('.goal'), /Đọc sách: 1\/4 lần/); await p.click('[data-goal]'); assert.ok(await p.isChecked('[data-goal]'));
  await go(d, '#/nam'); assert.equal(await p.locator('.year a[title]').count(), 365);
  await go(d, '#/note'); await p.click('[data-do=note]'); await p.fill('.open .title', 'Ý tưởng đẹp'); await p.fill('.tags', 'nhà, việc'); await p.click('.tiptap'); await p.keyboard.type('## Chào'); await p.keyboard.press('Enter'); await p.keyboard.type('đường xa'); assert.equal(await p.textContent('#notes span:text("Ý tưởng đẹp")'), 'Ý tưởng đẹp');
  await p.fill('#q', 'duong'); assert.equal(await p.locator('#notes .line').count(), 1);
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-do=save]')]); assert.equal(fs.readFileSync(await dl.path(), 'utf8'), '# Ý tưởng đẹp\n\n#nhà #việc\n\n## Chào\n\nđường xa\n');
  const id = await p.getAttribute('[data-do=trash]', 'data-id'); await p.click('[data-do=trash]'); await p.waitForSelector('#undo'); assert.equal(await p.locator(`[data-title="${id}"]`).count(), 0); await p.click('#undo'); assert.equal(await p.locator(`[data-title="${id}"]`).count(), 1);
  await p.click('[data-do=settings]'); const [js] = await Promise.all([p.waitForEvent('download'), p.click('[data-do=json]')]); assert.ok(JSON.parse(fs.readFileSync(await js.path(), 'utf8')).some(r => r.kind === 'review'));
  await p.click('[data-do=settings]'); await p.click('[data-k=cover][data-v=tra]'); assert.equal(await p.getAttribute('html', 'data-cover'), 'tra');
  d.online = false; await p.click('[data-do=logout]'); await p.waitForSelector('#say:has-text("chưa đăng xuất")'); d.online = true;
  await p.click('[data-do=settings]'); await p.click('[data-do=logout]'); await p.waitForSelector('.gate'); assert.equal((await db.query("select data->>'cover' c from items where id='setting:style'")).rows[0].c, 'tra');
  await d.login('la@example.com'); await p.waitForSelector('.err:has-text("không phải chủ sổ")');
  assert.deepEqual(d.errors, []); await d.c.close();
});

test('đồ uống: chạm để thêm, bớt được, hai máy cộng dồn; phần Claude ghi hoàn tác được', async () => {
  const [a, b] = [await device(), await device()]; for (const d of [a, b]) { await d.login(); await d.p.waitForSelector('.drinks'); }
  a.online = b.online = false; const tap = (d, k) => d.p.click(`[data-do=drink][data-k=${k}]:not(.less)`);
  for (let i = 0; i < 5; i++) await tap(a, 'water'); for (let i = 0; i < 4; i++) await tap(b, 'water'); await tap(b, 'matcha'); await b.p.click('.less[data-k=matcha]'); assert.equal(await b.p.locator('.less[data-k=matcha]').count(), 0);
  a.online = b.online = true; await a.sync(); await b.sync(); await a.sync();
  for (const d of [a, b]) assert.match(await d.p.textContent('.drinks'), /Nước lọc9 −/);
  const s = await a.p.evaluate(() => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format());
  await call(own, 0, [row('goal:nuoc', { title: 'Uống đủ nước', period: s.slice(0, 7), link: 'drink:water', target: 31, order: 9 }), row('progress:c1', { item: 'drink:soda', n: 2 }, { day: s, source: 'claude' })]);
  await a.sync(); await a.p.waitForSelector('.slip:has-text("Claude ghi: 2 Nước ngọt")'); await a.p.click('.slip button'); assert.equal(await a.p.locator('.slip').count(), 0); await a.sync(); await b.sync(); assert.equal(await b.p.locator('.less[data-k=soda]').count(), 0);
  await go(a, '#/thang'); assert.match(await a.p.textContent('#view'), /Đủ nước: 1\/31 ngày/);
  await go(a, '#/theo-doi'); await a.p.click('.tiles .btn[data-k=water]'); assert.match(await a.p.textContent('.tiles'), /5\.000 mlĐã đủ, 10\/4 cốc/); assert.match(await a.p.textContent('.sums'), /1ngày đủ nước/);
  await a.p.fill('textarea[data-body]', 'Viết từ Tổng quan'); await a.p.click('[data-do=arrange]'); await a.p.click('[data-block=drinks]'); await a.p.click('[data-do=up][data-k=ask]'); await a.p.click('[data-do=close]'); await a.sync();
  await b.sync(); await go(b, '#/theo-doi'); assert.equal(await b.p.inputValue('textarea[data-body]'), 'Viết từ Tổng quan'); assert.equal(await b.p.locator('h2:has-text("Đã uống")').count(), 0);
  assert.deepEqual([...a.errors, ...b.errors], []); await a.c.close(); await b.c.close();
});

test('cân nặng: lần đầu gõ số, kéo xong nút đứng yên chỗ vừa thả', async () => {
  const d = await device(), p = d.p; await d.login(); await p.waitForSelector('.weight');
  await go(d, '#/ngay/2020-01-01'); assert.equal(await p.locator('#w').count(), 0);
  await p.click('.weight .act'); await p.fill('dialog [name=v]', '52'); await p.click('dialog [type=submit]');
  const at = () => p.$eval('#w', e => [e.min, e.max, e.value]); assert.deepEqual(await at(), ['49', '55', '52']);
  await p.locator('#w').scrollIntoViewIfNeeded(); const b = await p.locator('#w').boundingBox(), y = b.y + b.height / 2; await p.mouse.move(b.x + b.width / 2, y); await p.mouse.down(); await p.mouse.move(b.x + b.width * .8, y, { steps: 5 }); await p.mouse.up();
  const [lo, hi, v] = await at(); assert.deepEqual([lo, hi], ['49', '55']); assert.ok(v > 53.5 && v < 54, v); assert.equal(await p.textContent('#wout'), v.replace('.', ','));
  await p.click('#wout'); await p.fill('dialog [name=v]', '60'); await p.click('dialog [type=submit]'); assert.deepEqual(await at(), ['57', '63', '60']);
  assert.deepEqual(d.errors, []); await d.c.close();
});

test('kiến thức, mẹo: ghi từ hộp Thêm vào Thư viện, đồng bộ lúc đang gõ không mất chữ', async () => {
  const d = await device(), p = d.p; await d.login(); await p.waitForSelector('.weight'); await go(d, '#/thu-vien');
  await p.click('.start'); await p.fill('dialog [name=title]', 'Mẹo'); await p.selectOption('dialog [name=kind]', 'tip'); assert.equal(await p.inputValue('dialog [name=title]'), 'Mẹo');
  await p.selectOption('dialog [name=kind]', 'course'); assert.equal(await p.inputValue('dialog [name=kind]'), 'course'); await p.selectOption('dialog [name=kind]', 'tip'); await p.fill('dialog [name=title]', '');
  await p.fill('dialog [name=body]', 'Luộc trứng 7 phút\nngâm nước đá'); await call(own, 0, [row('note:khac', { title: 'Máy khác', body: '' })]); await d.sync(); assert.match(await p.inputValue('dialog [name=body]'), /ngâm nước đá/);
  await p.fill('dialog [name=src]', 'https://example.com/a'); await d.shot('tip-dialog'); await p.click('dialog [type=submit]');
  await p.click('.line:has-text("Luộc trứng 7 phút")'); await p.waitForSelector('.open .ProseMirror'); assert.equal(await p.locator('.phoneback').isVisible(), false); assert.match(await p.textContent('.ProseMirror'), /ngâm nước đá.*Nguồn: https:\/\/example.com\/a/s); assert.match(await p.inputValue('.tags'), /kiến thức/);
  await d.sync(); const b = await device({ viewport: { width: 390, height: 844 } }); await b.login(); await b.p.waitForSelector('.led'); await go(b, '#/thu-vien'); assert.match(await b.p.textContent('#view'), /Kiến thức, mẹo.*Luộc trứng/s); await b.shot('tip-phone');
  assert.deepEqual([...d.errors, ...b.errors], []); await d.c.close(); await b.c.close();
});

test('ghi nhanh: một câu chia đúng chỗ, hoàn tác được; mục tiêu tháng hiện trong trang Ngày', async () => {
  const d = await device(), p = d.p; await d.login(); await p.waitForSelector('.weight'); await go(d, '#/muc-tieu');
  const m = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).slice(0, 7);
  await call(own, 0, [row('goal:nhanh', { title: 'Thi bằng lái', period: m, link: '', order: 99 })]); await d.sync(); await go(d, '#/ngay'); assert.match(await p.textContent('#view'), /Mục tiêu đang làm.*Thi bằng lái/s);
  const kg = await p.textContent('#wout');
  await p.click('.top [data-do=quickly]'); await p.fill('#qi', '61,3 kg, uống 2 ly matcha, uống 1,5 lít nước, 750ml nước, mua nước cam'); assert.match(await p.textContent('#qout'), /Cân nặng61,3 kg.*Đồ uống2 matcha.*Đồ uống1\.500 ml nước.*Đồ uống750 ml nước.*Ghi chúmua nước cam/s);
  await p.click('dialog [type=submit]'); assert.equal(await p.textContent('#wout'), '61,3'); assert.match(await p.textContent('.ProseMirror'), /mua nước cam/);
  await p.click('#undo'); assert.equal(await p.textContent('#wout'), kg); assert.doesNotMatch(await p.textContent('#view'), /mua nước cam/);
  assert.deepEqual(d.errors, []); await d.c.close();
});

test('học tập: thêm khóa có lịch, ghi buổi học cộng giờ, số bài và đánh dấu thói quen, hoàn tác được', async () => {
  const s = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }), last = s.slice(0, 4) + '-12-31';
  await call(own, 0, [row('habit:trung', { name: 'Tiếng Trung', goal: 7, icon: 'v:edit-pen-write-paper', order: 50 })]);
  const d = await device(), p = d.p; await d.login(ME, 'dung', ''); await p.waitForSelector('[data-v=theo-doi] h1'); await go(d, '#/hoc');
  await p.click('[data-do=item][data-kind=course]'); await p.fill('dialog [name=title]', 'Pinyin'); await p.fill('dialog [name=total]', '17'); await p.fill('dialog [name=url]', 'javascript:alert(1)'); await p.$eval('dialog form', f => f.noValidate = true); await p.click('dialog [type=submit]'); assert.match(await p.textContent('.err'), /https/);
  await p.fill('dialog [name=url]', 'https://example.com/k'); await p.selectOption('dialog [name=habit]', 'habit:trung'); await p.fill('dialog [name=start]', last); await p.fill('dialog [name=due]', '2020-01-01'); await p.click('dialog [type=submit]'); assert.match(await p.textContent('.err'), /sau ngày bắt đầu/);
  await p.fill('dialog [name=start]', s); await p.fill('dialog [name=due]', last); await p.click('dialog [type=submit]');
  const box = p.locator('.page > div:has(> .days)').filter({ hasText: 'Pinyin' }); assert.match(await box.textContent(), /Tiếng Trung0\/7.*bài 0\/17.*Còn 17 bài.*Mở khóa học/s); assert.match(await p.textContent('.gantt'), /Pinyin/);
  const mins = () => p.evaluate(async () => (await import('./store.js')).list('progress').filter(r => r.data.item === 'hoc').reduce((n, r) => n + r.data.n, 0));
  await box.locator('text=Ghi buổi học').click(); await p.fill('dialog [name=n]', '25'); await p.fill('dialog [name=more]', '2'); await p.fill('dialog [name=note]', 'Bốn thanh'); await p.click('dialog [type=submit]');
  assert.match(await box.textContent(), /1\/7.*bài 2\/17/s); assert.match(await p.textContent('#view'), /25 phút.*Bốn thanh/s); assert.equal(await mins(), 25);
  await p.click('#undo'); assert.match(await box.textContent(), /0\/7.*bài 0\/17/s); assert.equal(await mins(), 0);
  await box.locator('text=Ghi buổi ôn').click(); await p.click('dialog [type=submit]'); assert.match(await box.textContent(), /1\/7.*bài 0\/17/s); assert.equal(await mins(), 10);
  await p.click('.line:has-text("Ôn Tiếng Trung")'); await p.fill('dialog [name=n]', '15'); await p.click('dialog [type=submit]'); assert.equal(await mins(), 15);
  await d.sync(); assert.equal(await d.pending(), 0); await go(d, '#/thu-vien/' + await p.evaluate(async () => (await import('./store.js')).list('course').find(c => c.data.title === 'Pinyin').id)); assert.match(await p.textContent('h1'), /Pinyin/);
  assert.deepEqual(d.errors, []); await d.c.close();
});

test('tài chính: kế hoạch lặp theo tháng, ghi góp cộng vào kế hoạch, sửa, hoàn tác, ghi nhanh', async () => {
  const d = await device(), p = d.p, y = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).slice(0, 4), m = +new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).slice(5, 7);
  await d.login(ME, 'dung', ''); await p.waitForSelector('[data-v=theo-doi] h1'); await go(d, '#/tai-chinh');
  const get = f => p.evaluate(async f => { const s = await import('./store.js'); return f === 'goal' ? s.list('goal').filter(g => g.data.save).map(g => [g.data.period, g.data.save, g.data.target]).sort() : s.list('progress').filter(r => r.data.item === 'money').map(r => [r.data.how, r.data.n, r.data.qty, !!r.data.of]).sort(); }, f);
  await p.click('.months12 > div:nth-child(1) [data-do=saving]'); await p.fill('dialog [name=sum]', 'năm triệu'); await p.click('dialog [type=submit]'); assert.match(await p.textContent('.err'), /5 triệu/);
  await p.fill('dialog [name=sum]', '1tr5'); await p.selectOption('dialog [name=every]', '2'); await p.click('dialog [type=submit]');
  assert.deepEqual(await get('goal'), [1, 3, 5, 7, 9, 11].map(k => [`${y}-${String(k).padStart(2, '0')}`, 'vang', 15e5]));
  await p.click(`.months12 > div:nth-child(${m}) .act`); await p.selectOption('dialog [name=save]', 'tietkiem'); await p.fill('dialog [name=sum]', '3.000.000'); await p.click('dialog [type=submit]');
  const box = p.locator('.saving').filter({ hasText: 'Gửi tiết kiệm' });
  await box.locator('.act').click(); assert.equal(await p.inputValue('dialog [name=n]'), '3.000.000'); assert.ok(await p.locator('dialog [name=qty]').isHidden()); await p.fill('dialog [name=n]', '500k'); await p.click('dialog [type=submit]');
  assert.match(await box.textContent(), /500.000 đ \/ 3 triệu/); await p.click('#undo'); assert.match(await box.textContent(), /0 đ \/ 3 triệu/);
  await box.locator('.act').click(); await p.click('dialog [type=submit]'); assert.match(await box.textContent(), /Đã đủ 3 triệu/);
  await p.click('.btn[data-do=pay]'); await p.selectOption('dialog [name=of]', 'vang|'); await p.fill('dialog [name=n]', '7,5 triệu'); await p.fill('dialog [name=qty]', '0,5'); await p.click('dialog [type=submit]');
  assert.deepEqual(await get('progress'), [['tietkiem', 3e6, 0, true], ['vang', 75e5, .5, false]]); assert.match(await p.textContent('#view'), /Cả năm.*10,5 triệu.*0,5 chỉ/s);
  await p.click('.top [data-do=quickly]'); await p.fill('#qi', 'gửi tiết kiệm 2 triệu'); assert.match(await p.textContent('#qout'), /Tài chínhgửi tiết kiệm 2 triệu/); await p.click('dialog [type=submit]'); assert.match(await box.textContent(), /Đã đủ 5 triệu/);
  await d.sync(); assert.equal(await d.pending(), 0); assert.deepEqual(d.errors, []); await d.c.close();
});

test('chuyến đi: ghi, đếm nơi và số ngày, sửa, ghi nhanh, hoàn tác', async () => {
  const d = await device(), p = d.p;
  await d.login(ME, 'dung', ''); await p.waitForSelector('[data-v=theo-doi] h1'); await go(d, '#/chuyen-di/2026');
  await p.click('.btn[data-do=trip]'); await p.fill('dialog [name=place]', 'Huế, Đà Nẵng'); await p.fill('dialog [name=day]', '2026-03-05'); await p.fill('dialog [name=end]', '2026-03-01'); await p.click('dialog [type=submit]'); assert.match(await p.textContent('.err'), /Ngày về/);
  await p.fill('dialog [name=end]', '2026-03-08'); await p.fill('dialog [name=note]', 'Bún bò sáng sớm'); await p.click('dialog [type=submit]');
  assert.match(await p.textContent('.sums'), /1chuyến2nơi4ngày/); assert.match(await p.textContent('.trips'), /Huế, Đà Nẵng5\/3 đến 8\/3, 4 ngày, đi chơi.*Bún bò/s);
  await p.click('.trips .line'); await p.selectOption('dialog [name=why]', 'congtac'); await p.click('dialog [type=submit]'); assert.match(await p.textContent('.trips'), /đi công tác/);
  await p.click('.top [data-do=quickly]'); await p.fill('#qi', 'đi chơi ở Đà Nẵng'); assert.match(await p.textContent('#qout'), /Chuyến điđi chơi Đà Nẵng/); await p.click('dialog [type=submit]');
  assert.match(await p.textContent('#view'), /Đà Nẵng, 2 lần/); await p.click('#undo'); assert.doesNotMatch(await p.textContent('#view'), /2 lần/);
  await d.sync(); assert.equal(await d.pending(), 0); assert.deepEqual(d.errors, []); await d.c.close();
});

test('lịch trong ngày: đặt giờ, chạm để xong, dời việc trễ rồi hoàn tác; ghi giấc ngủ; đổi nền', async () => {
  await call(own, 0, [row('habit:som', { name: 'Dậy sớm', goal: 7, icon: 'm:sun', order: 60, at: '00:00', mins: 5 })]);
  const d = await device(), p = d.p; await d.login(ME, 'dung', ''); await p.waitForSelector('.pill[data-id="habit:som"]');
  const left = () => p.$eval('.pill[data-id="habit:som"]', e => parseFloat(e.style.left)), was = await left(), time = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Ho_Chi_Minh' });
  if (time > '00:06' && time < '23:40') { await p.click('[data-do=late]'); assert.ok(await left() > was); await p.click('#undo'); assert.equal(await left(), was); assert.equal(await p.locator('[data-do=late]').count(), 1); }
  await p.click('.pill[data-id="habit:som"]'); assert.match(await p.textContent('.pill[data-id="habit:som"]'), /Đã xong/);
  await p.click('.loose .tag >> nth=0'); const name = await p.inputValue('dialog [name=name]'); await p.fill('dialog [name=at]', '21:15'); await p.fill('dialog [name=mins]', '45'); await p.check('dialog [name=color][value="5"]', { force: true }); await p.click('dialog [type=submit]');
  const pill = p.locator('.pill').filter({ hasText: name }); assert.match(await pill.textContent(), /21:15 đến 22:00|Đã xong/); assert.match(await pill.getAttribute('style'), /--c5/);
  const z = () => p.textContent('.rope > div:nth-child(3) p'), old = await z(); await p.click('[data-do=sleep][data-n="30"]'); assert.notEqual(await z(), old);
  const bg = () => p.evaluate(() => getComputedStyle(document.querySelector('.ask')).color), night = await bg(); await p.click('.flip'); assert.notEqual(await bg(), night);
  await d.sync(); assert.equal(await d.pending(), 0); assert.deepEqual(d.errors, []); await d.c.close();
});

test('quay lại tab: có bản mới thì tải lại, đang gõ dở hay mất mạng thì để yên', async () => {
  const d = await device(), p = d.p; await d.login(); await p.waitForSelector('.weight'); await go(d, '#/ngay/2020-01-02'); await p.waitForLoadState('networkidle');
  const back = async () => { await p.evaluate(() => { window.old = true; document.dispatchEvent(new Event('visibilitychange')); }); await p.waitForTimeout(600); return p.evaluate(() => !window.old); };
  assert.equal(await back(), false);
  build = 'b'; await p.click('.weight .act'); await p.fill('dialog [name=v]', '52'); assert.equal(await back(), false); assert.equal(await p.inputValue('dialog [name=v]'), '52');
  await p.click('dialog [type=submit]'); await p.focus('textarea[data-body]'); assert.equal(await back(), false);
  await p.evaluate(() => document.activeElement.blur()); await d.c.setOffline(true); assert.equal(await back(), false); await d.c.setOffline(false);
  assert.equal(await back(), true); await p.waitForSelector('#wout'); assert.equal(await p.textContent('#wout'), '52,0'); await p.waitForLoadState('networkidle'); assert.equal(await back(), false);
  assert.deepEqual(d.errors, []); await d.c.close();
});

test('mở được khi mất hẳn mạng', async () => {
  const d = await device(); await d.login(); await d.p.waitForSelector('.energy'); await d.p.evaluate(() => navigator.serviceWorker.ready); await d.p.waitForTimeout(300);
  d.online = false; await d.c.setOffline(true); await d.p.reload(); await d.p.waitForSelector('.energy');
  assert.ok(await d.p.evaluate(async () => { await document.fonts.ready; return document.fonts.check('500 16px Montserrat') && document.fonts.check('300 50px Newsreader'); })); await d.c.close();
});

test('không tràn ngang, chụp hình các trang', async () => {
  // dữ liệu mẫu để nhìn
  const have = await call(own, 0, []), hs = have.rows.filter(r => r.kind === 'habit' && !r.deleted).map(r => r.id), rowsX = [], t = new Date();
  for (let i = 1; i < 45; i++) { const s = new Date(t - i * 864e5).toISOString().slice(0, 10); if (i % 3) rowsX.push(row('weight:' + s, { v: Math.round((53 - i % 7 / 10 + i / 60) * 10) / 10 }, { day: s })); if (i % 4) rowsX.push(row('study:' + s, { v: 15 * (1 + i % 6) }, { day: s })); rowsX.push(row('energy:' + s, { v: 1 + i % 5 }, { day: s })); if (i % 2) rowsX.push(row('diary:' + s, { body: ['Trời lạnh, đi bộ một vòng rồi về pha trà.', 'Họp dài nhưng xong được việc chính.'][i % 4 >> 1] }, { day: s })); for (const [k, h] of hs.entries()) if ((i + k) % 3) rowsX.push(row(`check:${h.slice(6)}:${s}`, { habit: h }, { day: s })); }
  rowsX.push(row('course:sql', { title: 'Khóa SQL cơ bản', state: 'doing', total: 24, quotes: '', idea: '' }), row('book:x1', { title: 'Nhà giả kim', author: 'Paulo Coelho', state: 'todo', total: 228, quotes: '> Khi bạn khao khát điều gì, cả vũ trụ hợp sức.\n\nĐọc lại chương 2.', idea: 'Ghi ra một điều mình thật sự muốn.' }), row('goal:y', { title: 'Đọc 12 cuốn sách', period: '2026', link: '', target: 1, order: 1 }));
  assert.deepEqual((await call(own, 0, rowsX)).rejected, []);
  for (const [n, w, h, s] of [['phone', 390, 844, 'light'], ['ipad', 1180, 820, 'light'], ['ipadp', 820, 1180, 'dark'], ['small', 360, 740, 'dark']]) {
    const d = await device({ viewport: { width: w, height: h }, colorScheme: s }); await d.p.goto(url); await d.shot(n + '-gate'); await d.login(); await d.p.waitForSelector('.led');
    for (const v of ['ngay', 'tuan', 'thang', 'nam', 'muc-tieu', 'theo-doi', 'hoc', 'hoc/course:sql', 'thoi-quen', 'suc-khoe', 'tai-chinh', 'chuyen-di', 'thu-vien', 'thu-vien/book:x1', 'note', 'note/' + (await call(own, 0, [])).rows.find(r => r.kind === 'note' && r.data.title && !r.deleted).id]) { await go(d, '#/' + v); assert.ok(await d.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${n} ${v} tràn ngang`); await d.shot(`${n}-${v.replace(/\W/g, '-').slice(0, 14)}`); }
    assert.deepEqual(d.errors, []); await d.c.close();
  }
});
