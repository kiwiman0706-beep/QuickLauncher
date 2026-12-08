'use strict';
/* QuickLauncher 画面側 */

const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ================= ホストとの通信 =================
const host = window.chrome && window.chrome.webview;
const pending = new Map();
let seq = 0;
function call(cmd, args = {}, objects) {
  if (!host) return Mock.call(cmd, args);
  return new Promise((res, rej) => {
    const id = ++seq;
    pending.set(id, { res, rej });
    const msg = JSON.stringify({ id, cmd, args });
    if (objects) host.postMessageWithAdditionalObjects(msg, objects); else host.postMessage(msg);
  });
}
if (host) host.addEventListener('message', e => {
  const m = JSON.parse(e.data);
  if (m.event) return onHostEvent(m.event, m.data);
  const p = pending.get(m.id); if (!p) return;
  pending.delete(m.id);
  m.ok ? p.res(m.result) : p.rej(new Error(m.error));
});

// ================= 状態 =================
const S = {
  items: [], settings: {}, version: '', dataDir: '', autostart: true,
  cat: '', q: '', sel: null, edit: false,
  draft: null, rte: null, dirty: false,
};
const DEFAULTS = { hotkey: 'Ctrl+Alt+Space', theme: 'light', fontScale: 110, hideOnLaunch: true, autostart: true };
const iconCache = new Map();

function parseItem(raw) {
  let data;
  try { data = JSON.parse((raw.json || '{}').replace(/^\uFEFF/, '')); }
  catch (e) { data = { title: raw.id + '（item.json の書き方に誤りがあります）', category: '⚠ エラー', actions: [] }; }
  data.actions = Array.isArray(data.actions) ? data.actions : [];
  data.videos = Array.isArray(data.videos) ? data.videos : [];
  data.docs = Array.isArray(data.docs) ? data.docs : [];
  data.keywords = Array.isArray(data.keywords) ? data.keywords : (data.keywords ? String(data.keywords).split(/[,、\s]+/) : []);
  const memo = raw.memoType === 'md' ? Html.md(raw.memo) : raw.memo || '';
  return { id: raw.id, data, memo: Html.clean(memo) };
}

async function loadAll(first) {
  const r = await call(first ? 'init' : 'load');
  S.version = r.version; S.dataDir = r.dataDir; S.autostart = r.autostart;
  let st = {};
  try { st = r.settings ? JSON.parse(r.settings.replace(/^\uFEFF/, '')) : {}; } catch { }
  S.settings = Object.assign({}, DEFAULTS, st);
  S.items = r.items.map(parseItem);
  if (r.hotkeyError) toast(r.hotkeyError, true);
  applyLook();
  if (S.sel && !S.items.find(i => i.id === S.sel)) S.sel = null;
  renderCats(); renderList(); renderDetail();
}

function applyLook() {
  document.body.className = document.body.className.replace(/theme-\w+/g, '').trim() + ' theme-' + (S.settings.theme || 'light');
  document.body.classList.toggle('editmode', S.edit);
  document.documentElement.style.setProperty('--scale', (S.settings.fontScale || 100) / 100);
}

// ================= 検索・一覧 =================
const norm = s => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[\u30a1-\u30f6]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
function hay(it) {
  const d = it.data;
  return norm([d.title, d.category, ...(d.keywords || []), ...d.actions.map(a => (a.label || '') + ' ' + base(a.target)), ...d.docs.map(x => x.title || ''), it.memo.replace(/<[^>]+>/g, ' ')].join(' '));
}
function visibleItems() {
  const terms = norm(S.q).split(/\s+/).filter(Boolean);
  let list = S.items.filter(it => (!S.cat || (it.data.category || 'その他') === S.cat));
  if (terms.length) list = list.filter(it => { const h = hay(it); return terms.every(t => h.includes(t)); });
  const score = it => terms.length && norm(it.data.title).includes(terms[0]) ? 0 : 1;
  return list.sort((a, b) => score(a) - score(b) || (!!b.data.pinned - !!a.data.pinned) ||
    (a.data.order ?? 9999) - (b.data.order ?? 9999) || String(a.data.title).localeCompare(String(b.data.title), 'ja'));
}
function categories() {
  const set = new Set(S.items.map(i => i.data.category || 'その他'));
  return [...set].sort((a, b) => a === 'はじめに' ? -1 : b === 'はじめに' ? 1 : a.localeCompare(b, 'ja'));
}
function renderCats() {
  const nav = $('#cats');
  const cats = categories();
  if (S.cat && !cats.includes(S.cat)) S.cat = '';
  nav.innerHTML = [['', 'すべて'], ...cats.map(c => [c, c])]
    .map(([v, l]) => `<button class="chip ${S.cat === v ? 'on' : ''}" data-cat="${esc(v)}">${esc(l)}</button>`).join('');
}
$('#cats').addEventListener('click', e => {
  const b = e.target.closest('.chip'); if (!b) return;
  S.cat = b.dataset.cat; renderCats(); renderList(true);
});

function cardIcon(it) {
  if (it.data.icon) return esc(it.data.icon);
  const a = it.data.actions[0];
  if (!a) return '📌';
  const u = iconCache.get(a.target);
  if (u) return `<img src="${u}">`;
  return kindEmoji(a.target);
}
function renderList(resetSel) {
  const list = visibleItems();
  if (resetSel || (S.sel && !list.find(i => i.id === S.sel))) { if (!S.edit || !S.dirty) S.sel = list[0]?.id ?? null; }
  const el = $('#list');
  let html = '';
  if (S.edit) html += `<button class="card add" data-new>＋ 新しい「〇〇するには」を追加</button>`;
  let lastCat = null;
  const grouped = !S.q && !S.cat;
  for (const it of list) {
    const cat = it.data.pinned && grouped ? '⭐ よく使う' : (it.data.category || 'その他');
    if (grouped && cat !== lastCat) { html += `<div class="grouphead">${esc(cat)}</div>`; lastCat = cat; }
    html += `<button class="card ${it.id === S.sel ? 'sel' : ''}" data-id="${esc(it.id)}">
      <span class="ic">${cardIcon(it)}</span>
      <span><div class="t">${esc(it.data.title || '(無題)')}</div>${grouped ? '' : `<div class="c">${esc(it.data.category || '')}</div>`}</span>
      ${it.data.pinned ? '<span class="pin">⭐</span>' : ''}</button>`;
  }
  if (!list.length) html += `<div class="empty">見つかりませんでした。<br>${S.edit ? '上の「＋」から登録できます。' : '右上の <b>✏️ 編集</b> から登録できます。'}</div>`;
  el.innerHTML = html;
  const selEl = el.querySelector('.card.sel');
  if (selEl) selEl.scrollIntoView({ block: 'nearest' });
  // アイコンを後から読み込む
  for (const it of list) {
    const a = it.data.actions[0];
    if (!it.data.icon && a && !iconCache.has(a.target) && !isUrl(a.target)) {
      iconCache.set(a.target, null);
      call('icon', { path: a.target }).then(u => { if (u) { iconCache.set(a.target, u); renderListSoon(); } }).catch(() => { });
    }
  }
}
let rlTimer; function renderListSoon() { clearTimeout(rlTimer); rlTimer = setTimeout(() => renderList(), 120); }

