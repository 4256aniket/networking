/* scenes-c.js — Lessons 8–11 (Part C: Docker networking in depth) */
(function () {
  'use strict';
  const { Stage, util } = window.GUIDE;
  const { seg, ease, easeOut, easeIn, lerp, clamp } = util;
  const run = (p, a, b, f) => (f || ease)(seg(p, a, b));

  /* ======================================================================
     Lesson 8 — Docker bridge networks
     ====================================================================== */
  GUIDE.addScene(8, function (host) {
    const s = new Stage(host, { label: 'Default bridge docker0 versus a user-defined labnet bridge: IP-only connectivity, embedded DNS, isolation, veth pairs and DNAT port publishing' });

    s.zone('zHost', { x: 24, y: 24, w: 952, h: 246, tone: 'muted', label: 'host namespace', sub: 'one Linux machine — Docker wires it up' });
    s.zone('zDef', { x: 36, y: 60, w: 452, h: 198, tone: 'sky', label: 'default bridge · docker0', sub: '172.17.0.0/16' });
    s.zone('zLab', { x: 512, y: 60, w: 452, h: 198, tone: 'teal', label: 'user-defined · labnet', sub: '172.18.0.0/16' });

    // default bridge row
    s.node('a1', { x: 48, y: 96, w: 130, h: 62, kind: 'container', title: 'a1', sub: '172.17.0.2', titleSize: 13.5, subSize: 10 });
    s.node('a2', { x: 190, y: 96, w: 130, h: 62, kind: 'container', title: 'a2', sub: '172.17.0.3', titleSize: 13.5, subSize: 10 });
    s.node('pub', { x: 332, y: 96, w: 142, h: 62, kind: 'container', title: 'pub', sub: '172.17.0.4:80', titleSize: 13.5, subSize: 10 });
    s.node('docker0', { x: 150, y: 184, w: 226, h: 58, kind: 'bridge', title: 'docker0', sub: '172.17.0.1/16', subSize: 10.5 });

    // labnet row
    s.node('web', { x: 530, y: 96, w: 150, h: 62, kind: 'container', title: 'web', sub: '172.18.0.2:80', titleSize: 13.5, subSize: 10 });
    s.node('client', { x: 760, y: 96, w: 150, h: 62, kind: 'container', title: 'client', sub: '172.18.0.3', titleSize: 13.5, subSize: 10 });
    s.node('br', { x: 620, y: 184, w: 240, h: 58, kind: 'bridge', title: 'br-812d6711e2f5', sub: '172.18.0.1/16', subSize: 10.5 });

    s.link('lA1', 'a1', 'docker0', { tone: 'sky' });
    s.link('lA2', 'a2', 'docker0', { tone: 'sky' });
    s.link('lPub', 'pub', 'docker0', { tone: 'sky' });
    s.link('lWeb', 'web', 'br', { tone: 'teal' });
    s.link('lClient', 'client', 'br', { tone: 'teal' });
    s.link('lA1Br', 'a1', 'br', { tone: 'teal', dashed: true, width: 2.4 });
    s.reg.lA1Br.style.opacity = '0';

    const DNS_BASE = [
      { t: 'nameserver 127.0.0.11   # resolv.conf', c: 'base' },
      { t: 'default bridge: no names → bad address', c: 'base' },
      { t: 'labnet: web → 172.18.0.2', c: 'base' },
      { t: 'DNS knows only names on attached nets', c: 'muted' },
    ];
    const NAT_BASE = [
      { t: '-A POSTROUTING -s 172.17.0.0/16 ! -o docker0', c: 'base' },
      { t: '     -j MASQUERADE', c: 'muted' },
      { t: '-A DOCKER ! -i docker0 -p tcp --dport 8080', c: 'base' },
      { t: '     -j DNAT --to-destination 172.17.0.4:80', c: 'muted' },
    ];
    const VETH_LINES = [
      { t: '14: veth5c1e54a@ifb0 ... master docker0', c: 'base' },
      { t: '15: veth6e10b89@ifb0 ... master docker0', c: 'base' },
      { t: '17: vethf88a638@ifb0 ... master br-812d6711e2f5', c: 'base' },
      { t: '18: veth9dfd4df@ifb0 ... master br-812d6711e2f5', c: 'base' },
    ];
    const COMPOSE_LINES = [
      { t: 'services: client [frontend] · web [frontend, backend]', c: 'base' },
      { t: '          db [backend]', c: 'base' },
      { t: 'client → web: works (shared frontend network)', c: 'good' },
      { t: 'client → db: bad address — db lives on backend', c: 'bad' },
    ];

    const dnsP = s.panel('dnsP', { x: 24, y: 282, w: 408, h: 128, title: 'Docker embedded DNS', tag: '127.0.0.11', tone: 'purple', lineH: 19.5 });
    const natP = s.panel('natP', { x: 444, y: 282, w: 532, h: 128, title: 'host plumbing', tag: 'iptables · veth', tone: 'teal', lineH: 19.5 });
    const trace = s.panel('trace', { x: 24, y: 420, w: 952, h: 122, title: 'what happens', tag: 'trace', tone: 'sky', lineH: 18.5 });
    function setTrace(lines) { trace.set(lines.map((l) => (typeof l === 'string' ? { t: l, c: 'base' } : l))); }

    // ---- packets ----
    s.packet('pIP', { label: 'ping 172.17.0.3', tone: 'request' });
    s.packet('pIPR', { label: 'echo reply', tone: 'reply' });
    s.packet('pNameQ', { label: 'ping a2', tone: 'dns' });
    s.packet('pNameR', { label: 'bad address', tone: 'drop' });
    s.packet('pDnsQ', { label: 'web?', tone: 'dns' });
    s.packet('pDnsR', { label: '172.18.0.2', tone: 'reply' });
    s.packet('pWebQ', { label: 'GET /', tone: 'request' });
    s.packet('pWebR', { label: 'nginx', tone: 'reply' });
    s.packet('pIso', { label: '→ 172.18.0.2', tone: 'request' });
    s.packet('pIso2', { label: 'wget web', tone: 'request' });
    s.packet('pIso2R', { label: 'nginx', tone: 'reply' });
    s.packet('pNat', { label: 'DNAT → pub:80', tone: 'control' });
    s.packet('pNatR', { label: 'Welcome to nginx!', tone: 'reply' });

    const on = (...ids) => ids.forEach((x) => s.reg[x].classList.add('is-active'));

    // 0 — cast
    s.step({
      name: 'Two bridges: docker0 and labnet',
      dur: 5600,
      caption: '<b>Docker builds Lessons 5–7 for you.</b> Each network is a bridge in the host — <code>docker0</code> for the default network, <code>br-812d6711e2f5</code> for the user-defined <code>labnet</code>. Every container gets its own network namespace and a veth cable plugged into the bridge of its network. The big difference is not the wiring: the <em>default</em> bridge gives you IP connectivity only, while a user-defined network adds embedded DNS and isolation.',
      init(h) {
        h.hideAll();
        h.opacity('lA1Br', 0);
        dnsP.set(DNS_BASE);
        natP.set(NAT_BASE);
        setTrace([
          { t: 'one host, two bridges: docker0 (default) + br-812d6711e2f5 (labnet)', c: 'base' },
          { t: 'each container: own netns + one veth plugged into its bridge', c: 'base' },
          { t: 'default bridge: IP only  ·  user-defined: + DNS + isolation', c: 'accent' },
        ]);
        on('zHost', 'zDef', 'zLab', 'a1', 'a2', 'pub', 'docker0', 'web', 'client', 'br', 'lA1', 'lA2', 'lPub', 'lWeb', 'lClient');
      },
    });

    // 1 — default bridge: IP works, names don't
    s.step({
      name: 'Default bridge: IP works, names don’t',
      dur: 7200,
      caption: '<b>On the default bridge, addresses work but names do not.</b> <code>a1</code> pings <code>172.17.0.3</code> directly — both sit on <code>docker0</code> — and gets replies. But <code>ping a2</code> fails with <code>bad address</code>: Docker’s name resolver only exists on user-defined networks. With plain <code>docker run</code>, containers land on this default bridge, which is why beginners are told to use <code>--network</code>.',
      init(h) {
        h.hideAll();
        h.opacity('lA1Br', 0);
        dnsP.set(DNS_BASE, { hl: 1, hlCls: 'hl-bad' });
        natP.set(NAT_BASE);
        setTrace([
          { t: '$ docker exec a1 ping -c1 172.17.0.3', c: 'accent' },
          { t: '64 bytes from 172.17.0.3: seq=0 ttl=64 time=0.122 ms', c: 'good' },
          { t: '$ docker exec a1 ping -c1 a2', c: 'accent' },
          { t: 'ping: bad address \'a2\'  — default bridge has no DNS', c: 'bad', b: true },
        ]);
        on('zDef', 'a1', 'a2', 'docker0', 'lA1', 'lA2', 'dnsP');
        h.dim('zLab', true);
        on('web', 'client', 'pub');
        h.opacity('lA1Br', 0);
      },
      update(p, h) {
        h.opacity('lA1Br', 0);
        h.pkt('pIP', ['a1', 'docker0', 'a2'], run(p, 0.03, 0.3), 1 - seg(p, 0.31, 0.35));
        h.pkt('pIPR', ['a2', 'docker0', 'a1'], run(p, 0.36, 0.58));
        h.pkt('pNameQ', ['a1', [140, 332]], run(p, 0.64, 0.8), 1 - seg(p, 0.81, 0.85));
        h.pkt('pNameR', [[140, 332], 'a1'], run(p, 0.86, 0.97));
      },
    });

    // 2 — user-defined network: DNS by name
    s.step({
      name: 'User-defined labnet: DNS by container name',
      dur: 7000,
      caption: '<b>A user-defined network comes with Docker’s embedded DNS server.</b> Every container on it gets <code>nameserver 127.0.0.11</code> in <code>/etc/resolv.conf</code> — a tiny resolver inside the container’s namespace that answers names from Docker. <code>nslookup web</code> returns <code>172.18.0.2</code>, so <code>wget http://web</code> works. A new network also gets a new subnet (<code>172.18.0.0/16</code> here), separate from <code>docker0</code>.',
      init(h) {
        h.hideAll();
        h.opacity('lA1Br', 0);
        dnsP.set(DNS_BASE, { hl: 2 });
        natP.set(NAT_BASE);
        setTrace([
          { t: '$ docker exec client cat /etc/resolv.conf', c: 'accent' },
          { t: 'nameserver 127.0.0.11        # Docker embedded DNS', c: 'purple' },
          { t: '$ docker exec client nslookup web → Address: 172.18.0.2', c: 'good' },
          { t: '$ wget -qO- http://web → <title>Welcome to nginx!</title>', c: 'good', b: true },
        ]);
        on('zLab', 'web', 'client', 'br', 'lWeb', 'lClient', 'dnsP');
        h.dim('zDef', true);
        on('a1', 'a2', 'pub');
      },
      update(p, h) {
        h.opacity('lA1Br', 0);
        h.pkt('pDnsQ', ['client', [820, 272], [300, 300]], run(p, 0.03, 0.26), 1 - seg(p, 0.27, 0.31));
        h.pkt('pDnsR', [[300, 300], [820, 272], 'client'], run(p, 0.32, 0.52));
        h.pkt('pWebQ', ['client', 'br', 'web'], run(p, 0.58, 0.75), 1 - seg(p, 0.76, 0.8));
        h.pkt('pWebR', ['web', 'br', 'client'], run(p, 0.81, 0.96));
      },
    });

    // 3 — isolation between networks; connect fixes it
    s.step({
      name: 'Isolation between networks — and the fix',
      dur: 7600,
      caption: '<b>Two bridges are two isolated worlds.</b> <code>a1</code> (on <code>docker0</code>) tries to ping <code>web</code> at <code>172.18.0.2</code>: Docker’s isolation rules in the <code>FORWARD</code> chain drop traffic between different bridges, so the ping reports <code>100% packet loss</code>. <code>a1</code> has no route to <code>172.18.0.0/16</code> and no veth on <code>labnet</code>. The fix is one command: <code>docker network connect labnet a1</code> adds a <em>second</em> veth from <code>a1</code> to <code>br-812d…</code>. Now <code>wget http://web</code> works.',
      init(h) {
        h.hideAll();
        h.opacity('lA1Br', 0);
        dnsP.set(DNS_BASE, { hl: 1, hlCls: 'hl-bad' });
        natP.set(NAT_BASE);
        setTrace([
          { t: 'a1 (docker0) → web 172.18.0.2 (labnet): 100% packet loss', c: 'bad' },
          { t: 'Docker isolation rules DROP traffic between different bridges', c: 'warn' },
          { t: '$ docker network connect labnet a1   → second veth on br-812d…', c: 'accent' },
          { t: 'a1 → web now works: <title>Welcome to nginx!</title>', c: 'good', b: true },
        ]);
        on('zDef', 'zLab', 'a1', 'web', 'br', 'docker0', 'lWeb', 'dnsP');
      },
      update(p, h) {
        h.pkt('pIso', ['a1', 'docker0', [505, 213]], run(p, 0.02, 0.3), 1 - seg(p, 0.29, 0.38));
        const cq = seg(p, 0.4, 0.54);
        h.opacity('lA1Br', cq);
        h.cls('lA1Br', 'is-active', cq > 0.9);
        h.pkt('pIso2', ['a1', 'br', 'web'], run(p, 0.58, 0.79), 1 - seg(p, 0.8, 0.84));
        h.pkt('pIso2R', ['web', 'br', 'a1'], run(p, 0.85, 0.98));
      },
    });

    // 4 — bridges and veths on the host
    s.step({
      name: 'See the wires: one veth per container',
      dur: 5600,
      caption: '<b>Look at the host and the cables are visible.</b> <code>bridge link</code> lists every veth plugged into a bridge (<code>master docker0</code> or <code>master br-812d6711e2f5</code>). Each container has exactly one veth per network it is attached to; the container’s <code>eth0@ifN</code> is the other end. That is also why attaching a container to two networks gives it two veths and two IPs — the debug sidecar in Lesson 10.',
      init(h) {
        h.hideAll();
        h.opacity('lA1Br', 1);
        dnsP.set(DNS_BASE);
        natP.set(VETH_LINES, { hl: [0, 1, 2, 3] });
        setTrace([
          { t: '$ docker run --rm --network host nicolaka/netshoot bridge link', c: 'accent' },
          { t: 'one veth per container, host end plugged ("master") into a bridge', c: 'base' },
          { t: 'br-812d6711e2f5 is labnet (its network ID starts 812d6711e2f5)', c: 'base' },
          { t: 'two networks attached = two veths = two IPs (Lesson 10 debug)', c: 'good' },
        ]);
        on('zHost', 'zDef', 'zLab', 'a1', 'a2', 'pub', 'docker0', 'web', 'client', 'br', 'lA1', 'lA2', 'lPub', 'lWeb', 'lClient', 'lA1Br', 'natP');
      },
    });

    // 5 — port publishing is NAT
    s.step({
      name: 'Port publishing is just DNAT',
      dur: 6800,
      caption: '<b><code>-p 8080:80</code> on <code>pub</code> is one DNAT rule.</b> Docker adds <code>-A DOCKER ! -i docker0 -p tcp --dport 8080 -j DNAT --to-destination 172.17.0.4:80</code> to the <code>nat</code> table: packets to host port 8080 (not arriving from <code>docker0</code> itself) have their destination rewritten to <code>pub</code>’s port 80. <code>curl localhost:8080</code> prints <code>&lt;title&gt;Welcome to nginx!&lt;/title&gt;</code>. This is Lesson 7’s lab, installed automatically — and if <code>pub</code> had no <code>-p</code>, Docker’s filter rules would DROP forwarded traffic into <code>docker0</code>.',
      init(h) {
        h.hideAll();
        h.opacity('lA1Br', 1);
        dnsP.set(DNS_BASE);
        natP.set(NAT_BASE, { hl: [2, 3], hlCls: 'hl-purple' });
        setTrace([
          { t: '$ docker run -d --name pub -p 8080:80 nginx:alpine', c: 'accent' },
          { t: '-A DOCKER ! -i docker0 -p tcp --dport 8080 -j DNAT', c: 'purple' },
          { t: '       --to-destination 172.17.0.4:80', c: 'purple' },
          { t: 'curl localhost:8080 → <title>Welcome to nginx!</title>', c: 'good', b: true },
        ]);
        on('zDef', 'pub', 'docker0', 'lPub', 'natP', 'zHost');
      },
      update(p, h) {
        h.pkt('pNat', [[486, 213], 'docker0', 'pub'], run(p, 0.06, 0.42), 1 - seg(p, 0.43, 0.46));
        h.pkt('pNatR', ['pub', 'docker0', [486, 213]], run(p, 0.56, 0.94));
      },
    });

    // 6 — same idea with Compose: two networks
    s.step({
      name: 'Same idea in Compose: two networks',
      dur: 6000,
      caption: '<b>Compose gives you the same separation without flags.</b> In Lesson 8’s <code>compose.yaml</code>, <code>client</code> is only on <code>frontend</code>, <code>db</code> only on <code>backend</code>, and <code>web</code> sits on both. <code>client</code> reaches <code>web</code> by name, but <code>ping db</code> says <code>bad address</code> — <code>db</code> is not even in <code>client</code>’s DNS view. <code>web</code> reaches <code>db</code> because it shares that network. This is the standard way to keep a database off the public-facing tier.',
      init(h) {
        h.hideAll();
        h.opacity('lA1Br', 1);
        dnsP.set([
          { t: 'DNS answers only names on your networks', c: 'base' },
          { t: 'client (frontend): web ✓   db ✗ (NXDOMAIN)', c: 'base' },
          { t: 'web (frontend + backend): web ✓   db ✓', c: 'base' },
          { t: 'two networks = two bridges = isolated by default', c: 'accent' },
        ]);
        natP.set(COMPOSE_LINES);
        setTrace([
          { t: 'Compose always creates user-defined networks → service names resolve', c: 'base' },
          { t: 'client → web: works  ·  client → db: bad address', c: 'base' },
          { t: 'web (on both) → db: works — classic 3-tier isolation', c: 'good', b: true },
        ]);
        on('dnsP', 'natP', 'zHost', 'web', 'client', 'br', 'pub', 'docker0', 'a1', 'a2', 'lA1Br', 'lWeb', 'lClient');
      },
    });

    return s;
  });

  /* ======================================================================
     Lesson 9 — Network modes: bridge, host, none, container:<name>
     ====================================================================== */
  GUIDE.addScene(9, function (host) {
    const s = new Stage(host, { label: 'Four Docker network modes: bridge, host, none and container:app sharing another container’s network namespace' });

    s.zone('zBridge', { x: 24, y: 26, w: 464, h: 196, tone: 'teal', label: '--network bridge (default)', sub: 'own netns + veth' });
    s.zone('zHost', { x: 512, y: 26, w: 464, h: 196, tone: 'amber', label: '--network host', sub: 'the host’s netns' });
    s.zone('zNone', { x: 24, y: 240, w: 464, h: 196, tone: 'sky', label: '--network none', sub: 'own netns, lo only' });
    s.zone('zShare', { x: 512, y: 240, w: 464, h: 196, tone: 'pod', label: '--network container:app', sub: 'app’s netns, shared' });

    // ---- bridge ----
    s.node('c1', { x: 44, y: 74, w: 170, h: 62, kind: 'container', title: 'c1', sub: '172.17.0.2', titleSize: 13.5, subSize: 10.5 });
    s.node('docker0', { x: 268, y: 74, w: 200, h: 62, kind: 'bridge', title: 'docker0', sub: '172.17.0.1/16', subSize: 10.5 });
    s.link('lB', 'c1', 'docker0', { tone: 'teal', label: 'veth' });
    s.chip('bChip', 44, 158, 'own IP · own ports · NAT out', { tone: 'teal', fs: 10.5, w: 250 });

    // ---- host ----
    s.node('hstack', { x: 528, y: 72, w: 190, h: 72, kind: 'host', title: 'host stack', sub: 'eth0 192.0.2.2', sub2: 'docker0 172.17.0.1', subSize: 10 });
    s.node('hweb', { x: 746, y: 75, w: 198, h: 66, kind: 'container', title: 'hweb · nginx', sub: 'binds 0.0.0.0:80', titleSize: 13.5, subSize: 10.5 });
    s.link('lH', 'hstack', 'hweb', { tone: 'amber', dashed: true });
    s.chip('hChip1', 528, 154, 'no -p needed: container :80 = host :80', { tone: 'ok', fs: 10.5, w: 424 });
    s.chip('hChip2', 528, 182, '2nd nginx on :80 → bind: Address in use', { tone: 'bad', fs: 10.5, w: 424 });

    // ---- none ----
    s.node('nNone', { x: 44, y: 294, w: 424, h: 62, kind: 'container', title: 'container island', sub: 'lo UNKNOWN 127.0.0.1/8 · no eth0 · no route', subSize: 10.5 });
    s.chip('nChip', 44, 380, 'ping 172.17.0.1 → Network unreachable', { tone: 'bad', fs: 11, w: 424 });

    // ---- container:app ----
    s.zone('zInner', { x: 526, y: 276, w: 436, h: 148, tone: 'pod', label: 'one shared network namespace', sub: 'netns' });
    s.node('app', { x: 542, y: 312, w: 176, h: 56, kind: 'container', title: 'app · nginx', sub: '172.17.0.2 :80', titleSize: 13, subSize: 10 });
    s.node('netshoot', { x: 774, y: 312, w: 174, h: 56, kind: 'app', title: 'netshoot', sub: 'debug tools', titleSize: 13, subSize: 10 });
    s.link('lShare', 'app', 'netshoot', { tone: 'purple', dashed: true, width: 2.4 });
    s.chip('sChip', 542, 380, 'same eth0@if118 · same :80 · curl localhost → nginx', { tone: 'info', fs: 10.5, w: 402 });

    const trace = s.panel('trace', { x: 24, y: 446, w: 952, h: 104, title: 'what happens', tag: 'trace', tone: 'sky', lineH: 17.5 });
    function setTrace(lines) { trace.set(lines.map((l) => (typeof l === 'string' ? { t: l, c: 'base' } : l))); }

    // ---- packets ----
    s.packet('pB', { tone: 'request', r: 7 });
    s.packet('pBR', { tone: 'reply', r: 7 });
    s.packet('pH', { label: 'curl localhost:80', tone: 'request' });
    s.packet('pHR', { tone: 'reply', r: 7 });
    s.packet('pNone', { tone: 'drop', r: 7 });
    s.packet('pShare', { tone: 'purple', r: 7 });
    s.packet('pShareR', { tone: 'reply', r: 7 });

    const on = (...ids) => ids.forEach((x) => s.reg[x].classList.add('is-active'));
    const dimOthers = (h, keep) => ['zBridge', 'zHost', 'zNone', 'zShare'].forEach((z) => { if (z !== keep) h.dim(z, true); });

    // 0 — overview
    s.step({
      name: 'One flag, four kinds of namespace',
      dur: 6200,
      caption: '<b><code>--network</code> chooses which network namespace the container gets.</b> That single choice determines everything: whether it has its own IP, whether it shares the host’s ports, whether it has a network at all, or whether it shares another container’s. The four modes are <code>bridge</code> (default), <code>host</code>, <code>none</code>, and <code>container:&lt;name&gt;</code>.',
      init(h) {
        h.hideAll();
        setTrace([
          { t: '--network chooses WHICH network namespace the container gets', c: 'base' },
          { t: 'bridge: own ns + veth · host: host’s ns · none: own lo only', c: 'base' },
          { t: 'container:X: shares X’s namespace — this is a Kubernetes Pod', c: 'accent' },
        ]);
        on('zBridge', 'zHost', 'zNone', 'zShare', 'zInner', 'c1', 'docker0', 'lB', 'hstack', 'hweb', 'lH', 'nNone', 'app', 'netshoot', 'lShare');
      },
    });

    // 1 — bridge
    s.step({
      name: 'bridge — own namespace wired to a bridge',
      dur: 5200,
      caption: '<b><code>bridge</code> is the default.</b> The container gets its own network namespace: its own loopback, its own <code>eth0</code>, its own IP (<code>172.17.0.2</code>) and its own port space. Its veth is plugged into <code>docker0</code>, so it can reach other containers on the bridge and — through the host’s masquerade rule — the outside. Almost everything you run uses this mode or a user-defined bridge.',
      init(h) {
        h.hideAll();
        dimOthers(h, 'zBridge');
        setTrace([
          { t: 'own netns + veth plugged into a bridge → own IP, own ports', c: 'base' },
          { t: 'reaches other containers on the bridge; NAT reaches the outside', c: 'base' },
        ]);
        on('zBridge', 'c1', 'docker0', 'lB');
      },
      update(p, h) {
        h.pkt('pB', ['c1', 'docker0'], run(p, 0.1, 0.45), 1 - seg(p, 0.46, 0.5));
        h.pkt('pBR', ['docker0', 'c1'], run(p, 0.6, 0.92));
      },
    });

    // 2 — host
    s.step({
      name: 'host — no namespace of its own',
      dur: 7000,
      caption: '<b><code>host</code> skips the namespace entirely.</b> The container runs directly in the host’s network namespace: it sees the host’s <code>eth0</code>, <code>lo</code> and <code>docker0</code>, and uses the host’s port numbers. No NAT is needed, so <code>-p</code> is ignored (Docker prints a warning). And because the port space is shared, two host-mode containers cannot both bind port 80 — the second fails with <code>bind() to 0.0.0.0:80 failed (98: Address in use)</code>. On Docker Desktop, “host” means Docker’s hidden Linux VM, not your laptop.',
      init(h) {
        h.hideAll();
        dimOthers(h, 'zHost');
        setTrace([
          { t: 'host mode: no own netns — sees host eth0/docker0; -p is ignored', c: 'base' },
          { t: '2nd nginx → bind() to 0.0.0.0:80 failed (98: Address in use)', c: 'bad', b: true },
        ]);
        on('zHost', 'hstack', 'hweb', 'lH');
      },
      update(p, h) {
        h.pkt('pH', [[516, 108], 'hstack', 'hweb'], run(p, 0.05, 0.5), 1 - seg(p, 0.51, 0.55));
        h.pkt('pHR', ['hweb', 'hstack', [516, 108]], run(p, 0.64, 0.95));
      },
    });

    // 3 — none
    s.step({
      name: 'none — an island with only loopback',
      dur: 5400,
      caption: '<b><code>none</code> gives a brand-new namespace and nothing else.</b> Only <code>lo</code> exists, and there are no routes at all — not even the default route. <code>ping 172.17.0.1</code> answers <code>Network unreachable</code> immediately, because the kernel has nowhere to send the packet. This is Lesson 5’s <code>box</code> after Docker brings up loopback: perfect for fully offline jobs, crypto workloads or security-sensitive batch containers.',
      init(h) {
        h.hideAll();
        dimOthers(h, 'zNone');
        setTrace([
          { t: 'own netns with only lo — no eth0, no routes, no DNS', c: 'base' },
          { t: 'ping 172.17.0.1 → Network unreachable (an offline island)', c: 'bad', b: true },
        ]);
        on('zNone', 'nNone');
      },
      update(p, h) {
        h.pkt('pNone', ['nNone', [432, 325]], run(p, 0.18, 0.72), 1 - seg(p, 0.6, 0.8));
      },
    });

    // 4 — container:app
    s.step({
      name: 'container:app — borrow another container’s namespace',
      dur: 6800,
      caption: '<b><code>--network container:app</code> shares <code>app</code>’s network namespace.</b> The new container has its own filesystem and processes, but the same interfaces, the same IP (<code>172.17.0.2</code>), the same ports and the same <code>localhost</code>. In the lab, <code>netshoot</code> sees <code>eth0@if118</code>, <code>ss -tln</code> shows <code>app</code>’s nginx listening on <code>0.0.0.0:80</code>, and <code>curl -s localhost</code> returns nginx’s welcome page — all with tools the nginx image does not have.',
      init(h) {
        h.hideAll();
        dimOthers(h, 'zShare');
        setTrace([
          { t: 'own filesystem + processes, but app’s network namespace', c: 'base' },
          { t: 'netshoot sees app’s eth0/IP and its :80 socket; curl localhost works', c: 'good' },
        ]);
        on('zShare', 'zInner', 'app', 'netshoot', 'lShare');
      },
      update(p, h) {
        h.pkt('pShare', ['netshoot', 'app'], run(p, 0.1, 0.42), 1 - seg(p, 0.43, 0.47));
        h.pkt('pShareR', ['app', 'netshoot'], run(p, 0.58, 0.9));
      },
    });

    // 5 — this is a Pod
    s.step({
      name: 'This shared namespace is a Kubernetes Pod',
      dur: 6200,
      caption: '<b>Remember this picture — it is the Kubernetes Pod.</b> A Pod is one network namespace shared by one or more containers. They talk to each other over <code>localhost</code>, they must not bind the same port, and a sidecar (a proxy, a log shipper, a debug container) joins the Pod precisely by sharing the namespace — <code>docker run --network container:app nicolaka/netshoot</code> is the Docker version of <code>kubectl debug</code>. The Pod gets one IP, and every container inside sees the same interfaces (Lesson 13).',
      init(h) {
        h.hideAll();
        setTrace([
          { t: 'a Pod = containers sharing ONE network namespace (exactly this)', c: 'base' },
          { t: 'inside a Pod: talk over localhost; same port → conflict', c: 'base' },
          { t: 'docker run --network container:app nicolaka/netshoot = kubectl debug', c: 'accent' },
        ]);
        on('zBridge', 'zShare', 'zInner', 'app', 'netshoot', 'lShare', 'c1', 'docker0');
        h.active('zShare', true);
      },
    });

    return s;
  });

  /* ======================================================================
     Lesson 10 — Compose networking: the "shop"
     ====================================================================== */
  GUIDE.addScene(10, function (host) {
    const s = new Stage(host, { label: 'A Docker Compose shop: proxy on the frontend network, two api replicas on frontend and an internal backend network, db pinned at 10.50.0.50, and a debug sidecar sharing api’s namespace' });

    s.zone('zFront', { x: 24, y: 26, w: 592, h: 214, tone: 'teal', label: 'frontend network · shop_frontend', sub: '172.18.0.0/16' });
    s.zone('zBack', { x: 628, y: 26, w: 348, h: 214, tone: 'amber', label: 'backend (internal)', sub: '10.50.0.0/24' });

    s.node('proxy', { x: 40, y: 82, w: 150, h: 68, kind: 'proxy', title: 'proxy', sub: 'nginx :80', subSize: 10.5 });
    s.node('api', { x: 236, y: 74, w: 186, h: 78, kind: 'app', title: 'api ×2', sub: '172.18.0.4 · .3', sub2: '10.50.0.2 · .3', subSize: 9.5 });
    s.node('debug', { x: 458, y: 84, w: 142, h: 66, kind: 'app', title: 'debug', sub: 'netshoot', titleSize: 13.5, subSize: 10 });
    s.node('db', { x: 660, y: 96, w: 196, h: 74, kind: 'db', title: 'db', sub: '10.50.0.50 · pinned', subSize: 10.5 });

    s.chip('pubChip', 40, 166, 'host :8081 → :80', { tone: 'sky', fs: 10.5, w: 176 });
    s.chip('dbChip', 674, 186, 'no default route', { tone: 'warn', fs: 10.5, w: 168 });

    s.link('lProxyApi', 'proxy', 'api', { tone: 'teal' });
    s.link('lDebug', 'api', 'debug', { tone: 'purple', dashed: true, width: 2.4 });
    s.link('lApiDb', 'api', 'db', { tone: 'amber', label: 'db:5432' });

    const DNS_BASE = [
      { t: 'proxy → api: 172.18.0.4, 172.18.0.3', c: 'base' },
      { t: 'proxy → db: NXDOMAIN (not on backend)', c: 'base' },
      { t: 'api → db: 10.50.0.50 · alias api-internal', c: 'base' },
      { t: 'Docker DNS knows only attached networks', c: 'muted' },
    ];
    const ROUTE_BASE = [
      { t: '10.50.0.0/24 dev eth0 scope link src 10.50.0.50', c: 'base' },
      { t: 'NO default route  →  no gateway, no NAT', c: 'warn' },
      { t: 'wget http://example.com → bad address', c: 'bad' },
      { t: 'ping 172.17.0.1 → Network unreachable', c: 'bad' },
    ];

    const dnsP = s.panel('dnsP', { x: 24, y: 250, w: 466, h: 132, title: 'service DNS', tag: 'per network', tone: 'purple', lineH: 19.5 });
    const routeP = s.panel('routeP', { x: 506, y: 250, w: 470, h: 132, title: 'inside db (backend only)', tag: 'ip route', tone: 'amber', lineH: 19.5 });
    const trace = s.panel('trace', { x: 24, y: 392, w: 952, h: 148, title: 'what happens', tag: 'trace', tone: 'sky', lineH: 20 });
    function setTrace(lines) { trace.set(lines.map((l) => (typeof l === 'string' ? { t: l, c: 'base' } : l))); }

    // ---- packets ----
    s.packet('pPub', { tone: 'request', r: 7 });
    s.packet('pPubR', { tone: 'reply', r: 7 });
    s.packet('pDnsQ', { label: 'api?', tone: 'dns' });
    s.packet('pDnsR', { label: '2 IPs', tone: 'reply' });
    s.packet('pDbQ', { label: 'db?', tone: 'dns' });
    s.packet('pDbX', { label: 'NXDOMAIN', tone: 'drop' });
    s.packet('pApi', { label: 'GET /', tone: 'request' });
    s.packet('pApiR', { label: 'nginx', tone: 'reply' });
    s.packet('pApiDb', { label: 'db:5432', tone: 'request' });
    s.packet('pDbR', { label: 'rows', tone: 'reply' });
    s.packet('pProxyDb', { tone: 'drop', r: 7 });
    s.packet('pOut', { label: '→ example.com', tone: 'drop', fs: 11 });
    s.packet('pDebug', { tone: 'purple', r: 7 });
    s.packet('pDebugR', { tone: 'reply', r: 7 });

    const on = (...ids) => ids.forEach((x) => s.reg[x].classList.add('is-active'));

    // 0 — cast
    s.step({
      name: 'The shop: two networks, five containers',
      dur: 6000,
      caption: '<b>Docker Compose is Lesson 8 automated.</b> Project <code>shop</code> gets two user-defined networks — <code>shop_frontend</code> and <code>shop_backend</code> — plus one container per service. <code>proxy</code> is public and publishes <code>8081:80</code>. <code>api</code> has two replicas and sits on <em>both</em> networks. <code>db</code> sits only on the <code>internal: true</code> backend. <code>debug</code> uses <code>network_mode: "service:api"</code>, so it shares an api container’s network namespace.',
      init(h) {
        h.hideAll();
        dnsP.set(DNS_BASE);
        routeP.set(ROUTE_BASE);
        setTrace([
          { t: '$ docker compose -p shop up -d → project shop; networks shop_frontend + shop_backend', c: 'accent' },
          { t: 'proxy (0.0.0.0:8081→80) · api ×2 (frontend + backend) · db (backend only)', c: 'base' },
          { t: 'debug: network_mode "service:api" (shared netns) · backend: internal: true', c: 'base' },
        ]);
        on('zFront', 'zBack', 'proxy', 'api', 'debug', 'db', 'pubChip', 'dbChip', 'lProxyApi', 'lDebug', 'lApiDb');
      },
    });

    // 1 — DNS: api resolves to both replicas; db is NXDOMAIN
    s.step({
      name: 'Service DNS: api resolves to both replicas, db does not exist',
      dur: 8400,
      caption: '<b>Every service name is a DNS record inside the project’s networks.</b> <code>api</code> has two replicas, so looking it up returns <em>two</em> addresses (<code>172.18.0.4</code> and <code>172.18.0.3</code>), and Docker DNS balances between them. <code>wget http://api</code> reaches nginx. But <code>nslookup db</code> from <code>proxy</code> returns <code>NXDOMAIN</code>: <code>proxy</code> is only attached to <code>frontend</code>, and Docker’s DNS only knows names on networks you are attached to — so <code>db</code> does not even exist as a name for it.',
      init(h) {
        h.hideAll();
        dnsP.set(DNS_BASE, { hl: [0, 1] });
        routeP.set(ROUTE_BASE);
        setTrace([
          { t: 'proxy → api: nslookup api → 172.18.0.4 and 172.18.0.3 (both replicas)', c: 'good' },
          { t: 'wget http://api → <title>Welcome to nginx!</title> — DNS balances replicas', c: 'good' },
          { t: 'proxy → db: ** server can’t find db: NXDOMAIN — proxy is not on backend', c: 'bad' },
          { t: 'Docker DNS only answers names on networks you are attached to', c: 'muted' },
        ]);
        on('zFront', 'proxy', 'api', 'lProxyApi', 'dnsP', 'pubChip', 'lDebug');
      },
      update(p, h) {
        h.pkt('pPub', [[12, 116], 'proxy'], run(p, 0.01, 0.09), 1 - seg(p, 0.1, 0.13));
        h.pkt('pDnsQ', ['proxy', [260, 262]], run(p, 0.14, 0.27), 1 - seg(p, 0.28, 0.31));
        h.pkt('pDnsR', [[260, 262], 'proxy'], run(p, 0.32, 0.44));
        h.pkt('pApi', ['proxy', 'api'], run(p, 0.49, 0.6), 1 - seg(p, 0.61, 0.64));
        h.pkt('pApiR', ['api', 'proxy'], run(p, 0.65, 0.76));
        h.pkt('pPubR', ['proxy', [12, 116]], run(p, 0.8, 0.9));
      },
    });

    // 2 — who can see whom
    s.step({
      name: 'Who can see whom: api bridges the two networks',
      dur: 7400,
      caption: '<b><code>api</code> is the only bridge between the networks — and it does it by being attached to both.</b> From <code>api</code>, <code>db</code> resolves to <code>10.50.0.50</code> (pinned with <code>ipv4_address</code>), and the alias <code>api-internal</code> resolves to the api replicas’ backend addresses <code>10.50.0.2</code> and <code>10.50.0.3</code>. From <code>proxy</code>, <code>db</code> is neither a name nor a route: <code>proxy</code> has no interface on <code>10.50.0.0/24</code>, so traffic has nowhere to go.',
      init(h) {
        h.hideAll();
        dnsP.set(DNS_BASE, { hl: [2] });
        routeP.set(ROUTE_BASE);
        setTrace([
          { t: 'api sits on frontend AND backend: nslookup db → 10.50.0.50', c: 'good' },
          { t: 'alias api-internal → 10.50.0.2 / 10.50.0.3 (backend only)', c: 'base' },
          { t: 'proxy is only on frontend: no db name, no route to 10.50.0.0/24', c: 'bad' },
          { t: 'ipv4_address: 10.50.0.50 pins db inside 10.50.0.0/24 (needs ipam)', c: 'muted' },
        ]);
        on('zFront', 'zBack', 'proxy', 'api', 'db', 'lApiDb', 'lProxyApi', 'dnsP', 'routeP', 'dbChip');
      },
      update(p, h) {
        h.pkt('pApiDb', ['api', 'db'], run(p, 0.05, 0.3), 1 - seg(p, 0.31, 0.34));
        h.pkt('pDbR', ['db', 'api'], run(p, 0.4, 0.64));
        h.pkt('pProxyDb', ['proxy', [214, 230]], run(p, 0.7, 0.9), 1 - seg(p, 0.82, 0.94));
      },
    });

    // 3 — internal: true has no way out
    s.step({
      name: 'internal: true — no gateway, no way out',
      dur: 6800,
      caption: '<b><code>internal: true</code> removes the exit.</b> Look at <code>db</code>’s route table: only the directly connected <code>10.50.0.0/24</code> link route — no <code>default via …</code> line. Without a default route there is no gateway and no NAT, so <code>wget http://example.com</code> fails with <code>bad address</code> and <code>ping 172.17.0.1</code> answers <code>Network unreachable</code> at once. <code>db</code> can still talk to <code>api</code> on the same network — and that is all it needs.',
      init(h) {
        h.hideAll();
        dimFront(h);
        dnsP.set(DNS_BASE);
        routeP.set(ROUTE_BASE, { hl: [0, 1] });
        setTrace([
          { t: 'backend: internal: true → ip route shows ONLY 10.50.0.0/24', c: 'base' },
          { t: 'no default via … → no gateway, no NAT, no route to the internet', c: 'warn' },
          { t: 'wget -T2 http://example.com → bad address', c: 'bad' },
          { t: 'ping 172.17.0.1 → Network unreachable; db ↔ api still works', c: 'bad', b: true },
        ]);
        on('zBack', 'db', 'routeP', 'dbChip', 'api', 'lApiDb');
        h.dim('proxy', true);
      },
      update(p, h) {
        h.pkt('pOut', ['db', [900, 250]], run(p, 0.1, 0.72), 1 - seg(p, 0.6, 0.8));
      },
    });

    // 4 — debug sidecar
    s.step({
      name: 'The debug sidecar shares api’s namespace',
      dur: 7600,
      caption: '<b><code>network_mode: "service:api"</code> is Lesson 9’s <code>container:</code> mode in Compose.</b> The <code>debug</code> container has its own filesystem and processes, but <code>api</code>’s network namespace: <code>ip -brief addr</code> shows two interfaces — <code>eth0 10.50.0.3</code> (api’s backend leg) and <code>eth1 172.18.0.4</code> (api’s frontend leg). <code>ss -tln</code> shows api’s nginx on <code>0.0.0.0:80</code>, and <code>curl localhost</code> reaches it. A netshoot container with two veths, one per bridge — and from here you can even reach <code>db</code> through api’s backend leg.',
      init(h) {
        h.hideAll();
        dnsP.set(DNS_BASE);
        routeP.set(ROUTE_BASE);
        setTrace([
          { t: 'debug container: own filesystem and processes', c: 'base' },
          { t: 'network_mode: "service:api" → shares api’s network namespace', c: 'purple' },
          { t: 'ip -brief addr: eth0 10.50.0.3 (api’s backend leg)', c: 'base' },
          { t: '                eth1 172.18.0.4 (api’s frontend leg)', c: 'base' },
          { t: 'ss -tln: LISTEN 0.0.0.0:80 · curl localhost → nginx', c: 'good', b: true },
        ]);
        on('zFront', 'zBack', 'api', 'debug', 'lDebug', 'lApiDb', 'db', 'proxy');
        h.dim('proxy', true);
      },
      update(p, h) {
        h.pkt('pDebug', ['debug', 'api', 'db'], run(p, 0.06, 0.42), 1 - seg(p, 0.43, 0.47));
        h.pkt('pDebugR', ['db', 'api', 'debug'], run(p, 0.58, 0.94));
      },
    });

    // 5 — recap
    s.step({
      name: 'The whole shop in one picture',
      dur: 6400,
      caption: '<b>Compose networking in four rules.</b> Each project gets its own prefix (<code>shop_*</code>) and its own user-defined network so service names resolve. Replicas share a name and DNS returns all their IPs; aliases add extra names on one network; <code>ipv4_address</code> pins an address inside an <code>ipam</code> subnet. <code>internal: true</code> removes the gateway and NAT. <code>network_mode: "service:x"</code> shares a namespace. And two Compose projects stay isolated unless they share an <code>external: true</code> network.',
      init(h) {
        h.hideAll();
        dnsP.set(DNS_BASE);
        routeP.set(ROUTE_BASE);
        setTrace([
          { t: '<project>_default network per project → every service name resolves via Docker DNS', c: 'base' },
          { t: 'replicas: 2 → service name returns both IPs; aliases add names; ipv4_address pins one', c: 'base' },
          { t: 'internal: true → no gateway / NAT · network_mode: service:x → shared netns', c: 'accent' },
          { t: 'two Compose projects are isolated unless they join an external: true network', c: 'base' },
        ]);
        on('zFront', 'zBack', 'proxy', 'api', 'debug', 'db', 'pubChip', 'dbChip', 'lProxyApi', 'lDebug', 'lApiDb');
      },
    });

    function dimFront(h) { h.dim('zFront', true); }

    return s;
  });

  /* ======================================================================
     Lesson 11 — Multi-host: overlay (VXLAN), macvlan & ipvlan
     ====================================================================== */
  GUIDE.addScene(11, function (host) {
    const s = new Stage(host, { label: 'Two hosts connected by an underlay network, each with a bridge and a VXLAN interface, carrying a container ping inside UDP port 4789 with VNI 100' });

    s.zone('zA', { x: 24, y: 26, w: 456, h: 272, tone: 'sky', label: 'hostA · 192.168.50.1', sub: 'netns hostA' });
    s.zone('zB', { x: 520, y: 26, w: 456, h: 272, tone: 'teal', label: 'hostB · 192.168.50.2', sub: 'netns hostB' });

    // hostA
    s.node('vxA', { x: 236, y: 76, w: 160, h: 64, kind: 'gateway', title: 'vxlan100', sub: 'VNI 100 · :4789', subSize: 9.5 });
    s.node('brA', { x: 236, y: 180, w: 160, h: 64, kind: 'bridge', title: 'br0', sub: 'L2 switch', subSize: 10.5 });
    s.node('ctrA', { x: 44, y: 180, w: 168, h: 64, kind: 'container', title: 'ctrA', sub: '10.200.0.1/24', subSize: 10.5 });
    s.link('lCtrA', 'ctrA', 'brA', { tone: 'sky' });
    s.link('lVxA', 'brA', 'vxA', { tone: 'purple' });
    s.chip('aChip1', 44, 260, 'underlay MTU 1500', { tone: 'sky', fs: 10.5, w: 160 });
    s.chip('aChip2', 236, 260, 'overlay MTU 1450', { tone: 'warn', fs: 10.5, w: 160 });

    // hostB
    s.node('vxB', { x: 588, y: 76, w: 160, h: 64, kind: 'gateway', title: 'vxlan100', sub: 'VNI 100 · :4789', subSize: 9.5 });
    s.node('brB', { x: 588, y: 180, w: 160, h: 64, kind: 'bridge', title: 'br0', sub: 'L2 switch', subSize: 10.5 });
    s.node('ctrB', { x: 780, y: 180, w: 168, h: 64, kind: 'container', title: 'ctrB', sub: '10.200.0.2/24', subSize: 10.5 });
    s.link('lCtrB', 'ctrB', 'brB', { tone: 'teal' });
    s.link('lVxB', 'brB', 'vxB', { tone: 'purple' });
    s.chip('bChip', 588, 260, 'one subnet across hosts', { tone: 'purple', fs: 10.5, w: 190 });

    // the underlay tunnel
    s.link('lUnder', 'vxA', 'vxB', { tone: 'amber', label: 'UDP :4789 · VNI 100', width: 2.6 });

    const trace = s.panel('trace', { x: 24, y: 306, w: 512, h: 230, title: 'what the underlay carries', tag: 'trace', tone: 'sky', lineH: 20.5 });
    const details = s.panel('details', { x: 548, y: 306, w: 428, h: 110, title: 'vxlan100 details', tag: 'ip -d link', tone: 'purple', lineH: 19 });
    const compare = s.panel('compare', { x: 548, y: 428, w: 428, h: 108, title: 'options on the menu', tag: 'multi-host', tone: 'teal', lineH: 19 });

    const DETAILS_BASE = [
      { t: 'vxlan id 100 remote 192.168.50.2', c: 'base' },
      { t: '  dev ua srcport 0 0 dstport 4789', c: 'base' },
      { t: 'underlay mtu 1500 → overlay mtu 1450', c: 'warn' },
    ];
    const COMPARE_BASE = [
      { t: 'overlay: one subnet across hosts (VXLAN)', c: 'base' },
      { t: 'macvlan: LAN IP + own MAC per container', c: 'base' },
      { t: 'ipvlan: LAN IP, shares the host’s MAC', c: 'base' },
    ];
    details.set(DETAILS_BASE);
    compare.set(COMPARE_BASE);
    function setTrace(lines) { trace.set(lines.map((l) => (typeof l === 'string' ? { t: l, c: 'base' } : l))); }

    // ---- packets ----
    s.packet('pInA', { tone: 'purple', r: 7 });
    s.packet('pOuter', { label: 'UDP 4789 · VNI 100', tone: 'control', fs: 11 });
    s.packet('pInB', { tone: 'purple', r: 7 });
    s.packet('pInBReply', { tone: 'reply', r: 7 });
    s.packet('pOuterRep', { label: 'UDP 4789 · VNI 100', tone: 'reply', fs: 11 });
    s.packet('pInAReply', { tone: 'reply', r: 7 });

    const on = (...ids) => ids.forEach((x) => s.reg[x].classList.add('is-active'));

    // 0 — cast
    s.step({
      name: 'Two hosts, one virtual subnet',
      dur: 6000,
      caption: '<b>A bridge only spans one host.</b> To put containers on different machines into <em>one</em> subnet, you need a tunnel or a shared LAN. Here are two hosts joined by an underlay — a plain network <code>192.168.50.0/24</code>. Each host has a container behind a bridge <code>br0</code>, and a <code>vxlan100</code> interface plugged into that bridge. The goal: <code>ctrA</code> (<code>10.200.0.1</code>) pings <code>ctrB</code> (<code>10.200.0.2</code>) as if they shared a switch.',
      init(h) {
        h.hideAll();
        details.set(DETAILS_BASE);
        compare.set(COMPARE_BASE);
        setTrace([
          { t: 'hostA 192.168.50.1 ══ 192.168.50.0/24 ══ hostB 192.168.50.2', c: 'base' },
          { t: 'each host: ctr ─ br0 ─ vxlan100 (UDP 4789)', c: 'base' },
          { t: 'goal: ctrA 10.200.0.1 ↔ ctrB 10.200.0.2 on ONE subnet', c: 'accent' },
          { t: 'the underlay only knows 192.168.50.0/24', c: 'muted' },
        ]);
        on('zA', 'zB', 'vxA', 'brA', 'ctrA', 'vxB', 'brB', 'ctrB', 'lCtrA', 'lVxA', 'lCtrB', 'lVxB', 'lUnder', 'aChip1', 'aChip2', 'bChip');
      },
    });

    // 1 — underlay knows nothing
    s.step({
      name: 'The underlay knows nothing about 10.200.0.0/24',
      dur: 5600,
      caption: '<b>Look at hostA’s routing table.</b> It has a route for <code>192.168.50.0/24</code> and nothing else — <em>no route to <code>10.200.0.0/24</code></em>. The underlay network is a plain L3 network between hosts; it has never heard of the container subnet. So the container packet cannot be sent as-is. The trick: wrap it inside a new packet addressed to the other <em>host</em>.',
      init(h) {
        h.hideAll();
        details.set(DETAILS_BASE);
        compare.set(COMPARE_BASE);
        setTrace([
          { t: '$ ip -n hostA route', c: 'accent' },
          { t: '192.168.50.0/24 dev ua proto kernel scope link src 192.168.50.1', c: 'base' },
          { t: 'no route to 10.200.0.0/24 — hidden from the underlay', c: 'bad' },
          { t: 'idea: wrap the container frame inside a packet hosts can route', c: 'accent', b: true },
        ]);
        on('zA', 'zB', 'vxA', 'vxB', 'lUnder');
        h.dim('brA', true); h.dim('ctrA', true); h.dim('brB', true); h.dim('ctrB', true);
      },
    });

    // 2 — encapsulation: packet in a packet
    s.step({
      name: 'Encapsulate: a packet inside a packet',
      dur: 7000,
      caption: '<b>VXLAN wraps the container’s Ethernet frame in UDP.</b> <code>ctrA</code> sends its ping; the frame reaches <code>br0</code> and then <code>vxlan100</code>. <code>vxlan100</code> creates a <em>new</em> outer packet: source <code>192.168.50.1</code>, destination <code>192.168.50.2</code>, <strong>UDP port 4789</strong>, tagged with <strong>VNI 100</strong> — then puts the original frame inside. The underlay routes this ordinary UDP packet host-to-host. On arrival, hostB’s <code>vxlan100</code> strips the outer headers and delivers the inner frame via <code>br0</code> to <code>ctrB</code>.',
      init(h) {
        h.hideAll();
        details.set(DETAILS_BASE, { hl: [0, 1] });
        compare.set(COMPARE_BASE);
        setTrace([
          { t: '$ tcpdump -ni ua udp port 4789', c: 'accent' },
          { t: 'IP 192.168.50.1.53510 > 192.168.50.2.4789: VXLAN vni 100', c: 'sky' },
          { t: '  IP 10.200.0.1 > 10.200.0.2: ICMP echo request', c: 'purple' },
          { t: 'ctrA → br0 → vxlan100 [encap] → underlay UDP → hostB', c: 'base' },
          { t: 'hostB decapsulates → br0 → ctrB', c: 'good', b: true },
        ]);
        on('zA', 'zB', 'vxA', 'brA', 'ctrA', 'vxB', 'brB', 'ctrB', 'lCtrA', 'lVxA', 'lCtrB', 'lVxB', 'lUnder', 'details');
      },
      update(p, h) {
        h.pkt('pInA', ['ctrA', 'brA', 'vxA'], run(p, 0.04, 0.26), 1 - seg(p, 0.27, 0.3));
        h.pkt('pOuter', ['vxA', 'vxB'], run(p, 0.33, 0.58), 1 - seg(p, 0.59, 0.62));
        h.pkt('pInB', ['vxB', 'brB', 'ctrB'], run(p, 0.65, 0.86));
      },
    });

    // 3 — reply & success
    s.step({
      name: 'The reply rides back — ping succeeds',
      dur: 7000,
      caption: '<b>The reply takes the same journey in reverse.</b> <code>ctrB</code>’s echo reply (inner <code>10.200.0.2 → 10.200.0.1</code>) enters hostB’s <code>vxlan100</code>, which wraps it in UDP 4789 with <em>the same VNI 100</em> and destination <code>192.168.50.1</code>. hostA decapsulates and delivers it to <code>ctrA</code>: <code>1 packets transmitted, 1 received, 0% packet loss</code>. Neither container ever sees the underlay, and the underlay only ever saw host-to-host UDP.',
      init(h) {
        h.hideAll();
        details.set(DETAILS_BASE);
        compare.set(COMPARE_BASE);
        setTrace([
          { t: 'IP 192.168.50.2.53510 > 192.168.50.1.4789: VXLAN vni 100', c: 'sky' },
          { t: '  IP 10.200.0.2 > 10.200.0.1: ICMP echo reply', c: 'purple' },
          { t: '64 bytes from 10.200.0.2: seq=0 ttl=64 time=0.412 ms', c: 'good' },
          { t: '1 packets transmitted, 1 received, 0% packet loss', c: 'good', b: true },
          { t: 'the same VNI on both hosts = one virtual switch', c: 'muted' },
        ]);
        on('zA', 'zB', 'vxA', 'brA', 'ctrA', 'vxB', 'brB', 'ctrB', 'lCtrA', 'lVxA', 'lCtrB', 'lVxB', 'lUnder');
      },
      update(p, h) {
        h.pkt('pInA', ['ctrA', 'brA', 'vxA'], run(p, 0.02, 0.1), 1 - seg(p, 0.1, 0.115));
        h.pkt('pOuter', ['vxA', 'vxB'], run(p, 0.12, 0.21), 1 - seg(p, 0.21, 0.225));
        h.pkt('pInB', ['vxB', 'brB', 'ctrB'], run(p, 0.23, 0.31), 1 - seg(p, 0.31, 0.325));
        h.pkt('pInBReply', ['ctrB', 'brB', 'vxB'], run(p, 0.38, 0.47), 1 - seg(p, 0.47, 0.485));
        h.pkt('pOuterRep', ['vxB', 'vxA'], run(p, 0.49, 0.6), 1 - seg(p, 0.6, 0.615));
        h.pkt('pInAReply', ['vxA', 'brA', 'ctrA'], run(p, 0.63, 0.74));
      },
    });

    // 4 — VNI, MTU, Docker's real overlay
    s.step({
      name: 'VNI, MTU 1500 → 1450, and Docker’s real overlay',
      dur: 7000,
      caption: '<b>The VNI names the virtual network; the header cost shrinks the MTU.</b> <code>ip -d link show vxlan100</code> reports <code>vxlan id 100 remote 192.168.50.2 dev ua dstport 4789</code>. VXLAN adds <strong>50 bytes</strong> per packet (outer Ethernet 14 + IP 20 + UDP 8 + VXLAN 8), so an overlay interface on a 1500-byte underlay has <code>mtu 1450</code> — forget that and big HTTP responses hang. Docker’s swarm overlay is the same machine: one hidden namespace containing <code>br0</code> + <code>vxlan0</code> with <code>vni=4097</code>, container <code>eth0</code> at MTU 1450, and a second <code>docker_gwbridge</code> leg at 1500 for internet access.',
      init(h) {
        h.hideAll();
        details.set(DETAILS_BASE, { hl: [0, 1, 2] });
        compare.set(COMPARE_BASE);
        setTrace([
          { t: 'vxlan id 100 remote 192.168.50.2 dev ua dstport 4789', c: 'purple' },
          { t: 'underlay mtu 1500 · overlay mtu 1450 (VXLAN adds 50 bytes)', c: 'warn' },
          { t: 'outer eth 14 + IP 20 + UDP 8 + VXLAN 8 = 50', c: 'muted' },
          { t: 'Docker overlay: overlay swarm 10.0.1.0/24 vni=4097', c: 'accent' },
          { t: 'eth0 mtu 1450 (overlay leg) + eth1 mtu 1500 (docker_gwbridge)', c: 'base' },
          { t: 'containers ride vxlan0 (vni 4097) inside a hidden netns', c: 'base' },
        ]);
        on('zA', 'zB', 'vxA', 'vxB', 'lUnder', 'aChip1', 'aChip2', 'details');
      },
    });

    // 5 — macvlan / ipvlan
    s.step({
      name: 'macvlan & ipvlan: containers as real LAN machines',
      dur: 7000,
      caption: '<b>macvlan takes the opposite approach: no tunnel at all.</b> Each container is given an address from your physical LAN’s subnet and its own MAC address, and traffic leaves through the host’s real NIC — as if the container were another machine on the wire. Container-to-container works (<code>100% loss</code> only when the <em>host</em> pings its own macvlan child, which the kernel deliberately blocks; the fix is a macvlan interface on the host). <code>ipvlan</code> is the same idea but all containers share the host’s MAC — handy on Wi-Fi or switch ports that limit MAC addresses. Choose macvlan when you want containers to look like physical LAN citizens with no encapsulation overhead.',
      init(h) {
        h.hideAll();
        details.set(DETAILS_BASE);
        compare.set(COMPARE_BASE, { hl: [0, 1, 2] });
        setTrace([
          { t: '### macvlan: containers become real machines on the LAN', c: 'base' },
          { t: 'link/ether 42:45:b7:8b:29:43  inet 192.0.2.128/24', c: 'accent' },
          { t: 'mv1 → mv2: 1 received, 0% packet loss', c: 'good' },
          { t: 'host → its own mv1: 100% packet loss (kernel rule)', c: 'bad' },
          { t: 'ipvlan: same idea, but shares the host’s MAC', c: 'base' },
          { t: 'no tunnel → no 50-byte header overhead', c: 'base' },
          { t: 'fix host access: add a macvlan interface on the host', c: 'muted' },
        ]);
        on('zA', 'zB', 'ctrA', 'ctrB', 'compare');
      },
    });

    return s;
  });
})();
