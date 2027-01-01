import { ICONS } from './icons.js';
import { makeEditor } from './editor.js';
import { open, rows, get, put, remove, list, onChange, sync, watch, status, pending, user, login, google, back, logout } from './store.js';

/* ---------- Ngày tháng: luôn theo giờ Việt Nam ---------- */
const vn = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' });
const today = () => vn.format(new Date());
const at = s => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d || 1)); };
const iso = d => d.toISOString().slice(0, 10);
const add = (s, n) => { const d = at(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const addMonth = (m, n) => { const d = at(m); d.setUTCMonth(d.getUTCMonth() + n); return iso(d).slice(0, 7); };
const dow = s => at(s).getUTCDay(), monday = s => add(s, -((dow(s) + 6) % 7));
const days = (from, to) => { const out = []; for (let s = from; s <= to; s = add(s, 1)) out.push(s); return out; };
const week = s => days(monday(s), add(monday(s), 6));
const monthDays = m => days(m + '-01', add(addMonth(m, 1) + '-01', -1));
const weekNo = s => { const th = add(monday(s), 3); return 1 + Math.floor((at(th) - at(th.slice(0, 4) + '-01-01')) / 6048e5); };
const DOW = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
const short = s => dow(s) ? 'T' + (dow(s) + 1) : 'CN', num = s => at(s).getUTCDate(), dm = s => `${num(s)}/${+s.slice(5, 7)}`;
const monthName = m => `Tháng ${+m.slice(5, 7)}`;

/* ---------- Tiện ích ---------- */
const $ = i => document.getElementById(i);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const vnum = (n, d = 0) => n.toLocaleString('vi-VN', { minimumFractionDigits: d, maximumFractionDigits: d });
// Tiền tính bằng đồng. Chỉ rút gọn thành triệu, tỷ khi không làm tròn mất số lẻ.
const dong = n => n >= 1e9 && n % 1e7 === 0 ? (n / 1e9).toLocaleString('vi-VN') + ' tỷ' : n >= 1e6 && n % 1e4 === 0 ? (n / 1e6).toLocaleString('vi-VN') + ' triệu' : vnum(n) + ' đ';
// “5 triệu”, “1tr5”, “500k”, “5.000.000” đều hiểu. Trả về 0 khi không đọc được.
function money(t) {
  const m = fold(t.trim()).match(/^(\d[\d.,]*)\s*(ty|trieu|tr|nghin|ngan|k|dong|d)?\s*(\d?)$/); if (!m) return 0;
  const unit = { ty: 1e9, trieu: 1e6, tr: 1e6, nghin: 1e3, ngan: 1e3, k: 1e3 }[m[2]] || 1, plain = unit === 1 || /^\d{1,3}([.,]\d{3})+$/.test(m[1]);
  const n = Math.round((plain ? +m[1].replace(/[.,]/g, '') : amount(m[1])) * unit + (m[3] && unit > 1 ? +m[3] * unit / 10 : 0));
  return n >= 1000 && n <= 1e12 ? n : 0;
}
const uid = () => crypto.randomUUID();
const hours = m => m >= 60 ? `${Math.floor(m / 60)} giờ${m % 60 ? ` ${m % 60} phút` : ''}` : `${m} phút`;
let sayTimer; const say = (m, undo) => { $('say').innerHTML = `<span>${esc(m)}</span>${undo ? '<button id="undo">Hoàn tác</button>' : ''}`; if (undo) $('undo').onclick = () => { undo(); $('say').textContent = ''; render(); }; clearTimeout(sayTimer); sayTimer = setTimeout(() => $('say').textContent = '', undo ? 7000 : 3500); };
const grow = e => { e.style.height = 'auto'; e.style.height = e.scrollHeight + 'px'; };

/* ---------- Kiểu sổ và icon ---------- */
const STYLE = { mode: [['sang', 'Sáng'], ['toi', 'Tối'], ['may', 'Theo máy']], cover: [['tim', 'Oải hương', '#c3b8ee'], ['suong', 'Hồng phấn', '#eab6d2'], ['dao', 'Nắng đào', '#f2bb9c'], ['troi', 'Da trời', '#a9cdec'], ['tra', 'Trà xanh', '#a8d6bd']], paper: [['ke', 'Kẻ ngang'], ['cham', 'Chấm'], ['tron', 'Trơn']], hand: [['in', 'Chữ in'], ['tay', 'Chữ tay']], icon: [['v', 'Vẽ tay'], ['m', 'Mũm mĩm']] };
const LEGEND = { mode: 'Nền', cover: 'Màu nhấn', paper: 'Giấy', hand: 'Kiểu chữ', icon: 'Icon' };
const style = k => { const v = get('setting:style')?.data[k]; return STYLE[k].some(([x]) => x === v) ? v : STYLE[k][0][0]; };
const IC = { v: { home: 'home', study: 'book-flip-page', habit: 'task-list-clipboard-check', health: 'weight', track: 'analytics-graph-line-triple', lib: 'book-library-shelf-1', note: 'notes-quill', year: 'time-hourglass-triangle', month: 'calendar-grid', week: 'notes-book-1', day: 'calendar-date', more: 'notes-book', book: 'book-bookmark', course: 'learning-programming-book', hours: 'time-stopwatch', goal: 'focus-frame-target-1', money: 'saving-piggy-bank', trip: 'worldwide-web-location-pin' },
  m: { home: 'home-1', study: 'graduation-cap', habit: 'task-list-edit', health: 'weight', track: 'graph-bar-increase', lib: 'bookmark', note: 'notepad-text', year: 'sun', month: 'calendar-mark', week: 'calendar-check', day: 'calendar-heart', more: 'multiple-stars', book: 'book-1', course: 'global-learning', hours: 'hourglass', goal: 'target-3', money: 'piggy-bank', trip: 'suitcase-rolling' } };
// Sáu màu dùng chung. Mỗi thói quen, khóa học giữ một màu ở mọi trang.
const HUES = ['Hồng', 'Xanh trời', 'Tím', 'Vàng', 'Xanh lá', 'Cam'], dye = n => `style="--c:var(--c${n})"`;
const hue = h => h.data.color || 1 + [...list('habit')].sort((a, b) => a.data.order - b.data.order || (a.id < b.id ? -1 : 1)).findIndex(x => x.id === h.id) % 6;
const tint = r => { const h = r.kind === 'habit' ? r : get(r.data.habit || r.data.link); return h && h !== r ? tint(h) : h ? hue(h) : 1 + [...r.id].reduce((n, x) => n + x.charCodeAt(0), 0) % 6; };
const FACE = ['dizzy', 'blush', 'smile-2', 'thrilled', 'shine-big-eyes'], MOOD = [3, 2, 4, 6, 1], FEEL = ['Cạn pin', 'Hơi mệt', 'Ổn', 'Khỏe', 'Rất khỏe'];
const PICK = { 'v:book-flip-page': 'Sách mở', 'v:edit-pen-write-paper': 'Viết bài', 'v:walking-symbol': 'Đi bộ', 'v:light-mode-night-architecture': 'Nhà lúc đêm', 'v:headphones-1': 'Tai nghe', 'v:modern-music-bass-guitar': 'Đàn', 'v:design-tool-pen-pencil-brush': 'Bút cọ', 'v:vintage-camera-polaroid': 'Máy ảnh', 'v:business-metaphor-lucky-cat': 'Mèo may mắn', 'v:human-resources-employee-crown-woman': 'Vương miện', 'v:newspaper-read-man': 'Đọc báo', 'v:water-fountain-drink': 'Uống nước', 'v:time-stopwatch': 'Đồng hồ', 'v:smiley-thrilled': 'Mặt cười',
  'm:book-1': 'Quyển sách', 'm:pencil-square': 'Bút chì', 'm:pet-paw': 'Dấu chân', 'm:moon-stars': 'Trăng sao', 'm:coffee-mug': 'Cốc nóng', 'm:dumbell': 'Tạ', 'm:bicycle-bike': 'Xe đạp', 'm:lipstick': 'Son', 'm:potted-flower': 'Chậu hoa', 'm:paint-palette': 'Bảng màu', 'm:dog-1': 'Cún', 'm:cake-slice': 'Bánh ngọt', 'm:candle': 'Nến', 'm:water-melon': 'Dưa hấu', 'm:music-note-2': 'Nốt nhạc', 'm:leaf-protect': 'Chiếc lá' };
// Đồ uống trong ngày: mỗi lần chạm là một dòng riêng, hai máy cùng ghi thì cộng dồn.
const DRINKS = { water: ['Nước lọc', 2], matcha: ['Matcha', 5], milktea: ['Trà sữa', 6], fruittea: ['Trà trái cây', 4], soda: ['Nước ngọt', 1], alcohol: ['Có cồn', 3] };
// Tích góp: kế hoạch là mục tiêu của một tháng có thêm save (loại) và target (số đồng), mỗi lần góp là một dòng tiến độ.
const SAVE = { vang: ['Mua vàng', 4, 'wealth-gold-bars', /vang/], tietkiem: ['Gửi tiết kiệm', 2, 'saving-bank', /tiet kiem/], quy: ['Quỹ dự phòng', 5, 'saving-safe', /quy|du phong/], dautu: ['Đầu tư', 3, 'saving-money-seedling', /dau tu|co phieu|chung chi/], khac: ['Khoản khác', 6, 'money-coin-purse', /gop|de danh/] };
// Chuyến đi là một dòng tiến độ ở ngày khởi hành: n là số ngày, place là nơi đến, nhiều nơi cách nhau bằng dấu phẩy.
const TRIP = { choi: ['Đi chơi', 1, 'locker-room-suitcase-umbrella'], congtac: ['Đi công tác', 2, 'job-briefcase-document'] };
const CUP = 500, ENOUGH = 4;   // nước đếm theo cốc 500 ml, đủ là 4 cốc
const ml = n => vnum(Math.round(n * CUP)) + ' ml', cups = n => n.toLocaleString('vi-VN', { maximumFractionDigits: 1 });
const svg = k => `<svg class="ic" viewBox="0 0 ${k[0] === 'v' ? '24 24' : '48 48'}" aria-hidden="true">${ICONS[k]}</svg>`;
const ic = n => svg(style('icon') + ':' + IC[style('icon')][n]);
const face = n => svg('v:smiley-' + FACE[n - 1]);

/* ---------- Đọc số liệu ---------- */
const habits = () => list('habit').filter(h => !h.data.off).sort((a, b) => a.data.order - b.data.order);
const checkId = (h, s) => `check:${h.slice(6)}:${s}`;
const done = (h, s) => !!get(checkId(h, s));
const metric = (k, s) => get(`${k}:${s}`)?.data.v;
const within = (r, a, b) => r.day >= a && r.day <= b;
const pos = id => Math.max(0, list('progress').reduce((n, r) => r.data.item === id ? n + r.data.n : n, 0));
// Buổi học là một dòng tiến độ: n là số phút, of là khóa học hoặc thói quen đã ôn.
const sessions = (a = '', b = '9') => list('progress').filter(r => r.data.item === 'hoc' && within(r, a, b)).sort((x, y) => x.day + x.data.at < y.day + y.data.at ? 1 : -1);
const sumStudy = (a, b = a) => [...list('study').filter(r => within(r, a, b)).map(r => r.data.v), ...sessions(a, b).map(r => r.data.n)].reduce((n, x) => n + x, 0);
const paid = (a = '', b = '9') => list('progress').filter(r => r.data.item === 'money' && within(r, a, b)).sort((x, y) => x.day + x.data.at < y.day + y.data.at ? 1 : -1);
const total = l => l.reduce((n, r) => n + r.data.n, 0);
const trips = (a = '', b = '9') => list('progress').filter(r => r.data.item === 'trip' && within(r, a, b)).sort((x, y) => x.day + x.data.at < y.day + y.data.at ? 1 : -1);
const tripDays = r => r.data.n > 1 ? `${dm(r.day)} đến ${dm(add(r.day, r.data.n - 1))}, ${r.data.n} ngày` : dm(r.day);
const paidFor = g => total(paid().filter(r => r.data.of === g.id));
const href = b => (b.kind === 'course' ? '#/hoc/' : '#/thu-vien/') + b.id;
const sumRead = (kind, a, b) => list('progress').filter(r => r.data.item.startsWith(kind) && within(r, a, b)).reduce((n, r) => n + r.data.n, 0);
const drunk = (k, a, b = a) => list('progress').filter(r => r.data.item === 'drink:' + k && within(r, a, b)).reduce((n, r) => n + r.data.n, 0);
const wetDays = (a, b) => { const n = {}; for (const r of list('progress')) if (r.data.item === 'drink:water' && within(r, a, b)) n[r.day] = (n[r.day] || 0) + r.data.n; return Object.values(n).filter(x => x >= ENOUGH).length; };
const library = () => [...list('book'), ...list('course')].sort((a, b) => a.data.title.localeCompare(b.data.title, 'vi'));
const notes = () => list('note').filter(n => n.data.title || n.data.body).sort((a, b) => (b.data.at || '') < (a.data.at || '') ? -1 : 1);
const TIP = 'kiến thức', tips = () => notes().filter(n => (n.data.tags || []).includes(TIP));   // kiến thức, mẹo là note có thẻ này
const noteTitle = n => n.data.title || (n.day ? `Ngày ${dm(n.day)}/${n.day.slice(0, 4)}` : 'Chưa đặt tên');
const linkable = () => [...notes().map(n => [noteTitle(n), '#/note/' + n.id]), ...library().map(b => [b.data.title, href(b)]), ...list('goal').map(g => [g.data.title, g.data.period.length === 7 && g.data.period[5] !== 'Q' ? '#/thang/' + g.data.period : '#/nam/' + g.data.period.slice(0, 4)])];

/* ---------- Khung trang ---------- */
const TABS = { ngay: ['day', 'Ngày'], tuan: ['week', 'Tuần'], thang: ['month', 'Tháng'], nam: ['year', 'Năm'], 'muc-tieu': ['goal', 'Mục tiêu'], 'chuyen-di': ['trip', 'Chuyến đi'], 'theo-doi': ['home', 'Trang chủ'], hoc: ['study', 'Học tập'], 'thoi-quen': ['habit', 'Thói quen'], 'suc-khoe': ['health', 'Sức khỏe'], 'tai-chinh': ['money', 'Tài chính'], 'thu-vien': ['lib', 'Thư viện'], note: ['note', 'Ghi chú'] };
let route = { v: 'theo-doi', a: '' };
const parse = () => { const [, v, ...a] = decodeURIComponent(location.hash).split('/'); const s = a.join('/'); return { v: v === 'thu-vien' && s.startsWith('course:') ? 'hoc' : TABS[v] ? v : 'theo-doi', a: s }; };
const day = () => /^\d{4}-\d\d-\d\d$/.test(route.a) ? route.a : today();
const MONTHLY = ['theo-doi', 'thoi-quen', 'suc-khoe'];
const tabTo = v => { const s = route.v === 'ngay' || route.v === 'tuan' ? day() : route.v === 'thang' || MONTHLY.includes(route.v) ? (month() === today().slice(0, 7) ? today() : month() + '-01') : today(); return `#/${v}` + ({ ngay: '/' + s, tuan: '/' + s, thang: '/' + s.slice(0, 7), nam: '/' + s.slice(0, 4), ...Object.fromEntries(MONTHLY.map(v => [v, '/' + s.slice(0, 7)])) }[v] || ''); };
const month = () => /^\d{4}-\d\d/.test(route.a) ? route.a.slice(0, 7) : today().slice(0, 7);
const TINT = { 'theo-doi': 4, ngay: 1, tuan: 1, thang: 1, nam: 1, hoc: 2, 'thoi-quen': 3, 'suc-khoe': 5, 'tai-chinh': 4, 'muc-tieu': 6, 'chuyen-di': 3, 'thu-vien': 2, note: 4 };
const tab = (v, on = route.v === v) => `<a ${dye(TINT[v])} href="${tabTo(v)}" ${on ? 'aria-current="page"' : ''}>${ic(TABS[v][0])}${TABS[v][1]}</a>`;
// Nhật ký là cuốn sổ hai trang với bốn mức xem. Trang chủ, Học tập, Sức khỏe xếp thành thẻ, các mục khác là hai cột.
const ZOOM = ['ngay', 'tuan', 'thang', 'nam'], BOARD = ['theo-doi', 'suc-khoe', 'tai-chinh', 'chuyen-di'];
const zoom = () => `<nav class="zoom" aria-label="Mức xem lịch">${ZOOM.map(v => tab(v)).join('')}</nav>`;
const lich = () => `<a ${dye(1)} href="#/ngay/${today()}" ${ZOOM.includes(route.v) ? 'aria-current="page"' : ''}>${ic('day')}Nhật ký</a>`;
const head = (h, sub = '', go = '') => `<header><div><h1>${h}</h1>${sub && `<span class="quiet">${sub}</span>`}</div>${go}</header>`;
const arrows = (prev, next, what) => `<div class="go"><a href="${prev}" data-f="prev" aria-label="${what} trước">‹</a><a href="${next}" data-f="next" aria-label="${what} sau">›</a></div>`;
// Điện thoại chỉ đủ chỗ cho một trang: hai trang sổ thành hai tab, bấm hoặc vuốt để đổi.
let leaf = 0;
const leaves = (a, b) => `<div class="leaves" role="group" aria-label="Phần của trang">${[a, b].map((t, i) => `<button data-do="leaf" data-n="${i}" aria-pressed="${leaf === i}">${t}</button>`).join('')}</div>`;
const spread = (l, r, a = 'Trang trái', b = 'Trang phải') => `<div class="book"><section class="page" aria-label="${a}">${['note', 'thu-vien'].includes(route.v) ? l : l.replace('</header>', () => '</header>' + leaves(a, b))}</section><section class="page" aria-label="${b}">${r}</section><div class="ribbon"></div></div>`;
const ring = (n, all) => `<svg class="ring" viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="52"/>${n ? `<circle class="arc" cx="60" cy="60" r="52" pathLength="100" stroke-dasharray="${Math.min(100, n / all * 100)} 100"/>` : ''}</svg>`;
// Mỗi thói quen chỉ tính tới số lần đã đặt, làm dư một cái không che cái còn thiếu.
function rhythm(ds) {
  const hs = habits(), all = hs.reduce((n, h) => n + h.data.goal, 0), n = hs.reduce((n, h) => n + Math.min(h.data.goal, ds.filter(s => done(h.id, s)).length), 0);
  return all ? `<div class="rhythm">${ring(n, all)}<div><h2>Thói quen trong tuần</h2><p class="quiet">Đã làm ${n}/${all} lần</p></div></div>` : '';
}
const area = (id, label, ph, min, ro) => `<textarea class="ruled" id="${id}" data-body="${id}" style="min-height:${min}px" placeholder="${ph}" aria-label="${label}" ${ro ? 'readonly' : ''}>${esc(get(id)?.data.body)}</textarea>`;
const md = (id, f, label, ph) => `<div class="md" data-md="${id}" data-field="${f}" data-label="${label}" data-ph="${ph}"></div>`;
const empty = t => `<p class="quiet">${t}</p>`;

function habitTable(ds, sel) {
  const hs = habits();
  if (!hs.length) return `<div><h2>Thói quen</h2><p class="quiet">Chọn vài thói quen để bắt đầu, sau này đổi lúc nào cũng được.</p><div class="chips">${[['Đọc sách', 5, 'v:book-flip-page'], ['Học bài', 4, 'v:edit-pen-write-paper'], ['Đi bộ', 3, 'v:walking-symbol'], ['Ngủ sớm', 5, 'v:light-mode-night-architecture']].map(([n, g, i]) => `<button data-do="quick" data-n="${n}" data-g="${g}" data-i="${i}">${svg(i)}${n}</button>`).join('')}</div><button class="act" data-do="habit" data-id="">Tự đặt thói quen</button></div>`;
  return `<div><div class="led" role="group" aria-label="Thói quen trong tuần"><span></span>${ds.map(s => `<a class="d ${s === sel ? 'sel' : ''} ${s === today() ? 'now' : ''}" href="#/ngay/${s}" ${s === sel ? 'aria-current="date"' : ''} aria-label="${DOW[dow(s)]} ${dm(s)}">${short(s)}<b>${num(s)}</b></a>`).join('')}${hs.map(h => `<button class="pick" data-do="habit" data-id="${h.id}" aria-label="Sửa ${esc(h.data.name)}"><span>${esc(h.data.name)}</span><small>${ds.filter(s => done(h.id, s)).length}/${h.data.goal} lần</small></button>${ds.map(s => { const on = done(h.id, s); return `<button data-do="check" data-id="${h.id}" data-d="${s}" ${dye(hue(h))} class="cell ${on ? 'on' : ''} ${s === sel ? 'sel' : ''}" aria-pressed="${on}" aria-label="${esc(h.data.name)}, ${DOW[dow(s)]} ${dm(s)}" ${s > today() ? 'disabled' : ''}>${on || s === sel && s <= today() ? svg(PICK[h.data.icon] ? h.data.icon : 'v:smiley-thrilled') : ''}</button>`; }).join('')}`).join('')}</div><button class="act" data-do="habit" data-id="">Thêm thói quen</button></div>`;
}
// Khung thanh kéo của từng ngày: chỉ đổi khi số chạm mép, để nút không nhảy khỏi chỗ vừa thả.
const scale = {};
// Số từ Apple Health, chỉ hiện khi ngày đó có.
const HEALTH = { steps: ['Bước chân', n => vnum(n) + ' bước'], sleep: ['Giấc ngủ', hours], exercise: ['Tập luyện', hours] };
function healthBox(s) {
  const l = Object.entries(HEALTH).filter(([k]) => metric(k, s));
  return l.length ? `<div class="health"><h2>Sức khỏe</h2><dl>${l.map(([k, [t, f]]) => `<dt>${t}</dt><dd>${f(metric(k, s))}</dd>`).join('')}</dl></div>` : '';
}
function weightBox(s) {
  const past = list('weight').filter(r => r.day <= s).sort((a, b) => a.day < b.day ? -1 : 1).slice(-14), own = metric('weight', s), cur = own ?? past.at(-1)?.data.v;
  if (!cur) return `<div class="weight card"><h2>Cân nặng</h2><div class="row"><span class="quiet">Chưa ghi cân nặng.</span><button class="act" data-do="weight" ${s > today() ? 'disabled' : ''}>Nhập cân nặng</button></div></div>`;
  if (!scale[s] || cur <= scale[s][0] || cur >= scale[s][1]) scale[s] = [Math.max(25, Math.floor(cur - 3)), Math.min(250, Math.ceil(cur + 3))];
  const [from, to] = scale[s];
  const pts = past.map(r => r.data.v), lo = Math.min(...pts), hi = Math.max(...pts), y = n => hi === lo ? 20 : 36 - (n - lo) / (hi - lo) * 32;
  const unit = own ? get('weight:' + s).source === 'health' ? 'kg, từ Apple Health' : 'kg' : 'kg, lần ghi trước';
  return `<div class="weight card"><div class="row"><div><h2>Cân nặng</h2><button class="wout ${own ? '' : 'old'}" data-do="weight" id="wout" aria-label="Nhập cân nặng">${vnum(cur, 1)}</button> <span class="quiet" id="unit">${unit}</span></div>${pts.length > 1 ? `<svg id="trend" viewBox="0 0 100 40" preserveAspectRatio="none" role="img" aria-label="Đường cân nặng ${pts.length} lần ghi gần nhất"><polyline points="${pts.map((n, i) => i / (pts.length - 1) * 100 + ',' + y(n)).join(' ')}"/></svg>` : ''}</div>
<input type="range" id="w" min="${from}" max="${to}" step="0.1" value="${cur}" aria-label="Cân nặng, kg" ${s > today() ? 'disabled' : ''}><div class="row quiet ends" aria-hidden="true"><span>${from}</span><span>${to}</span></div></div>`;
}
const unitOf = b => b.kind === 'book' ? 'trang' : 'bài';
const bar = p => `<div class="bar"><i style="width:${Math.min(100, p)}%"></i></div>`;
function libRow(b, act) {
  const p = pos(b.id), u = unitOf(b);
  return `<div class="lib card" ${dye(tint(b))}><div class="row"><div>${ic(b.kind)}<div><a href="${href(b)}">${esc(b.data.title)}</a><button class="quiet" data-do="pos" data-id="${b.id}" aria-label="Sửa số ${u} của ${esc(b.data.title)}">${u} ${p}/${b.data.total}</button></div></div>${act ? `<button class="act" data-do="step" data-id="${b.id}" aria-label="${b.kind === 'book' ? 'Đọc thêm 10 trang' : 'Xong thêm 1 bài'}, ${esc(b.data.title)}">+${b.kind === 'book' ? '10 trang' : '1 bài'}</button>` : ''}</div>${bar(p / b.data.total * 100)}</div>`;
}
const energyBox = (s, t = 'Năng lượng', e = metric('energy', s) || 0) => `<div><h2 id="elabel">${t}</h2><div class="energy" role="group" aria-label="Năng lượng">${[1, 2, 3, 4, 5].map(n => `<button ${dye(MOOD[n - 1])} data-do="energy" data-n="${n}" class="${n === e ? 'on' : ''}" aria-pressed="${n === e}" aria-label="${FEEL[n - 1]}" title="${FEEL[n - 1]}" ${s > today() ? 'disabled' : ''}>${face(n)}<span>${FEEL[n - 1]}</span></button>`).join('')}</div></div>`;
function studyRow(s) {
  const m = sumStudy(s), own = metric('study', s), off = s > today() ? 'disabled' : '';
  return `<div class="lib card"><div class="row"><div>${ic('hours')}<div><span>Giờ học</span><br><span class="quiet">${m ? hours(m) : 'Chưa ghi'}</span></div></div><span class="two"><button class="act" data-do="study" data-n="-15" aria-label="Bớt 15 phút" ${own ? off : 'disabled'}>−</button><button class="act" data-do="study" data-n="15" ${off}>+15 phút</button></span></div></div>`;
}

function drinkBox(s) {
  const n = drunk('water', s), off = s > today() ? 'disabled' : '';
  return `<div class="card"><div class="row"><h2>Đồ uống</h2><span class="quiet">${ml(n)} / ${ml(ENOUGH)} nước${n >= ENOUGH ? ', đã đủ' : ''}</span></div>${bar(n / ENOUGH * 100)}<div class="drinks">${Object.entries(DRINKS).map(([k, [t, col]]) => { const m = drunk(k, s); return `<div><button ${dye(col)} data-do="drink" data-k="${k}" class="${m ? 'on' : ''}" ${off} aria-label="Thêm 1 ${t}, đã uống ${m}">${svg('v:drink-' + k)}<span>${t}</span></button>${m ? `<button class="less" data-do="drink" data-k="${k}" data-n="-1" aria-label="Bớt 1 ${t}">${cups(m)} <span aria-hidden="true">−</span></button>` : ''}</div>`; }).join('')}</div></div>`;
}
// Lượt đánh dấu Claude ghi cho ngày này, bỏ được bằng một chạm.
function claudeNotes(s) {
  const l = [...list('check'), ...list('progress')].filter(r => r.source === 'claude' && r.day === s);
  const what = r => { const d = r.data, x = get(d.item), o = get(d.of); return r.kind === 'check' ? get(d.habit)?.data.name : d.item === 'drink:water' ? ml(d.n) + ' nước' : d.item.startsWith('drink:') ? `${d.n} ${DRINKS[d.item.slice(6)]?.[0]}` : d.item === 'hoc' ? `buổi học ${d.n} phút${o ? ', ' + (o.data.title || o.data.name) : ''}` : d.item === 'trip' ? `chuyến đi ${d.place}` : d.item === 'money' ? `${SAVE[d.how]?.[0]}, ${dong(d.n)}` : x && `${x.data.title}, ${d.n} ${unitOf(x)}`; };
  return l.map(r => what(r) && `<div class="slip row"><span>Claude ghi: ${esc(what(r))}</span><button data-do="undo" data-id="${r.id}" aria-label="Hoàn tác ${esc(what(r))}">Hoàn tác</button></div>`).filter(Boolean).join('');
}

// Mục tiêu tháng và quý còn dở, hiện ngay trong trang Ngày.
function aims(s) {
  const l = list('goal').filter(g => !(g.data.save ? paidFor(g) >= g.data.target : g.data.done) && [s.slice(0, 7), `${s.slice(0, 4)}-Q${Math.ceil(+s.slice(5, 7) / 3)}`].includes(g.data.period)).sort((a, b) => a.data.period < b.data.period ? -1 : 1);
  return l.length ? `<div><h2>Mục tiêu đang làm</h2>${l.map(goalRow).join('')}</div>` : '';
}

// Chạm để ghi ngay hôm nay, không phải mở trang Ngày. Thói quen có buổi thì xếp theo buổi.
const PARTS = [['sang', 'Buổi sáng'], ['chieu', 'Buổi chiều'], ['toi', 'Buổi tối'], ['', 'Lúc nào cũng được']];
function todayBox() {
  const s = today(), hs = habits(), n = hs.filter(h => done(h.id, s)).length;
  const cell = h => { const on = done(h.id, s); return `<button data-do="check" data-id="${h.id}" data-d="${s}" ${dye(hue(h))} class="cell sel ${on ? 'on' : ''}" aria-pressed="${on}">${svg(PICK[h.data.icon] ? h.data.icon : 'v:smiley-thrilled')}<span>${esc(h.data.name)}</span></button>`; };
  const split = hs.some(h => h.data.part);
  return `<div><div class="row"><h2>Thói quen hôm nay</h2><span class="quiet">${hs.length ? `Xong ${n}/${hs.length}` : ''}</span></div>${hs.length ? '' : `${empty('Chọn vài việc muốn làm đều, rồi chạm để đánh dấu mỗi ngày.')}<button class="act" data-do="habit" data-id="">Thêm thói quen</button>`}<div class="parts">${PARTS.map(([p, t]) => { const l = hs.filter(h => (h.data.part || '') === p).map(cell).join(''); return l && `<div>${split ? `<h3>${t}</h3>` : ''}<div class="today">${l}</div></div>`; }).join('')}</div></div>`;
}
// Giờ của thói quen tính bằng phút. Dời lịch chỉ đổi giờ của đúng hôm đó.
const clock = m => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const nowMin = () => { const [h, m] = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' }).split(':'); return h * 60 + +m; };
const timed = s => habits().filter(h => h.data.at).map(h => { const [x, y] = h.data.at.split(':'); return { h, a: get('setting:ngay-' + s)?.data[h.id] ?? x * 60 + +y, n: h.data.mins || 30 }; }).sort((x, y) => x.a - y.a);
function dayStrip(s) {
  const l = timed(s), loose = habits().filter(h => !h.data.at), t = nowMin(), lo = Math.min(6, ...l.map(x => Math.floor(x.a / 60))), hi = Math.max(23, ...l.map(x => Math.ceil((x.a + x.n) / 60))), X = m => (m - lo * 60) / (hi - lo) / .6;
  const lanes = [], next = l.find(x => x.a > t && !done(x.h.id, s)), late = l.some(x => x.a + x.n <= t && !done(x.h.id, s));
  // Tên nằm cạnh viên giờ nên chừa thêm chỗ, sát mép phải thì tên nằm bên trái.
  const pills = l.map(({ h, a, n }) => { const left = a + n > hi * 60 - 150, from = left ? a - 150 : a, to = left ? a + n : a + n + 150; let i = lanes.findIndex(e => e <= from); if (i < 0) i = lanes.length; lanes[i] = to; const on = done(h.id, s); return `<button ${dye(hue(h)).slice(0, -1)};left:${X(a)}%;width:${n / (hi - lo) / .6}%;--i:${i}" class="pill ${left ? 'left' : ''}" data-do="check" data-id="${h.id}" data-d="${s}" aria-pressed="${on}"><i>${svg(PICK[h.data.icon] ? h.data.icon : 'v:smiley-thrilled')}</i><span><b>${esc(h.data.name)}</b>${on ? 'Đã xong' : `${clock(a)} đến ${clock(a + n)}`}</span></button>`; }).join('');
  return `<div class="wide hero"><div class="row"><h2>Ngày của Tata</h2>${next ? `<span class="tag">${esc(next.h.data.name)} sau ${hours(next.a - t)}</span>` : ''}${late ? '<button class="btn soft" data-do="late">Trễ rồi, dời giúp mình</button>' : ''}</div>
${l.length ? `<div class="day" tabindex="0" aria-label="Lịch trong ngày, kéo ngang để xem"><div style="--lanes:${lanes.length};--hours:${hi - lo}">${Array.from({ length: hi - lo }, (_, i) => `<u style="left:${i / (hi - lo) * 100}%">${lo + i}</u>`).join('')}${t >= lo * 60 && t <= hi * 60 ? `<s style="left:${X(t)}%"></s>` : ''}${pills}</div></div>` : empty('Đặt giờ cho thói quen để thấy cả ngày ở đây.')}
${loose.length ? `<div class="loose"><span class="quiet">Chưa đặt giờ</span>${loose.map(h => `<button class="tag" ${dye(hue(h))} data-do="habit" data-id="${h.id}">${esc(h.data.name)}</button>`).join('')}</div>` : ''}</div>`;
}
// Hình khối đất nặn vẽ bằng SVG: bóng đổ, chỗ sáng và chỗ tối lấy từ cùng một màu.
const clay = (id, c, o = 'cx=".36" cy=".28" r=".85"') => `<radialGradient id="${id}" ${o}><stop offset="0" stop-color="color-mix(in oklab,${c} 45%,#fff)"/><stop offset=".55" stop-color="${c}"/><stop offset="1" stop-color="color-mix(in oklab,${c} 72%,#3a2a55)"/></radialGradient>`.replace(/stop-color="(.*?)"/g, 'style="stop-color:$1"');
const art = (id, defs, body, floor = 112) => `<svg class="art" viewBox="0 0 120 120" aria-hidden="true"><defs>${defs}<filter id="${id}b" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="4"/></filter></defs><ellipse cx="60" cy="${floor}" rx="34" ry="5" fill="#2a1f45" opacity=".26" filter="url(#${id}b)"/>${body}</svg>`;
const GLASS = n => {
  const y = 102 - 72 * Math.min(1, n), w = 23 + (102 - y) * .09;
  return art('ly', `<linearGradient id="lyn"><stop offset="0" stop-color="#8cc4ec"/><stop offset=".45" stop-color="#5ba6de"/><stop offset="1" stop-color="#3b82c4"/></linearGradient><linearGradient id="lyk"><stop offset="0" stop-color="#fff" stop-opacity=".75"/><stop offset=".3" stop-color="#fff" stop-opacity=".2"/><stop offset="1" stop-color="#fff" stop-opacity=".55"/></linearGradient>`,
    `<path fill="url(#lyk)" d="M30 20 37 103a23 5 0 0 0 46 0L90 20a30 7 0 0 1-60 0z"/>${n ? `<path fill="url(#lyn)" d="M${60 - w} ${y} 38.500 102a21.500 4.500 0 0 0 43 0L${60 + w} ${y}z"/><ellipse cx="60" cy="${y}" rx="${w}" ry="${w * .2}" fill="#b4dcf7"/>` : ''}<ellipse cx="60" cy="20" rx="30" ry="7" fill="#ffffff59" stroke="#fff" stroke-width="2"/><path d="m40 34 5 58" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".6"/>`);
};
const MOON = art('tr', clay('trg', '#f0c75e') + clay('trs', '#fbe3a0'), '<path fill="url(#trg)" d="M70 12a47 47 0 1 0 38 68A41 41 0 0 1 70 12z"/><g fill="none" stroke="#4a3413" stroke-width="2.800" stroke-linecap="round"><path d="M31 62q5 5 10 1M50 70q5 5 10 1"/><path d="M38 79q4 4 9 1"/></g><ellipse cx="29" cy="71" rx="5" ry="3.500" fill="#ee9a6b" opacity=".55"/><path fill="url(#trs)" stroke="url(#trs)" stroke-width="3" stroke-linejoin="round" d="m92 20 3.500 8 8.500 1-6.500 6 2 8.500-7.500-4.500-7.500 4.500 2-8.500-6.500-6 8.500-1z"/>');
// Mỗi mức năng lượng một gương mặt: mắt, miệng.
const LOOK = ['<path d="M36 52l10 4M84 52l-10 4M50 78q5-5 10 0t10 0"/>', '<path d="M37 56h9M74 56h9M52 78q8-5 16 0"/>', '<path d="M41 52v5M79 52v5M52 74q8 5 16 0" stroke-width="5"/>', '<path d="M41 50v5M79 50v5" stroke-width="6"/><path d="M46 70q14 15 28 0"/>', '<path d="M35 55q6-9 12 0M73 55q6-9 12 0"/><path d="M45 68h30q-3 17-15 17T45 68z" fill="#3a1d33"/>'];
const BALL = n => art('ma', clay('mag', n ? `color-mix(in oklab,var(--c) 70%,${['#8a7ad0', '#5f9fd0', '#e0a93a', '#ee8a55', '#e0709f'][n - 1]})` : '#cfcfd2'), `<circle cx="60" cy="62" r="47" fill="url(#mag)"/><ellipse cx="42" cy="32" rx="13" ry="7" fill="#fff" opacity=".4" transform="rotate(-32 42 32)"/><g fill="none" stroke="#2a1a2b" stroke-width="3.500" stroke-linecap="round" stroke-linejoin="round">${LOOK[(n || 3) - 1]}</g>${n > 2 ? '<g fill="#e8587f" opacity=".28"><ellipse cx="32" cy="68" rx="7" ry="4.500"/><ellipse cx="88" cy="68" rx="7" ry="4.500"/></g>' : ''}`);
// Đồng hồ hẹn giờ: phần tím là số phút đã học, đầy một vòng là 60 phút.
const TIMER = m => { const a = Math.min(.999, m / 60) * 2 * Math.PI, x = 60 + 31 * Math.sin(a), y = 64 - 31 * Math.cos(a); return art('dh', clay('dhv', '#9b8be6') + clay('dhm', '#f7f5fd'), `<rect x="53" y="7" width="14" height="14" rx="5" fill="url(#dhv)"/><circle cx="60" cy="64" r="46" fill="url(#dhv)"/><circle cx="60" cy="64" r="37" fill="url(#dhm)"/>${m ? `<path fill="#8a78e0" d="M60 64V33A31 31 0 ${a > Math.PI ? 1 : 0} 1 ${x} ${y}z"/>` : ''}<g stroke="#4b3f86" stroke-width="2" stroke-linecap="round">${Array.from({ length: 12 }, (_, i) => `<path d="M60 30v3" transform="rotate(${i * 30} 60 64)"/>`).join('')}</g><circle cx="60" cy="64" r="6" fill="url(#dhv)"/>`); };
const ARROW = '<svg viewBox="0 0 18 18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.500" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14 14 4M6 4h8v8"/></svg>', BACK = '<svg viewBox="0 0 18 18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.500" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4 3.500 7.500 7 11M4 7.500h6.500a4 4 0 0 1 0 8H8"/></svg>';
const CLIP = '<svg class="clip7" viewBox="0 0 26 26" aria-hidden="true" fill="currentColor"><path fill-rule="evenodd" d="M13 3a7 7 0 0 1 7 7v5H6v-5a7 7 0 0 1 7-7zm0 4a3 3 0 1 0 0 6 3 3 0 0 0 0-6z"/><rect x="2" y="14" width="22" height="7" rx="3.500"/></svg>';
// id riêng cho từng chỗ: trên điện thoại thanh bên bị ẩn, màu dùng chung id với nó sẽ mất theo.
const TATA = id => `<span class="tata">Tata<svg class="crown" viewBox="0 0 66 50" aria-hidden="true"><defs>${clay(id, '#edbd4f')}</defs><path fill="url(#${id})" stroke="url(#${id})" stroke-width="5" stroke-linejoin="round" d="M9 41 5 15l14 11L33 7l14 19 14-11-4 26z"/><path d="M11 41q22 6 44 0" fill="none" stroke="#c98f2b" stroke-width="3" stroke-linecap="round"/><g fill="#f0a8c8"><circle cx="5" cy="13" r="4"/><circle cx="33" cy="6" r="4.500"/><circle cx="61" cy="13" r="4"/><circle cx="33" cy="33" r="3.500"/></g></svg></span>`;
const over = new Set();
function tiles(s) {
  const w = drunk('water', s), z = metric('sleep', s), m = sumStudy(s), e = metric('energy', s), less = (d, t, off) => `<button class="round" ${d} aria-label="${t}" ${off ? 'disabled' : ''}>−</button>`;
  const ds = Array.from({ length: 7 }, (_, i) => add(s, i - 6)), mean = l => { const g = l.filter(Boolean); return g.length ? g.reduce((a, b) => a + b, 0) / g.length : 0; };
  // Mặt trước là hôm nay, lật ra sau là 7 ngày.
  const hang = (k, c, name, pic, big, sub, act, v, top, say) => { const a = mean(v), on = over.has(k); return `<div class="hang ${on ? 'over' : ''}" ${dye(c)} data-card="${k}"><div class="sheet"><div class="side" ${on ? 'inert' : ''}>${CLIP}<div class="row"><h2>${name}</h2><span>Hôm nay</span></div><div class="panel">${pic}</div><p class="big">${big}</p><p class="quiet">${sub}</p><div class="foot">${act}<button class="arrow" data-do="over" data-k="${k}" aria-label="Xem ${name.toLowerCase()} 7 ngày qua">${ARROW}</button></div></div>
<div class="side rear" ${on ? '' : 'inert'}>${CLIP}<div class="row"><h2>${name}</h2><span>7 ngày qua</span></div><p class="big">${a ? say(a) : 'Chưa ghi'}</p><p class="quiet">${a ? 'Trung bình mỗi ngày có ghi' : 'Ghi vài ngày để thấy ở đây'}</p><div class="week7" role="img" aria-label="${ds.map((d, i) => `${short(d)}: ${v[i] ? say(v[i]) : 'chưa ghi'}`).join(', ')}">${ds.map((d, i) => `<span class="${d === s ? 'now' : ''}"><i style="height:${Math.min(1, (v[i] || 0) / Math.max(top, ...v.map(x => x || 0))) * 100}%"></i>${short(d)}</span>`).join('')}</div><div class="foot"><a class="act" href="#/${k === 'hoc' ? 'hoc' : 'suc-khoe'}">Mở ${k === 'hoc' ? 'Học tập' : 'Sức khỏe'}</a><button class="arrow" data-do="over" data-k="${k}" aria-label="Lật lại ${name.toLowerCase()} hôm nay">${BACK}</button></div></div></div></div>`; };
  const picks = `<div class="picks" role="group" aria-label="Năng lượng">${FEEL.map((t, i) => `<button data-do="energy" data-n="${i + 1}" class="${i + 1 === e ? 'on' : ''}" aria-pressed="${i + 1 === e}" aria-label="${t}" title="${t}">${face(i + 1)}</button>`).join('')}</div>`;
  return `<div class="wide tiles"><div class="rope">${hang('nuoc', 2, 'Nước', GLASS(w / ENOUGH), ml(w), w >= ENOUGH ? `Đã đủ, ${cups(w)}/${ENOUGH} cốc` : `${cups(w)}/${ENOUGH} cốc, mỗi cốc ${CUP} ml`, less('data-do="drink" data-k="water" data-n="-1"', 'Bớt 1 cốc nước', !w) + '<button class="btn" data-do="drink" data-k="water">+ 1 cốc</button>', ds.map(d => drunk('water', d)), ENOUGH, ml)}
${hang('suc', e ? MOOD[e - 1] : 1, 'Năng lượng', BALL(e || 0) + picks, e ? FEEL[e - 1] : 'Chưa ghi', e ? 'Chạm mặt khác để đổi' : 'Chạm một gương mặt để ghi', '<span>Xem 7 ngày qua</span>', ds.map(d => metric('energy', d) || 0), 5, n => `${vnum(n, 1)}/5`)}
${hang('ngu', 4, 'Giấc ngủ', MOON, z ? hours(z) : 'Chưa ghi', z ? 'Đêm qua' : 'Đêm qua ngủ bao lâu?', less('data-do="sleep" data-n="-30"', 'Bớt 30 phút ngủ', !z) + `<button class="btn" data-do="sleep" data-n="30">${z ? '+ 30 phút' : 'Ghi 7 giờ'}</button>`, ds.map(d => metric('sleep', d) || 0), 480, n => hours(Math.round(n)))}
${hang('hoc', 3, 'Học tập', TIMER(m), m ? hours(m) : 'Chưa học', m >= 60 ? 'Đã hơn một giờ' : 'Một vòng đồng hồ là 60 phút', '<button class="btn" data-do="session">Ghi buổi học</button>', ds.map(d => sumStudy(d)), 60, n => hours(Math.round(n)))}
<svg class="cord" viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true"><path d="M0 0Q50 48 100 0"/></svg></div></div>`;
}
const nth = s => Math.floor(at(s) / 864e5);
const ASK = ['Điều gì hôm nay làm mình vui?', 'Hôm nay mình biết ơn ai, vì chuyện gì?', 'Chuyện gì đang chiếm nhiều sức của mình nhất?', 'Hôm nay mình học được gì mới?', 'Mình đã làm tốt điều gì mà chưa tự khen?', 'Nếu được làm lại hôm nay, mình đổi gì?', 'Lúc nào trong ngày mình thấy nhẹ nhõm nhất?', 'Ngày mai mình mong chờ điều gì?', 'Mình đang tránh việc gì, vì sao?', 'Hôm nay cơ thể mình thấy thế nào?', 'Ai làm mình cười hôm nay?', 'Một điều nhỏ mình muốn nhớ về hôm nay?', 'Gần đây mình tiến bộ ở chỗ nào?', 'Mình cần thêm gì để ngày mai dễ chịu hơn?'];
// Câu Tata tự chép trong sách và khóa học, mỗi ngày một câu.
function quoteBox(s) {
  const l = library().flatMap(b => (b.data.quotes || '').split('\n').map(x => x.replace(/^[\s>*-]+/, '').trim()).filter(x => x && x.length < 300).map(x => [x, b]));
  if (!l.length) return ''; const [q, b] = l[nth(s) % l.length];
  return `<figure class="quote"><blockquote>${esc(q)}</blockquote><figcaption><a href="${href(b)}">${esc(b.data.title)}</a></figcaption></figure>`;
}
function backThen(s) {
  const m = s.slice(0, 7), y = +s.slice(0, 4), d = s.slice(7);
  const l = [[addMonth(m, -1) + d, 'Tháng trước'], ...Array.from({ length: 5 }, (_, i) => [y - 1 - i + s.slice(4), i ? `${i + 1} năm trước` : 'Năm trước'])].filter(([x]) => get('diary:' + x)?.data.body?.trim());
  return l.length ? `<div><h2>Ngày này trước đây</h2>${l.map(([x, t]) => `<a class="line two-line" href="#/ngay/${x}"><small class="quiet">${t}, ${dm(x)}/${x.slice(0, 4)}</small><span class="clip">${esc(get('diary:' + x).data.body.trim().split('\n')[0])}</span></a>`).join('')}</div>` : '';
}
function soon(s) {
  const l = list('goal').filter(g => !g.data.done && g.data.due >= s).sort((a, b) => a.data.due < b.data.due ? -1 : 1).slice(0, 3);
  return l.length ? `<div><h2>Sắp tới</h2><div class="soon">${l.map(g => { const n = nth(g.data.due) - nth(s); return `<button ${dye(tint(g))} data-do="goal" data-id="${g.id}"><b>${n || 'Hôm nay'}</b>${n ? '<span class="quiet">ngày nữa</span>' : ''}<span>${esc(g.data.title)}</span><small class="quiet">${dm(g.data.due)}</small></button>`; }).join('')}</div></div>` : '';
}
const streak = (h, s) => { let n = 0; if (!done(h, s)) s = add(s, -1); while (done(h, s)) { n++; s = add(s, -1); } return n; };
// Chỉ nói khi mỗi bên có ít nhất 5 ngày và lệch rõ. Đây là hai việc đi cùng nhau, không phải nguyên nhân.
function insight(s) {
  const ds = Array.from({ length: 60 }, (_, i) => add(s, -i)).filter(x => metric('energy', x)), avg = l => l.reduce((n, x) => n + metric('energy', x), 0) / l.length;
  const best = habits().map(h => [h, ds.filter(x => done(h.id, x)), ds.filter(x => !done(h.id, x))]).filter(([, a, b]) => a.length >= 5 && b.length >= 5).map(([h, a, b]) => [h, avg(a), avg(b)]).sort((a, b) => Math.abs(b[1] - b[2]) - Math.abs(a[1] - a[2]))[0];
  return best && Math.abs(best[1] - best[2]) >= .3 ? `<p class="quiet">60 ngày qua, năng lượng trung bình ${vnum(best[1], 1)}/5 vào ngày có ${esc(best[0].data.name)}, ${vnum(best[2], 1)}/5 vào ngày không có.</p>` : '';
}
// Các mục của trang Tổng quan: trang trái là hôm nay, trang phải là cả tháng. Ẩn, hiện và đổi thứ tự được.
const BLOCKS = [{ tiles: 'Nước, năng lượng, giấc ngủ, học', day: 'Lịch trong ngày', habits: 'Thói quen hôm nay', soon: 'Sắp tới', ask: 'Câu hỏi nhật ký', quote: 'Câu trong sách', then: 'Ngày này trước đây', aims: 'Mục tiêu đang làm', doing: 'Đang học, đang đọc' },
  { sums: 'Con số của tháng', strips: 'Thói quen trong tháng', mood: 'Năng lượng trong tháng', drinks: 'Đã uống', weight: 'Cân nặng', charts: 'Giờ học, sức khỏe', look: 'Nhìn lại tháng' }];
// Các ô của một tháng, Trang chủ, Thói quen và Sức khỏe cùng lấy từ đây.
function monthBoxes() {
  const s = today(), m = month(), ds = monthDays(m), a = ds[0], b = ds.at(-1), now = m === s.slice(0, 7), hs = habits(), doing = library().filter(x => x.data.state === 'doing'), run = h => streak(h.id, s), w = list('weight').filter(r => r.day.startsWith(m)).sort((a, b) => a.day < b.day ? -1 : 1), v = w.map(r => r.data.v), lo = Math.min(...v), hi = Math.max(...v);
  const X = s => (num(s) - .5) / ds.length * 100, Y = n => hi === lo ? 50 : 92 - (n - lo) / (hi - lo) * 84, st = ds.map(s => sumStudy(s));
  const axis = `<div class="axis" aria-hidden="true"><span>${dm(ds[0])}</span><span>${dm(ds.at(-1))}</span></div>`;
  const cols = (t, n, f, avg) => { const got = n.filter(Boolean), sum = got.reduce((a, b) => a + b, 0), max = Math.max(...n, 60); return got.length ? `<div><h2>${t}</h2><p class="quiet">${avg ? `Trung bình ${f(Math.round(sum / got.length))}` : `Cả tháng ${f(sum)}`}<br>Nhiều nhất ${f(Math.max(...n))}</p><div class="cols" role="img" aria-label="${t} từng ngày trong tháng">${ds.map((s, i) => `<i style="height:${n[i] / max * 100}%" title="${dm(s)}: ${f(n[i])}"></i>`).join('')}</div>${axis}</div>` : ''; };
  const health = () => Object.entries(HEALTH).map(([k, [t, f]]) => cols(t, ds.map(s => metric(k, s) || 0), f, true)).join('');
  const sums = [[ds.reduce((n, s) => n + hs.filter(h => done(h.id, s)).length, 0), 'lượt thói quen'], [(sumStudy(a, b) / 60).toLocaleString('vi-VN', { maximumFractionDigits: 1 }), 'giờ học'], [sumRead('course', a, b), 'bài học'], [sumRead('book', a, b), 'trang sách'], [wetDays(a, b), 'ngày đủ nước']];
  const tally = (t, l, more = '') => l.some(x => x[1]) ? `<div><h2>${t}</h2><dl class="tally">${l.map(([i, n, w, col]) => `<div ${dye(col)} class="${n ? '' : 'none'}"><dt>${i}<span>${w}</span></dt><dd>${vnum(n)}</dd></div>`).join('')}</dl>${more}</div>` : '';
  return {
    habits: () => now && todayBox(), day: () => now && dayStrip(s), tiles: () => now && tiles(s), soon: () => now && soon(s), quote: () => now && quoteBox(s), then: () => now && backThen(s), aims: () => aims(a),
    ask: () => now && `<div><h2>${ASK[nth(s) % ASK.length]}</h2>${area('diary:' + s, 'Nhật ký hôm nay', 'Viết vài dòng, sẽ nằm trong Nhật ký của hôm nay.', 108)}</div>`,
    doing: () => now && doing.length && `<div><h2>Đang học, đang đọc</h2>${doing.map(x => libRow(x, true)).join('')}</div>`,
    sums: () => `<dl class="sums">${sums.map(([n, t]) => `<div><dd>${n}</dd><dt>${t}</dt></div>`).join('')}</dl>`,
    strips: () => `<div><h2>Thói quen trong tháng</h2>${hs.length ? hs.map(h => { const k = ds.filter(s => done(h.id, s)).length; return `<div class="strip" ${dye(hue(h))}><div class="row"><span>${esc(h.data.name)}</span><span class="quiet">${k} lần${now && run(h) > 2 ? `, ${run(h)} ngày liền` : ''}</span></div><div role="img" aria-label="${esc(h.data.name)}: ${k} lần trong tháng">${ds.map(s => `<i class="${done(h.id, s) ? 'on' : ''}" title="${dm(s)}"></i>`).join('')}</div></div>`; }).join('') + axis : empty('Chưa có thói quen nào. Thêm ở mục Thói quen.')}</div>`,
    mood: () => tally('Năng lượng trong tháng', FEEL.map((t, i) => [face(i + 1), ds.filter(s => metric('energy', s) === i + 1).length, t, MOOD[i]]), now ? insight(s) : ''),
    drinks: () => tally('Đã uống', Object.entries(DRINKS).map(([k, [t, col]]) => [svg('v:drink-' + k), drunk(k, a, b), t, col])),
    weight: () => `<div><h2>Cân nặng</h2>${v.length ? `<p class="quiet">${v.length} lần ghi, từ ${vnum(lo, 1)} đến ${vnum(hi, 1)} kg.</p><div class="chart" role="img" aria-label="Cân nặng trong tháng, thấp nhất ${vnum(lo, 1)}, cao nhất ${vnum(hi, 1)} kg"><svg viewBox="0 0 100 100" preserveAspectRatio="none"><polyline points="${w.map(r => X(r.day) + ',' + Y(r.data.v)).join(' ')}"/></svg>${w.map(r => `<i style="left:${X(r.day)}%;top:${Y(r.data.v)}%" title="${dm(r.day)}: ${vnum(r.data.v, 1)} kg"></i>`).join('')}</div>${axis}` : empty('Tháng này chưa ghi cân nặng.')}</div>`,
    charts: () => `<div class="duo">${cols('Giờ học', st, hours) || `<div><h2>Giờ học</h2>${empty('Tháng này chưa ghi giờ học.')}</div>`}${health()}</div>`, health: () => health() && `<div class="duo">${health()}</div>`,
    look: () => `<div><h2>Nhìn lại tháng</h2><p class="quiet">Điều gì vui nhất? Mình học được gì? Tháng sau đổi gì?</p>${md('note:thang-' + m, 'body', 'Nhìn lại tháng', 'Viết ở đây, sẽ nằm trong Ghi chú')}</div>`,
  };
}
const layout = () => get('setting:tong-quan')?.data || {};
const inOrder = i => { const o = layout().order || [], at = k => o.indexOf(k); return Object.keys(BLOCKS[i]).sort((a, b) => at(a) - at(b)); };

/* ---------- Học tập ---------- */
const PLAN = 'kế hoạch', ofTotal = b => `${unitOf(b)} ${pos(b.id)}/${b.data.total}`;
const states = b => `<fieldset class="states"><legend class="sr">Trạng thái</legend>${[['todo', 'Chưa bắt đầu'], ['doing', b.kind === 'book' ? 'Đang đọc' : 'Đang học'], ['done', 'Đã xong']].map(([k, n]) => `<button data-do="state" data-id="${b.id}" data-v="${k}" aria-pressed="${b.data.state === k}">${n}</button>`).join('')}</fieldset>`;
const jots = b => `<div><h2>Điều sẽ áp dụng</h2>${md(b.id, 'idea', 'Điều sẽ áp dụng', 'Sẽ thử làm gì trước?')}</div><div class="grow"><h2>${b.kind === 'book' ? 'Trích dẫn và ghi chép' : 'Ghi chép'}</h2>${md(b.id, 'quotes', 'Ghi chép', 'Gõ / để thêm danh sách, trích dẫn')}</div>`;
const edits = (b, to) => `<div class="two"><button class="act" data-do="item" data-id="${b.id}">Sửa thông tin</button><button class="act" data-do="trash" data-id="${b.id}" data-to="${to}">Xóa</button></div>`;
const openCourse = c => c.data.url ? `<a class="act" href="${esc(c.data.url)}" target="_blank" rel="noopener">Mở khóa học</a>` : '';
// Nói cần mỗi tuần mấy bài để kịp hẹn, không nhắc chuyện chậm.
function pace(c) {
  const s = today(), { start, due, total, state } = c.data, left = total - pos(c.id);
  if (state === 'done' || left <= 0) return 'Đã xong';
  if (state === 'todo' && start > s) return `Bắt đầu ${dm(start)}${due ? `, xong trước ${dm(due)}` : ''}`;
  if (!due) return `Còn ${left} bài`;
  const days = nth(due) - nth(s) + 1;
  return days <= 0 ? `Còn ${left} bài, đã hẹn xong ${dm(due)}` : days <= 7 ? `Còn ${left} bài, xong trước ${dm(due)}` : `Còn ${left} bài, mỗi tuần ${Math.ceil(left * 7 / days)} bài là xong trước ${dm(due)}`;
}
const courseRow = c => `<div class="course">${libRow(c, c.data.state === 'doing')}<div class="row"><span class="quiet">${pace(c)}</span>${openCourse(c)}</div></div>`;
function subject(h, l) {
  const s = today(), ds = week(s), k = ds.filter(x => done(h.id, x)).length, run = streak(h.id, s), on = l.filter(c => c.data.state === 'doing'), soon = l.filter(c => c.data.state === 'todo');
  return `<div ${dye(hue(h))}><div class="row"><h2>${esc(h.data.name)}</h2><span class="quiet">${run > 2 ? `${run} ngày liền` : `${k}/${h.data.goal} lần tuần này`}</span></div>
<div class="days" role="group" aria-label="${esc(h.data.name)} trong tuần">${ds.map(x => `<button data-do="check" data-id="${h.id}" data-d="${x}" class="${x === s ? 'now' : ''}" aria-pressed="${done(h.id, x)}" aria-label="${DOW[dow(x)]} ${dm(x)}" ${x > s ? 'disabled' : ''}>${short(x)}</button>`).join('')}</div>
${on.map(courseRow).join('')}${soon.map(c => `<a class="line two-line" href="${href(c)}"><span class="clip">${esc(c.data.title)}</span><small class="quiet">${pace(c)}</small></a>`).join('')}
<div class="two wrap">${on[0] ? `<button class="act" data-do="session" data-of="${on[0].id}">Ghi buổi học</button>` : ''}<button class="act" data-do="session" data-of="${h.id}">Ghi buổi ôn</button></div></div>`;
}
function weekBox() {
  const ds = week(today()), n = ds.map(s => sumStudy(s)), all = sumStudy(ds[0], ds[6]), max = Math.max(...n, 30), k = sumRead('course', ds[0], ds[6]);
  return `<div><h2>Tuần này</h2><p class="figure">${all ? hours(all) : 'Chưa ghi'}</p><p class="quiet">${sessions(ds[0], ds[6]).length} buổi học, ${vnum(k)} bài mới</p><div class="cols" role="img" aria-label="Phút học từng ngày trong tuần: ${ds.map((s, i) => `${short(s)} ${n[i]}`).join(', ')}">${ds.map((s, i) => `<i style="height:${n[i] / max * 100}%" title="${dm(s)}: ${hours(n[i])}"></i>`).join('')}</div><div class="axis even" aria-hidden="true">${ds.map(s => `<span>${short(s)}</span>`).join('')}</div></div>`;
}
const sessionList = (l, one) => `<div><h2>Buổi học gần đây</h2>${l.map(r => { const o = get(r.data.of)?.data; return `<button class="line two-line" data-do="session" data-id="${r.id}"><small class="quiet">${dm(r.day)}, ${hours(r.data.n)}</small>${one ? '' : `<span class="clip">${esc(o ? o.title || `Ôn ${o.name}` : 'Buổi học')}</span>`}${r.data.note ? `<small class="${one ? '' : 'quiet'}">${esc(r.data.note)}</small>` : ''}</button>`; }).join('') || empty('Ghi buổi học đầu tiên để thấy tiến trình ở đây.')}</div>`;
// Mỗi khóa là một thanh từ ngày bắt đầu tới ngày hẹn xong, phần đậm là đã học. Chấm là ngày hẹn của mục tiêu.
function gantt(all, y) {
  const a = y + '-01-01', n = nth(y + '-12-31') - nth(a) + 1, x = s => Math.min(100, Math.max(0, (nth(s) - nth(a)) / n * 100)), now = `<u style="left:${x(today())}%"></u>`;
  const l = all.filter(c => c.data.start && c.data.due && c.data.start <= y + '-12-31' && c.data.due >= a), g = list('goal').filter(g => g.data.due?.startsWith(y)).sort((a, b) => a.data.due < b.data.due ? -1 : 1);
  if (!l.length && !g.length) return `<div class="wide">${empty('Đặt ngày bắt đầu và ngày xong cho khóa học để thấy lịch cả năm.')}</div>`;
  return `<div class="wide gantt"><div class="months" aria-hidden="true"><span></span><div>${Array.from({ length: 12 }, (_, i) => `<span>T${i + 1}</span>`).join('')}</div></div>${l.map(c => { const left = x(c.data.start), w = Math.max(1.2, x(add(c.data.due, 1)) - left); return `<a style="--c:var(--c${tint(c)})" href="${href(c)}"><span>${esc(c.data.title)}<small class="quiet">${dm(c.data.start)} đến ${dm(c.data.due)}</small></span><div>${now}<i style="left:${left}%;width:${w}%"><b style="width:${Math.min(100, pos(c.id) / c.data.total * 100)}%"></b></i></div></a>`; }).join('')}${g.map(g => `<button ${dye(tint(g))} data-do="goal" data-id="${g.id}"><span>${esc(g.data.title)}<small class="quiet">${dm(g.data.due)}</small></span><div>${now}<em style="left:${x(g.data.due)}%"></em></div></button>`).join('')}</div>`;
}

/* ---------- Các trang ---------- */
const V = {
  ngay() {
    const s = day(), doing = library().filter(b => b.data.state === 'doing');
    return spread(`${head(`${DOW[dow(s)]}, <br>${num(s)} tháng ${+s.slice(5, 7)}`, '', arrows('#/ngay/' + add(s, -7), '#/ngay/' + add(s, 7), 'Tuần'))}${s === today() ? '' : `<a class="act back" href="#/ngay/${today()}">Về hôm nay</a>`}
${claudeNotes(s)}${habitTable(week(s), s)}${rhythm(week(s))}${aims(s)}
<div><h2>Đang học, đang đọc</h2>${doing.map(b => libRow(b, s <= today())).join('')}${studyRow(s)}<div class="two wrap"><button class="act" data-do="item" data-id="">Thêm sách hoặc khóa học</button><button class="act" data-do="tip">Ghi kiến thức, mẹo</button></div></div>`,
    `${energyBox(s)}
<div><h2>Nhật ký</h2>${area('diary:' + s, 'Nhật ký', 'Hôm nay thế nào?', 240)}</div>${drinkBox(s)}${healthBox(s)}${weightBox(s)}
<div class="grow"><h2>Ghi chú trong ngày</h2>${md('note:' + s, 'body', 'Ghi chú trong ngày', 'Gõ / để thêm danh sách, [[ để liên kết')}</div>`, 'Thói quen, mục tiêu', 'Nhật ký');
  },
  tuan() {
    const ds = week(day()), a = ds[0], b = ds[6], rv = get('review:' + a), fin = rv?.status === 'final';
    const facts = [[sumStudy(a, b), hours, 'học'], [sumRead('book', a, b), vnum, 'trang sách'], [sumRead('course', a, b), vnum, 'bài học'], [list('check').filter(r => within(r, a, b)).length, vnum, 'lần làm thói quen']].filter(f => f[0] > 0);
    return spread(`${head(`Tuần ${weekNo(a)}`, `${dm(a)} đến ${dm(b)}, ${b.slice(0, 4)}`, arrows('#/tuan/' + add(a, -7), '#/tuan/' + add(a, 7), 'Tuần'))}
${habitTable(ds)}${rhythm(ds)}<div><h2>Kế hoạch tuần</h2>${area('plan:' + a, 'Kế hoạch tuần', 'Tuần này muốn làm gì?', 240)}</div>`,
    `<div><h2>Nhật ký trong tuần</h2>${ds.map(s => { const e = metric('energy', s), t = get('diary:' + s)?.data.body?.trim().split('\n')[0]; return `<a class="line" href="#/ngay/${s}"><span class="quiet">${short(s)} ${num(s)}</span><span class="clip">${esc(t) || '<span class="quiet">·</span>'}</span>${e ? face(e) : ''}</a>`; }).join('')}</div>
<div><div class="row"><h2>Nhìn lại tuần</h2>${rv?.data.body ? `<button class="act" data-do="review" data-id="review:${a}">${fin ? 'Sửa tiếp' : 'Chốt tuần'}</button>` : ''}</div>${facts.length ? `<p class="quiet">${facts.map(([n, f, t]) => `${f(n)} ${t}`).join(', ')}.</p>` : ''}${area('review:' + a, 'Nhìn lại tuần', 'Điều gì đáng nhớ? Tuần sau đổi gì?', 280, fin)}${fin ? empty('Đã chốt. Bấm Sửa tiếp nếu muốn viết thêm.') : ''}</div>`, 'Kế hoạch', 'Nhìn lại');
  },
  thang() {
    const m = month(), ds = monthDays(m), pad = (dow(ds[0]) + 6) % 7, a = ds[0], b = ds.at(-1);
    return spread(`${head(monthName(m), m.slice(0, 4), arrows('#/thang/' + addMonth(m, -1), '#/thang/' + addMonth(m, 1), 'Tháng'))}
<div class="cal"><span>T2</span><span>T3</span><span>T4</span><span>T5</span><span>T6</span><span>T7</span><span>CN</span>${'<i></i>'.repeat(pad)}${ds.map(s => { const e = metric('energy', s), d = get('diary:' + s)?.data.body; return `<a href="#/ngay/${s}" class="${s === today() ? 'now' : ''}" aria-label="${DOW[dow(s)]} ${dm(s)}${d ? ', có nhật ký' : ''}${e ? ', ' + FEEL[e - 1] : ''}"><b>${num(s)}</b>${e ? face(e) : ''}${d ? '<u></u>' : ''}</a>`; }).join('')}</div><p class="quiet">Dấu chấm là ngày có nhật ký.</p>`,
    `${goals(m, 'Mục tiêu tháng')}<div><h2>Tổng kết tháng</h2><dl><dt>Giờ học</dt><dd>${hours(sumStudy(a, b))}</dd><dt>Trang đã đọc</dt><dd>${vnum(sumRead('book', a, b))}</dd><dt>Bài đã học</dt><dd>${vnum(sumRead('course', a, b))}</dd><dt>Ngày uống đủ nước</dt><dd>${vnum(wetDays(a, b))}</dd>${Object.entries(DRINKS).filter(([k]) => k !== 'water' && drunk(k, a, b)).map(([k, [t]]) => `<dt>${t}</dt><dd>${vnum(drunk(k, a, b))} ly</dd>`).join('')}${habits().map(h => `<dt>${esc(h.data.name)}</dt><dd>${ds.filter(s => done(h.id, s)).length} lần</dd>`).join('')}</dl></div>`, 'Lịch', 'Mục tiêu');
  },
  nam() {
    const y = /^\d{4}/.test(route.a) ? route.a.slice(0, 4) : today().slice(0, 4), n = {};
    for (const r of rows.values()) if (!r.deleted && r.day?.startsWith(y) && !HEALTH[r.kind]) n[r.day] = (n[r.day] || 0) + 1;
    return spread(`${head(y, '', arrows('#/nam/' + (y - 1), '#/nam/' + (+y + 1), 'Năm'))}
<div class="year">${Array.from({ length: 12 }, (_, i) => { const m = `${y}-${String(i + 1).padStart(2, '0')}`; return `<a href="#/thang/${m}" aria-label="${monthName(m)}">T${i + 1}</a>${monthDays(m).map(s => `<a href="#/ngay/${s}" tabindex="-1" aria-hidden="true" class="l${Math.min(3, Math.ceil((n[s] || 0) / 2))} ${s === today() ? 'now' : ''}" title="${dm(s)}"></a>`).join('')}${'<i></i>'.repeat(31 - monthDays(m).length)}`; }).join('')}</div><p class="quiet">Mỗi ô là một ngày, càng đậm là ghi càng nhiều. Chạm để mở ngày đó.</p>`,
    goals(y, 'Mục tiêu năm') + `<a class="act start" href="#/muc-tieu/${y}">Xem mục tiêu quý và tháng</a>`, 'Lịch', 'Mục tiêu');
  },
  'muc-tieu'() {
    // Cuối năm mà năm nay chưa đặt gì thì mở sẵn năm sau.
    const now = today().slice(0, 4), has = y => list('goal').some(g => g.data.period.startsWith(y)), y = /^\d{4}$/.test(route.a) ? route.a : !has(now) && has(String(+now + 1)) ? String(+now + 1) : now;
    const ms = [...new Set([y === now ? today().slice(0, 7) : y + '-01', ...list('goal').map(g => g.data.period).filter(p => p.startsWith(y) && /^\d{4}-\d/.test(p))])].sort();
    return spread(`${head('Mục tiêu', y, arrows('#/muc-tieu/' + (y - 1), '#/muc-tieu/' + (+y + 1), 'Năm'))}${goals(y, 'Cả năm')}${[1, 2, 3, 4].map(q => goals(`${y}-Q${q}`, `Quý ${q}`)).join('')}`,
    ms.map(m => goals(m, monthName(m))).join(''), 'Năm và quý', 'Từng tháng');
  },
  'theo-doi'() {
    const s = today(), m = month(), now = m === s.slice(0, 7), box = monthBoxes(), page = i => inOrder(i).filter(k => !layout().hide?.includes(k)).map(k => box[k]() || '').join('');
    const go = arrows('#/theo-doi/' + addMonth(m, -1), '#/theo-doi/' + addMonth(m, 1), 'Tháng'), h = +new Date().toLocaleString('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit' });
    const arrange = '<button class="act start" data-do="arrange">Sắp xếp trang này</button>';
    return now ? spread(head(`Chào buổi ${h < 11 ? 'sáng' : h < 13 ? 'trưa' : h < 18 ? 'chiều' : 'tối'}, ${TATA('vm1')}`, `${DOW[dow(s)]}, ${num(s)} tháng ${+s.slice(5, 7)}, ${s.slice(0, 4)}`) + page(0) + arrange, head(monthName(m), m.slice(0, 4), go) + page(1), 'Hôm nay', 'Cả tháng')
      : spread(head(monthName(m), m.slice(0, 4), go) + page(0) + `<a class="act start" href="#/theo-doi">Về tháng này</a>`, page(1), 'Mục tiêu', 'Cả tháng');
  },
  'thoi-quen'() {
    const m = month(), box = monthBoxes(), ds = week(today());
    return spread(head('Thói quen', 'Tuần này') + habitTable(ds, today()) + rhythm(ds), head(monthName(m), m.slice(0, 4), arrows('#/thoi-quen/' + addMonth(m, -1), '#/thoi-quen/' + addMonth(m, 1), 'Tháng')) + box.strips(), 'Tuần này', 'Cả tháng');
  },
  'suc-khoe'() {
    const s = today(), m = month(), box = monthBoxes();
    return spread(head('Sức khỏe', `Hôm nay, ${dm(s)}`) + energyBox(s) + drinkBox(s) + weightBox(s) + healthBox(s), head(monthName(m), m.slice(0, 4), arrows('#/suc-khoe/' + addMonth(m, -1), '#/suc-khoe/' + addMonth(m, 1), 'Tháng')) + ['mood', 'drinks', 'weight', 'health'].map(k => box[k]() || '').join(''), 'Hôm nay', 'Cả tháng');
  },
  'tai-chinh'() {
    const now = today().slice(0, 7), y = /^\d{4}$/.test(route.a) ? route.a : now.slice(0, 4), m = now.startsWith(y) ? now : '', all = saves(y), got = paid(y, y + '-12-31'), sum = total(got), want = all.reduce((n, g) => n + g.data.target, 0);
    const mine = saves(m), inMonth = total(paid(m, m + '-31'));
    const kinds = Object.entries(SAVE).map(([k, [t, c]]) => { const l = got.filter(r => r.data.how === k), q = l.reduce((n, r) => n + (r.data.qty || 0), 0); return l.length ? `<div class="line" ${dye(c)}>${saveIcon(k)}<span>${t}${q ? `<small class="quiet">${vnum(q, q % 1 ? 1 : 0)} chỉ</small>` : ''}</span><b>${dong(total(l))}</b></div>` : ''; }).join('');
    return spread(`${head('Tài chính', y, arrows('#/tai-chinh/' + (y - 1), '#/tai-chinh/' + (+y + 1), 'Năm'))}
${m ? `<div><h2>${monthName(m)}</h2><p class="figure">${inMonth ? dong(inMonth) : 'Chưa góp'}</p>${mine.length ? '' : empty('Tháng này chưa có kế hoạch. Mua vàng, gửi tiết kiệm hay cả hai?')}${mine.map(saveRow).join('')}<div class="two wrap"><button class="btn" data-do="pay">Ghi tiền góp</button><button class="act" data-do="saving" data-p="${m}">Thêm kế hoạch</button></div></div>` : ''}
<div ${dye(5)}><h2>Cả năm ${y}</h2><p class="figure">${sum ? dong(sum) : 'Chưa góp'}</p>${want ? `<p class="quiet">Kế hoạch ${dong(want)}, ${sum >= want ? 'đã đủ' : `còn ${dong(want - sum)}`}</p>${bar(sum / want * 100)}` : empty('Đặt kế hoạch từng tháng để thấy tổng cả năm.')}${kinds && `<div class="sorts">${kinds}</div>`}</div>
<div><h2>Góp gần đây</h2>${got.slice(0, 6).map(r => `<button class="line two-line" data-do="pay" data-id="${r.id}"><small class="quiet">${dm(r.day)}, ${esc(SAVE[r.data.how][0].toLowerCase())}${r.data.qty ? ` ${vnum(r.data.qty, r.data.qty % 1 ? 1 : 0)} chỉ` : ''}</small><span>${dong(r.data.n)}</span>${r.data.note ? `<small class="quiet">${esc(r.data.note)}</small>` : ''}</button>`).join('') || empty('Ghi lần góp đầu tiên để thấy ở đây.')}</div>`,
    `${head('Kế hoạch từng tháng', y)}<div class="wide months12">${Array.from({ length: 12 }, (_, i) => { const p = `${y}-${String(i + 1).padStart(2, '0')}`, l = saves(p), w = l.reduce((n, g) => n + g.data.target, 0), n = total(paid(p, p + '-31')); return `<div class="${p === m ? 'now' : ''}" ${dye(5)}><b>${monthName(p)}</b><div class="loose">${l.map(g => `<button class="tag" ${dye(SAVE[g.data.save][1])} data-do="saving" data-id="${g.id}">${saveIcon(g.data.save)}${esc(g.data.title)}, ${dong(g.data.target)}</button>`).join('')}<button class="act" data-do="saving" data-p="${p}" aria-label="Thêm kế hoạch ${monthName(p)}">Thêm</button></div><div>${w || n ? `<span class="quiet">${n ? dong(n) : '0 đ'}${w ? ` / ${dong(w)}` : ''}</span>${w ? bar(n / w * 100) : ''}` : ''}</div></div>`; }).join('')}</div>`, 'Đang góp', 'Từng tháng');
  },
  'chuyen-di'() {
    const y = /^\d{4}$/.test(route.a) ? route.a : today().slice(0, 4), l = trips(y, y + '-12-31'), seen = new Map();
    for (const t of trips()) for (const n of t.data.place.split(',').map(x => x.trim()).filter(Boolean)) { const k = fold(n), o = seen.get(k) || { n, k: 0, c: TRIP[t.data.why][1] }; o.k++; seen.set(k, o); }
    const inYear = new Set(l.flatMap(t => t.data.place.split(',').map(x => fold(x.trim())).filter(Boolean)));
    return spread(`${head('Chuyến đi', y, arrows('#/chuyen-di/' + (y - 1), '#/chuyen-di/' + (+y + 1), 'Năm'))}
<div><h2>Năm ${y}</h2><dl class="sums">${[[l.length, 'chuyến'], [inYear.size, 'nơi'], [l.reduce((n, t) => n + t.data.n, 0), 'ngày']].map(([n, t]) => `<div><dd>${n}</dd><dt>${t}</dt></div>`).join('')}</dl><div class="two wrap"><button class="btn" data-do="trip">Ghi chuyến đi</button></div></div>
<div><h2>Theo loại</h2><div class="sorts">${Object.entries(TRIP).map(([k, [t, c, i]]) => `<div class="line" ${dye(c)}>${svg('v:' + i)}<span>${t}</span><b>${l.filter(x => x.data.why === k).length} chuyến</b></div>`).join('')}</div></div>
<div><h2>Nơi đã đến</h2>${seen.size ? `<div class="loose">${[...seen.values()].sort((a, b) => b.k - a.k || a.n.localeCompare(b.n, 'vi')).map(o => `<span class="tag" ${dye(o.c)}>${esc(o.n)}${o.k > 1 ? `, ${o.k} lần` : ''}</span>`).join('')}</div>` : empty('Các nơi Tata đã đến sẽ gom ở đây, tính mọi năm.')}</div>`,
    `${head('Nhật trình', y)}<div class="wide sorts trips">${l.map(t => `<button class="line" ${dye(TRIP[t.data.why][1])} data-do="trip" data-id="${t.id}">${svg('v:' + TRIP[t.data.why][2])}<span>${esc(t.data.place)}<small class="quiet">${tripDays(t)}, ${TRIP[t.data.why][0].toLowerCase()}</small>${t.data.note ? `<small>${esc(t.data.note)}</small>` : ''}</span></button>`).join('') || empty(`Chưa ghi chuyến nào trong năm ${y}.`)}</div>`, 'Tổng kết', 'Nhật trình');
  },
  hoc() {
    const c = /^course:/.test(route.a) && get(route.a);
    if (c) return spread(`${head(esc(c.data.title), esc(c.data.author || ''))}<a class="act back" href="#/hoc">‹ Học tập</a><div><div class="row"><p class="cap">${ofTotal(c)}</p>${openCourse(c)}</div>${bar(pos(c.id) / c.data.total * 100)}<p class="quiet pace">${pace(c)}</p>${states(c)}</div><div class="two wrap"><button class="btn" data-do="session" data-of="${c.id}">Ghi buổi học</button><button class="act" data-do="pos" data-id="${c.id}">Sửa số bài</button></div>${sessionList(sessions().filter(r => r.data.of === c.id).slice(0, 12), true)}${edits(c, '#/hoc')}`, jots(c), 'Tiến trình', 'Ghi chép');
    const all = list('course').sort((a, b) => (a.data.start || '9') < (b.data.start || '9') ? -1 : 1), open = all.filter(c => c.data.state !== 'done'), fin = all.filter(c => c.data.state === 'done');
    const subj = habits().map(h => [h, open.filter(c => c.data.habit === h.id)]).filter(([, l]) => l.length), rest = open.filter(c => !subj.some(([, l]) => l.includes(c)));
    const y = today().slice(0, 4), loose = open.filter(c => !c.data.start || !c.data.due), plans = notes().filter(n => (n.data.tags || []).includes(PLAN));
    return spread(`${head('Học tập', '', '<button class="btn" data-do="session">Ghi buổi học</button>')}${weekBox()}${subj.map(([h, l]) => subject(h, l)).join('')}${rest.length ? `<div><h2>${subj.length ? 'Khóa khác' : 'Khóa học'}</h2>${rest.map(courseRow).join('')}</div>` : ''}${all.length ? '' : `<div>${empty('Chưa có khóa học nào. Thêm khóa đang học để theo dõi kế hoạch và tiến trình.')}</div>`}${sessionList(sessions().slice(0, 6))}${fin.length ? `<div><h2>Đã xong</h2>${fin.map(c => `<a class="line" href="${href(c)}"><span class="clip">${esc(c.data.title)}</span></a>`).join('')}</div>` : ''}<button class="act start" data-do="item" data-id="" data-kind="course">Thêm khóa học</button>`,
    `${head('Kế hoạch', y)}${gantt(all, y)}${loose.length ? `<div><h2>Chưa xếp lịch</h2>${loose.map(c => `<div class="line"><span class="clip">${esc(c.data.title)}</span><button class="act" data-do="item" data-id="${c.id}">Xếp lịch</button></div>`).join('')}</div>` : ''}<div><div class="row"><h2>Bản kế hoạch</h2><button class="act" data-do="plan">Viết kế hoạch</button></div>${plans.map(noteLine).join('') || empty('Lộ trình và kế hoạch học sẽ nằm ở đây.')}</div>`, 'Đang học', 'Kế hoạch');
  },
  'thu-vien'() {
    // Màn rộng không để trống trang phải: mở sẵn cuốn đang đọc. Điện thoại ẩn trang này khi chưa chọn.
    const all = library().filter(b => b.kind === 'book'), sel = get(route.a) || all.find(b => b.data.state === 'doing') || all[0], group = (st, n) => { const l = all.filter(b => b.data.state === st); return l.length ? `<div><h2>${n}</h2>${l.map(b => libRow(b, st === 'doing')).join('')}</div>` : ''; };
    return spread(`<header><h1>Thư viện</h1><button class="act start" data-do="item" data-id="" aria-label="Thêm vào Thư viện">Thêm</button></header>${all.length || tips().length ? group('doing', 'Đang đọc') + group('todo', 'Chưa bắt đầu') + group('done', 'Đã xong') + (tips().length ? `<div><h2>Kiến thức, mẹo</h2>${tips().map(noteLine).join('')}</div>` : '') : empty('Kệ còn trống. Thêm cuốn đang đọc hoặc một mẹo hay vừa lướt thấy.')}<a class="act start" href="#/note">Tất cả ghi chú</a>`,
    sel ? `<div><a class="act phoneback" href="#/thu-vien">‹ Thư viện</a><h1>${esc(sel.data.title)}</h1><p class="quiet">${[esc(sel.data.author), ofTotal(sel)].filter(Boolean).join(', ')}</p>${bar(pos(sel.id) / sel.data.total * 100)}${states(sel)}</div>${jots(sel)}${edits(sel, '#/thu-vien')}` : empty('Chọn sách để xem tiến độ và ghi chép.'), 'Danh sách', 'Chi tiết');
  },
  note() {
    const sel = rows.get(route.a)?.deleted ? null : /^note:/.test(route.a) && get(route.a) || notes()[0];
    return spread(`<header><h1>Ghi chú</h1><button class="act start" data-do="note">Ghi chú mới</button></header><div><input id="q" type="search" placeholder="Tìm trong ghi chú" aria-label="Tìm trong ghi chú" value="${esc(query)}"></div><div id="notes">${noteList()}</div>`,
    sel ? `<div><a class="act phoneback" href="#/note">‹ Ghi chú</a><h1 class="sr">${esc(noteTitle(sel))}</h1><input class="title" data-in="title" data-id="${sel.id}" value="${esc(sel.data.title)}" placeholder="${esc(sel.day ? noteTitle({ ...sel, data: {} }) : 'Tên ghi chú')}" aria-label="Tên ghi chú" maxlength="300"><input class="tags" data-in="tags" data-id="${sel.id}" value="${esc((sel.data.tags || []).join(', '))}" placeholder="Thẻ, cách nhau bằng dấu phẩy" aria-label="Thẻ"></div><div class="grow">${md(sel.id, 'body', 'Nội dung ghi chú', 'Gõ / để thêm danh sách, [[ để liên kết')}</div>${backlinks(sel)}<div class="two"><button class="act" data-do="save" data-id="${sel.id}">Tải .md</button>${sel.day ? `<a class="act" href="#/ngay/${sel.day}">Mở ngày ${dm(sel.day)}</a>` : ''}<button class="act" data-do="trash" data-id="${sel.id}" data-to="#/note">Xóa</button></div>` : empty('Chọn một ghi chú bên trái hoặc tạo ghi chú mới.'), 'Danh sách ghi chú', 'Ghi chú');
  },
};
let query = '';
const fold = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();
const noteLine = n => `<a class="line two-line" href="#/note/${n.id}" ${n.id === route.a ? 'aria-current="true"' : ''}><span data-title="${n.id}">${esc(noteTitle(n))}</span><small class="quiet clip">${esc(n.data.body.replace(/^\s*- (\[[ x]\] )?/gm, '').replace(/[#>*\\[\]]|&nbsp;/g, '').trim().slice(0, 90)) || '·'}</small></a>`;
function noteList() {
  const q = fold(query.trim()), l = notes().filter(n => !q || fold([noteTitle(n), n.data.body, ...(n.data.tags || []).map(t => '#' + t)].join('\n')).includes(q)), tags = [...new Set(notes().flatMap(n => n.data.tags || []))].sort();
  return `${tags.length ? `<div class="chips">${tags.map(t => `<button data-do="tag" data-t="${esc(t)}" aria-pressed="${query === '#' + t}">#${esc(t)}</button>`).join('')}</div>` : ''}${l.map(noteLine).join('') || empty(q ? 'Không tìm thấy ghi chú nào.' : 'Chưa có ghi chú nào.')}`;
}
function backlinks(n) { const l = notes().filter(x => x.id !== n.id && x.data.body.includes(`[[${noteTitle(n)}]]`)); return l.length ? `<div><h2>Được nhắc tới trong</h2>${l.map(x => `<a class="line" href="#/note/${x.id}">${esc(noteTitle(x))}</a>`).join('')}</div>` : ''; }
function span(p) {
  if (p.length === 4) return [p + '-01-01', p + '-12-31'];
  const y = p.slice(0, 4), q = p[5] === 'Q' ? +p[6] : 0, a = q ? `${y}-${String(q * 3 - 2).padStart(2, '0')}` : p;
  return [a + '-01', monthDays(q ? addMonth(a, 2) : a).at(-1)];
}
function goalRow(g) {
  if (g.data.save) return saveRow(g);
  const d = g.data, x = d.link && get(d.link); let t = '', p = null;
  if (d.link === 'drink:water') { const n = wetDays(...span(d.period)); t = `Đủ nước: ${n}/${d.target} ngày`; p = n / d.target * 100; }
  else if (x?.kind === 'habit') { const [a, b] = span(d.period), n = list('check').filter(r => r.data.habit === x.id && within(r, a, b)).length; t = `${x.data.name}: ${n}/${d.target} lần`; p = n / d.target * 100; }
  else if (x) { t = `${x.data.title}: ${unitOf(x)} ${pos(x.id)}/${x.data.total}`; p = pos(x.id) / x.data.total * 100; }
  return `<div class="goal" ${dye(tint(g))}><div class="task"><input type="checkbox" id="${g.id}" data-goal="${g.id}" ${d.done ? 'checked' : ''} aria-label="Đã đạt: ${esc(d.title)}"><button data-do="goal" data-id="${g.id}" aria-label="Sửa mục tiêu ${esc(d.title)}"><span>${esc(d.title)}</span>${t ? `<small class="quiet">${esc(t)}</small>` : ''}</button></div>${p == null ? '' : bar(p)}</div>`;
}
const saves = p => list('goal').filter(g => g.data.save && g.data.period.startsWith(p)).sort((a, b) => a.data.period + a.data.order < b.data.period + b.data.order ? -1 : 1);
const saveIcon = k => svg('v:' + SAVE[k][2]);
function saveRow(g) {
  const d = g.data, n = paidFor(g);
  return `<div class="goal" ${dye(SAVE[d.save][1])}><div class="task saving">${saveIcon(d.save)}<button data-do="saving" data-id="${g.id}" aria-label="Sửa kế hoạch ${esc(d.title)}"><span>${esc(d.title)}</span><small class="quiet">${n >= d.target ? `Đã đủ ${dong(n)}` : `${n ? dong(n) : '0 đ'} / ${dong(d.target)}`}</small></button>${n >= d.target ? '' : `<button class="act" data-do="pay" data-of="${g.id}" aria-label="Ghi tiền góp: ${esc(d.title)}">Ghi góp</button>`}</div>${bar(n / d.target * 100)}</div>`;
}
const goals = (p, title) => `<div><div class="row"><h2>${title}</h2><button class="act" data-do="goal" data-id="" data-p="${p}" aria-label="Thêm mục tiêu: ${title}">Thêm</button></div>${list('goal').filter(g => g.data.period === p).sort((a, b) => a.data.order - b.data.order).map(goalRow).join('')}</div>`;

/* ---------- Vẽ ---------- */
const PLUS = '<svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M8 2.500v11M2.500 8h11"/></svg>', MARKS = ['hoc', 'thoi-quen', 'suc-khoe', 'tai-chinh', 'muc-tieu', 'chuyen-di', 'thu-vien', 'note'];
const LINE = 'viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"', SUN = `<svg ${LINE}><circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600 7 7M17 17l1.400 1.400M18.400 5.600 17 7M7 17l-1.400 1.400"/></svg>`, DARK = `<svg ${LINE}><path d="M20 14.500A8.500 8.500 0 0 1 9.500 4a8.500 8.500 0 1 0 10.500 10.500z"/></svg>`;
const dark = () => style('mode') === 'may' ? matchMedia('(prefers-color-scheme:dark)').matches : style('mode') === 'toi';
const editors = new Map();
const key = e => e && e !== document.body && (e.id || e.dataset?.f || (Object.keys(e.dataset || {}).length ? JSON.stringify(e.dataset) : e.getAttribute('href')));
const typing = e => e && (e.isContentEditable || e.matches?.('textarea,input:not([type=range],[type=checkbox])'));
const statusText = () => status.err || (pending() ? 'Đang chờ đồng bộ' : status.at ? 'Đã đồng bộ lúc ' + new Date(status.at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : 'Đang kết nối');
function render(pop) {
  const f = key(document.activeElement), scrolled = document.querySelector('.day')?.scrollLeft, pulled = document.querySelector('.tiles')?.scrollLeft;
  for (const k in STYLE) document.documentElement.dataset[k] = style(k);
  document.querySelector('meta[name=theme-color]').content = getComputedStyle(document.body).backgroundColor;
  const kind = ZOOM.includes(route.v) ? 'book' : BOARD.includes(route.v) || route.v === 'hoc' && !get(route.a) ? 'board' : 'pane';
  document.title = route.v === 'theo-doi' ? 'Tata’s Planner' : `${TABS[route.v][1]} · Tata’s Planner`;
  $('app').innerHTML = `<button class="btn skip" data-do="skip">Tới nội dung</button><aside><a class="brand" href="#/theo-doi">${TATA('vm2')}’s Planner</a><nav class="marks" aria-label="Các mục">${tab('theo-doi')}${lich()}${MARKS.map(v => tab(v)).join('')}</nav><button class="flip" data-do="flip">${dark() ? SUN : DARK}<span>${dark() ? 'Nền sáng' : 'Nền tối'}</span></button><button class="flip" data-do="settings">${svg('v:settings-cog')}<span>Cài đặt</span></button></aside>
<div class="body"><div class="top">${kind === 'book' ? zoom() : ''}<button class="ask" data-do="quickly"><span>Ghi nhanh, ví dụ: đọc 20 trang</span><b>Ghi</b></button></div>
<div id="view" tabindex="-1" data-v="${route.v}" data-kind="${kind}" data-leaf="${leaf}" style="--sec:var(--c${TINT[route.v]})" class="${route.a && (route.v === 'note' || route.v === 'thu-vien') ? 'open' : ''}">${V[route.v]()}</div>
<footer class="row"><p class="quiet" id="status">${esc(statusText())}</p></footer></div>
<nav class="phone" aria-label="Điều hướng">${tab('theo-doi')}${lich()}<button class="plus" data-do="quickly" aria-label="Ghi nhanh">${PLUS}</button>${tab('hoc')}<button data-do="more" ${MARKS.slice(1).includes(route.v) ? 'aria-current="page"' : ''}>${ic('more')}Khác</button></nav>`;
  const strip = document.querySelector('.day'); if (strip) strip.scrollLeft = scrolled ?? (nowMin() / 60 - 7) * strip.scrollWidth / 17;
  if (pulled) document.querySelector('.tiles')?.scrollTo({ left: pulled, behavior: 'instant' });
  const live = new Set();
  document.querySelectorAll('[data-md]').forEach(el => {
    const { md: id, field, label, ph } = el.dataset, k = id + '|' + field; live.add(k);
    if (!editors.has(k)) editors.set(k, makeEditor({ value: get(id)?.data[field] || '', placeholder: ph, label,
      titles: () => [...new Set(linkable().map(l => l[0]))], openLink,
      write: v => id.startsWith('note:') ? saveNote(id, { [field]: v }) : put(id, { [field]: v }) }));
    el.append(editors.get(k).box);
  });
  for (const [k, e] of editors) if (!live.has(k)) { e.e.destroy(); editors.delete(k); }
  refresh();
  if (f) [...document.querySelectorAll('#app a,#app button,#app input,#app textarea')].find(e => key(e) === f)?.focus({ preventScroll: true });
  if (pop) document.querySelector(`[data-do=check][data-id="${pop.id}"][data-d="${pop.d}"]`)?.classList.add('pop');
}
// Chỉ thay chữ trong ô đang mở, không vẽ lại trang.
function refresh() {
  document.querySelectorAll('textarea[data-body]').forEach(t => { const v = get(t.dataset.body)?.data.body || ''; if (t.value !== v) { const p = t.selectionStart; t.value = v; if (t === document.activeElement) t.setSelectionRange(p, p); } grow(t); });
  for (const [k, e] of editors) { const [id, f] = k.split('|'); e.sync(get(id)?.data[f] || ''); }
}
let stale;
onChange(why => {
  if (why === 'status') { if ($('status')) $('status').textContent = statusText(); return; }
  if (typing(document.activeElement) || $('dlg').open || holding) { stale = true; refresh(); } else render();
});
let holding = false; addEventListener('pointerdown', () => holding = true); for (const e of ['pointerup', 'pointercancel']) addEventListener(e, () => setTimeout(() => { holding = false; settle(); }, 60));
setInterval(() => { if (route.v === 'theo-doi' && !document.hidden) { stale = true; settle(); } }, 6e5);
const settle = () => { if (stale && !typing(document.activeElement) && !$('dlg').open && !holding) { stale = false; render(); } };
addEventListener('focusout', () => setTimeout(settle, 400));
const saveNote = (id, d) => { const s = id.slice(5), isDay = /^\d{4}-/.test(s) && s.length === 10; put(id, { title: s.startsWith('thang-') ? `Nhìn lại tháng ${+s.slice(11)}, ${s.slice(6, 10)}` : '', body: '', ...rows.get(id)?.data, ...d, at: new Date().toISOString() }, isDay ? { day: s } : {}); if ($('notes')) $('notes').innerHTML = noteList(); };
const newNote = title => { const id = 'note:' + uid(); saveNote(id, { title }); location.hash = '#/note/' + id; };
function openLink(t) { const hit = linkable().find(l => l[0] === t); if (hit) location.hash = hit[1]; else { newNote(t); say(`Đã tạo ghi chú “${t}”`); } }

/* ---------- Hộp thoại ---------- */
function dialog(title, body, submit, ok = 'Lưu') {
  const d = $('dlg');
  d.innerHTML = `<form method="dialog"><h2 id="dt">${esc(title)}</h2>${body}<p class="err" role="alert"></p><div class="row"><button class="act" type="button" data-do="close">${submit ? 'Hủy' : 'Đóng'}</button>${submit ? `<button class="btn" type="submit">${ok}</button>` : ''}</div></form>`;
  d.querySelector('form').onsubmit = e => { e.preventDefault(); const why = submit(Object.fromEntries(new FormData(e.target))); if (why) d.querySelector('.err').textContent = why; else { d.close(); render(); } };
  if (!d.open) d.showModal();
}
$('dlg').addEventListener('close', settle);
const field = (n, label, v, attr = '') => `<label class="field">${label}<input name="${n}" value="${esc(v)}" ${attr}></label>`;
const choice = (n, label, o, v) => `<label class="field">${label}<select name="${n}">${o.map(([k, t]) => `<option value="${esc(k)}" ${k === v ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
const SAY = ['đọc 20 trang', 'xong 1 bài', '2 cốc nước', 'học 45 phút', 'góp 2 triệu mua vàng', 'đi chơi Đà Lạt'];
const KINDS = [['book', 'Sách'], ['course', 'Khóa học'], ['tip', 'Kiến thức, mẹo']];
const DO = {
  close: () => $('dlg').close(),
  skip: () => $('view').focus(),
  leaf({ n }) { leaf = +n; render(); $('view').classList.add('slide'); },
  more: () => dialog('Khác', `<div class="links">${MARKS.slice(1).map(v => `<a href="${tabTo(v)}">${ic(TABS[v][0])}${TABS[v][1]}</a>`).join('')}<button type="button" data-do="settings">${svg('v:settings-cog')}Cài đặt</button></div>`),
  settings: () => dialog('Cài đặt', `${Object.entries(STYLE).map(([k, o]) => `<fieldset><legend>${LEGEND[k]}</legend>${o.map(([v, n, c]) => `<button type="button" data-do="style" data-k="${k}" data-v="${v}" aria-pressed="${style(k) === v}">${c ? `<i style="background:${c}"></i>` : ''}${n}</button>`).join('')}</fieldset>`).join('')}
<div class="links">${[['sync', 'Đồng bộ ngay', statusText()], ['json', 'Tải bản sao lưu'], ['allmd', 'Tải tất cả ghi chú (.md)'], ['logout', 'Đăng xuất']].map(([k, t, q]) => `<button type="button" data-do="${k}">${t}${q ? `<span class="quiet">${esc(q)}</span>` : ''}</button>`).join('')}</div>
<p class="quiet">Icon của <a href="https://www.streamlinehq.com">Streamline</a>, giấy phép <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>, đã đổi màu.</p>`),
  check(d) { const id = checkId(d.id, d.d), on = !done(d.id, d.d); on ? put(id, { habit: d.id }, { day: d.d }) : remove(id); render(on && d); },
  quick(d) { put('habit:' + uid(), { name: d.n, goal: +d.g, icon: d.i, order: habits().length }); render(); },
  habit({ id }) {
    const h = get(id)?.data || { name: '', goal: 5, icon: 'v:book-flip-page' };
    dialog(id ? 'Sửa thói quen' : 'Thói quen mới', `${field('name', 'Tên', h.name, 'required maxlength="80" autocomplete="off"')}${choice('part', 'Buổi', PARTS, h.part || '')}${choice('goal', 'Mỗi tuần', [1, 2, 3, 4, 5, 6, 7].map(n => [String(n), n + ' lần']), String(h.goal))}<div class="pair">${field('at', 'Giờ (không bắt buộc)', h.at || '', 'type="time"')}${field('mins', 'Số phút', h.mins || 30, 'type="number" inputmode="numeric" min="5" max="600"')}</div><fieldset class="grid hues"><legend>Màu</legend>${HUES.map((n, i) => `<label title="${n}" ${dye(i + 1)}><input type="radio" name="color" value="${i + 1}" aria-label="${n}" ${i + 1 === (id ? hue(get(id)) : 1 + list('habit').length % 6) ? 'checked' : ''}><i></i></label>`).join('')}</fieldset><fieldset class="grid"><legend>Icon</legend>${Object.entries(PICK).map(([k, n]) => `<label title="${n}"><input type="radio" name="icon" value="${k}" aria-label="${n}" ${k === h.icon ? 'checked' : ''}>${svg(k)}</label>`).join('')}</fieldset>${id ? `<button class="act" type="button" data-do="off" data-id="${id}">Ngừng theo dõi thói quen này</button>` : ''}`,
      f => { if (!f.name.trim()) return 'Nhập tên thói quen.'; put(id || 'habit:' + uid(), { name: f.name.trim(), goal: +f.goal, part: f.part, icon: f.icon, at: f.at, mins: Math.min(600, Math.max(5, Math.round(+f.mins) || 30)), color: +f.color, order: h.order ?? Date.now() }); });
  },
  off({ id }) { put(id, { off: true }); $('dlg').close(); render(); say('Đã ngừng theo dõi. Các lần đã làm vẫn còn.', () => put(id, { off: false })); },
  weight() { const s = day(); if (s > today()) return; dialog(`Cân nặng ngày ${dm(s)}`, field('v', 'Số cân (kg)', metric('weight', s) ? vnum(metric('weight', s), 1) : '', 'inputmode="decimal" autocomplete="off" required') + (metric('weight', s) ? `<button class="act" type="button" data-do="noweight">Xóa cân nặng ngày này</button>` : ''), f => { const v = Math.round(parseFloat(f.v.replace(',', '.')) * 10) / 10; if (!(v >= 25 && v <= 250)) return 'Nhập số từ 25 đến 250.'; put('weight:' + s, { v }, { day: s }); }); },
  noweight() { remove('weight:' + day()); $('dlg').close(); render(); },
  energy({ n }) { const s = day(), id = 'energy:' + s; metric('energy', s) === +n ? remove(id) : put(id, { v: +n }, { day: s }); render(); },
  study({ n }) { const s = day(), v = Math.min(1440, Math.max(0, (metric('study', s) || 0) + +n)); v ? put('study:' + s, { v }, { day: s }) : remove('study:' + s); render(); },
  drink({ k, n = 1 }) { const s = day(); if (+n < 0) { const r = list('progress').filter(r => r.day === s && r.data.item === 'drink:' + k).pop(); r.data.n > 1 ? put(r.id, { n: r.data.n - 1 }) : remove(r.id); } else put('progress:' + uid(), { item: 'drink:' + k, n: 1 }, { day: s }); render(); },
  over({ k }) { const el = document.querySelector(`[data-card=${k}]`), on = el.classList.toggle('over'); on ? over.add(k) : over.delete(k); const [a, b] = el.querySelectorAll('.side'); a.inert = on; b.inert = !on; (on ? b : a).querySelector('.arrow').focus({ preventScroll: true }); },
  flip() { put('setting:style', { mode: dark() ? 'sang' : 'toi' }); render(); },
  sleep({ n }) { const s = today(), z = metric('sleep', s), v = z ? Math.min(960, Math.max(0, z + +n)) : 420; v ? put('sleep:' + s, { v }, { day: s }) : remove('sleep:' + s); render(); },
  // Việc đã trễ xếp lại từ bây giờ, việc sau đó lùi theo nếu bị đè, nghỉ 15 phút giữa hai việc. Quá nửa đêm thì để nguyên.
  late() {
    const s = today(), t = nowMin(), id = 'setting:ngay-' + s, move = {}; let at = Math.ceil((t + 5) / 15) * 15, k = 0;
    const l = timed(s).filter(x => !done(x.h.id, s) && !(x.a <= t && x.a + x.n > t));
    for (const x of l) { const a = Math.max(x.a, at); if (a + x.n > 1440) { k++; continue; } if (a !== x.a) move[x.h.id] = a; at = a + x.n + 15; }
    const back = swap(id, move); render(); say(k ? `Đã dời lịch hôm nay, ${k} việc không còn đủ giờ` : 'Đã dời lịch hôm nay', back);
  },
  undo({ id }) { remove(id); render(); say('Đã bỏ phần Claude ghi.'); },
  step({ id }) { move(id, pos(id) + (id.startsWith('book') ? 10 : 1)); },
  pos({ id }) { const b = get(id); dialog(b.data.title, field('n', `Đang ở ${unitOf(b)} mấy?`, pos(id), `type="number" inputmode="numeric" min="0" max="${b.data.total}" required`), f => { const n = Math.round(+f.n); if (!(n >= 0 && n <= b.data.total)) return `Nhập số từ 0 đến ${b.data.total}.`; move(id, n); }); },
  tip({ title = '' }) {
    dialog('Ghi kiến thức, mẹo', `${choice('kind', 'Loại', KINDS, 'tip')}<label class="field">Điều muốn nhớ<textarea name="body" rows="5" required maxlength="20000"></textarea></label>${field('src', 'Nguồn hoặc link (không bắt buộc)', '', 'maxlength="2000" autocomplete="off"')}${field('title', 'Tên (không bắt buộc)', title, 'maxlength="300" autocomplete="off"')}`,
      f => { const body = f.body.trim(); if (!body) return 'Viết điều muốn nhớ.'; saveNote('note:' + uid(), { title: f.title.trim() || body.split('\n')[0].slice(0, 80), body: body.replace(/\n+/g, '\n\n') + (f.src.trim() ? `\n\nNguồn: ${f.src.trim()}` : ''), tags: [TIP] }); say('Đã lưu vào Thư viện, mục Kiến thức, mẹo.'); });
  },
  item({ id, kind = 'book', title = '' }) {
    const b = get(id), d = b?.data || { title, author: '', total: '' }, study = (b?.kind || kind) === 'course';
    dialog(b ? 'Sửa thông tin' : 'Thêm vào Thư viện', `${b ? '' : choice('kind', 'Loại', KINDS, kind)}${field('title', 'Tên', d.title, 'required maxlength="300" autocomplete="off"')}${field('author', 'Tác giả hoặc nơi học (không bắt buộc)', d.author, 'maxlength="300" autocomplete="off"')}${field('total', 'Tổng số trang hoặc bài', d.total, 'type="number" inputmode="numeric" min="1" max="100000" required')}${study ? `${field('url', 'Link khóa học (không bắt buộc)', d.url || '', 'type="url" maxlength="2000" autocomplete="off" placeholder="https://"')}${choice('habit', 'Môn, theo thói quen nào', [['', 'Không gắn'], ...habits().map(h => [h.id, h.data.name])], d.habit || '')}<div class="pair">${field('start', 'Bắt đầu', d.start || '', 'type="date"')}${field('due', 'Xong trước', d.due || '', 'type="date"')}</div>` : ''}`,
      f => { const total = Math.round(+f.total); if (!f.title.trim()) return 'Nhập tên.'; if (!(total >= 1 && total <= 100000)) return 'Nhập tổng số trang hoặc bài, từ 1 trở lên.'; if (f.url && !/^https?:\/\//.test(f.url)) return 'Link cần bắt đầu bằng https://.'; if (f.start && f.due && f.due < f.start) return 'Ngày xong phải sau ngày bắt đầu.'; const to = b?.id || `${f.kind}:${uid()}`; put(to, { state: f.start > today() ? 'todo' : 'doing', quotes: '', idea: '', ...b?.data, title: f.title.trim(), author: f.author.trim(), total, ...(study ? { url: f.url.trim(), habit: f.habit, start: f.start, due: f.due } : {}) }); if (study && route.v === 'thu-vien') location.hash = '#/hoc/' + to; });
  },
  session({ id, of }) {
    const r = get(id), d = r?.data || { of, n: of?.startsWith('habit') ? 10 : 30, note: '' }, l = list('course').filter(c => c.data.state === 'doing' || c.id === d.of), hs = habits().filter(h => h.id === d.of || list('course').some(c => c.data.habit === h.id));
    if (!l.length && !hs.length) return DO.item({ kind: 'course' });
    dialog(r ? 'Sửa buổi học' : 'Ghi buổi học', `${choice('of', 'Học gì', [...l.map(c => [c.id, c.data.title]), ...hs.map(h => [h.id, `Ôn ${h.data.name}`])], d.of)}<div class="pair">${field('n', 'Số phút', d.n, 'type="number" inputmode="numeric" min="1" max="600" required')}${field('day', 'Ngày', r?.day || logDay(), `type="date" max="${today()}" required`)}</div>${r ? '' : field('more', 'Xong thêm mấy bài', 1, 'type="number" inputmode="numeric" min="0" max="1000"')}<label class="field">Học được gì (không bắt buộc)<textarea name="note" rows="3" maxlength="2000">${esc(d.note)}</textarea></label>${r ? `<button class="act" type="button" data-do="unsession" data-id="${id}">Xóa buổi học</button>` : ''}`,
      f => {
        const n = Math.round(+f.n), h = f.of.startsWith('habit') ? f.of : get(f.of)?.data.habit, back = [];
        if (!(n >= 1 && n <= 600)) return 'Nhập số phút từ 1 đến 600.'; if (!f.day || f.day > today()) return 'Chọn hôm nay hoặc một ngày đã qua.';
        const log = id || 'progress:' + uid(); put(log, { item: 'hoc', n, of: f.of, note: f.note.trim(), at: d.at || new Date().toISOString() }, { day: f.day }); if (r) return;
        back.push(() => remove(log)); if (f.of.startsWith('course') && +f.more > 0) back.push(reach(f.of, pos(f.of) + Math.round(+f.more), f.day));
        if (h && !done(h, f.day)) back.push(swap(checkId(h, f.day), { habit: h }, { day: f.day }));
        say(`Đã ghi ${hours(n)}`, () => back.reverse().forEach(f => f?.()));
      });
  },
  unsession({ id }) { remove(id); $('dlg').close(); render(); say('Đã xóa buổi học. Số bài đã học vẫn giữ.', () => put(id, {})); },
  plan() { const id = 'note:' + uid(); saveNote(id, { title: 'Kế hoạch học', tags: [PLAN] }); location.hash = '#/note/' + id; },
  state({ id, v }) { put(id, { state: v }); render(); },
  goal({ id, p }) {
    if (get(id)?.data.save) return DO.saving({ id });
    const g = get(id)?.data || { title: '', period: p, link: '', target: 12 }, y = g.period.slice(0, 4);
    dialog(id ? 'Sửa mục tiêu' : 'Mục tiêu mới', `${field('title', 'Mục tiêu', g.title, 'required maxlength="300" autocomplete="off"')}${choice('period', 'Thời gian', [[y, 'Cả năm ' + y], ...[1, 2, 3, 4].map(q => [`${y}-Q${q}`, 'Quý ' + q]), ...Array.from({ length: 12 }, (_, i) => [`${y}-${String(i + 1).padStart(2, '0')}`, 'Tháng ' + (i + 1)])], g.period)}${field('due', 'Ngày hẹn, để đếm ngược (không bắt buộc)', g.due || '', 'type="date"')}${choice('link', 'Tính tiến độ theo', [['', 'Tự đánh dấu khi đạt'], ...habits().map(h => [h.id, h.data.name]), ...library().map(b => [b.id, b.data.title]), ['drink:water', 'Ngày uống đủ nước']], g.link)}${field('target', 'Số lần hoặc số ngày cần đạt', g.target, 'type="number" inputmode="numeric" min="1" max="1000"')}${id ? `<button class="act" type="button" data-do="trash" data-id="${id}">Xóa mục tiêu</button>` : ''}`,
      f => { if (!f.title.trim()) return 'Nhập mục tiêu.'; if (/^(habit|drink)/.test(f.link) && !(+f.target >= 1)) return 'Nhập số lần hoặc số ngày cần đạt.'; put(id || 'goal:' + uid(), { title: f.title.trim(), period: f.period, due: f.due, link: f.link, target: Math.round(+f.target) || 1, order: g.order ?? Date.now() }); });
  },
  saving({ id, p }) {
    const g = get(id)?.data || { save: 'vang', period: p, title: '', target: 0 }, y = g.period.slice(0, 4), name = k => SAVE[k][0];
    dialog(id ? 'Sửa kế hoạch góp' : 'Kế hoạch góp', `${choice('save', 'Góp vào đâu', Object.keys(SAVE).map(k => [k, name(k)]), g.save)}${field('sum', 'Số tiền', g.target ? vnum(g.target) : '', 'required autocomplete="off" maxlength="30" placeholder="Ví dụ: 5 triệu"')}${choice('period', 'Tháng', Array.from({ length: 12 }, (_, i) => [`${y}-${String(i + 1).padStart(2, '0')}`, 'Tháng ' + (i + 1)]), g.period)}${id ? '' : choice('every', 'Lặp lại', [['0', 'Chỉ tháng này'], ['1', 'Mỗi tháng tới hết năm'], ['2', 'Cách một tháng, tới hết năm']], '0')}${field('title', 'Tên riêng (không bắt buộc)', g.title === name(g.save) ? '' : g.title, 'maxlength="300" autocomplete="off" placeholder="Ví dụ: 1 chỉ nhẫn trơn"')}${id ? `<button class="act" type="button" data-do="trash" data-id="${id}">Xóa kế hoạch</button>` : ''}`,
      f => {
        const target = money(f.sum); if (!target) return 'Nhập số tiền, ví dụ 5 triệu hoặc 5.000.000.';
        const d = { title: f.title.trim() || name(f.save), link: '', target, save: f.save };
        if (id) { put(id, { ...d, period: f.period }); return; }
        for (let k = +f.period.slice(5), step = +f.every || 12; k <= 12; k += step) put('goal:' + uid(), { ...d, period: `${y}-${String(k).padStart(2, '0')}`, order: Date.now() });
      });
  },
  pay({ id, of }) {
    const r = get(id), d = r?.data, s = r?.day || logDay(), plans = saves(s.slice(0, 7)).concat([get(of || d?.of)].filter(g => g && g.data.period !== s.slice(0, 7))), val = g => `${g.data.save}|${g.id}`, cur = get(of || d?.of) || !r && plans.find(g => paidFor(g) < g.data.target);
    dialog(r ? 'Sửa lần góp' : 'Ghi tiền góp', `${choice('of', 'Góp vào đâu', [...plans.map(g => [val(g), `${monthName(g.data.period)}, ${g.data.title}`]), ...Object.keys(SAVE).map(k => [k + '|', `Ngoài kế hoạch, ${SAVE[k][0].toLowerCase()}`])], cur ? val(cur) : (d?.how || 'vang') + '|')}<div class="pair">${field('n', 'Số tiền', d ? vnum(d.n) : cur ? vnum(Math.max(0, cur.data.target - paidFor(cur))) : '', 'required autocomplete="off" maxlength="30" placeholder="Ví dụ: 5 triệu"')}${field('day', 'Ngày', s, `type="date" max="${today()}" required`)}</div>${field('qty', 'Mấy chỉ vàng (không bắt buộc)', d?.qty ? String(d.qty).replace('.', ',') : '', 'inputmode="decimal" autocomplete="off" maxlength="8"')}${field('note', 'Ghi thêm (không bắt buộc)', d?.note || '', 'maxlength="300" autocomplete="off"')}${r ? `<button class="act" type="button" data-do="trash" data-id="${id}">Xóa lần góp này</button>` : ''}`,
      f => {
        const n = money(f.n), [how, to] = f.of.split('|'), qty = how === 'vang' && f.qty.trim() ? Math.round(amount(f.qty) * 10) / 10 : 0;
        if (!n) return 'Nhập số tiền, ví dụ 5 triệu hoặc 5.000.000.'; if (!f.day || f.day > today()) return 'Chọn hôm nay hoặc một ngày đã qua.'; if (!(qty >= 0 && qty <= 10000)) return 'Nhập số chỉ, ví dụ 1 hoặc 0,5.';
        const log = id || 'progress:' + uid(); put(log, { item: 'money', n, of: to, how, qty, note: f.note.trim(), at: d?.at || new Date().toISOString() }, { day: f.day });
        if (!r) say(`Đã ghi ${dong(n)}`, () => remove(log));
      });
  },
  trip({ id }) {
    const r = get(id), d = r?.data || { place: '', why: 'choi', note: '', n: 1 }, s = r?.day || logDay();
    dialog(r ? 'Sửa chuyến đi' : 'Ghi chuyến đi', `${field('place', 'Đi đâu', d.place, 'required maxlength="200" autocomplete="off" placeholder="Ví dụ: Huế, Đà Nẵng"')}${choice('why', 'Đi để làm gì', Object.entries(TRIP).map(([k, [t]]) => [k, t]), d.why)}<div class="pair">${field('day', 'Ngày đi', s, `type="date" max="${today()}" required`)}${field('end', 'Ngày về', add(s, d.n - 1), 'type="date" required')}</div><label class="field">Điều muốn nhớ (không bắt buộc)<textarea name="note" rows="3" maxlength="2000">${esc(d.note)}</textarea></label>${r ? `<button class="act" type="button" data-do="trash" data-id="${id}">Xóa chuyến đi</button>` : ''}`,
      f => {
        const place = f.place.trim(); if (!place.replace(/[,\s]/g, '')) return 'Nhập nơi đã đến.'; if (!f.day || f.day > today()) return 'Chọn ngày đi là hôm nay hoặc một ngày đã qua.'; if (!f.end || f.end < f.day) return 'Ngày về phải từ ngày đi trở đi.';
        const log = id || 'progress:' + uid(); put(log, { item: 'trip', n: nth(f.end) - nth(f.day) + 1, place, why: f.why, note: f.note.trim(), at: d.at || new Date().toISOString() }, { day: f.day });
        if (!r) { say(`Đã ghi chuyến ${place}`, () => remove(log)); if (route.v === 'chuyen-di' && f.day.slice(0, 4) !== (route.a || today().slice(0, 4))) location.hash = '#/chuyen-di/' + f.day.slice(0, 4); }
      });
  },
  arrange() {
    dialog('Sắp xếp Trang chủ', ['Hôm nay', 'Cả tháng'].map((t, i) => `<fieldset class="sort"><legend>${t}</legend>${inOrder(i).map((k, n) => `<div class="row"><label><input type="checkbox" data-block="${k}" ${layout().hide?.includes(k) ? '' : 'checked'}>${BLOCKS[i][k]}</label><button type="button" class="act" data-do="up" data-i="${i}" data-k="${k}" aria-label="Đưa ${BLOCKS[i][k]} lên" ${n ? '' : 'disabled'}>↑</button></div>`).join('')}</fieldset>`).join(''));
  },
  up({ i, k }) { const o = [inOrder(0), inOrder(1)], l = o[i], n = l.indexOf(k); l.splice(n - 1, 2, k, l[n - 1]); put('setting:tong-quan', { order: o.flat() }); render(); const y = $('dlg').scrollTop; DO.arrange(); $('dlg').scrollTop = y; document.querySelector(`dialog [data-do=up][data-k=${k}]:not(:disabled)`)?.focus({ preventScroll: true }); },
  quickly() {
    const s = logDay();
    dialog('Ghi nhanh', `${s === today() ? '' : `<p class="quiet">Ghi vào ngày ${dm(s)}.</p>`}<input id="qi" name="t" aria-label="Ghi nhanh" autocomplete="off" maxlength="2000" placeholder="Vừa làm gì? Ví dụ: đọc 20 trang"><div id="qout" aria-live="polite"></div><div class="chips" id="qsay">${SAY.map(t => `<button type="button" data-do="sample" data-t="${t}">${t}</button>`).join('')}</div>`,
      f => { const l = guesses(f.t); if (!l.length) return 'Viết một câu, ví dụ “đọc 20 trang”.'; const back = l.map(([, , run]) => run()).filter(Boolean).reverse(); say(`Đã ghi ${l.map(x => x[1]).join(', ')}`.slice(0, 120), () => back.forEach(f => f())); });
  },
  sample({ t }) { const q = $('qi'); q.value = q.value.trim() ? q.value.trim() + ', ' + t : t; $('qout').innerHTML = guessList(q.value); q.focus(); },
  review({ id }) { const fin = get(id).status === 'final'; put(id, {}, { status: fin ? 'draft' : 'final' }); render(); },
  note: () => newNote(''),
  tag({ t }) { query = query === '#' + t ? '' : '#' + t; render(); },
  trash({ id, to }) { remove(id); if ($('dlg').open) $('dlg').close(); if (to) location.hash = to; render(); say('Đã xóa.', () => put(id, {})); },
  style({ k, v }) { put('setting:style', { [k]: v }); render(); const y = $('dlg').scrollTop; DO.settings(); $('dlg').scrollTop = y; document.querySelector(`dialog [data-v=${v}]`).focus({ preventScroll: true }); },
  async sync() { $('dlg').close(); await sync(); say(statusText()); },
  async logout() { $('dlg').close(); const why = await logout(); if (why) say(why); },
  json() { $('dlg').close(); download(`planner-${today()}.json`, JSON.stringify([...rows.values()].map(({ base, ...r }) => r), null, 1), 'application/json'); },
  save({ id }) { const n = get(id); download(noteTitle(n).replace(/[\\/:*?"<>|]/g, '-').slice(0, 80) + '.md', noteMd(n), 'text/markdown'); },
  allmd() { $('dlg').close(); download(`note-${today()}.md`, notes().map(noteMd).join('\n\n---\n\n'), 'text/markdown'); },
};
const noteMd = n => `# ${noteTitle(n)}\n\n${(n.data.tags || []).length ? n.data.tags.map(t => '#' + t.replace(/\s+/g, '-')).join(' ') + '\n\n' : ''}${n.data.body}\n`;
const logDay = () => route.v === 'ngay' && day() < today() ? day() : today();
// Ghi tiến độ, trả về cách hoàn tác.
function reach(id, n, s = logDay()) {
  const b = get(id), was = pos(id), to = Math.min(b.data.total, n); if (to === was) return;
  const log = 'progress:' + uid(), old = b.data.state, state = to === b.data.total ? 'done' : 'doing';
  put(log, { item: id, n: to - was }, { day: s });
  if (state !== old) put(id, { state });
  return () => { remove(log); if (state !== old) put(id, { state: old }); };
}
function move(id, n) { const b = get(id), undo = reach(id, n); render(); if (undo && get(id).data.state === 'done') say(`Xong “${b.data.title}”`, undo); }

/* ---------- Ghi nhanh: một câu chia vào đúng chỗ ---------- */
const DRINK_WORDS = [['milktea', /tra sua/], ['fruittea', /tra (trai cay|dao|chanh|vai|tac)/], ['matcha', /matcha/], ['soda', /nuoc ngot|coca|pepsi|soda/], ['alcohol', /\bbia\b|ruou|cocktail|co con/], ['water', /nuoc(?! (cam|ep|mia|dua))/]];
const amount = x => parseFloat(x.replace(',', '.'));
const swap = (id, d, more) => { const old = get(id)?.data; put(id, d, more); return () => old ? put(id, old) : remove(id); };
function pick(kind, t) {
  const l = library().filter(b => b.kind === kind && b.data.state !== 'done'), last = b => list('progress').filter(r => r.data.item === b.id).reduce((d, r) => r.day > d ? r.day : d, '');
  return l.find(b => t.includes(fold(b.data.title))) || l.filter(b => b.data.state === 'doing').sort((a, b) => last(b) < last(a) ? -1 : 1)[0];
}
function guess(part) {
  const s = logDay(), t = fold(part); let m;
  const h = habits().find(h => { const k = fold(h.data.name).replace(/\(.*|\d.*/, '').trim().split(/\s+/).slice(0, 2).join(' '); return k && t.includes(k); });
  if ((m = t.match(/(\d+(?:[.,]\d+)?)\s*(?:kg|ky)\b/)) && amount(m[1]) >= 25 && amount(m[1]) <= 250) { const v = Math.round(amount(m[1]) * 10) / 10; return ['Cân nặng', vnum(v, 1) + ' kg', () => swap('weight:' + s, { v }, { day: s })]; }
  if ((m = t.match(/(?:toi|den) trang (\d+)|(\d+) trang/))) { const b = pick('book', t); if (b) { const was = pos(b.id), to = Math.min(b.data.total, m[1] ? +m[1] : was + +m[2]); if (to > was) return [b.data.title, `trang ${was} đến ${to}`, () => reach(b.id, to)]; } }
  if ((m = t.match(/bai (\d+)|(\d+) bai/))) { const b = pick('course', t); if (b) { const was = pos(b.id), to = Math.min(b.data.total, m[1] ? +m[1] : was + +m[2]); if (to > was) return [b.data.title, `bài ${was} đến ${to}`, () => reach(b.id, to)]; } }
  if ((m = t.match(/\d[\d.,]*\s*(ty|trieu|tr|nghin|ngan|k)(\s*\d)?(?![a-z\d])/))) {
    const n = money(m[0]), how = n && Object.keys(SAVE).find(k => SAVE[k][3].test(t)), g = how && saves(s.slice(0, 7)).find(g => g.data.save === how);
    if (how) return ['Tài chính', `${SAVE[how][0].toLowerCase()} ${dong(n)}`, () => swap('progress:' + uid(), { item: 'money', n, of: g?.id || '', how, qty: 0, note: '', at: new Date().toISOString() }, { day: s })];
  }
  if ((m = part.normalize('NFC').match(/^đi (chơi|công tác)(?: ở| tại)? (.+)/i))) { const why = fold(m[1]) === 'choi' ? 'choi' : 'congtac', place = m[2].trim(); return ['Chuyến đi', `${TRIP[why][0].toLowerCase()} ${place}`, () => swap('progress:' + uid(), { item: 'trip', n: 1, place, why, note: '', at: new Date().toISOString() }, { day: s })]; }
  if (h) return ['Thói quen', h.data.name, () => done(h.id, s) ? () => {} : swap(checkId(h.id, s), { habit: h.id }, { day: s })];
  if ((m = t.match(/(\d[\d.,]*)\s*(ml|lit|l)\b/)) && /uong|nuoc(?! (cam|ep|mia|dua|ngot|da))/.test(t) && !DRINK_WORDS.some(([k, w]) => k !== 'water' && w.test(t))) { const n = (m[2] === 'ml' ? +m[1].replace(/\D/g, '') : amount(m[1]) * 1000) / CUP; if (n > 0 && n <= 20) return ['Đồ uống', ml(n) + ' nước', () => swap('progress:' + uid(), { item: 'drink:water', n }, { day: s })]; }
  const k = /uong|\bly\b|\bcoc\b/.test(t) || /tra sua|matcha/.test(t) ? DRINK_WORDS.find(([, w]) => w.test(t))?.[0] : 0;
  if (k) { const n = Math.min(20, Math.max(1, Math.round(amount(t.match(/\d+/)?.[0] || '1')))); return ['Đồ uống', k === 'water' ? ml(n) + ' nước' : `${n} ${DRINKS[k][0].toLowerCase()}`, () => swap('progress:' + uid(), { item: 'drink:' + k, n }, { day: s })]; }
  if (/hoc/.test(t) && (m = t.match(/(\d+(?:[.,]\d+)?)\s*(phut|gio|tieng)/))) { const n = Math.round(amount(m[1]) * (m[2] === 'phut' ? 1 : 60)); if (n > 0 && n <= 1440) return ['Giờ học', 'thêm ' + hours(n), () => swap('study:' + s, { v: Math.min(1440, (metric('study', s) || 0) + n) }, { day: s })]; }
  return ['Ghi chú', part, () => { const id = 'note:' + s, old = get(id)?.data; saveNote(id, { body: [old?.body?.trim(), part].filter(Boolean).join('\n\n') }); return () => old ? put(id, old) : remove(id); }];
}
const guesses = t => t.normalize('NFC').split(/;|\n|,\s+/).map(x => x.trim()).filter(Boolean).map(guess);
const guessList = t => guesses(t).map(([where, what]) => `<p class="card"><b>${esc(where)}</b>${esc(what)}</p>`).join('');
function download(name, text, type) { const a = document.createElement('a'); a.href = window.URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => window.URL.revokeObjectURL(a.href), 60000); }

document.addEventListener('click', e => {
  const b = e.target.closest('[data-do]'); if (b) DO[b.dataset.do]({ ...b.dataset });
  if (e.target.closest('dialog a')) $('dlg').close();
  // Cân nặng không đổi so với lần trước vẫn ghi được: chạm vào thanh là ghi.
  if (e.target.id === 'w') setWeight(e.target);
});
const setWeight = t => { const s = day(); if (metric('weight', s) !== +t.value || get('weight:' + s).source !== 'tata') put('weight:' + s, { v: +t.value }, { day: s }); render(); };
document.addEventListener('input', e => {
  const t = e.target, d = t.dataset;
  if (t.id === 'w') { $('wout').textContent = vnum(+t.value, 1); $('wout').classList.remove('old'); $('unit').textContent = 'kg'; }
  else if (d.body) { const [kind, s] = d.body.split(':'); put(d.body, { body: t.value }, { day: s, ...(kind === 'review' ? { status: 'draft' } : {}) }); grow(t); if (kind === 'review') stale = true; }
  else if (d.in === 'title') saveNote(d.id, { title: t.value });
  else if (d.in === 'tags') saveNote(d.id, { tags: [...new Set(t.value.split(',').map(x => x.trim().replace(/^#/, '')).filter(Boolean))] });
  else if (d.goal) { put(d.goal, { done: t.checked }); render(); }
  else if (d.block) { put('setting:tong-quan', { hide: [...(layout().hide || []).filter(k => k !== d.block), ...(t.checked ? [] : [d.block])] }); render(); }
  else if (t.id === 'qi') $('qout').innerHTML = guessList(t.value);
  else if (t.id === 'q') { query = t.value; $('notes').innerHTML = noteList(); }
});
document.addEventListener('change', e => {
  if (e.target.id === 'w') setWeight(e.target);
  // Đổi loại thì đổi hộp thoại, giữ tên đã gõ.
  if (e.target.name === 'kind') { const kind = e.target.value, title = e.target.form.title.value; DO[kind === 'tip' ? 'tip' : 'item']({ kind, title }); }
});
// Vuốt ngang trên điện thoại để đổi giữa hai trang. Bỏ qua thanh kéo và chỗ đang gõ.
let from; addEventListener('touchstart', e => { const t = e.touches[0]; from = e.touches.length === 1 && !e.target.closest('dialog,.day,input,textarea:focus,.ProseMirror-focused') && document.querySelector('.leaves')?.offsetParent ? [t.clientX, t.clientY] : null; }, { passive: true });
addEventListener('touchend', e => { if (!from) return; const t = e.changedTouches[0], x = t.clientX - from[0], y = t.clientY - from[1], n = x < 0 ? 1 : 0; from = null; if (Math.abs(x) > 60 && Math.abs(x) > 2 * Math.abs(y) && n !== leaf) DO.leaf({ n }); }, { passive: true });
addEventListener('resize', () => document.querySelectorAll('textarea[data-body]').forEach(grow));
addEventListener('hashchange', () => { const p = route; route = parse(); if (p.v !== route.v) leaf = 0; if (!user()) return; document.activeElement?.blur?.(); render(); if (p.v !== route.v || p.a !== route.a) $('view').classList.add('turn'); if (p.v !== route.v || route.v === 'note' || route.v === 'thu-vien') scrollTo(0, 0); });

/* ---------- Mở sổ ---------- */
function gate(why = '') {
  $('app').innerHTML = `<div class="book gate"><form class="page"><h1>Tata’s Planner</h1><button type="button" class="google"><svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#EA4335" d="M24 9.500c3.500 0 6.700 1.200 9.200 3.600l6.900-6.900C35.900 2.400 30.500 0 24 0 14.600 0 6.500 5.400 2.600 13.200l8 6.200C12.400 13.700 17.700 9.500 24 9.500z"/><path fill="#4285F4" d="M47 24.600c0-1.600-.2-3.100-.4-4.600H24v9h12.900c-.6 3-2.200 5.500-4.800 7.200l7.700 6C44.400 38 47 31.800 47 24.600z"/><path fill="#FBBC05" d="M10.500 28.600a14.500 14.500 0 0 1 0-9.200l-8-6.200a24 24 0 0 0 0 21.600z"/><path fill="#34A853" d="M24 48c6.500 0 11.900-2.100 15.900-5.800l-7.700-6c-2.200 1.500-4.900 2.300-8.200 2.300-6.300 0-11.600-4.200-13.500-9.900l-8 6.200C6.500 42.600 14.600 48 24 48z"/></svg>Đăng nhập bằng Google</button><p class="quiet">Hoặc dùng email và mật khẩu</p><label class="field">Email<input name="email" type="email" autocomplete="username" required></label><label class="field">Mật khẩu<input name="password" type="password" autocomplete="current-password" required></label><p class="err" role="alert">${esc(why)}</p><button class="btn">Mở sổ</button></form></div>`;
  document.querySelector('.gate form').onsubmit = async e => { e.preventDefault(); const f = e.target, b = f.querySelector('.btn'); b.disabled = true; f.querySelector('.err').textContent = ''; const why = await login(f.email.value.trim(), f.password.value); b.disabled = false; if (why) f.querySelector('.err').textContent = why; else start(); };
  document.querySelector('.google').onclick = async () => { const why = await google(); if (why) document.querySelector('.gate .err').textContent = why; };
}
let shown = today();
function start() { route = parse(); render(); watch(); document.fonts?.ready.then(() => document.querySelectorAll('textarea[data-body]').forEach(grow));
  // Để mở qua đêm: trang "hôm nay" tự sang ngày mới.
  setInterval(() => { if (today() !== shown) { shown = today(); if (!typing(document.activeElement)) render(); } }, 60000); }
try { await open(); const why = await back(); user() ? start() : gate(why); }
catch (e) { console.error(e); $('app').innerHTML = '<div class="book gate"><div class="page"><h1>Chưa mở được sổ</h1><p>Trình duyệt này không cho lưu dữ liệu trên máy. Thử tắt chế độ duyệt riêng tư rồi tải lại trang.</p></div></div>'; }
if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js');
// Chuyển ngày không tải lại trang, nên tab mở sẵn sẽ chạy mãi bản cũ. Quay lại tab thì so dấu file trên máy chủ, khác thì tải lại, trừ khi đang gõ dở.
// HEAD không qua sw.js nên luôn hỏi thẳng máy chủ. shortcut: mở lúc sóng yếu có thể đang chạy bản đã lưu mà không biết, tải lại trang là hết.
const stamp = () => Promise.all(['./', 'style.css', 'app.js', 'store.js', 'editor.js', 'icons.js', 'vendor.js'].map(async f => { const r = await fetch(f, { method: 'HEAD', cache: 'no-store' }); if (!r.ok) throw r; return r.headers.get('etag'); })).then(String).catch(() => '');
const born = await stamp();
document.addEventListener('visibilitychange', async () => {
  if (document.hidden || !born) return;
  const now = await stamp();
  if (now && now !== born && !typing(document.activeElement) && !document.querySelector('dialog[open]')) location.reload();
});
