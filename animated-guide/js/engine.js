/* engine.js — a tiny SVG scene builder + step timeline for animated explainers.
   No dependencies. Everything is deterministic: each step is a pure function of
   progress p (0..1), so pausing, seeking and stepping backwards are exact. */
(function () {
  'use strict';

  const NS = 'http://www.w3.org/2000/svg';
  const GUIDE = (window.GUIDE = window.GUIDE || {});
  GUIDE.scenes = GUIDE.scenes || {};
  GUIDE.content = GUIDE.content || {};
  GUIDE.addScene = function (id, fn) { GUIDE.scenes[id] = fn; };
  GUIDE.addContent = function (id, obj) { GUIDE.content[id] = obj; };

  // ---------- math ----------
  const clamp = (v, a, b) => Math.max(a === undefined ? 0 : a, Math.min(b === undefined ? 1 : b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const seg = (p, a, b) => clamp((p - a) / (b - a || 1e-9));
  const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
  const easeOut = (t) => 1 - Math.pow(1 - t, 3);
  const easeIn = (t) => t * t * t;

  function svg(tag, attrs, parent) {
    const e = document.createElementNS(NS, tag);
    if (attrs) {
      for (const k in attrs) {
        const v = attrs[k];
        if (v === null || v === undefined || v === false) continue;
        if (k === 'text') e.textContent = v;
        else if (k === 'html') e.innerHTML = v;
        else e.setAttribute(k, v);
      }
    }
    if (parent) parent.appendChild(e);
    return e;
  }

  // ---------- icons (24×24, stroke = currentColor) ----------
  const ICONS = {
    host: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><circle cx="7" cy="7.5" r=".95" fill="currentColor" stroke="none"/><circle cx="7" cy="16.5" r=".95" fill="currentColor" stroke="none"/><path d="M10.5 7.5H17M10.5 16.5H17"/>',
    container: '<path d="M12 2.8 20.5 7.7v8.6L12 21.2 3.5 16.3V7.7z"/><path d="M3.9 7.8 12 12.5l8.1-4.7M12 12.5v8.5"/>',
    pod: '<path d="M12 2.6 20.7 7.4v9.2L12 21.4 3.3 16.6V7.4z"/><path d="M12 8.5l3.7 2.1v4.2L12 17l-3.7-2.2v-4.2z"/>',
    bridge: '<rect x="2.6" y="6.6" width="18.8" height="10.4" rx="2.4"/><path d="M6.4 11.8h7.2M11.6 9.5l2.3 2.3-2.3 2.3M17.6 11.8h-2.3"/><path d="M7 20.2v-3.2M12 20.2v-3.2M17 20.2v-3.2"/>',
    router: '<circle cx="12" cy="12" r="8.4"/><path d="M12 7.4v9.2M7.4 12h9.2M12 7.4 10 9.4M12 7.4l2 2M12 16.6l-2-2M12 16.6l2-2M7.4 12l2-2M7.4 12l2 2M16.6 12l-2-2M16.6 12l-2 2"/>',
    cloud: '<path d="M7 18.6h10.2a4.1 4.1 0 0 0 .8-8.1A6.1 6.1 0 0 0 6.1 9.7 4.6 4.6 0 0 0 7 18.6z"/>',
    dns: '<circle cx="12" cy="12" r="8.4"/><path d="M3.6 12h16.8M12 3.6c3.2 2.8 3.2 14 0 16.8M12 3.6c-3.2 2.8-3.2 14 0 16.8"/>',
    service: '<path d="M12 3 20.6 8 12 13 3.4 8z"/><path d="M3.4 12.4 12 17.4l8.6-5M3.4 16.4 12 21.4l8.6-5"/>',
    db: '<ellipse cx="12" cy="5.6" rx="7.4" ry="3"/><path d="M4.6 5.6v12.8c0 1.7 3.3 3 7.4 3s7.4-1.3 7.4-3V5.6M4.6 12c0 1.7 3.3 3 7.4 3s7.4-1.3 7.4-3"/>',
    proxy: '<path d="M12 2.8 21.2 12 12 21.2 2.8 12z"/><path d="M8 12h8M13 9l3 3-3 3"/>',
    shield: '<path d="M12 2.8 19.4 5.8v6.1c0 4.4-3.1 7.4-7.4 9.3-4.3-1.9-7.4-4.9-7.4-9.3V5.8z"/><path d="M8.8 12.1 11 14.3l4.3-4.4"/>',
    lock: '<rect x="5" y="10.4" width="14" height="10.2" rx="2.2"/><path d="M8.2 10.4V8a3.8 3.8 0 0 1 7.6 0v2.4"/><circle cx="12" cy="15.5" r="1.2" fill="currentColor" stroke="none"/>',
    pause: '<circle cx="12" cy="12" r="8.4"/><path d="M9.6 8.6v6.8M14.4 8.6v6.8"/>',
    user: '<circle cx="12" cy="8" r="3.4"/><path d="M5.2 20c.8-3.6 3.4-5.6 6.8-5.6s6 2 6.8 5.6"/>',
    ns: '<path d="M4 8V4h4M20 8V4h-4M4 16v4h4M20 16v4h-4"/><circle cx="12" cy="12" r="2.6"/>',
    app: '<rect x="3.5" y="4" width="17" height="16" rx="2.5"/><path d="M3.5 8.5h17"/><circle cx="6.6" cy="6.3" r=".7" fill="currentColor" stroke="none"/><circle cx="9.2" cy="6.3" r=".7" fill="currentColor" stroke="none"/><path d="M7.5 13l2.4 2-2.4 2M12.5 17H16"/>',
    plain: '<circle cx="12" cy="12" r="8.4"/><circle cx="12" cy="12" r="2" fill="currentColor" stroke="none"/>',
  };
  ICONS.node = ICONS.host;
  ICONS.gateway = ICONS.router;
  ICONS.policy = ICONS.shield;

  // ---------- section 2: Stage ----------
  let UID = 0;

  function Stage(host, opts) {
    opts = opts || {};
    this.w = 1000;
    this.h = 560;
    this.host = host;
    this.nodes = {};
    this.packets = {};
    this.panels = {};
    this.reg = {};
    this.steps = [];
    const uid = 'g' + (++UID);

    const root = svg('svg', {
      viewBox: '0 0 ' + this.w + ' ' + this.h,
      class: 'stage-svg',
      role: 'img',
      'aria-label': opts.label || 'Animated network diagram',
      preserveAspectRatio: 'xMidYMid meet',
    }, host);
    this.root = root;

    const defs = svg('defs', {}, root);
    defs.innerHTML =
      '<pattern id="' + uid + '-grid" width="28" height="28" patternUnits="userSpaceOnUse">' +
      '<path d="M28 0H0V28" fill="none" stroke="#1b2c49" stroke-width="1" stroke-opacity=".5"/></pattern>' +
      '<radialGradient id="' + uid + '-glow" cx="50%" cy="-8%" r="95%">' +
      '<stop offset="0%" stop-color="#1a3358" stop-opacity=".62"/>' +
      '<stop offset="55%" stop-color="#0d1a30" stop-opacity=".18"/>' +
      '<stop offset="100%" stop-color="#0a1120" stop-opacity="0"/></radialGradient>';

    svg('rect', { x: 0, y: 0, width: this.w, height: this.h, fill: '#0a1120' }, root);
    svg('rect', { x: 0, y: 0, width: this.w, height: this.h, fill: 'url(#' + uid + '-glow)' }, root);
    svg('rect', { x: 0, y: 0, width: this.w, height: this.h, fill: 'url(#' + uid + '-grid)' }, root);

    this.layers = {};
    ['links', 'zones', 'nodes', 'panels', 'packets', 'overlay'].forEach((n) => {
      this.layers[n] = svg('g', { class: 'layer layer-' + n }, root);
    });
  }
  Stage.prototype.layer = function (name) { return this.layers[name] || this.layers.overlay; };

  // ---------- nodes ----------
  Stage.prototype.node = function (id, o) {
    const w = o.w || 150, h = o.h || 70, x = o.x, y = o.y;
    const kind = o.kind || 'plain';
    const g = svg('g', {
      class: 'node k-' + kind + (o.cls ? ' ' + o.cls : ''),
      transform: 'translate(' + x + ',' + y + ')',
      'data-node': id,
    }, o.layer ? this.layer(o.layer) : this.layers.nodes);

    svg('rect', { class: 'node-box', x: 0, y: 0, width: w, height: h, rx: o.rx == null ? 14 : o.rx }, g);

    const iconKey = o.icon === false ? null : (o.icon || kind);
    const iconMarkup = iconKey ? (ICONS[iconKey] || ICONS.plain) : null;
    const tx = iconMarkup ? 56 : 16;
    if (iconMarkup) {
      const ig = svg('g', { class: 'node-icon', transform: 'translate(14,' + (h / 2 - 16) + ')' }, g);
      svg('circle', { class: 'node-icon-bg', cx: 16, cy: 16, r: 16 }, ig);
      const inner = svg('g', {
        transform: 'translate(5,5) scale(0.917)',
        fill: 'none', stroke: 'currentColor', 'stroke-width': '1.9',
        'stroke-linecap': 'round', 'stroke-linejoin': 'round',
      }, ig);
      inner.innerHTML = iconMarkup;
    }

    const center = o.align === 'center';
    const txPos = center && !iconMarkup ? w / 2 : tx;
    const titleY = o.sub ? h / 2 - 3 : h / 2 + 5;
    const title = svg('text', {
      class: 'node-title', x: txPos, y: titleY, 'font-size': o.titleSize || 14.5,
      'text-anchor': center && !iconMarkup ? 'middle' : null,
    }, g);
    title.textContent = o.title || id;

    let sub = null;
    if (o.sub) {
      sub = svg('text', {
        class: 'node-sub', x: txPos, y: titleY + 18, 'font-size': o.subSize || 11.5,
        'text-anchor': center && !iconMarkup ? 'middle' : null,
      }, g);
      sub.textContent = o.sub;
    }
    if (o.sub2) {
      const s2 = svg('text', { class: 'node-sub', x: tx, y: titleY + 34, 'font-size': o.subSize || 11.5 }, g);
      s2.textContent = o.sub2;
    }

    const n = {
      id, g, x, y, w, h, cx: x + w / 2, cy: y + h / 2,
      el: g,
      setSub(t) { if (sub) sub.textContent = t; },
      setTitle(t) { title.textContent = t; },
    };
    this.nodes[id] = n;
    this.reg[id] = g;
    return n;
  };

  // ---------- zones ----------
  Stage.prototype.zone = function (id, o) {
    const g = svg('g', {
      class: 'zone z-' + (o.tone || 'ns') + (o.cls ? ' ' + o.cls : ''),
      transform: 'translate(' + o.x + ',' + o.y + ')',
    }, o.layer ? this.layer(o.layer) : this.layers.zones);
    svg('rect', { class: 'zone-box', x: 0, y: 0, width: o.w, height: o.h, rx: o.rx == null ? 18 : o.rx }, g);
    let label = null, sub = null;
    if (o.label) {
      label = svg('text', { class: 'zone-label', x: 18, y: 26, 'font-size': o.fs || 12 }, g);
      label.textContent = o.label;
    }
    if (o.sub) {
      sub = svg('text', { class: 'zone-sub', x: o.w - 16, y: 26, 'text-anchor': 'end', 'font-size': 11.5 }, g);
      sub.textContent = o.sub;
    }
    g.setLabel = (t) => { if (label) label.textContent = t; };
    g.setSub = (t) => { if (sub) sub.textContent = t; };
    this.reg[id] = g;
    return g;
  };

  // ---------- links ----------
  function edgePoint(n, tx, ty, pad) {
    const dx = tx - n.cx, dy = ty - n.cy;
    if (!dx && !dy) return [n.cx, n.cy];
    const hw = n.w / 2 + (pad == null ? 5 : pad), hh = n.h / 2 + (pad == null ? 5 : pad);
    const sx = dx ? hw / Math.abs(dx) : Infinity;
    const sy = dy ? hh / Math.abs(dy) : Infinity;
    const s = Math.min(sx, sy);
    return [n.cx + dx * s, n.cy + dy * s];
  }

  Stage.prototype.link = function (id, a, b, o) {
    o = o || {};
    const na = typeof a === 'string' ? this.nodes[a] : null;
    const nb = typeof b === 'string' ? this.nodes[b] : null;
    const pa = na ? { x: na.cx, y: na.cy } : (Array.isArray(a) ? { x: a[0], y: a[1] } : a);
    const pb = nb ? { x: nb.cx, y: nb.cy } : (Array.isArray(b) ? { x: b[0], y: b[1] } : b);
    const s = na ? edgePoint(na, pb.x + (o.shiftA || 0), pb.y) : [pa.x + (o.shiftA || 0), pa.y];
    const e = nb ? edgePoint(nb, pa.x + (o.shiftB || 0), pa.y) : [pb.x + (o.shiftB || 0), pb.y];

    const g = svg('g', {
      class: 'lg l-' + (o.tone || 'base') + ' lk-' + (o.kind || 'eth') + (o.cls ? ' ' + o.cls : ''),
      'data-link': id,
    }, o.layer ? this.layer(o.layer) : this.layers.links);

    let pathD, lx, ly;
    if (o.curve) {
      const mx = (s[0] + e[0]) / 2, my = (s[1] + e[1]) / 2;
      const dx = e[0] - s[0], dy = e[1] - s[1];
      const len = Math.hypot(dx, dy) || 1;
      const cx = mx + (-dy / len) * o.curve, cy = my + (dx / len) * o.curve;
      pathD = 'M' + s[0] + ' ' + s[1] + ' Q' + cx + ' ' + cy + ' ' + e[0] + ' ' + e[1];
      lx = 0.25 * s[0] + 0.5 * cx + 0.25 * e[0];
      ly = 0.25 * s[1] + 0.5 * cy + 0.25 * e[1];
    } else {
      pathD = 'M' + s[0] + ' ' + s[1] + ' L' + e[0] + ' ' + e[1];
      lx = (s[0] + e[0]) / 2; ly = (s[1] + e[1]) / 2;
    }
    if (o.via) { // polyline via explicit points
      pathD = 'M' + s[0] + ' ' + s[1];
      let prev = s;
      o.via.forEach((pt) => { pathD += ' L' + pt[0] + ' ' + pt[1]; prev = pt; });
      pathD += ' L' + e[0] + ' ' + e[1];
    }

    const p = svg('path', {
      class: 'link' + (o.dashed ? ' dashed' : '') + (o.flow ? ' flow' : ''),
      d: pathD,
    }, g);
    if (o.width) p.style.strokeWidth = o.width;

    let label = null;
    if (o.label) {
      const fs = 10.5, lw = o.label.length * fs * 0.62 + 14, lh = 18;
      const px = o.labelX != null ? o.labelX : lx, py = o.labelY != null ? o.labelY : ly - lh / 2;
      svg('rect', { class: 'link-label-bg', x: px - lw / 2, y: py, width: lw, height: lh, rx: 9 }, g);
      label = svg('text', { class: 'link-label', x: px, y: py + 12.5, 'text-anchor': 'middle', 'font-size': fs }, g);
      label.textContent = o.label;
    }
    g.setLabel = (t) => {
      if (!label) return;
      label.textContent = t;
      const bg = g.querySelector('.link-label-bg');
      const lw = t.length * 10.5 * 0.62 + 14;
      const cx = +label.getAttribute('x'), cy = +bg.getAttribute('y');
      bg.setAttribute('x', cx - lw / 2); bg.setAttribute('width', lw);
    };
    this.reg[id] = g;
    return g;
  };

  // ---------- panels (tables / terminal boxes) ----------
  Stage.prototype.panel = function (id, o) {
    const g = svg('g', {
      class: 'panel pn-' + (o.tone || 'neutral') + (o.cls ? ' ' + o.cls : ''),
      transform: 'translate(' + o.x + ',' + o.y + ')',
    }, o.layer ? this.layer(o.layer) : this.layers.panels);
    svg('rect', { class: 'panel-bg', x: 0, y: 0, width: o.w, height: o.h, rx: 12 }, g);
    let cy = 26;
    const hasHead = !!(o.title || o.tag);
    if (o.title) {
      const t = svg('text', { class: 'panel-title', x: 16, y: 23, 'font-size': 11 }, g);
      t.textContent = o.title;
    }
    if (o.tag) {
      const t = svg('text', { class: 'panel-tag', x: o.w - 14, y: 23, 'text-anchor': 'end', 'font-size': 10.5 }, g);
      t.textContent = o.tag;
      g._tag = t;
    }
    if (hasHead) {
      svg('line', { class: 'panel-rule', x1: 12, x2: o.w - 12, y1: 35, y2: 35 }, g);
      cy = 55;
    }
    const body = svg('g', {}, g);
    const api = {
      id, g, x: o.x, y: o.y, w: o.w, h: o.h, body, cy,
      lineH: o.lineH || 20.5,
      monoDefault: o.mono !== false,
      set(lines, opts) {
        opts = opts || {};
        body.innerHTML = '';
        const lh = opts.lineH || this.lineH;
        const startY = this.cy + (opts.dy || 0);
        const mono = opts.mono === undefined ? this.monoDefault : opts.mono;
        lines.forEach((ln, idx) => {
          if (ln == null || ln === '') return;
          const obj = typeof ln === 'string' ? { t: ln } : ln;
          if (obj.gap) return;
          const y = startY + idx * lh;
          if (opts.hl === idx || (Array.isArray(opts.hl) && opts.hl.indexOf(idx) !== -1)) {
            svg('rect', { class: 'row-hl ' + (opts.hlCls || obj.hlCls || ''), x: 7, y: y - 14.5, width: o.w - 14, height: lh - 2, rx: 5 }, body);
          }
          const cls = 'panel-line ' + (mono ? 'mono ' : '') + 'c-' + (obj.c || 'base') + (obj.b ? ' bold' : '');
          const tx = svg('text', { class: cls, x: 15, y: y, 'font-size': obj.size || (mono ? 12.5 : 13.5) }, body);
          tx.textContent = obj.t;
        });
        if (opts.pad) { // extra elements added after set
          body.appendChild(opts.pad);
        }
      },
      setTag(t) { if (g._tag) g._tag.textContent = t; },
    };
    this.panels[id] = api;
    this.reg[id] = g;
    return api;
  };

  // ---------- free text ----------
  Stage.prototype.text = function (id, x, y, str, o) {
    o = o || {};
    const t = svg('text', {
      class: 'free-text ' + (o.cls || ''),
      x, y, 'text-anchor': o.anchor || 'start',
      'font-size': o.size || 13,
    }, o.layer ? this.layer(o.layer) : this.layers.overlay);
    t.textContent = str;
    if (id) this.reg[id] = t;
    return t;
  };

  // ---------- chips ----------
  Stage.prototype.chip = function (id, x, y, label, o) {
    o = o || {};
    const fs = o.fs || 11.5, ph = o.h || 24;
    const w = o.w || Math.round(label.length * fs * 0.63 + 20 + (o.solid ? 4 : 0));
    const g = svg('g', {
      class: 'chip ch-' + (o.tone || 'info') + (o.solid ? ' solid' : '') + (o.cls ? ' ' + o.cls : ''),
      transform: 'translate(' + x + ',' + y + ')',
    }, o.layer ? this.layer(o.layer) : this.layers.overlay);
    svg('rect', { class: 'chip-bg', x: 0, y: 0, width: w, height: ph, rx: ph / 2 }, g);
    const t = svg('text', { class: 'chip-text', x: w / 2, y: ph / 2 + fs * 0.36, 'text-anchor': 'middle', 'font-size': fs }, g);
    t.textContent = label;
    const api = { id, g, w, h: ph, x, y, set(str) { t.textContent = str; } };
    if (id) this.reg[id] = g;
    return api;
  };

  // ---------- packets ----------
  Stage.prototype.packet = function (id, o) {
    o = o || {};
    const label = o.label || '';
    const fs = o.fs || 12;
    const h = o.h || 25;
    const w = o.w || (label ? Math.max(28, label.length * fs * 0.6 + 20) : (o.r || 7) * 2);
    const g = svg('g', { class: 'packet p-' + (o.tone || 'request'), 'data-packet': id }, this.layers.packets);
    g.style.opacity = '0';
    if (label) {
      svg('rect', { class: 'pkt-bg', x: -w / 2, y: -h / 2, width: w, height: h, rx: h / 2 }, g);
      const t = svg('text', { class: 'pkt-text', x: 0, y: fs * 0.35, 'text-anchor': 'middle', 'font-size': fs }, g);
      t.textContent = label;
    } else {
      svg('circle', { class: 'pkt-dot', r: o.r || 7, cx: 0, cy: 0 }, g);
    }
    const pkt = { id, g, w, h, label };
    this.packets[id] = pkt;
    this.reg[id] = g;
    return pkt;
  };

  // ---------- arrows (static annotations, overlay layer) ----------
  Stage.prototype.arrow = function (x1, y1, x2, y2, o) {
    o = o || {};
    const g = svg('g', { class: 'ann a-' + (o.tone || 'muted') + (o.cls ? ' ' + o.cls : '') }, this.layers.overlay);
    const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len;
    const L = o.size || 9;
    const bx = x2 - ux * L, by = y2 - uy * L;
    const nx = -uy, ny = ux, hw = L * 0.45;
    svg('path', {
      class: 'ann-line', d: 'M' + x1 + ' ' + y1 + ' L' + bx + ' ' + by,
      'stroke-dasharray': o.dashed ? (o.dash || '5 5') : null,
    }, g);
    svg('path', { class: 'ann-head', d: 'M' + x2 + ' ' + y2 + ' L' + (bx + nx * hw) + ' ' + (by + ny * hw) + ' L' + (bx - nx * hw) + ' ' + (by - ny * hw) + ' Z' }, g);
    return g;
  };

  // ---------- steps ----------
  Stage.prototype.step = function (s) {
    this.steps.push({
      name: s.name || '',
      caption: s.caption || '',
      dur: s.dur == null ? 3400 : s.dur,
      hold: s.hold == null ? 650 : s.hold,
      init: s.init || null,
      update: s.update || null,
    });
    return this;
  };

  // path helper: returns trimmed polyline for [nodeId | [x,y] | {at, dx, dy}, ...]
  Stage.prototype.path = function (path) {
    const nodes = this.nodes;
    const raw = path.map((ref) => {
      if (typeof ref === 'string') {
        const n = nodes[ref];
        if (!n) throw new Error('Unknown node in path: ' + ref);
        return { x: n.cx, y: n.cy, node: n };
      }
      if (Array.isArray(ref)) return { x: ref[0], y: ref[1], node: null };
      if (ref && ref.at) {
        const n = nodes[ref.at];
        return { x: n.cx + (ref.dx || 0), y: n.cy + (ref.dy || 0), node: ref.edge ? n : null };
      }
      return ref;
    });
    if (raw.length >= 2) {
      if (raw[0].node) {
        const e = edgePoint(raw[0].node, raw[1].x, raw[1].y, 6);
        raw[0] = { x: e[0], y: e[1] };
      }
      const li = raw.length - 1;
      if (raw[li].node) {
        const e = edgePoint(raw[li].node, raw[li - 1].x, raw[li - 1].y, 6);
        raw[li] = { x: e[0], y: e[1] };
      }
    }
    return raw.map((r) => [r.x, r.y]);
  };

  function polyPoint(pts, q) {
    const lens = [];
    let total = 0;
    for (let i = 1; i < pts.length; i++) {
      const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      lens.push(l); total += l;
    }
    let d = clamp(q) * total;
    for (let i = 1; i < pts.length; i++) {
      const l = lens[i - 1];
      if (d <= l || i === pts.length - 1) {
        const t = l ? clamp(d / l) : 0;
        return [lerp(pts[i - 1][0], pts[i][0], t), lerp(pts[i - 1][1], pts[i][1], t)];
      }
      d -= l;
    }
    return pts[pts.length - 1];
  }

  // ---------- Timeline ----------
  function Timeline(scene, card) {
    this.scene = scene;
    this.card = card;
    this.steps = scene.steps;
    this.i = 0; this.p = 0; this.raw = 0;
    this.playing = false; this.ended = false;
    this.speed = 1;
    this.raf = 0;
    this.h = this._helpers();

    this.captionEl = card.querySelector('.js-caption');
    this.countEl = card.querySelector('.js-count');
    this.dotsEl = card.querySelector('.js-dots');
    this.progressEl = card.querySelector('.js-progress');
    this.nameEl = card.querySelector('.js-stepname');
    this.playBtn = card.querySelector('.js-play');
    this.speedSel = card.querySelector('.js-speed');

    this._buildDots();
    this._bind();
    this.reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.goto(0, { autoplay: !this.reduced });
  }

  Timeline.prototype._helpers = function () {
    const S = this.scene;
    const resolve = (ref) => {
      if (typeof ref === 'string') return S.reg[ref] || null;
      return ref || null;
    };
    const h = {
      resolve,
      el: resolve,
      pkt(id, path, q, opacity) {
        const pkt = S.packets[id];
        if (!pkt) throw new Error('Unknown packet: ' + id);
        const pts = S.path(path);
        const qc = clamp(q);
        const [x, y] = polyPoint(pts, qc);
        pkt.g.setAttribute('transform', 'translate(' + x.toFixed(1) + ',' + y.toFixed(1) + ')');
        // a packet is only visible while its travel window is open (q > 0)
        const base = opacity == null ? 1 : opacity;
        pkt.g.style.opacity = qc <= 0 ? 0 : base;
        return [x, y];
      },
      at(id, x, y, opacity) {
        const e = resolve(id);
        if (!e) return;
        e.setAttribute('transform', 'translate(' + x + ',' + y + ')');
        if (opacity != null) e.style.opacity = opacity;
      },
      opacity(ref, v) {
        const e = resolve(ref);
        if (e) e.style.opacity = v;
      },
      show(ref, on) {
        h.opacity(ref, on ? 1 : 0);
      },
      fade(ref, p, t0, t1, from, to) {
        const v = lerp(from == null ? 0 : from, to == null ? 1 : to, ease(seg(p, t0, t1)));
        h.opacity(ref, v);
      },
      cls(ref, name, on) {
        const e = resolve(ref);
        if (e) e.classList.toggle(name, !!on);
      },
      active(ref, on) { h.cls(ref, 'is-active', on); },
      dim(ref, on) { h.cls(ref, 'is-dim', on); },
      panel(id) { return S.panels[id]; },
      node(id) { return S.nodes[id]; },
      hidePackets() {
        for (const k in S.packets) S.packets[k].g.style.opacity = 0;
      },
      hideAll() { // reset common state: packets hidden, active/dim classes cleared, all registered top-level marked elements reset
        h.hidePackets();
        for (const k in S.reg) {
          const e = S.reg[k];
          if (e && e.classList && (e.classList.contains('node') || e.classList.contains('lg') || e.classList.contains('zone'))) {
            e.classList.remove('is-active', 'is-dim', 'is-flow');
          }
        }
      },
      // local progress of a sub-window inside a step, eased
      run(p, a, b, f) { return (f || ease)(seg(p, a, b)); },
      seg, ease, easeOut, easeIn, lerp, clamp,
    };
    return h;
  };

  Timeline.prototype._buildDots = function () {
    if (!this.dotsEl) return;
    this.dotsEl.innerHTML = '';
    this.dots = [];
    this.steps.forEach((s, k) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'dot';
      b.setAttribute('aria-label', 'Step ' + (k + 1) + (s.name ? ': ' + s.name : ''));
      b.title = (k + 1) + '. ' + (s.name || 'Step');
      b.addEventListener('click', () => {
        this.pause();
        this.goto(k, { autoplay: true });
      });
      this.dotsEl.appendChild(b);
      this.dots.push(b);
    });
  };

  Timeline.prototype._bind = function () {
    const q = (sel) => this.card.querySelector(sel);
    const on = (sel, fn) => { const e = q(sel); if (e) e.addEventListener('click', fn); };
    on('.js-play', () => this.toggle());
    on('.js-prev', () => this.prev());
    on('.js-next', () => this.next());
    on('.js-restart', () => this.restart());
    if (this.speedSel) {
      this.speedSel.addEventListener('change', () => {
        this.speed = parseFloat(this.speedSel.value) || 1;
      });
    }
  };

  Timeline.prototype._renderMeta = function (s) {
    if (!s) return;
    if (this.captionEl) {
      this.captionEl.innerHTML = s.caption || '';
      this.captionEl.classList.remove('swap');
      void this.captionEl.offsetWidth;
      this.captionEl.classList.add('swap');
    }
    if (this.countEl) this.countEl.textContent = 'Step ' + (this.i + 1) + ' / ' + this.steps.length;
    if (this.nameEl) this.nameEl.textContent = s.name || '';
    if (this.dots) {
      this.dots.forEach((d, k) => {
        d.classList.toggle('is-current', k === this.i);
        d.classList.toggle('is-done', k < this.i || (k === this.i && this.p >= 1));
      });
    }
    this._progress();
  };

  Timeline.prototype._progress = function () {
    if (!this.progressEl) return;
    const n = this.steps.length;
    const frac = (this.i + (this.p >= 1 ? 1 : this.p)) / n;
    this.progressEl.style.width = (frac * 100).toFixed(2) + '%';
  };

  Timeline.prototype._setPlayingUI = function () {
    this.card.classList.toggle('is-playing', this.playing);
    this.card.classList.toggle('is-ended', this.ended);
    if (this.playBtn) {
      const label = this.playing ? 'Pause (Space)' : (this.ended ? 'Replay (Space)' : 'Play (Space)');
      this.playBtn.setAttribute('aria-label', label);
      this.playBtn.title = label;
    }
  };

  Timeline.prototype._settleBefore = function (idx) {
    for (let j = 0; j < idx; j++) {
      const s = this.steps[j];
      if (s.init) s.init(this.h);
      if (s.update) s.update(1, this.h);
    }
  };

  Timeline.prototype._enter = function (idx, p) {
    this.i = idx;
    const s = this.steps[idx];
    if (s.init) s.init(this.h);
    if (s.update) s.update(p, this.h);
    this._renderMeta(s);
  };

  Timeline.prototype.goto = function (idx, o) {
    o = o || {};
    this._stopClock();
    this.playing = false;
    this.ended = false;
    idx = Math.round(clamp(idx, 0, this.steps.length - 1));
    this._settleBefore(idx);
    this.p = o.atEnd ? 1 : 0;
    this.raw = o.atEnd ? this.steps[idx].dur : 0;
    this._enter(idx, this.p);
    this._setPlayingUI();
    if (o.autoplay) this.play();
  };

  Timeline.prototype._stopClock = function () {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  };

  Timeline.prototype.play = function () {
    if (this.playing) return;
    if (this.ended) { this.goto(0); }
    else if (this.p >= 1) {
      if (this.i < this.steps.length - 1) {
        const ni = this.i + 1;
        this._settleBefore(ni);
        this.p = 0; this.raw = 0;
        this._enter(ni, 0);
      } else {
        this.goto(0);
      }
    }
    this.playing = true; this.ended = false;
    this._last = performance.now();
    this._setPlayingUI();
    const tick = (now) => {
      if (!this.playing) return;
      const dt = Math.min(80, now - this._last);
      this._last = now;
      const s = this.steps[this.i];
      this.raw += dt * this.speed;
      this.p = clamp(this.raw / s.dur);
      if (s.update) s.update(this.p, this.h);
      this._progress();
      if (this.raw >= s.dur + (s.hold || 0)) {
        if (this.i < this.steps.length - 1) {
          const ni = this.i + 1;
          this._settleBefore(ni);
          this.p = 0; this.raw = 0;
          this._enter(ni, 0);
        } else {
          this._finish();
          return;
        }
      }
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  };

  Timeline.prototype._finish = function () {
    this._stopClock();
    this.playing = false; this.ended = true;
    this.p = 1;
    const s = this.steps[this.i];
    if (s.update) s.update(1, this.h);
    this._progress();
    if (this.dots) this.dots.forEach((d) => d.classList.add('is-done'));
    this._setPlayingUI();
  };

  Timeline.prototype.pause = function () {
    this._stopClock();
    this.playing = false;
    this._setPlayingUI();
  };

  Timeline.prototype.toggle = function () {
    if (this.playing) this.pause(); else this.play();
  };

  Timeline.prototype.restart = function () {
    this.goto(0, { autoplay: true });
  };

  Timeline.prototype.next = function () {
    // jump to the next step and play it; on the last step, complete it
    if (this.i >= this.steps.length - 1 && this.p >= 1) { return; }
    if (this.i >= this.steps.length - 1) {
      this._stopClock(); this.playing = false;
      this.p = 1; this.raw = 1e9;
      this._finish();
      return;
    }
    this._stopClock(); this.playing = false;
    this.goto(this.i + 1, { autoplay: true });
  };

  Timeline.prototype.prev = function () {
    // mid-step: replay this step from the start, paused. Otherwise show the previous step's end state.
    this._stopClock(); this.playing = false; this.ended = false;
    if (this.p > 0.15 && this.p < 1) {
      this.p = 0; this.raw = 0;
      this._settleBefore(this.i);
      this._enter(this.i, 0);
      this._setPlayingUI();
      return;
    }
    if (this.i === 0) {
      this.goto(0);
      return;
    }
    this.goto(this.i - 1, { atEnd: true });
  };

  Timeline.prototype.destroy = function () {
    this._stopClock();
    this.playing = false;
  };

  window.GUIDE.Stage = Stage;
  window.GUIDE.Timeline = Timeline;
  window.GUIDE.util = { clamp, lerp, seg, ease, easeOut, easeIn };
})();
