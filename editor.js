// Trình soạn note: TipTap, lưu bằng Markdown. Gõ / để chèn block, [[ để nối sang note, sách, khóa học, mục tiêu.
import { Editor, Extension, StarterKit, Markdown, TaskList, TaskItem, Placeholder, Plugin, Decoration, DecorationSet } from './vendor.js';

// Việc cần làm nằm ở TickTick. TaskList chỉ giữ để ghi chú cũ có ô tích vẫn hiện đúng.
const BLOCKS = [
  ['Đoạn văn', c => c.setParagraph()], ['Tiêu đề', c => c.setHeading({ level: 2 })], ['Tiêu đề nhỏ', c => c.setHeading({ level: 3 })],
  ['Danh sách', c => c.toggleBulletList()], ['Danh sách số', c => c.toggleOrderedList()],
  ['Trích dẫn', c => c.setBlockquote()], ['Đường kẻ', c => c.setHorizontalRule()]];
const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();

const Links = Extension.create({ name: 'noteLinks', addProseMirrorPlugins: () => [new Plugin({ props: { decorations(state) {
  const out = [];
  state.doc.descendants((n, pos) => { if (n.isText) for (const m of n.text.matchAll(/\[\[([^[\]]+)\]\]/g)) out.push(Decoration.inline(pos + m.index, pos + m.index + m[0].length, { class: 'link', 'data-link': m[1] })); });
  return DecorationSet.create(state.doc, out);
} } })] });

// Giữ [[Tên]] nguyên dạng để Obsidian hiểu.
const read = e => e.getMarkdown().replace(/\\\[\\\[(.+?)\\\]\\\]/g, '[[$1]]').replace(/(\s|&nbsp;)+$/, '');

let menu, items = [], at = 0, owner, range;
const close = () => { menu?.remove(); menu = null; };
const paint = () => menu.querySelectorAll('button').forEach((b, i) => { b.setAttribute('aria-selected', i === at); if (i === at) b.scrollIntoView({ block: 'nearest' }); });
const choose = i => { const [, run] = items[i], e = owner, r = range; close(); run(e.chain().focus().deleteRange(r), e); };
function suggest(e, titles) {
  const { $from, empty } = e.state.selection, text = empty ? $from.parent.textBetween(0, $from.parentOffset, '\n', '\ufffc') : '';
  const slash = /^\/([^\s/]{0,20}(?: [^\s/]{0,10})?)$/.exec(text), link = /\[\[([^[\]]*)$/.exec(text), hit = slash || link;
  close(); if (!hit) return;
  const q = plain(hit[1]);
  items = slash ? BLOCKS.filter(([n]) => plain(n).includes(q)).map(([n, f]) => [n, c => f(c).run()])
    : titles().filter(t => plain(t).includes(q)).slice(0, 8).map(t => [t, c => c.insertContent({ type: 'text', text: `[[${t}]] ` }).run()]);
  if (!items.length) return;
  owner = e; at = 0; range = { from: $from.pos - hit[0].length, to: $from.pos };
  menu = document.createElement('div'); menu.className = 'menu'; menu.setAttribute('role', 'listbox');
  for (const [i, [n]] of items.entries()) { const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'option'); b.textContent = n; b.onpointerdown = ev => ev.preventDefault(); b.onclick = () => choose(i); menu.append(b); }
  document.body.append(menu); paint();
  const c = e.view.coordsAtPos($from.pos), h = menu.offsetHeight, view = window.visualViewport?.height ?? innerHeight;
  menu.style.left = Math.max(8, Math.min(c.left, innerWidth - menu.offsetWidth - 8)) + 'px';
  menu.style.top = (c.bottom + 6 + h > view ? Math.max(8, c.top - h - 6) : c.bottom + 6) + 'px';
}

export function makeEditor({ value, placeholder, label, titles, write, openLink }) {
  const box = document.createElement('div');
  const e = new Editor({
    element: box, content: value, contentType: 'markdown',
    extensions: [StarterKit.configure({ link: { openOnClick: false }, heading: { levels: [1, 2, 3] } }), Markdown, TaskList, TaskItem.configure({ nested: true }), Placeholder.configure({ placeholder }), Links],
    editorProps: {
      attributes: { 'aria-label': label, 'aria-multiline': 'true', role: 'textbox' },
      handleKeyDown: (v, k) => {
        if (!menu || k.isComposing) return false;
        if (k.key === 'Escape') { close(); return true; }
        if (k.key === 'ArrowDown' || k.key === 'ArrowUp') { at = (at + (k.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length; paint(); return true; }
        if (k.key === 'Enter' || k.key === 'Tab') { choose(at); return true; }
        return false;
      },
      handleClick: (v, pos, ev) => { const l = ev.target.closest?.('[data-link]'); if (!l) return false; openLink(l.dataset.link); return true; },
    },
    onUpdate: ({ editor }) => { api.src = read(editor); write(api.src); suggest(editor, titles); },
    onSelectionUpdate: ({ editor }) => { if (menu) suggest(editor, titles); },
    onBlur: () => setTimeout(close, 150),
  });
  const api = { box, e, src: value, sync(v) {   // máy khác vừa sửa: thay chữ, giữ chỗ con trỏ
    if (v === api.src) return;
    const { from } = e.state.selection; api.src = v;
    e.commands.setContent(v, { contentType: 'markdown', emitUpdate: false });
    if (e.isFocused) e.commands.setTextSelection(Math.min(from, e.state.doc.content.size));
  } };
  return api;
}
