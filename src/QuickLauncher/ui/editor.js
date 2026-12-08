// ワープロ風のかんたんエディタと、HTML の掃除
'use strict';

const Html = (() => {
  const ALLOWED = new Set('H1 H2 H3 H4 P DIV BR B STRONG I EM U S STRIKE MARK UL OL LI A IMG HR BLOCKQUOTE TABLE THEAD TBODY TR TD TH CODE PRE SPAN FONT SUB SUP VIDEO'.split(' '));
  const DROP = new Set('SCRIPT STYLE IFRAME OBJECT EMBED LINK META TITLE HEAD NOSCRIPT TEMPLATE SVG MATH FORM INPUT BUTTON SELECT TEXTAREA'.split(' '));
  const ATTRS = { A: ['href', 'title'], IMG: ['src', 'alt', 'width', 'height'], TD: ['colspan', 'rowspan'], TH: ['colspan', 'rowspan'], FONT: ['color'], VIDEO: ['src', 'controls'], OL: ['start'] };
  const STYLE_OK = /^(color|background-color|font-size|font-weight|text-align|text-decoration)$/;

  function clean(html, keepStyle = true) {
    const t = document.createElement('template');
    t.innerHTML = html || '';
    walk(t.content, keepStyle);
    return t.innerHTML;
  }
  function walk(node, keepStyle) {
    for (const el of [...node.childNodes]) {
      if (el.nodeType === 8) { el.remove(); continue; }
      if (el.nodeType !== 1) continue;
      const tag = el.tagName;
      if (DROP.has(tag)) { el.remove(); continue; }
      walk(el, keepStyle);
      if (!ALLOWED.has(tag)) { el.replaceWith(...el.childNodes); continue; }
      const ok = ATTRS[tag] || [];
      for (const a of [...el.attributes]) {
        const n = a.name.toLowerCase();
        if (n === 'style' && keepStyle) {
          const kept = [];
          for (const decl of a.value.split(';')) {
            const [k, ...v] = decl.split(':');
            if (k && STYLE_OK.test(k.trim().toLowerCase()) && !/url\(|expression/i.test(v.join(':'))) kept.push(k.trim() + ':' + v.join(':').trim());
          }
          if (kept.length) el.setAttribute('style', kept.join(';')); else el.removeAttribute('style');
          continue;
        }
        if (!ok.includes(n)) { el.removeAttribute(a.name); continue; }
        if ((n === 'href' || n === 'src') && /^\s*javascript:/i.test(a.value)) el.removeAttribute(a.name);
      }
      if (tag === 'SPAN' && !el.attributes.length) el.replaceWith(...el.childNodes);
    }
  }

  // 小さな Markdown 変換（memo.md 用）
  function md(src) {
    const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const inline = s => esc(s)
      .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, '<img alt="$1" src="$2">')
      .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>')
      .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
      .replace(/==([^=]+)==/g, '<mark>$1</mark>')
      .replace(/(^|[^*])\*([^*]+)\*/g, '$1<i>$2</i>')
      .replace(/`([^`]+)`/g, '<code>$1</code>');
    const out = []; let list = null, para = [], code = null;
    const flush = () => { if (para.length) { out.push('<p>' + para.map(inline).join('<br>') + '</p>'); para = []; } };
    const close = () => { if (list) { out.push('</' + list + '>'); list = null; } };
    for (const line of (src || '').replace(/\r/g, '').split('\n')) {
      if (code !== null) { if (/^```/.test(line)) { out.push('<pre>' + esc(code.join('\n')) + '</pre>'); code = null; } else code.push(line); continue; }
      if (/^```/.test(line)) { flush(); close(); code = []; continue; }
      let m;
      if ((m = line.match(/^(#{1,4})\s+(.*)/))) { flush(); close(); const lv = Math.min(4, m[1].length + 1); out.push(`<h${lv}>${inline(m[2])}</h${lv}>`); }
      else if ((m = line.match(/^\s*[-*+]\s+(.*)/))) { flush(); if (list !== 'ul') { close(); out.push('<ul>'); list = 'ul'; } out.push('<li>' + inline(m[1]) + '</li>'); }
      else if ((m = line.match(/^\s*\d+[.)]\s+(.*)/))) { flush(); if (list !== 'ol') { close(); out.push('<ol>'); list = 'ol'; } out.push('<li>' + inline(m[1]) + '</li>'); }
      else if (/^\s*(---|\*\*\*)\s*$/.test(line)) { flush(); close(); out.push('<hr>'); }
      else if ((m = line.match(/^>\s?(.*)/))) { flush(); close(); out.push('<blockquote>' + inline(m[1]) + '</blockquote>'); }
      else if (!line.trim()) { flush(); close(); }
      else { close(); para.push(line); }
    }
    if (code) out.push('<pre>' + esc(code.join('\n')) + '</pre>');
    flush(); close();
    return out.join('\n');
  }
  return { clean, md };
})();

const RTE = {
  /**
   * @param host 入れ物
   * @param html 初期 HTML（表示用 URL に変換済み）
   * @param opt { onImage(file) -> Promise<url>, onPickImage() -> Promise<url>, onChange() }
   */
  create(host, html, opt) {
    const wrap = document.createElement('div');
    wrap.className = 'rte';
    wrap.innerHTML = `
      <div class="rte-bar">
        <select data-block title="段落の種類">
          <option value="p">本文</option><option value="h2">大見出し</option><option value="h3">小見出し</option><option value="blockquote">囲み</option>
        </select>
        <span class="sep"></span>
        <button data-c="bold" title="太字 (Ctrl+B)"><b>B</b></button>
        <button data-c="italic" title="斜体 (Ctrl+I)"><i>I</i></button>
        <button data-c="underline" title="下線 (Ctrl+U)"><u>U</u></button>
        <button data-c="strikeThrough" title="取り消し線"><s>S</s></button>
        <button data-mark title="マーカー">🖍</button>
        <span class="sep"></span>
        <button class="sw" data-color="#d23b3b" style="background:#d23b3b" title="赤"></button>
        <button class="sw" data-color="#1f6fe0" style="background:#1f6fe0" title="青"></button>
        <button class="sw" data-color="#1c9a4a" style="background:#1c9a4a" title="緑"></button>
        <button class="sw" data-color="#e07a00" style="background:#e07a00" title="オレンジ"></button>
        <button data-c="removeFormat" title="書式をとる">⌫</button>
        <span class="sep"></span>
        <button data-c="fontSize" data-v="5" title="文字を大きく">A＋</button>
        <button data-c="fontSize" data-v="3" title="文字をふつうに">A</button>
        <span class="sep"></span>
        <button data-c="insertUnorderedList" title="箇条書き">・≡</button>
        <button data-c="insertOrderedList" title="番号付き">1.≡</button>
        <button data-c="insertHorizontalRule" title="区切り線">―</button>
        <button data-link title="リンク">🔗</button>
        <button data-img title="画像を入れる">🖼</button>
        <span class="sep"></span>
        <button data-c="undo" title="元に戻す (Ctrl+Z)">↶</button>
        <button data-c="redo" title="やり直す (Ctrl+Y)">↷</button>
      </div>
      <div class="rte-body memo" contenteditable="true" spellcheck="false"></div>`;
    host.appendChild(wrap);
    const body = wrap.querySelector('.rte-body');
    body.innerHTML = html || '';
    const changed = () => opt.onChange && opt.onChange();
    const exec = (c, v = null) => { body.focus(); document.execCommand(c, false, v); changed(); };

    wrap.querySelector('.rte-bar').addEventListener('mousedown', e => { if (e.target.closest('button')) e.preventDefault(); });
    wrap.querySelector('.rte-bar').addEventListener('click', async e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.c === 'fontSize') { document.execCommand('styleWithCSS', false, false); exec('fontSize', b.dataset.v); return; }
      if (b.dataset.c) { exec(b.dataset.c); return; }
      if (b.dataset.color) { document.execCommand('styleWithCSS', false, true); exec('foreColor', b.dataset.color); document.execCommand('styleWithCSS', false, false); return; }
      if (b.hasAttribute('data-mark')) {
        const sel = getSelection(); if (!sel.rangeCount || sel.isCollapsed) return;
        const r = sel.getRangeAt(0); const m = document.createElement('mark');
        try { r.surroundContents(m); } catch { m.appendChild(r.extractContents()); r.insertNode(m); }
        changed(); return;
      }
      if (b.hasAttribute('data-link')) {
        const url = prompt('リンク先（https://… または run:C:\\…\\app.exe）', 'https://');
        if (url && url !== 'https://') exec('createLink', url);
        return;
      }
      if (b.hasAttribute('data-img')) {
        const sel = saveSel();
        const url = await opt.onPickImage();
        if (url) { restoreSel(sel); exec('insertHTML', `<img src="${url}">`); }
      }
    });
    wrap.querySelector('[data-block]').addEventListener('change', e => { exec('formatBlock', e.target.value); e.target.value = 'p'; });

    const saveSel = () => { const s = getSelection(); return s.rangeCount && body.contains(s.anchorNode) ? s.getRangeAt(0).cloneRange() : null; };
    const restoreSel = r => { body.focus(); if (r) { const s = getSelection(); s.removeAllRanges(); s.addRange(r); } };

    body.addEventListener('input', changed);
    body.addEventListener('paste', async e => {
      const cd = e.clipboardData;
      const imgs = [...cd.files].filter(f => f.type.startsWith('image/'));
      if (imgs.length) {
        e.preventDefault();
        for (const f of imgs) {
          const url = await opt.onImage(f);
          if (url) exec('insertHTML', `<img src="${url}">`);
        }
        return;
      }
      const h = cd.getData('text/html');
      if (h) { e.preventDefault(); exec('insertHTML', Html.clean(h.replace(/^[\s\S]*<!--StartFragment-->|<!--EndFragment-->[\s\S]*$/g, ''), false)); }
    });
    body.addEventListener('drop', e => { if ([...e.dataTransfer.files].length) e.preventDefault(); });
    body.addEventListener('click', e => { if (e.target.closest('a')) e.preventDefault(); });

    return {
      el: wrap,
      getHTML: () => Html.clean(body.innerHTML),
      focus: () => body.focus(),
    };
  },
};
