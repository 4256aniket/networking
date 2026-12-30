/* app.js — shell: sidebar, routing, lesson rendering, keyboard shortcuts */
(function () {
  'use strict';
  const GUIDE = window.GUIDE;
  const PARTS = {
    A: { name: 'Fundamentals', color: 'var(--teal)' },
    B: { name: 'Linux building blocks', color: 'var(--sky)' },
    C: { name: 'Docker networking', color: 'var(--amber)' },
    D: { name: 'Kubernetes networking', color: 'var(--violet)' },
  };
  const IDS = Array.from({ length: 19 }, (_, i) => i + 1);
  const LS_VISITED = 'packetpath.visited.v1';
  const LS_LAST = 'packetpath.last.v1';

  const ICON = {
    play: '<svg class="i-play" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path d="M6.6 4.1v11.8a.8.8 0 0 0 1.22.68l9.3-5.9a.8.8 0 0 0 0-1.36l-9.3-5.9A.8.8 0 0 0 6.6 4.1z"/></svg>',
    pause: '<svg class="i-pause" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><rect x="4.8" y="3.8" width="3.8" height="12.4" rx="1.3"/><rect x="11.4" y="3.8" width="3.8" height="12.4" rx="1.3"/></svg>',
    replay: '<svg class="i-replay" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.1 10a5.9 5.9 0 1 0 1.75-4.2"/><path d="M3.9 4.2v3.6h3.6"/></svg>',
    prev: '<svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><rect x="2.6" y="4.4" width="2.1" height="11.2" rx="1"/><path d="M16.9 5.25v9.5a.82.82 0 0 1-1.31.65l-5.85-4.75a.82.82 0 0 1 0-1.3l5.85-4.75a.82.82 0 0 1 1.31.65z"/></svg>',
    next: '<svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><rect x="15.3" y="4.4" width="2.1" height="11.2" rx="1"/><path d="M3.1 5.25v9.5a.82.82 0 0 0 1.31.65l5.85-4.75a.82.82 0 0 0 0-1.3L4.41 4.6a.82.82 0 0 0-1.31.65z"/></svg>',
    restart: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.1 10a5.9 5.9 0 1 0 1.75-4.2"/><path d="M3.9 4.2v3.6h3.6"/></svg>',
    anim: '<svg viewBox="0 0 14 14" fill="currentColor" aria-hidden="true"><path d="M4.2 2.6v8.8a.6.6 0 0 0 .92.5l6.6-4.4a.6.6 0 0 0 0-1L5.12 2.1a.6.6 0 0 0-.92.5z"/></svg>',
    tick: '<svg class="tick" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.2 8.6l3.1 3.1 6.5-7"/></svg>',
  };

  const state = { current: null, timeline: null, visited: loadVisited() };
  const $ = (sel, root) => (root || document).querySelector(sel);

  function loadVisited() {
    try {
      const raw = JSON.parse(localStorage.getItem(LS_VISITED) || '[]');
      return new Set(Array.isArray(raw) ? raw.filter((n) => typeof n === 'number') : []);
    } catch (e) { return new Set(); }
  }
  function saveVisited() {
    try { localStorage.setItem(LS_VISITED, JSON.stringify(Array.from(state.visited))); } catch (e) { /* ignore */ }
  }
  function esc(s) {
    return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }
  function pad(n) { return String(n).padStart(2, '0'); }

  function lessonFromHash() {
    const m = /^#lesson-(\d+)$/.exec(location.hash || '');
    if (m) {
      const id = parseInt(m[1], 10);
      if (id >= 1 && id <= 19) return id;
    }
    return null;
  }

  // ---------- sidebar ----------
  function renderNav() {
    const nav = $('#nav');
    let html = '';
    let lastPart = null;
    IDS.forEach((id) => {
      const c = GUIDE.content[id];
      if (!c) return;
      if (c.part !== lastPart) {
        const p = PARTS[c.part] || { name: c.part, color: 'var(--teal)' };
        html += '<div class="nav-part" style="--pc:' + p.color + '"><span class="pd"></span>Part ' + c.part + ' · ' + esc(p.name) + '</div>';
        lastPart = c.part;
      }
      html += '<a class="nav-link" data-id="' + id + '" href="#lesson-' + id + '">' +
        '<span class="n">' + pad(id) + '</span>' +
        '<span class="t">' + esc(c.title) + '</span>' + ICON.tick + '</a>';
    });
    nav.innerHTML = html;
  }

  function updateNavState() {
    document.querySelectorAll('.nav-link').forEach((a) => {
      const id = parseInt(a.getAttribute('data-id'), 10);
      a.classList.toggle('is-active', id === state.current);
      a.classList.toggle('is-visited', state.visited.has(id));
      if (id === state.current) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    const n = state.visited.size;
    const label = $('#progressLabel');
    if (label) label.textContent = n + ' / 19';
    const fill = $('#progressFill');
    if (fill) fill.style.width = (n / 19 * 100).toFixed(1) + '%';
  }

  // ---------- stage card markup ----------
  function stageCardHTML() {
    return `
    <section class="stage-card" id="stageCard" aria-label="Animated explanation">
      <div class="stage-top">
        <div class="stage-label">
          <span class="live-dot" aria-hidden="true"></span>
          <span class="stage-kicker">Animation</span>
          <span class="stage-title js-scene-title"></span>
        </div>
        <div class="stage-count js-count">Step 1 / 1</div>
      </div>
      <div class="stage-wrap"><div class="stage"></div></div>
      <div class="stage-bar"><div class="stage-progress js-progress"></div></div>
      <div class="caption-row"><div class="caption js-caption" aria-live="polite"></div></div>
      <div class="controls">
        <div class="ctl-group">
          <button class="ctl js-prev" type="button" title="Previous step (←)" aria-label="Previous step">${ICON.prev}</button>
          <button class="ctl play js-play" type="button" title="Play (Space)" aria-label="Play">${ICON.play}${ICON.pause}${ICON.replay}</button>
          <button class="ctl js-next" type="button" title="Next step (→)" aria-label="Next step">${ICON.next}</button>
          <button class="ctl js-restart" type="button" title="Restart animation (R)" aria-label="Restart animation">${ICON.restart}</button>
        </div>
        <div class="dots js-dots" role="group" aria-label="Animation steps"></div>
        <label class="speed">Speed
          <select class="js-speed" aria-label="Playback speed">
            <option value="0.5">0.5×</option>
            <option value="0.75">0.75×</option>
            <option value="1" selected>1×</option>
            <option value="1.25">1.25×</option>
            <option value="1.5">1.5×</option>
            <option value="2">2×</option>
          </select>
        </label>
      </div>
    </section>`;
  }

  function footLink(id, dir) {
    if (id < 1 || id > 19 || !GUIDE.content[id]) return '<span class="foot-link empty"></span>';
    const c = GUIDE.content[id];
    const kicker = dir === 'prev' ? '← Previous lesson · ' + pad(id) : 'Next lesson · ' + pad(id) + ' →';
    return '<a class="foot-link ' + dir + '" href="#lesson-' + id + '"><div class="fl-kicker">' + kicker + '</div><div class="fl-title">' + esc(c.title) + '</div></a>';
  }

  // ---------- post-processing of lesson HTML ----------
  function enhance(root) {
    root.querySelectorAll('table').forEach((t) => {
      if (t.parentElement && t.parentElement.classList.contains('table-wrap')) return;
      const w = document.createElement('div');
      w.className = 'table-wrap';
      t.parentNode.insertBefore(w, t);
      w.appendChild(t);
    });
    root.querySelectorAll('pre').forEach((pre) => {
      const isOut = pre.hasAttribute('data-out');
      const wrap = document.createElement('div');
      wrap.className = isOut ? 'output-block' : 'code-block';
      const bar = document.createElement('div');
      bar.className = 'code-bar';
      const label = document.createElement('span');
      label.className = 'code-label';
      label.textContent = isOut ? (pre.getAttribute('data-out') || 'Real output') : (pre.getAttribute('data-cmd') || 'Command');
      bar.appendChild(label);
      if (!isOut) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'copy-btn';
        btn.textContent = 'Copy';
        btn.setAttribute('aria-label', 'Copy command to clipboard');
        btn.addEventListener('click', () => copyText(pre.innerText || pre.textContent, btn));
        bar.appendChild(btn);
      }
      pre.parentNode.insertBefore(wrap, pre);
      wrap.appendChild(bar);
      wrap.appendChild(pre);
      if (!pre.hasAttribute('tabindex')) pre.setAttribute('tabindex', '0');
    });
  }

  function copyText(text, btn) {
    const done = () => {
      const old = btn.textContent;
      btn.textContent = 'Copied ✓';
      btn.classList.add('done');
      setTimeout(() => { btn.textContent = old; btn.classList.remove('done'); }, 1600);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
    } else fallbackCopy(text, done);
  }
  function fallbackCopy(text, done) {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); done(); } catch (e) { /* ignore */ }
    document.body.removeChild(ta);
  }

  // ---------- render a lesson ----------
  function showLesson(id) {
    const c = GUIDE.content[id];
    if (!c) return;
    state.current = id;
    if (state.timeline) { state.timeline.destroy(); state.timeline = null; }

    state.visited.add(id);
    saveVisited();
    try { localStorage.setItem(LS_LAST, String(id)); } catch (e) { /* ignore */ }

    const part = PARTS[c.part] || { name: c.part };
    const meta = (c.meta || []).map((m) => '<span class="meta-chip">' + esc(m) + '</span>').join('');
    const article = $('#lesson');
    article.innerHTML = `
      <header class="lesson-head">
        <div class="eyebrow">
          <span class="part-pill part-${c.part.toLowerCase()}">Part ${c.part} · ${esc(part.name)}</span>
          <span class="sep"></span>
          <span class="lesson-num">Lesson ${pad(id)} of 19</span>
        </div>
        <h1>${esc(c.title)}</h1>
        <p class="lede">${c.lede}</p>
        <div class="meta-row">
          <span class="meta-chip hot">${ICON.anim}<span class="js-stepnums">Animated walkthrough</span></span>
          ${meta}
        </div>
      </header>
      ${stageCardHTML()}
      <div class="prose" id="lessonProse">${c.body}</div>
      <footer class="lesson-foot">
        ${footLink(id - 1, 'prev')}
        ${footLink(id + 1, 'next')}
      </footer>`;

    enhance($('#lessonProse'));
    $('.js-scene-title').textContent = c.sceneTitle || '';

    // build + start the scene
    const host = $('.stage');
    const sceneFn = GUIDE.scenes[id];
    if (sceneFn) {
      try {
        const scene = sceneFn(host);
        scene.steps.forEach((s) => { s.hold = s.hold == null ? 650 : s.hold; });
        state.timeline = new GUIDE.Timeline(scene, $('#stageCard'));
        const cnt = $('.js-stepnums');
        if (cnt) cnt.textContent = scene.steps.length + '-step animation';
      } catch (err) {
        console.error('Scene error for lesson', id, err);
        host.innerHTML = '<div style="padding:28px;color:#fca5a5">Animation failed to load: ' + esc(err.message) + '</div>';
      }
    }

    document.title = pad(id) + ' · ' + c.title + ' — Packet Path';
    $('#topbarTitle').textContent = pad(id) + ' · ' + c.title;
    updateNavState();
    closeMenu();
    try { window.scrollTo({ top: 0, left: 0, behavior: 'instant' }); } catch (e) { window.scrollTo(0, 0); }
    const main = $('#main');
    if (main) main.focus({ preventScroll: true });
  }

  // ---------- mobile menu ----------
  function openMenu() {
    $('#sidebar').classList.add('open');
    $('#scrim').classList.add('open');
    $('#menuBtn').setAttribute('aria-expanded', 'true');
  }
  function closeMenu() {
    $('#sidebar').classList.remove('open');
    $('#scrim').classList.remove('open');
    const b = $('#menuBtn');
    if (b) b.setAttribute('aria-expanded', 'false');
  }

  // ---------- boot ----------
  function boot() {
    GUIDE._state = state; // handy for debugging & automated checks
    renderNav();
    updateNavState();
    const initial = lessonFromHash() || parseInt(localStorage.getItem(LS_LAST) || '1', 10) || 1;
    showLesson(initial);

    window.addEventListener('hashchange', () => {
      const id = lessonFromHash();
      if (id && id !== state.current) showLesson(id);
    });

    $('#menuBtn').addEventListener('click', () => {
      $('#sidebar').classList.contains('open') ? closeMenu() : openMenu();
    });
    $('#scrim').addEventListener('click', closeMenu);

    document.addEventListener('keydown', (e) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target || {};
      const tag = (t.tagName || '').toLowerCase();
      if (e.key === 'Escape') { closeMenu(); return; }
      if (tag === 'input' || tag === 'select' || tag === 'textarea' || t.isContentEditable) return;
      const interactive = tag === 'button' || tag === 'a' || tag === 'summary';
      if (e.key === ' ' || e.code === 'Space') {
        if (interactive) return;
        e.preventDefault();
        if (state.timeline) state.timeline.toggle();
      } else if (e.key === 'ArrowRight') {
        if (interactive) return;
        e.preventDefault();
        if (state.timeline) state.timeline.next();
      } else if (e.key === 'ArrowLeft') {
        if (interactive) return;
        e.preventDefault();
        if (state.timeline) state.timeline.prev();
      } else if (e.key === 'r' || e.key === 'R') {
        if (interactive) return;
        if (state.timeline) state.timeline.restart();
      }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