$('#list').addEventListener('click', async e => {
  const c = e.target.closest('.card'); if (!c) return;
  if (c.hasAttribute('data-new')) return newItem();
  if (!(await leaveDraft())) return;
  S.sel = c.dataset.id; renderList(); renderDetail();
});
$('#list').addEventListener('dblclick', e => {
  const c = e.target.closest('.card[data-id]');
  if (c && !S.edit) runPrimary();
});

$('#q').addEventListener('input', () => { const prev = S.sel; S.q = $('#q').value; renderList(true); if (!S.edit && S.sel !== prev) renderDetail(); });

function moveSel(d) {
  const list = visibleItems(); if (!list.length) return;
  let i = list.findIndex(x => x.id === S.sel);
  i = Math.max(0, Math.min(list.length - 1, i + d));
  S.sel = list[i].id; renderList(); renderDetail();
}

// ================= 種類の判定 =================
const isUrl = t => /^[a-z][a-z0-9+.\-]+:(?!\\)/i.test(t || '') && !/^[a-z]:[\\/]/i.test(t || '');
const base = t => String(t || '').replace(/[\\/]+$/, '').split(/[\\/]/).pop();
const ext = t => (base(t).match(/\.([^.]+)$/) || [, ''])[1].toLowerCase();
function kindEmoji(t) {
  if (isUrl(t)) return /^https?:/i.test(t) ? '🌐' : '⚙️';
  const e = ext(t);
  if (!e) return '📁';
  return ({ exe: '🟦', jar: '☕', bat: '⬛', cmd: '⬛', ps1: '🟪', lnk: '🔗', pdf: '📕', xlsx: '📗', xls: '📗', csv: '📗', docx: '📘', doc: '📘', txt: '📄', md: '📄',
    jpg: '🖼', jpeg: '🖼', png: '🖼', gif: '🖼', bmp: '🖼', heic: '🖼', mp4: '🎬', mov: '🎬', avi: '🎬', mkv: '🎬', wmv: '🎬', mp3: '🎵', wav: '🎵', m4a: '🎵', mid: '🎹', midi: '🎹',
    zip: '🗜', '7z': '🗜', lzh: '🗜', rar: '🗜', html: '🌐', url: '🌐', py: '🐍' })[e] || '📄';
}
const maybeFolder = a => a && a.target && !isUrl(a.target) && a.preview !== false && (a.preview === true || !ext(a.target));

// ================= 詳細（閲覧） =================
const selItem = () => S.items.find(i => i.id === S.sel);
const assetBase = id => host ? `https://data.ql/items/${encodeURIComponent(id)}/` : `mock-data/${encodeURIComponent(id)}/`;
function toDisplay(html, id) {
  const b = assetBase(id);
  return html.replace(/(\s(?:src|href)=")files\//g, `$1${b}files/`);
}
function toStored(html, id) {
  const b = assetBase(id).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return html.replace(new RegExp(b + 'files/', 'g'), 'files/');
}

function renderDetail() {
  const el = $('#detail');
  if (S.edit) return renderEditor();
  closeWipe();
  const it = selItem();
  if (!it) {
    el.innerHTML = `<div class="welcome">
      <div style="font-size:3rem">🚀</div>
      <p><b>やりたいことを、上の欄に入れてください。</b></p>
      <p><span class="kbd">↑</span> <span class="kbd">↓</span> で選んで <span class="kbd">Enter</span> で起動、<span class="kbd">Esc</span> で隠れます。</p>
      <p>呼び出しキー：<span class="kbd">${esc(S.settings.hotkey)}</span></p></div>`;
    return;
  }
  const d = it.data;
  const acts = d.actions.map((a, i) => {
    const ic = iconCache.get(a.target);
    if (!a.target) return `<button class="act sub unset" disabled title="編集モードで登録してください">⚪ <span>${esc(a.label || '（未設定）')}</span><span class="k">未設定</span></button>`;
    return `<button class="act ${i ? 'sub' : ''}" data-act="${i}" title="${esc(a.target)}">
      ${ic ? `<img src="${ic}">` : `<span>${kindEmoji(a.target)}</span>`}
      <span>${esc(a.label || base(a.target) || a.target)}</span>${i === 0 ? '<span class="k">Enter</span>' : ''}${a.admin ? '<span class="k">管理者</span>' : ''}</button>`;
  }).join('');
  const vids = d.videos.map((v, i) => videoCard(v, i, it.id)).join('');
  const docs = d.docs.map((x, i) => `<div class="doc"><button class="ibtn docbtn" data-doc="${i}">${docEmoji(x)} ${esc(x.title || base(x.file || x.path))}${x.page ? ` <small>（${x.page}ページ目）</small>` : ''}</button>
      <button class="ibtn" data-docext="${i}" title="パソコンのアプリで開く">↗ 別のアプリで開く</button></div>`).join('');
  el.innerHTML = `<div class="dv">
    <h1><span>${d.icon ? esc(d.icon) : ''}</span>${esc(d.title || '(無題)')}</h1>
    <div class="cat">${esc(d.category || '')}</div>
    ${acts ? `<div class="acts">${acts}</div>` : ''}
    ${it.memo ? `<div class="memo">${toDisplay(it.memo, it.id)}</div>` : ''}
    ${docs ? `<div class="secttl">📎 マニュアル・資料</div><div class="docs">${docs}</div>` : ''}
    ${vids ? `<div class="secttl">🎬 使い方の動画</div><div class="videos">${vids}</div>` : ''}
    ${!acts && !it.memo && !vids && !docs ? `<p class="muted">まだ何も登録されていません。右上の ✏️ 編集 から追加できます。</p>` : ''}
  </div>`;
  d.actions.forEach(a => {
    if (!iconCache.has(a.target) && !isUrl(a.target)) {
      iconCache.set(a.target, null);
      call('icon', { path: a.target }).then(u => { if (u) { iconCache.set(a.target, u); if (!S.edit && selItem() === it) renderDetail(); } }).catch(() => { });
    }
  });
  openWipe(d.actions.filter(maybeFolder));
}

function ytId(url) {
  const m = String(url || '').match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/))([\w-]{11})/);
  return m && m[1];
}
function ytStart(url) {
  const m = String(url || '').match(/[?&#]t=(?:(\d+)h)?(?:(\d+)m)?(\d+)s?/);
  return m ? (+(m[1] || 0)) * 3600 + (+(m[2] || 0)) * 60 + (+m[3]) : 0;
}
function videoCard(v, i, id) {
  const title = esc(v.title || '動画');
  const yt = ytId(v.url);
  if (yt) return `<div class="vid"><div class="frame" data-yt="${yt}" data-start="${ytStart(v.url)}">
      <img src="https://i.ytimg.com/vi/${yt}/hqdefault.jpg" style="width:100%;height:100%;object-fit:cover;cursor:pointer" alt="">
      <div style="position:absolute;inset:0;display:grid;place-items:center;pointer-events:none;font-size:3.5rem;text-shadow:0 2px 10px #000">▶️</div></div>
    <div class="vt"><span>${title}</span><button class="ibtn" data-big="${i}">⛶ 大きく</button><button class="ibtn" data-ext="${esc(v.url)}">YouTube で開く</button></div></div>`;
  if (v.file) return `<div class="vid"><div class="frame"><video controls preload="metadata" src="${assetBase(id)}${esc(v.file)}"></video></div>
    <div class="vt"><span>${title}</span><button class="ibtn" data-big="${i}">⛶ 大きく</button></div></div>`;
  if (v.path) return `<div class="vid"><div class="vt"><span>🎬 ${title}</span><button class="ibtn" data-openpath="${esc(v.path)}">▶ 再生する</button></div></div>`;
  if (v.url) return `<div class="vid"><div class="vt"><span>🎬 ${title}</span><button class="ibtn" data-ext="${esc(v.url)}">▶ ブラウザで見る</button></div></div>`;
  return '';
}
function ytEmbed(id, start, autoplay) {
  return `<iframe src="https://www.youtube.com/embed/${id}?rel=0&playsinline=1${autoplay ? '&autoplay=1' : ''}${start ? '&start=' + start : ''}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
}

$('#detail').addEventListener('click', async e => {
  if (S.edit) return;
  const it = selItem(); if (!it) return;
  const t = e.target;
  const act = t.closest('[data-act]');
  if (act) return runAction(it.data.actions[+act.dataset.act]);
  const fr = t.closest('.frame[data-yt]');
  if (fr && !fr.querySelector('iframe')) { fr.innerHTML = ytEmbed(fr.dataset.yt, +fr.dataset.start, true); return; }
  const big = t.closest('[data-big]');
  if (big) return theater(it, it.data.videos[+big.dataset.big]);
  const dc = t.closest('[data-doc]');
  if (dc) return openDoc(it, it.data.docs[+dc.dataset.doc], false);
  const dx = t.closest('[data-docext]');
  if (dx) return openDoc(it, it.data.docs[+dx.dataset.docext], true);
  const ex = t.closest('[data-ext]');
  if (ex) return call('openExternal', { url: ex.dataset.ext });
  const op = t.closest('[data-openpath]');
  if (op) return call('open', { path: op.dataset.openpath }).catch(err => toast(err.message, true));
  const a = t.closest('.memo a[href]');
  if (a) {
    e.preventDefault();
    const href = a.getAttribute('href');
    if (/^run:/i.test(href)) return runAction({ target: decodeURI(href.slice(4)) });
    if (href.startsWith(assetBase(it.id)) && /\.pdf(#|$)/i.test(href)) return viewPdf(href);
    if (href.startsWith(assetBase(it.id))) return call('open', { path: S.dataDir + '\\items\\' + it.id + '\\' + decodeURIComponent(href.slice(assetBase(it.id).length)).replace(/\//g, '\\') });
    return call('openExternal', { url: href });
  }
});

// ---- 資料（PDF など）----
const DOC_EXT = /\.(pdf|docx?|xlsx?|pptx?|txt|rtf|odt|ods|csv|hwp|jtd)$/i;
function docEmoji(x) { const e = ext(x.file || x.path); return e === 'pdf' ? '📕' : /^docx?$|^odt$|^jtd$/.test(e) ? '📘' : /^xlsx?$|^csv$|^ods$/.test(e) ? '📗' : /^pptx?$/.test(e) ? '📙' : '📄'; }
const itemFilePath = (it, rel) => S.dataDir + '\\items\\' + it.id + '\\' + rel.replace(/\//g, '\\');
function openDoc(it, x, external) {
  if (!x) return;
  if (x.file && !external && /\.pdf$/i.test(x.file)) return viewPdf(assetBase(it.id) + encodeURI(x.file) + (x.page ? '#page=' + x.page : ''));
  const p = x.file ? itemFilePath(it, x.file) : x.path;
  call('open', { path: p }).catch(err => toast(err.message, true));
}
function viewPdf(url) {
  $('#theaterBody').innerHTML = `<iframe src="${esc(url)}"></iframe>`;
  $('#theaterBody').classList.add('pdf');
  $('#theater').hidden = false;
}

function theater(it, v) {
  $('#theaterBody').classList.remove('pdf');
  const yt = ytId(v.url);
  $('#theaterBody').innerHTML = yt ? ytEmbed(yt, ytStart(v.url), true) : `<video controls autoplay src="${assetBase(it.id)}${esc(v.file)}"></video>`;
  $('#theater').hidden = false;
}
function closeTheater() { $('#theater').hidden = true; $('#theaterBody').innerHTML = ''; $('#theaterBody').classList.remove('pdf'); }
$('#theaterClose').onclick = closeTheater;
$('#theater').addEventListener('click', e => { if (e.target.id === 'theater') closeTheater(); });

async function runAction(a) {
  if (!a || !a.target) return;
  try {
    await call('launch', { target: a.target, args: a.args || '', workdir: a.workdir || '', admin: !!a.admin });
    toast('起動しました：' + (a.label || base(a.target)));
    if (S.settings.hideOnLaunch && !S.edit) setTimeout(() => call('hide'), 350);
  } catch (err) { toast(err.message, true); }
}
function runPrimary() { const it = selItem(); if (it && it.data.actions[0]) runAction(it.data.actions[0]); }

// ================= ワイプ（フォルダの中身） =================
const W = { folders: [], idx: 0, path: '', min: false };
function openWipe(folders) {
  W.folders = folders; W.idx = 0;
  if (!folders.length) return closeWipe();
  wipeGo(folders[0].target, true);
}
function closeWipe() { $('#wipe').hidden = true; W.folders = []; document.body.classList.remove('haswipe'); }
async function wipeGo(path, fromTab) {
  try {
    const r = await call('listDir', { path });
    W.path = r.path; W.parent = r.parent;
    $('#wipe').hidden = false;
    document.body.classList.add('haswipe');
    $('#wipe').classList.toggle('min', W.min);
    $('#wipeTabs').innerHTML = W.folders.map((f, i) => `<button class="${i === W.idx ? 'on' : ''}" data-i="${i}">📁 ${esc(f.label || base(f.target))}</button>`).join('');
    $('#wipePath').textContent = r.path;
    $('#wipeList').innerHTML = r.entries.length ? r.entries.map(f => `<div class="fe" data-name="${esc(f.name)}" data-dir="${f.dir ? 1 : ''}" title="${esc(f.name)}">
        <span>${f.dir ? '📁' : kindEmoji(f.name)}</span><span class="n">${esc(f.name)}</span><span class="m">${esc(f.mtime)}</span></div>`).join('')
      : '<div class="empty">（空っぽです）</div>';
    $('#wipeList').scrollTop = 0;
  } catch (err) {
    if (fromTab) {
      // フォルダではなかった → 候補から外す
      W.folders.splice(W.idx, 1);
      if (W.folders.length) { W.idx = 0; wipeGo(W.folders[0].target, true); } else closeWipe();
    } else toast(err.message, true);
  }
}
$('#wipeTabs').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; W.idx = +b.dataset.i; wipeGo(W.folders[W.idx].target, true); });
$('#wipeList').addEventListener('dblclick', e => {
  const f = e.target.closest('.fe'); if (!f) return;
  const p = W.path.replace(/\\$/, '') + '\\' + f.dataset.name;
  if (f.dataset.dir) wipeGo(p); else call('open', { path: p }).then(() => { if (S.settings.hideOnLaunch) setTimeout(() => call('hide'), 350); }).catch(err => toast(err.message, true));
});
$('#wipeUp').onclick = () => { if (W.parent) wipeGo(W.parent); };
$('#wipeOpen').onclick = () => call('open', { path: W.path });
$('#wipeMin').onclick = () => { W.min = !W.min; $('#wipe').classList.toggle('min', W.min); };

// ================= 編集モード =================
$('#modeBtn').onclick = () => setEdit(!S.edit);
async function setEdit(on) {
  if (!on && !(await leaveDraft())) return;
  S.edit = on; S.draft = null; S.dirty = false;
  call('editing', { on }).catch(() => { });
  $('#modeBtn').textContent = on ? '✅ 編集を終える' : '✏️ 編集';
  applyLook(); renderList(); renderDetail();
}

async function leaveDraft() {
  if (!S.edit || !S.dirty) return true;
  const ok = confirm('保存していない変更があります。保存しますか？\n［OK］保存する　［キャンセル］保存しないで捨てる');
  if (ok) return await saveDraft();
  S.dirty = false; return true;
}

function markDirty() { S.dirty = true; const d = $('.savebar .dirty'); if (d) d.textContent = '● 未保存'; }

function renderEditor() {
  closeWipe();
  const el = $('#detail');
  const it = selItem();
  if (!it) { el.innerHTML = `<div class="welcome"><p><b>左の「＋ 新しい〇〇するには」</b>を押すか、<br>ソフトやフォルダをこの画面に<b>ドラッグ＆ドロップ</b>して登録します。</p></div>`; return; }
  if (!S.draft || S.draft.id !== it.id) { S.draft = { id: it.id, data: JSON.parse(JSON.stringify(it.data)) }; S.dirty = false; }
  const d = S.draft.data;
  const cats = categories().map(c => `<option value="${esc(c)}">`).join('');
  el.innerHTML = `<div class="de">
    <div class="r">
      <label class="f">アイコン<input class="icon-in" data-f="icon" value="${esc(d.icon || '')}" placeholder="📌" maxlength="4"></label>
      <label class="f" style="flex:1">タイトル（〇〇するには）<input class="title-in" data-f="title" value="${esc(d.title || '')}" placeholder="例：PDF をひとつにまとめるには"></label>
    </div>
    <div class="r">
      <label class="f" style="flex:1">分類<input data-f="category" list="catlist" value="${esc(d.category || '')}" placeholder="例：PDF、写真、印刷"><datalist id="catlist">${cats}</datalist></label>
      <label class="f" style="flex:2">検索用の言いかえ（、で区切る）<input data-f="keywords" value="${esc((d.keywords || []).join('、'))}" placeholder="例：結合、くっつける"></label>
      <label class="f">並び順<input data-f="order" type="number" style="width:5.5rem" value="${d.order ?? ''}"></label>
      <label class="f">よく使う<input data-f="pinned" type="checkbox" ${d.pinned ? 'checked' : ''} style="width:1.4rem;height:1.4rem;margin:.4rem auto"></label>
    </div>
    <div class="box"><h3>▶ 起動するもの <span class="sp"></span>
      <button class="ibtn" data-add="file">＋ ファイル（EXE・JAR・BAT…）</button>
      <button class="ibtn" data-add="folder">＋ フォルダ</button>
      <button class="ibtn" data-add="url">＋ URL</button></h3>
      <div id="actRows"></div>
      <div class="drophint">💡 ソフトやフォルダをこの画面にドラッグ＆ドロップしても追加できます。いちばん上が Enter で起動するメインです。</div>
    </div>
    <div class="box"><h3>📝 やり方のメモ</h3><div id="rteHost"></div></div>
    <div class="box"><h3>📎 マニュアル・資料 <span class="sp"></span>
      <button class="ibtn" data-addd="file">＋ 添付する（この項目のフォルダにコピー）</button>
      <button class="ibtn" data-addd="path">＋ 場所だけ登録</button></h3>
      <div id="docRows"></div>
      <div class="drophint">💡 PDF や Word・Excel をドラッグ＆ドロップすると添付されます。PDF は「何ページ目」を入れておくと、そのページから開きます。</div>
    </div>
    <div class="box"><h3>🎬 使い方の動画 <span class="sp"></span>
      <button class="ibtn" data-addv="url">＋ YouTube などの URL</button>
      <button class="ibtn" data-addv="file">＋ 動画ファイル（コピーして保存）</button>
      <button class="ibtn" data-addv="path">＋ 動画ファイル（場所だけ登録）</button></h3>
      <div id="vidRows"></div>
    </div>
  </div>
  <div class="savebar">
    <button class="primary" data-save>💾 保存（Ctrl+S）</button>
    <button class="plain" data-revert>元に戻す</button>
    <span class="dirty"></span><span class="sp"></span>
    <button class="plain" data-claude title="この項目を Claude に作ってもらうための依頼文をコピー">🤖 Claude に頼む</button>
    <button class="danger" data-del>🗑 削除</button>
  </div>`;
  renderActRows(); renderVidRows(); renderDocRows();
  S.rte = RTE.create($('#rteHost'), toDisplay(it.memo, it.id), {
    onChange: markDirty,
    onImage: async f => {
      const b64 = await fileToB64(f);
      const name = 'img-' + new Date().toISOString().replace(/\D/g, '').slice(0, 14) + '.' + ((f.type.split('/')[1] || 'png').replace('jpeg', 'jpg'));
      const rel = await call('saveAsset', { id: it.id, name, base64: b64 });
      return assetBase(it.id) + rel;
    },
    onPickImage: async () => {
      const p = await call('pickFile', { title: '画像を選ぶ', filter: '画像|*.png;*.jpg;*.jpeg;*.gif;*.bmp;*.webp|すべて|*.*' });
      if (!p) return null;
      const rel = await call('importFile', { id: it.id, path: p });
      return assetBase(it.id) + rel;
    },
  });
  if (S.dirty) markDirty();
}
function fileToB64(f) {
  return new Promise(res => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.readAsDataURL(f); });
}

function renderActRows() {
  const d = S.draft.data;
  $('#actRows').innerHTML = d.actions.map((a, i) => {
    const ic = iconCache.get(a.target);
    const fold = !isUrl(a.target) && !ext(a.target);
    return `<div class="arow" data-i="${i}">
      <span>${ic ? `<img src="${ic}">` : kindEmoji(a.target)}</span>
      <input type="text" data-k="label" value="${esc(a.label || '')}" placeholder="ボタンの名前（例：PDFsam を起動）">
      <input type="text" data-k="target" value="${esc(a.target || '')}" placeholder="C:\\…\\app.exe / https://… / フォルダ">
      <span class="tools">
        <button class="ibtn" data-t="browse" title="ファイルを選びなおす">📄</button>
        <button class="ibtn" data-t="test" title="ためしに起動">▶</button>
        <button class="ibtn" data-t="up" title="上へ">↑</button>
        <button class="ibtn" data-t="down" title="下へ">↓</button>
        <button class="ibtn" data-t="del" title="外す">✕</button></span>
      <div class="more">
        引数 <input type="text" data-k="args" value="${esc(a.args || '')}" placeholder="（なくてOK）">
        作業フォルダ <input type="text" data-k="workdir" value="${esc(a.workdir || '')}" placeholder="（なくてOK）">
        <label><input type="checkbox" data-k="admin" ${a.admin ? 'checked' : ''}> 管理者で実行</label>
        ${fold || a.preview ? `<label><input type="checkbox" data-k="preview" ${a.preview !== false ? 'checked' : ''}> 中身をワイプで表示</label>` : ''}
      </div></div>`;
  }).join('') || '<p class="muted">まだありません。</p>';
  d.actions.forEach(a => {
    if (a.target && !iconCache.has(a.target) && !isUrl(a.target)) {
      iconCache.set(a.target, null);
      call('icon', { path: a.target }).then(u => { if (u) { iconCache.set(a.target, u); if (S.draft) renderActRows(); } }).catch(() => { });
    }
  });
}
function renderDocRows() {
  const d = S.draft.data;
  $('#docRows').innerHTML = d.docs.map((x, i) => `<div class="drow" data-i="${i}">
      <input type="text" data-k="title" value="${esc(x.title || '')}" placeholder="資料の名前（例：操作手順書）">
      <input type="text" data-k="${x.file ? 'file' : 'path'}" value="${esc(x.file || x.path || '')}" ${x.file ? 'readonly title="この項目のフォルダに保存済み"' : ''}>
      <label class="pg">ページ <input type="number" min="1" data-k="page" value="${x.page || ''}"></label>
      <button class="ibtn" data-dtest="${i}" title="開いてみる">👁</button>
      <button class="ibtn" data-ddel="${i}">✕</button></div>`).join('') || '<p class="muted">まだありません。</p>';
}
async function attachDoc(p, copy) {
  const d = S.draft.data;
  const title = base(p).replace(/\.[^.]+$/, '');
  if (copy) { toast('コピーしています…'); const rel = await call('importFile', { id: S.draft.id, path: p }); d.docs.push({ title, file: rel }); }
  else d.docs.push({ title, path: p });
  markDirty(); renderDocRows();
}
function renderVidRows() {
  const d = S.draft.data;
  $('#vidRows').innerHTML = d.videos.map((v, i) => `<div class="vrow" data-i="${i}">
      <input type="text" data-k="title" value="${esc(v.title || '')}" placeholder="動画の名前">
      <input type="text" data-k="${v.file ? 'file' : v.path ? 'path' : 'url'}" value="${esc(v.file || v.path || v.url || '')}" ${v.file ? 'readonly' : ''} placeholder="https://www.youtube.com/watch?v=…">
      <button class="ibtn" data-vdel="${i}">✕</button></div>`).join('') || '<p class="muted">まだありません。</p>';
}

// 編集画面の入力
$('#detail').addEventListener('input', e => {
  if (!S.edit || !S.draft) return;
  const t = e.target, d = S.draft.data;
  if (t.closest('.rte')) return;
  if (t.dataset.f) {
    const f = t.dataset.f;
    if (f === 'keywords') d.keywords = t.value.split(/[,、]+/).map(s => s.trim()).filter(Boolean);
    else if (f === 'order') { if (t.value === '') delete d.order; else d.order = +t.value; }
    else if (f === 'pinned') d.pinned = t.checked;
    else d[f] = t.value;
  } else if (t.closest('.arow')) {
    const a = d.actions[+t.closest('.arow').dataset.i];
    if (t.type === 'checkbox') a[t.dataset.k] = t.checked; else a[t.dataset.k] = t.value;
    if (!a[t.dataset.k] && t.type !== 'checkbox') delete a[t.dataset.k];
  } else if (t.closest('.vrow')) {
    d.videos[+t.closest('.vrow').dataset.i][t.dataset.k] = t.value;
  } else if (t.closest('.drow')) {
    const x = d.docs[+t.closest('.drow').dataset.i];
    if (t.dataset.k === 'page') { if (t.value) x.page = +t.value; else delete x.page; } else x[t.dataset.k] = t.value;
  } else return;
  markDirty();
});
$('#detail').addEventListener('change', e => {
  if (S.edit && e.target.closest('.arow') && e.target.dataset.k === 'target') renderActRows();
});

$('#detail').addEventListener('click', async e => {
  if (!S.edit || !S.draft) return;
  const t = e.target.closest('button'); if (!t) return;
  const d = S.draft.data, id = S.draft.id;
  try {
    if (t.dataset.add === 'file') {
      const p = await call('pickFile', { title: '起動するものを選ぶ', filter: 'ソフト・スクリプト|*.exe;*.jar;*.bat;*.cmd;*.ps1;*.lnk;*.py;*.vbs;*.msc|すべてのファイル|*.*' });
      if (p) addAction(p);
    } else if (t.dataset.add === 'folder') {
      const p = await call('pickFolder', {}); if (p) addAction(p);
    } else if (t.dataset.add === 'url') {
      const u = prompt('URL を入れてください', 'https://'); if (u && u !== 'https://') addAction(u);
    } else if (t.dataset.t) {
      const row = t.closest('.arow'), i = +row.dataset.i, a = d.actions[i];
      if (t.dataset.t === 'test') return runAction(a);
      if (t.dataset.t === 'browse') { const p = await call('pickFile', { title: '選びなおす' }); if (p) { a.target = p; if (!a.label) a.label = labelFor(p); } }
      if (t.dataset.t === 'up' && i > 0) [d.actions[i - 1], d.actions[i]] = [d.actions[i], d.actions[i - 1]];
      if (t.dataset.t === 'down' && i < d.actions.length - 1) [d.actions[i + 1], d.actions[i]] = [d.actions[i], d.actions[i + 1]];
      if (t.dataset.t === 'del') d.actions.splice(i, 1);
      markDirty(); renderActRows();
    } else if (t.dataset.addv === 'url') {
      const u = prompt('動画の URL（YouTube など）', 'https://www.youtube.com/watch?v=');
      if (u && !/=$/.test(u)) { d.videos.push({ title: '使い方', url: u.trim() }); markDirty(); renderVidRows(); }
    } else if (t.dataset.addv === 'file' || t.dataset.addv === 'path') {
      const p = await call('pickFile', { title: '動画を選ぶ', filter: '動画|*.mp4;*.webm;*.m4v;*.mov;*.wmv;*.avi;*.mkv|すべて|*.*' });
      if (!p) return;
      if (t.dataset.addv === 'file') {
        if (!/\.(mp4|webm|m4v)$/i.test(p)) { toast('アプリ内で再生できるのは mp4 / webm です。「場所だけ登録」を使ってください。', true); return; }
        toast('コピーしています…');
        const rel = await call('importFile', { id, path: p });
        d.videos.push({ title: base(p).replace(/\.[^.]+$/, ''), file: rel });
      } else d.videos.push({ title: base(p).replace(/\.[^.]+$/, ''), path: p });
      markDirty(); renderVidRows();
    } else if (t.dataset.addd) {
      const p = await call('pickFile', { title: 'マニュアル・資料を選ぶ', filter: '資料|*.pdf;*.doc;*.docx;*.xls;*.xlsx;*.ppt;*.pptx;*.txt;*.csv|すべてのファイル|*.*' });
      if (p) await attachDoc(p, t.dataset.addd === 'file');
    } else if (t.dataset.ddel) {
      d.docs.splice(+t.dataset.ddel, 1); markDirty(); renderDocRows();
    } else if (t.dataset.dtest) {
      openDoc(selItem() || { id }, d.docs[+t.dataset.dtest], false);
    } else if (t.dataset.vdel) {
      d.videos.splice(+t.dataset.vdel, 1); markDirty(); renderVidRows();
    } else if (t.hasAttribute('data-save')) saveDraft();
    else if (t.hasAttribute('data-revert')) { S.draft = null; S.dirty = false; renderEditor(); }
    else if (t.hasAttribute('data-del')) {
      if (!confirm(`「${d.title}」を削除しますか？（ごみ箱に移ります）`)) return;
      await call('deleteItem', { id });
      S.items = S.items.filter(x => x.id !== id); S.draft = null; S.dirty = false; S.sel = null;
      renderCats(); renderList(true); renderDetail(); toast('削除しました');
    } else if (t.hasAttribute('data-claude')) copyClaudePrompt(d.title, id);
  } catch (err) { toast(err.message, true); }
});

function labelFor(p) {
  if (isUrl(p)) { try { return new URL(p).hostname.replace(/^www\./, '') + ' を開く'; } catch { return p; } }
  const n = base(p).replace(/\.(exe|jar|bat|cmd|ps1|lnk|py|vbs)$/i, '');
  return ext(p) ? n + ' を起動' : n + ' フォルダ';
}
function addAction(p) {
  const d = S.draft.data;
  const a = { label: labelFor(p), target: p };
  d.actions.push(a);
  if (!d.icon && !d.title) d.title = base(p).replace(/\.[^.]+$/, '') + ' を使うには';
  markDirty(); renderActRows();
  if (!d.title) { const ti = $('[data-f=title]'); if (ti) ti.value = d.title; }
}

async function newItem(title = '', firstTarget) {
  if (!(await leaveDraft())) return;
  const t = title || '新しい項目';
  const id = await call('newItem', { title: t });
  const data = { title: title, category: S.cat || '', icon: '', keywords: [], actions: [], videos: [] };
  if (firstTarget) data.actions.push({ label: labelFor(firstTarget), target: firstTarget });
  S.items.push({ id, data, memo: '' });
  S.sel = id; S.draft = { id, data: JSON.parse(JSON.stringify(data)) }; S.dirty = true;
  if (!S.edit) await setEdit(true); else { renderList(); renderDetail(); }
  markDirty();
  setTimeout(() => { const ti = $('[data-f=title]'); if (ti) { ti.focus(); ti.select(); } }, 50);
}

async function saveDraft() {
  if (!S.draft) return true;
  const { id, data } = S.draft;
  if (!String(data.title || '').trim()) { toast('タイトルを入れてください', true); $('[data-f=title]')?.focus(); return false; }
  const clean = JSON.parse(JSON.stringify(data));
  for (const k of ['icon', 'category']) if (!clean[k]) delete clean[k];
  if (!clean.pinned) delete clean.pinned;
  clean.actions = clean.actions.filter(a => a.target || a.label);
  clean.docs = clean.docs.filter(x => x.file || x.path);
  if (!clean.docs.length) delete clean.docs;
  clean.videos = clean.videos.filter(v => v.url || v.file || v.path);
  const memo = S.rte ? toStored(S.rte.getHTML(), id) : (selItem()?.memo || '');
  try {
    await call('saveItem', { id, json: JSON.stringify(clean, null, 2), memo });
    const it = S.items.find(x => x.id === id);
    it.data = parseItem({ id, json: JSON.stringify(clean) }).data; it.memo = memo;
    S.draft.data = JSON.parse(JSON.stringify(it.data));
    S.dirty = false;
    const dd = $('.savebar .dirty'); if (dd) dd.textContent = '';
    renderCats(); renderList();
    toast('保存しました');
    return true;
  } catch (err) { toast('保存できませんでした：' + err.message, true); return false; }
}

// ================= ドラッグ＆ドロップで登録 =================
let dragDepth = 0;
window.addEventListener('dragenter', e => { if (e.dataTransfer.types.includes('Files') || e.dataTransfer.types.includes('text/uri-list')) { dragDepth++; document.body.classList.add('dragging'); } });
window.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; document.body.classList.remove('dragging'); } });
window.addEventListener('dragover', e => { if (!e.target.closest('.rte-body')) e.preventDefault(); });
window.addEventListener('drop', async e => {
  dragDepth = 0; document.body.classList.remove('dragging');
  if (e.target.closest('.rte-body') && ![...e.dataTransfer.files].length) return;
  e.preventDefault();
  let paths = [];
  const files = [...e.dataTransfer.files];
  if (files.length && host) { try { paths = await call('droppedPaths', {}, files); } catch { } }
  if (!paths.length) { const u = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain'); if (u && isUrl(u.trim())) paths = [u.trim().split('\n')[0]]; }
  if (!paths.length) return;
  // 項目の ZIP（item.json 入り）なら取り込む
  const rest = [];
  for (const p of paths) {
    if (/\.zip$/i.test(p) && host) {
      try {
        const info = await call('importItemZip', { path: p, dryRun: true });
        if (info && info.isItem) {
          let overwrite = false;
          if (info.exists) {
            overwrite = confirm(`「${info.name}」はもう登録されています。新しい内容で置きかえますか？\n（古いほうはごみ箱に移ります）\n［キャンセル］別の項目として追加`);
          }
          const id = await call('importItemZip', { path: p, overwrite });
          S.draft = null; S.dirty = false; S.sel = id;
          await loadAll(false); toast('取り込みました：' + info.name);
          continue;
        }
      } catch (err) { toast(err.message, true); continue; }
    }
    rest.push(p);
  }
  paths = rest;
  if (!paths.length) return;
  if (S.edit && S.draft) {
    for (const p of paths) { if (DOC_EXT.test(p)) await attachDoc(p, true); else addAction(p); }
    toast(paths.length + ' 件追加しました');
  }
  else { await newItem(base(paths[0]).replace(/\.[^.]+$/, '') + ' を使うには', paths[0]); paths.slice(1).forEach(addAction); }
});

// ================= Claude 向け =================
function claudePrompt(title, id) {
  return `QuickLauncher（Windows のランチャー）に項目を${id ? '直して' : '追加して'}ください。
データの場所：${S.dataDir}
書き方はそのフォルダの CLAUDE.md に書いてあります（先に読んでください）。
${id ? `対象：items\\${id}\\（「${title}」）` : '作ってほしい目的：「〇〇するには」'}
やってほしいこと：
- 起動するソフト：（例：C:\\Program Files\\… を探して登録）
- メモ：年配の父が読んで分かるように、番号付きの手順で
- 動画：分かりやすい YouTube の解説動画があれば追加
`;
}
async function copyClaudePrompt(title, id) {
  const text = claudePrompt(title, id);
  try { await navigator.clipboard.writeText(text); } catch { await call('setClipboard', { text }); }
  toast('依頼文をコピーしました。Claude に貼り付けて、〇〇の部分を書きかえてください');
}

// ================= 設定 =================
const dlg = $('#settings');
$('#setBtn').onclick = openSettings;
function openSettings() {
  const s = S.settings;
  $('#hkBtn').textContent = s.hotkey; $('#hkErr').textContent = '';
  $('#themeSel').value = s.theme; $('#fontRange').value = s.fontScale; $('#fontVal').textContent = s.fontScale + '%';
  $('#hideChk').checked = !!s.hideOnLaunch; $('#autoChk').checked = S.autostart;
  $('#dataDir').textContent = S.dataDir; $('#ver').textContent = 'v' + S.version; $('#updStatus').textContent = '';
  dlg.showModal();
}
async function saveSettings() {
  const s = S.settings;
  try {
    const r = await call('saveSettings', { json: JSON.stringify(s, null, 2), hotkey: s.hotkey, autostart: S.autostart });
    $('#hkErr').textContent = r && r.hotkeyError || '';
  } catch (err) { toast(err.message, true); }
  applyLook();
}
$('#themeSel').onchange = e => { S.settings.theme = e.target.value; saveSettings(); };
$('#fontRange').oninput = e => { S.settings.fontScale = +e.target.value; $('#fontVal').textContent = e.target.value + '%'; applyLook(); };
$('#fontRange').onchange = () => saveSettings();
$('#hideChk').onchange = e => { S.settings.hideOnLaunch = e.target.checked; saveSettings(); };
$('#autoChk').onchange = e => { S.autostart = S.settings.autostart = e.target.checked; saveSettings(); };
$('#openData').onclick = () => call('openDataDir');
$('#moveData').onclick = async () => {
  if (!confirm('データの場所を変えると、アプリが再起動します。\n今のデータは自動では移りません（必要ならフォルダごとコピーしてください）。続けますか？')) return;
  await call('changeDataDir');
};
$('#copyPrompt').onclick = () => copyClaudePrompt('', null);
$('#quitBtn').onclick = () => { if (confirm('QuickLauncher を終了しますか？\n（呼び出しキーも効かなくなります）')) call('quit'); };
$('#updBtn').onclick = async () => {
  $('#updStatus').textContent = '確認しています…';
  try {
    const r = await call('checkUpdate');
    $('#updStatus').innerHTML = esc(r.status) + (r.pending ? ' <button type="button" id="updNow">今すぐ更新して再起動</button>' : '');
    const b = $('#updNow'); if (b) b.onclick = () => call('applyUpdateNow');
  } catch (err) { $('#updStatus').textContent = err.message; }
};

// 呼び出しキーの登録
const KEYMAP = { Space: 'Space', Pause: 'Pause', ScrollLock: 'Scroll', Insert: 'Insert', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', Backquote: 'Oem3', Semicolon: 'Oem1', Quote: 'Oem7', Comma: 'Oemcomma', Period: 'OemPeriod', Slash: 'Oem2', Backslash: 'Oem5', IntlRo: 'Oem102', Convert: 'IMEConvert', NonConvert: 'IMENonconvert' };
function codeToKey(code) {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return 'D' + code.slice(5);
  if (/^F\d{1,2}$/.test(code)) return code;
  if (/^Numpad\d$/.test(code)) return 'NumPad' + code.slice(6);
  return KEYMAP[code] || null;
}
let hkWaiting = false;
$('#hkBtn').onclick = async () => {
  hkWaiting = true;
  $('#hkBtn').classList.add('wait'); $('#hkBtn').textContent = '新しいキーを押してください…（Esc でやめる）';
  await call('pauseHotkey').catch(() => { });
};
window.addEventListener('keydown', async e => {
  if (!hkWaiting) return;
  e.preventDefault(); e.stopPropagation();
  if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return;
  hkWaiting = false; $('#hkBtn').classList.remove('wait');
  if (e.code === 'Escape') { $('#hkBtn').textContent = S.settings.hotkey; await call('resumeHotkey').catch(() => { }); return; }
  const k = codeToKey(e.code);
  const mods = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Win'].filter(Boolean);
  const solo = k && /^(F\d+|Pause|Scroll|Insert)$/.test(k);
  if (!k || (!mods.length && !solo)) {
    $('#hkErr').textContent = 'そのキーは使えません。Ctrl や Alt と組み合わせるか、F1〜F12・Pause などにしてください。';
    $('#hkBtn').textContent = S.settings.hotkey; await call('resumeHotkey').catch(() => { }); return;
  }
  S.settings.hotkey = [...mods, k].join('+');
  $('#hkBtn').textContent = S.settings.hotkey;
  saveSettings();
}, true);
dlg.addEventListener('close', () => { if (hkWaiting) { hkWaiting = false; call('resumeHotkey').catch(() => { }); } $('#q').focus(); });

// ================= キーボード =================
window.addEventListener('keydown', e => {
  if (hkWaiting || dlg.open) return;
  const inField = e.target.matches('input, textarea, select, [contenteditable=true]');
  if (e.key === 'Escape') {
    e.preventDefault();
    if (!$('#theater').hidden) return closeTheater();
    if (S.q && (!inField || e.target.id === 'q')) { $('#q').value = S.q = ''; renderList(true); if (!S.edit) renderDetail(); return; }
    if (S.edit && S.dirty) return toast('保存してから閉じてください（Ctrl+S）');
    call('hide'); return;
  }
  if (e.ctrlKey && e.key.toLowerCase() === 's') { e.preventDefault(); if (S.edit) saveDraft(); return; }
  if (e.ctrlKey && e.key.toLowerCase() === 'e') { e.preventDefault(); setEdit(!S.edit); return; }
  if (e.ctrlKey && e.key.toLowerCase() === 'f') { e.preventDefault(); $('#q').focus(); $('#q').select(); return; }
  if (S.edit && inField && e.target.id !== 'q') return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (inField && e.target.id !== 'q') return;
    e.preventDefault(); moveSel(e.key === 'ArrowDown' ? 1 : -1); return;
  }
  if (e.key === 'Enter' && !S.edit && (!inField || e.target.id === 'q') && !e.target.closest('button')) { e.preventDefault(); runPrimary(); return; }
  if (!inField && !e.ctrlKey && !e.altKey && !e.metaKey && e.key.length === 1) $('#q').focus();
});

// ================= ホストからの知らせ =================
function onHostEvent(ev) {
  if (ev === 'shown') { $('#q').focus(); $('#q').select(); }
  if (ev === 'hidden') {
    closeTheater();
    document.querySelectorAll('video').forEach(v => v.pause());
    document.querySelectorAll('.frame[data-yt] iframe').forEach(f => f.remove());
    if (!S.edit) renderDetail();
  }
  if (ev === 'reload') {
    if (S.edit && S.dirty) { toast('ほかの場所でデータが変わりました（保存すると上書きします）'); return; }
    S.draft = null;
    loadAll(false).then(() => toast('最新のデータを読み込みました'));
  }
}

let toastTimer;
function toast(msg, bad) {
  const t = $('#toast');
  t.textContent = msg; t.classList.toggle('bad', !!bad); t.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), bad ? 4500 : 2200);
}

// ================= ブラウザだけで開いたとき用（見た目の確認） =================
const Mock = {
  items: [
    { id: '00_使い方', json: JSON.stringify({ title: 'このランチャーの使い方', category: 'はじめに', icon: '🔰', pinned: true, actions: [{ label: 'データのフォルダを開く', target: '%QL_DATA%', preview: false }] }), memo: '<h2>呼び出し方</h2><p><b>Ctrl + Alt + Space</b> を押すと、いつでもこの画面が出ます。</p><ol><li>検索欄にやりたいことを入れる</li><li><b>Enter</b> で起動</li></ol>' },
    { id: 'pdf', json: JSON.stringify({ title: 'PDF をひとつにまとめるには', category: 'PDF', icon: '📄', keywords: ['結合'], actions: [{ label: 'PDFsam を起動', target: 'C:\\Program Files\\PDFsam Basic\\pdfsam.exe' }, { label: 'スキャンした PDF', target: 'C:\\Users\\chichi\\Documents\\Scan' }], videos: [{ title: 'PDFsam の使い方', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }] }), memo: '<h2>手順</h2><ol><li><b>PDFsam を起動</b> を押す</li><li>「結合」を選ぶ</li><li>PDF を<mark>ドラッグして入れる</mark></li><li><b>実行</b> を押す</li></ol>' },
    { id: 'jar', json: JSON.stringify({ title: '家計簿をつけるには', category: '家計', icon: '☕', actions: [{ label: '家計簿ソフト（Java）', target: 'D:\\tools\\kakeibo\\kakeibo.jar' }, { label: '毎月のバックアップ', target: 'D:\\tools\\kakeibo\\backup.bat' }] }), memo: '<p>月末に <b>毎月のバックアップ</b> も押しておく。</p>' },
    { id: 'dl', json: JSON.stringify({ title: 'ダウンロードしたファイルを探すには', category: 'ファイル', icon: '📥', actions: [{ label: 'ダウンロードフォルダ', target: 'C:\\Users\\chichi\\Downloads', preview: true }] }), memo: '<p>新しい順に並んでいます。</p>', memoType: 'html' },
    { id: 'ocr', json: JSON.stringify({ title: '紙の文字を読み取るには', category: '写真・スキャン', icon: '🔤', actions: [{ label: 'NDLOCR-Lite', target: 'C:\\tools\\ndlocr\\run.bat' }] }), memo: '', memoType: 'md' },
  ],
  call(cmd, a) {
    switch (cmd) {
      case 'init': case 'load': return Promise.resolve({ version: '1.0.0', dataDir: 'C:\\Users\\chichi\\Documents\\QuickLauncher', settings: '', autostart: true, items: this.items });
      case 'listDir': return Promise.resolve({ path: a.path, parent: 'C:\\Users\\chichi', entries: [{ name: '写真', dir: true, mtime: '2026/12/01 10:00' }, { name: '請求書_12月.pdf', dir: false, mtime: '2026/12/08 09:12' }, { name: 'setup.exe', dir: false, mtime: '2026/12/02 18:40' }, { name: '旅行.jpg', dir: false, mtime: '2026/11/20 12:00' }] });
      case 'newItem': return Promise.resolve('new-' + Date.now());
      case 'icon': return Promise.resolve(null);
      default: return Promise.resolve(true);
    }
  },
};

loadAll(true).then(() => $('#q').focus()).catch(err => toast(err.message, true));
