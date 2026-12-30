/* scenes-b.js — Lessons 5–7 (Part B: Namespaces, veth & bridges, publishing) */
(function () {
  'use strict';
  const { Stage, util } = window.GUIDE;
  const { seg, ease, easeOut, easeIn, lerp, clamp } = util;
  const run = (p, a, b, f) => (f || ease)(seg(p, a, b));

  /* ======================================================================
     Lesson 5 — Network namespaces
     ====================================================================== */
  GUIDE.addScene(5, function (host) {
    const s = new Stage(host, { label: 'A host and a separate network namespace called box: only a down loopback at first, then a working localhost, a server invisible from outside, and nsenter' });

    // ---- host zone ----
    s.zone('zHost', { x: 24, y: 26, w: 500, h: 502, tone: 'teal', label: 'host network namespace', sub: 'the machine' });
    s.node('hstack', { x: 40, y: 66, w: 180, h: 66, kind: 'host', title: 'host stack', sub: '172.17.0.1/16' });
    s.node('hclient', { x: 280, y: 66, w: 196, h: 66, kind: 'app', title: 'outside client', sub: 'nc 127.0.0.1 8080', titleSize: 13, subSize: 10.5 });
    s.link('lClient', 'hclient', 'hstack', { tone: 'teal' });

    const hostView = s.panel('hostView', { x: 40, y: 150, w: 468, h: 194, title: 'from the host', tag: 'its own stack', tone: 'teal', lineH: 20 });
    const nsent = s.panel('nsent', { x: 40, y: 354, w: 468, h: 104, title: 'the toolkit', tag: 'ip netns · nsenter', tone: 'sky', lineH: 21 });
    nsent.set([
      { t: 'ip netns add box', c: 'base' },
      { t: 'ip netns exec box <cmd>     # or: ip -n box <cmd>', c: 'base' },
      { t: 'nsenter -t <PID> -n <cmd>   # enter a process’s netns', c: 'base' },
    ]);
    s.text('note1', 44, 480, '→ a container’s network IS a network namespace', { cls: 'ft-mono ft-small ft-teal' });
    s.text('note2', 44, 500, '→ own interfaces, IPs, routes, iptables rules, ports', { cls: 'ft-mono ft-small ft-muted' });
    s.text('note3', 44, 520, '→ share it: --network container:X · K8s Pod · kubectl debug', { cls: 'ft-mono ft-small ft-dim' });

    // ---- box zone ----
    s.zone('zBox', { x: 540, y: 26, w: 436, h: 502, tone: 'pod', label: 'netns “box”', sub: 'an isolated stack' });
    const loN = s.node('lo', { x: 558, y: 66, w: 180, h: 64, kind: 'container', icon: false, title: 'lo', sub: 'DOWN · 127.0.0.1/8', titleSize: 15, subSize: 10.5 });
    s.node('bsrv', { x: 790, y: 66, w: 168, h: 64, kind: 'app', title: 'web :8080', sub: '0.0.0.0:8080', titleSize: 13.5, subSize: 10.5 });
    const boxChip = s.chip('boxChip', 558, 140, '', { tone: 'purple', fs: 11, w: 400 });

    const boxRt = s.panel('boxRt', { x: 558, y: 174, w: 192, h: 120, title: 'routes in box', tag: 'ip route', tone: 'sky', lineH: 20 });
    const boxFw = s.panel('boxFw', { x: 762, y: 174, w: 196, h: 120, title: 'firewall in box', tag: 'box', tone: 'purple', lineH: 20 });
    const boxView = s.panel('boxView', { x: 558, y: 308, w: 400, h: 108, title: 'inside box', tag: 'ip · ss · ping', tone: 'teal', lineH: 20 });
    const nsFile = s.panel('nsFile', { x: 558, y: 430, w: 400, h: 82, title: 'a namespace is a file', tag: '/run/netns/box', tone: 'neutral', lineH: 20 });

    boxRt.set([{ t: '(empty — only lo)', c: 'muted' }]);
    boxFw.set([
      { t: '-P INPUT ACCEPT', c: 'base' },
      { t: '-P FORWARD ACCEPT', c: 'base' },
      { t: '-P OUTPUT ACCEPT', c: 'base' },
    ]);
    nsFile.set([
      { t: '-r--r--r-- 1 root root 0 … /run/netns/box', c: 'base' },
      { t: '/proc/self/ns/net -> net:[4026532267]', c: 'accent' },
    ]);

    // ---- packets ----
    s.packet('pLoQ', { tone: 'purple', r: 7 });
    s.packet('pLoR', { tone: 'reply', r: 7 });
    s.packet('pOut', { tone: 'request', r: 7 });
    s.packet('pOutR', { tone: 'drop', r: 7 });

    const on = (...ids) => ids.forEach((x) => s.reg[x].classList.add('is-active'));
    const BOARD = ['hstack', 'hclient', 'lClient', 'zHost', 'zBox', 'lo', 'bsrv'];

    // 0 — cast
    s.step({
      name: 'A namespace is a separate network stack',
      dur: 5200,
      caption: '<b>A network namespace is a complete, separate copy of the Linux network stack.</b> Its own interfaces, IP addresses, routing table, iptables rules and port numbers. A brand-new one contains <em>only</em> a loopback interface — and that loopback is <span class="hi-pink">down</span>. A container\'s “network” is simply one of these namespaces.',
      init(h) {
        h.hideAll();
        loN.setSub('DOWN · 127.0.0.1/8');
        boxChip.set('new namespace: only lo, and it is DOWN');
        boxRt.set([{ t: '(empty — only lo)', c: 'muted' }]);
        boxFw.set([{ t: '-P INPUT ACCEPT', c: 'base' }, { t: '-P FORWARD ACCEPT', c: 'base' }, { t: '-P OUTPUT ACCEPT', c: 'base' }]);
        boxView.set([{ t: 'lo   DOWN   00:00:00:00:00:00 <LOOPBACK>', c: 'warn' }, { t: '# ip -n box -brief addr', c: 'muted' }]);
        hostView.set([
          { t: 'host: eth0 172.17.0.1/16, its own routes', c: 'base' },
          { t: '“box” has none of that — yet', c: 'muted' },
          { t: 'the two stacks share nothing', c: 'muted' },
        ]);
        on(...BOARD);
      },
    });

    // 1 — lo down
    s.step({
      name: 'Only loopback, and it is down',
      dur: 5000,
      caption: '<b>Even <code>127.0.0.1</code> fails at first.</b> The namespace has a loopback interface, but its link state is <code>DOWN</code> and it has no address. The kernel answers the ping locally with <code>Network unreachable</code> before a single packet could be sent — so a process inside <code>box</code> cannot talk even to itself.',
      init(h) {
        h.hideAll();
        loN.setSub('DOWN · 127.0.0.1/8');
        boxChip.set('ping 127.0.0.1 → Network unreachable');
        boxView.set([
          { t: '$ ip netns exec box ping -c1 127.0.0.1', c: 'accent' },
          { t: 'ping: connect: Network unreachable', c: 'bad', b: true },
          { t: 'lo   DOWN   00:00:00:00:00:00 <LOOPBACK>', c: 'warn' },
        ]);
        hostView.set([
          { t: 'host stack is healthy and unaffected', c: 'base' },
          { t: 'box is a different stack with its own state', c: 'muted' },
          { t: 'nothing is shared — not even 127.0.0.1', c: 'muted' },
        ]);
        on('zBox', 'lo', 'bsrv', 'boxChip');
      },
      update(p, h) {
        // a failed ping: the dot fades out before it reaches lo
        h.pkt('pLoQ', ['bsrv', 'lo'], run(p, 0.08, 0.5) * 0.55, 1 - seg(p, 0.34, 0.52));
      },
    });

    // 2 — lo up
    s.step({
      name: 'Bring lo up → localhost works',
      dur: 5000,
      caption: '<b>One command fixes it.</b> <code>ip -n box link set lo up</code> gives loopback its <code>127.0.0.1/8</code> address and brings it up. Now a ping to <code>127.0.0.1</code> goes through the loopback path and comes straight back — still entirely inside <code>box</code>, never touching the host.',
      init(h) {
        h.hideAll();
        loN.setSub('UP · 127.0.0.1/8');
        boxChip.set('lo UP → ping 127.0.0.1 works');
        boxView.set([
          { t: '$ ip -n box link set lo up', c: 'accent' },
          { t: 'lo   UNKNOWN   127.0.0.1/8', c: 'good' },
          { t: '1 packets transmitted, 1 received, 0% loss', c: 'good' },
        ]);
        boxRt.set([{ t: '(still empty)', c: 'muted' }]);
        hostView.set([
          { t: 'host: eth0 172.17.0.1/16, its own routes', c: 'base' },
          { t: 'box: lo UP — can now talk to itself', c: 'muted' },
          { t: 'the two stacks still share nothing', c: 'muted' },
        ]);
        on('zBox', 'lo', 'bsrv', 'boxChip');
      },
      update(p, h) {
        h.pkt('pLoQ', ['bsrv', 'lo'], run(p, 0.08, 0.52), 1 - seg(p, 0.54, 0.62));
        h.pkt('pLoR', ['lo', 'bsrv'], run(p, 0.6, 0.94));
      },
    });

    // 3 — server inside is invisible outside
    s.step({
      name: 'A server inside is invisible from outside',
      dur: 6400,
      caption: '<b>Same port number, different port space.</b> A process inside <code>box</code> starts listening on <code>0.0.0.0:8080</code>. On the host, <code>ss -tln</code> shows nothing on 8080 and <code>nc 127.0.0.1 8080</code> is <em>refused</em> — the host\'s 8080 is a different socket. From inside <code>box</code>, the same connection succeeds and returns <code>hi from inside box</code>.',
      init(h) {
        h.hideAll();
        loN.setSub('UP · 127.0.0.1/8');
        boxChip.set('server listens on :8080 — only inside box');
        boxView.set([
          { t: 'lo   UNKNOWN   127.0.0.1/8', c: 'base' },
          { t: 'LISTEN 0 5 0.0.0.0:8080  0.0.0.0:*', c: 'good', b: true },
          { t: '$ ip netns exec box nc 127.0.0.1 8080', c: 'accent' },
        ]);
        hostView.set([
          { t: '(ss -tln: nothing listening on 8080 out here)', c: 'muted' },
          { t: 'nc 127.0.0.1 8080 → Connection refused', c: 'bad', b: true },
          { t: 'box’s 0.0.0.0:8080 lives in another stack', c: 'base' },
        ]);
        on('hclient', 'hstack', 'zHost', 'bsrv', 'lo', 'zBox');
      },
      update(p, h) {
        // outside attempt: request then RST
        h.pkt('pOut', ['hclient', 'hstack'], run(p, 0.04, 0.24), 1 - seg(p, 0.26, 0.32));
        h.pkt('pOutR', ['hstack', 'hclient'], run(p, 0.3, 0.46));
        // inside attempt: works
        h.pkt('pLoQ', ['bsrv', 'lo'], run(p, 0.56, 0.72), 1 - seg(p, 0.74, 0.78));
        h.pkt('pLoR', ['lo', 'bsrv'], run(p, 0.76, 0.92));
      },
    });

    // 4 — own routes and firewall
    s.step({
      name: 'Each namespace has its own routes and firewall',
      dur: 5200,
      caption: '<b>Routes and firewall rules are per namespace too.</b> Inside <code>box</code> the routing table is empty — no interfaces except loopback, no default route — and <code>iptables -S</code> shows its own default ACCEPT policies. With no cable to anything, <code>box</code> is a perfectly isolated “container” that can only talk to itself. Lesson 6 plugs it in.',
      init(h) {
        h.hideAll();
        loN.setSub('UP · 127.0.0.1/8');
        boxChip.set('own routes (none) + own firewall rules');
        boxRt.set([{ t: '(empty)', c: 'warn' }, { t: 'no default route', c: 'warn' }, { t: '→ cannot leave box', c: 'muted' }]);
        boxFw.set([{ t: '-P INPUT ACCEPT', c: 'base' }, { t: '-P FORWARD ACCEPT', c: 'base' }, { t: '-P OUTPUT ACCEPT', c: 'base' }]);
        boxView.set([
          { t: 'lo   UNKNOWN   127.0.0.1/8', c: 'base' },
          { t: 'LISTEN 0 5 0.0.0.0:8080  0.0.0.0:*', c: 'good' },
          { t: '# no eth0, no veth, no cable yet', c: 'muted' },
        ]);
        hostView.set([
          { t: 'host route table: eth0, docker0, default', c: 'base' },
          { t: 'box route table: nothing at all', c: 'warn' },
          { t: 'they are completely separate tables', c: 'muted' },
        ]);
        on('zBox', 'boxRt', 'boxFw', 'nsFile');
      },
    });

    // 5 — namespace is a file; nsenter
    s.step({
      name: 'A namespace is a file; nsenter borrows it',
      dur: 6600,
      caption: '<b>A namespace is a file, and processes point at it.</b> <code>/run/netns/box</code> is a handle to the namespace, and every process exposes its own as <code>/proc/&lt;pid&gt;/ns/net</code>. That is how <code>nsenter -t &lt;PID&gt; -n</code> works: it runs a command inside <em>another</em> process\'s network namespace. In the lab, <code>nsenter -t $PID -n ip -brief addr</code> and <code>nsenter -t $PID -n ss -tln</code> inspect an nginx container with tools nginx doesn\'t even have. The same trick powers <code>docker run --network container:demo</code>, Kubernetes sidecars and <code>kubectl debug</code>.',
      init(h) {
        h.hideAll();
        loN.setSub('UP · 127.0.0.1/8');
        boxChip.set('nsenter = run commands in another netns');
        boxRt.set([{ t: '(empty)', c: 'warn' }, { t: 'no default route', c: 'warn' }, { t: '→ cannot leave box', c: 'muted' }]);
        boxView.set([
          { t: 'lo   UNKNOWN   127.0.0.1/8', c: 'base' },
          { t: 'LISTEN 0 5 0.0.0.0:8080  0.0.0.0:*', c: 'good' },
          { t: 'box is still alone — hidden from host', c: 'muted' },
        ]);
        // the nsenter demo on a real Docker container
        hostView.set([
          { t: '$ PID=$(docker inspect -f ... demo)', c: 'accent' },
          { t: '$ nsenter -t $PID -n ip -brief addr', c: 'accent' },
          { t: 'lo        UNKNOWN  127.0.0.1/8', c: 'base' },
          { t: 'eth0@if94 UP       172.17.0.2/16', c: 'good' },
          { t: '$ nsenter -t $PID -n ss -tln', c: 'accent' },
          { t: 'LISTEN 0 511 0.0.0.0:80 0.0.0.0:*', c: 'good', b: true },
        ]);
        on('nsFile', 'zBox', 'nsent', 'hostView');
      },
    });

    return s;
  });

  /* ======================================================================
     Lesson 6 — veth pairs & bridges
     ====================================================================== */
  GUIDE.addScene(6, function (host) {
    const s = new Stage(host, { label: 'Three namespaces joined by veth cables to a Linux bridge mydocker0, ARP learning, ping, and masquerade to reach the outside' });

    // ---- host zone ----
    s.zone('zHost', { x: 24, y: 26, w: 952, h: 372, tone: 'teal', label: 'host namespace', sub: 'one Linux machine — what docker run builds for you' });

    s.node('c1', { x: 56, y: 58, w: 180, h: 66, kind: 'container', title: 'ns c1', sub: 'eth0 · 172.30.0.2/24', subSize: 9.6 });
    s.node('c2', { x: 410, y: 58, w: 180, h: 66, kind: 'container', title: 'ns c2', sub: 'eth0 · 172.30.0.3/24', subSize: 9.6 });
    s.node('c3', { x: 764, y: 58, w: 180, h: 66, kind: 'container', title: 'ns c3', sub: 'eth0 · 172.30.0.4/24', subSize: 9.6 });
    s.node('bridge', { x: 330, y: 150, w: 340, h: 86, kind: 'bridge', title: 'mydocker0 bridge', sub: '172.30.0.1/24 · default gateway' });
    s.node('outside', { x: 800, y: 163, w: 152, h: 64, kind: 'cloud', title: 'outside', sub: '172.17.0.1' });

    s.link('lv1', 'c1', 'bridge', { tone: 'sky', label: 'veth-c1' });
    s.link('lv2', 'c2', 'bridge', { tone: 'sky', label: 'veth-c2' });
    s.link('lv3', 'c3', 'bridge', { tone: 'sky', label: 'veth-c3' });
    s.link('lOut', 'bridge', 'outside', { tone: 'amber', dashed: true, label: 'MASQUERADE' });

    const neigh = s.panel('neigh', { x: 40, y: 256, w: 496, h: 108, title: 'neighbour table inside c1', tag: 'ip neigh', tone: 'sky', lineH: 19.5 });
    const fdb = s.panel('fdb', { x: 552, y: 256, w: 408, h: 108, title: 'bridge FDB: which MAC is on which port', tag: 'bridge fdb', tone: 'teal', lineH: 19.5 });

    const NEIGH = [
      { t: '172.30.0.3 dev eth0 lladdr d2:b0:9d:2e:3a:f5 REACHABLE', c: 'base' },
      { t: '172.30.0.1 dev eth0 lladdr 2a:cc:35:01:bf:d6 REACHABLE', c: 'base' },
      { t: '172.30.0.4 dev eth0 lladdr ba:23:54:07:34:5c REACHABLE', c: 'base' },
    ];
    const FDB = [
      { t: '76:2c:5a:42:92:b2  dev veth-c1', c: 'base' },
      { t: 'd2:b0:9d:2e:3a:f5  dev veth-c2', c: 'base' },
      { t: 'ba:23:54:07:34:5c  dev veth-c3', c: 'base' },
    ];
    const EMPTY_N = [{ t: '(empty)', c: 'muted' }];
    const EMPTY_F = [{ t: '(empty — nothing learned yet)', c: 'muted' }];
    neigh.set(EMPTY_N);
    fdb.set(EMPTY_F);
    function setNeigh(rows, hl) {
      if (!rows.length) return neigh.set(EMPTY_N);
      neigh.set(rows.map((i) => NEIGH[i]), hl == null ? null : { hl: hl.map((i) => rows.indexOf(i)), hlCls: 'hl-sky' });
    }
    function setFdb(rows, hl) {
      if (!rows.length) return fdb.set(EMPTY_F);
      fdb.set(rows.map((i) => FDB[i]), hl == null ? null : { hl: hl.map((i) => rows.indexOf(i)), hlCls: 'hl-teal' });
    }
    // hl-teal isn't defined — use default teal highlight
    function setFdb2(rows, hl) {
      if (!rows.length) return fdb.set(EMPTY_F);
      fdb.set(rows.map((i) => FDB[i]), hl == null ? null : { hl: hl.map((i) => rows.indexOf(i)) });
    }

    const trace = s.panel('trace', { x: 24, y: 414, w: 520, h: 126, title: 'what happens', tag: 'trace', tone: 'teal', lineH: 20 });
    const vocab = s.panel('vocab', { x: 560, y: 414, w: 416, h: 126, title: 'the vocabulary', tag: 'veth · bridge · FDB', tone: 'sky', lineH: 20 });
    vocab.set([
      { t: 'veth pair = virtual cable (exactly 2 ends)', c: 'base' },
      { t: 'bridge = virtual L2 switch (many ports)', c: 'base' },
      { t: 'FDB = MAC → port table, learned from traffic', c: 'base' },
      { t: 'bridge + IP + MASQUERADE = docker0', c: 'accent' },
    ]);

    function setTrace(lines) { trace.set(lines.map((l) => (typeof l === 'string' ? { t: l, c: 'base' } : l))); }

    // ---- packets ----
    const W = [500, 140]; // waypoint just above the bridge top edge
    s.packet('arp1', { label: 'who has 172.30.0.3?', tone: 'request' });
    s.packet('arp2', { label: 'who has 172.30.0.3?', tone: 'request' });
    s.packet('arpR', { label: '172.30.0.3 is at d2:b0…', tone: 'reply' });
    s.packet('ping', { label: 'ICMP echo request', tone: 'request' });
    s.packet('pong', { label: 'ICMP echo reply', tone: 'reply' });
    s.packet('c3q', { label: 'ping 172.30.0.4', tone: 'request' });
    s.packet('c3r', { label: 'echo reply', tone: 'reply' });
    s.packet('gwq', { label: 'ping 172.30.0.1', tone: 'request' });
    s.packet('gwr', { label: 'echo reply', tone: 'reply' });
    s.packet('outA', { label: '→ 172.17.0.1', tone: 'request' });
    s.packet('outB', { label: '? no route back', tone: 'drop' });
    s.packet('nat1', { label: '→ 172.17.0.1', tone: 'request' });
    s.packet('nat2', { label: 'src = host', tone: 'control' });
    s.packet('natR', { label: 'echo reply', tone: 'reply' });

    const on = (...ids) => ids.forEach((x) => s.reg[x].classList.add('is-active'));
    const VETH = ['lv1', 'lv2', 'lv3'];

    // 0 — cast
    s.step({
      name: 'The cast: three namespaces and a virtual switch',
      dur: 5000,
      caption: '<b>Rebuild <code>docker0</code> by hand.</b> Three namespaces — <code>c1</code>, <code>c2</code>, <code>c3</code> — each get one end of a <strong>veth pair</strong>. The other ends plug into a <strong>Linux bridge</strong> called <code>mydocker0</code>, which has the address <code>172.30.0.1</code>. Plugging cables into a switch gives all three namespaces one shared L2 network — exactly what a Docker bridge network is.',
      init(h) {
        h.hideAll();
        setFdb2([]);
        setNeigh([]);
        setTrace([
          { t: '3 namespaces · 3 veth cables · 1 bridge', c: 'base' },
          { t: 'mydocker0 = 172.30.0.1/24 (the gateway)', c: 'base' },
          { t: 'c1=.2  c2=.3  c3=.4', c: 'muted' },
          { t: 'outside the bridge: 172.17.0.1', c: 'muted' },
        ]);
        on('zHost', 'c1', 'c2', 'c3', 'bridge', 'outside');
      },
    });

    // 1 — veth pair
    s.step({
      name: 'A veth pair is a cable — two ends, nothing more',
      dur: 5400,
      caption: '<b>A veth pair is a virtual Ethernet cable.</b> It has exactly two interfaces: whatever goes in one end comes out the other. Put one end inside a namespace (<code>eth0</code>) and the other in the host (<code>veth-c1</code>) and you have connected them. In the lab, two namespaces joined by <em>one</em> cable ping each other at once (<code>10.1.1.1</code> ↔ <code>10.1.1.2</code>). But a cable only joins two ends — for three or more machines you need a switch, which on Linux is a <strong>bridge</strong>.',
      init(h) {
        h.hideAll();
        setFdb2([]);
        setNeigh([]);
        setTrace([
          { t: 'veth pair: eth0 (in ns c1) ↔ veth-c1 (host)', c: 'base' },
          { t: 'packet in one end comes out the other', c: 'base' },
          { t: '1 cable joins exactly 2 ends', c: 'warn' },
          { t: '→ for 3+ machines, plug cables into a bridge', c: 'good' },
        ]);
        on(...VETH, 'c1', 'c2', 'c3', 'bridge');
      },
    });

    // 2 — plug into bridge
    s.step({
      name: 'Plug every veth into mydocker0',
      dur: 5600,
      caption: '<b>All three veth ends go into one bridge.</b> <code>mydocker0</code> is a virtual L2 switch: it forwards frames between its ports and learns which MAC address sits behind which port. Giving the bridge an IP (<code>172.30.0.1/24</code>) makes it the <strong>default gateway</strong> for every namespace. Look at c1\'s view: <code>eth0@if6</code> (its veth\'s other end is host interface 6), <code>172.30.0.2/24</code>, and <code>default via 172.30.0.1</code> — the same shape as a real Docker container.',
      init(h) {
        h.hideAll();
        setFdb2([]);
        setNeigh([]);
        setTrace([
          { t: 'c1: eth0@if6 UP 172.30.0.2/24', c: 'base' },
          { t: 'c1: default via 172.30.0.1 dev eth0', c: 'base' },
          { t: 'host: 6: veth-c1@eth0 master mydocker0', c: 'base' },
          { t: 'each ns has one cable; the bridge joins all', c: 'muted' },
        ]);
        on(...VETH, 'c1', 'c2', 'c3', 'bridge');
      },
    });

    // 3 — ARP flooded, learn c1
    s.step({
      name: 'First ping: ARP request is flooded',
      dur: 5800,
      caption: '<b>Nobody knows any MAC addresses yet.</b> c1 wants to ping <code>172.30.0.3</code>, so it sends an ARP request to the broadcast MAC <code>ff:ff:ff:ff:ff:ff</code>. The bridge has never seen c1\'s source MAC before, so it <em>learns</em> “<code>76:2c:…</code> lives on port <code>veth-c1</code>”, then <em>floods</em> the frame out of every other port: both c2 and c3 receive it. Only c2 (the owner of .3) will answer.',
      init(h) {
        h.hideAll();
        setFdb2([0], [0]);
        setNeigh([]);
        setTrace([
          { t: 'c1: who-has 172.30.0.3? tell 172.30.0.2', c: 'base' },
          { t: 'dst MAC = ff:ff:ff:ff:ff:ff (broadcast)', c: 'muted' },
          { t: 'bridge floods to c2 AND c3', c: 'base' },
          { t: 'bridge learned: 76:2c:… → veth-c1', c: 'good', b: true },
        ]);
        on('c1', 'c2', 'c3', 'bridge', 'lv1', 'lv2', 'lv3', 'fdb');
      },
      update(p, h) {
        h.pkt('arp1', ['c1', W, 'c2'], run(p, 0.04, 0.5));
        h.pkt('arp2', ['c1', W, 'c3'], run(p, 0.14, 0.66));
      },
    });

    // 4 — ARP reply, learn c2
    s.step({
      name: 'ARP reply: c2 learns, the bridge learns c2',
      dur: 5400,
      caption: '<b>The owner answers directly.</b> c2 replies with a <em>unicast</em> frame to c1\'s MAC: “<code>172.30.0.3</code> is at <code>d2:b0:9d:2e:3a:f5</code>”. The bridge learns c2\'s MAC on <code>veth-c2</code>, and c1 stores the mapping in its neighbour table. c3 quietly dropped the request because it does not own <code>172.30.0.3</code>.',
      init(h) {
        h.hideAll();
        setFdb2([0, 1], [1]);
        setNeigh([0], [0]);
        setTrace([
          { t: 'c2: 172.30.0.3 is at d2:b0:9d:2e:3a:f5', c: 'base' },
          { t: 'unicast reply straight to c1', c: 'base' },
          { t: 'bridge learned: d2:b0:… → veth-c2', c: 'good', b: true },
          { t: 'c1 caches .3 in its neighbour table', c: 'good' },
        ]);
        on('c1', 'c2', 'bridge', 'lv1', 'lv2', 'fdb', 'neigh');
      },
      update(p, h) {
        h.pkt('arpR', ['c2', W, 'c1'], run(p, 0.05, 0.82));
      },
    });

    // 5 — ping unicast
    s.step({
      name: 'Ping: the bridge forwards by learned MAC',
      dur: 5600,
      caption: '<b>Now the real traffic flows — unicast, no flooding.</b> c1 wraps the ICMP echo request in a frame addressed to c2\'s MAC. The bridge looks that MAC up in its FDB and sends the frame out of <code>veth-c2</code> only. The reply comes back the same way. <code>ping</code> reports <code>1 received, 0% packet loss</code>. A real switch — and a Docker bridge — works exactly like this.',
      init(h) {
        h.hideAll();
        setFdb2([0, 1], [0, 1]);
        setNeigh([0]);
        setTrace([
          { t: 'c1 → 172.30.0.3, frame to d2:b0:…', c: 'base' },
          { t: 'FDB lookup: d2:b0:… → veth-c2', c: 'good' },
          { t: 'bridge sends it out ONE port (not flooded)', c: 'base' },
          { t: '1 transmitted, 1 received, 0% packet loss', c: 'good', b: true },
        ]);
        on('c1', 'c2', 'bridge', 'lv1', 'lv2', 'fdb', 'neigh');
      },
      update(p, h) {
        h.pkt('ping', ['c1', W, 'c2'], run(p, 0.05, 0.44));
        h.pkt('pong', ['c2', W, 'c1'], run(p, 0.52, 0.94));
      },
    });

    // 6 — c3 and gateway
    s.step({
      name: 'c3 and the gateway: all three neighbours',
      dur: 6400,
      caption: '<b>The other two destinations fill the table.</b> c1 pings <code>c3</code> (<code>172.30.0.4</code>): one ARP exchange, c3 learned in the FDB. Then c1 pings <code>172.30.0.1</code> — the bridge itself, which answers because it owns that IP. The neighbour table inside c1 now holds <code>.3</code>, <code>.1</code> and <code>.4</code>, and the bridge has learned all three ports. This is the <code>bridge fdb show</code> and <code>ip neigh</code> output from the lab.',
      init(h) {
        h.hideAll();
        setFdb2([0, 1, 2], [2]);
        setNeigh([0, 1, 2], [0, 1, 2]);
        setTrace([
          { t: 'c1 pings c3 (.4): ARP → FDB learns c3', c: 'base' },
          { t: 'c1 pings gateway (.1): the bridge replies', c: 'base' },
          { t: 'FDB: 3 entries — one per veth port', c: 'good' },
          { t: 'ip neigh: .3, .1, .4 all REACHABLE', c: 'good', b: true },
        ]);
        on('c1', 'c3', 'bridge', 'lv1', 'lv3', 'fdb', 'neigh');
      },
      update(p, h) {
        h.pkt('c3q', ['c1', W, 'c3'], run(p, 0.03, 0.2), 1 - seg(p, 0.21, 0.25));
        h.pkt('c3r', ['c3', W, 'c1'], run(p, 0.24, 0.4), 1 - seg(p, 0.41, 0.45));
        h.pkt('gwq', ['c1', W, 'bridge'], run(p, 0.48, 0.66), 1 - seg(p, 0.67, 0.71));
        h.pkt('gwr', ['bridge', W, 'c1'], run(p, 0.72, 0.92));
      },
    });

    // 7 — outside without NAT
    s.step({
      name: 'Outside the bridge: no masquerade → lost',
      dur: 5600,
      caption: '<b>The bridge only connects its own ports.</b> <code>172.17.0.1</code> is outside the bridge on another network. c1\'s ping leaves with source <code>172.30.0.2</code>; the outside host has no route back to <code>172.30.0.0/24</code>, so the reply is lost and ping reports <code>100% packet loss</code>. The bridge needs the host to route and translate — just like the home router in Lesson 4.',
      init(h) {
        h.hideAll();
        setFdb2([0, 1, 2]);
        setNeigh([0, 1, 2]);
        setTrace([
          { t: 'c1 pings 172.17.0.1 (outside mydocker0)', c: 'base' },
          { t: 'packet leaves with src 172.30.0.2', c: 'warn' },
          { t: 'outside has no route to 172.30.0.0/24', c: 'bad' },
          { t: 'reply lost → 100% packet loss', c: 'bad', b: true },
        ]);
        on('c1', 'bridge', 'outside', 'lOut');
      },
      update(p, h) {
        h.pkt('outA', ['c1', W, 'bridge', 'outside'], run(p, 0.04, 0.48), 1 - seg(p, 0.5, 0.56));
        h.pkt('outB', ['outside', 'bridge'], run(p, 0.58, 0.86), 1 - seg(p, 0.68, 0.86));
      },
    });

    // 8 — masquerade
    s.step({
      name: 'Add MASQUERADE → c1 reaches the outside',
      dur: 6400,
      caption: '<b>One iptables rule completes the picture.</b> <code>-A POSTROUTING -s 172.30.0.0/24 ! -o mydocker0 -j MASQUERADE</code>: anything from the bridge subnet leaving through another interface gets the host\'s source address. The outside replies to the host, conntrack maps it back to c1, and ping now reports <code>1 received, 0% packet loss</code>. That single rule — with the bridge, the gateway IP and the veth cables — is <em>all</em> of <code>docker0</code>.',
      init(h) {
        h.hideAll();
        setFdb2([0, 1, 2]);
        setNeigh([0, 1, 2]);
        setTrace([
          { t: 'iptables -t nat -A POSTROUTING', c: 'accent' },
          { t: '  -s 172.30.0.0/24 ! -o mydocker0', c: 'base' },
          { t: '  -j MASQUERADE', c: 'base' },
          { t: 'source rewritten to the host’s address', c: 'good', b: true },
        ]);
        on('c1', 'bridge', 'outside', 'lOut', 'c3');
      },
      update(p, h) {
        h.pkt('nat1', ['c1', W, 'bridge'], run(p, 0.04, 0.22), 1 - seg(p, 0.23, 0.27));
        h.pkt('nat2', ['bridge', 'outside'], run(p, 0.28, 0.5), 1 - seg(p, 0.51, 0.55));
        h.pkt('natR', ['outside', 'bridge', W, 'c1'], run(p, 0.58, 0.96));
      },
    });

    return s;
  });

  /* ======================================================================
     Lesson 7 — Rebuild -p 8080:80 with iptables
     ====================================================================== */
  GUIDE.addScene(7, function (host) {
    const s = new Stage(host, { label: 'Publishing port 8080 on a host with iptables DNAT, OUTPUT rule, filter and raw rules, and docker-proxy' });

    s.zone('zHost', { x: 24, y: 26, w: 668, h: 356, tone: 'teal', label: 'host (the lab container) · eth0 172.17.0.2', sub: 'netns' });

    s.node('web', { x: 40, y: 74, w: 164, h: 68, kind: 'container', title: 'netns web', sub: '172.30.0.2:80' });
    s.node('bridge', { x: 268, y: 74, w: 160, h: 68, kind: 'bridge', title: 'mydocker0', sub: '172.30.0.1/24' });
    s.node('hoststack', { x: 472, y: 74, w: 186, h: 68, kind: 'host', title: 'host stack', sub: 'eth0 · 172.17.0.2' });
    s.link('lw', 'web', 'bridge', { tone: 'sky', label: 'veth-web' });
    s.link('lh', 'bridge', 'hoststack', { tone: 'teal' });

    s.node('client', { x: 722, y: 70, w: 238, h: 78, kind: 'app', title: 'other container', sub: 'nc 172.17.0.2 8080' });
    s.link('lc', 'hoststack', 'client', { tone: 'base', dashed: true });

    const natLines = [
      { t: '-N MYDOCKER', c: 'base' },
      { t: '-A PREROUTING -m addrtype --dst-type LOCAL -j MYDOCKER', c: 'base' },
      { t: '-A OUTPUT -m addrtype --dst-type LOCAL -j MYDOCKER', c: 'base' },
      { t: '-A MYDOCKER ! -i mydocker0 -p tcp --dport 8080', c: 'base' },
      { t: '   -j DNAT --to-destination 172.30.0.2:80', c: 'base' },
      { t: '-A POSTROUTING -s 172.30.0.0/24 ! -o mydocker0 -j MASQUERADE', c: 'muted' },
      { t: '-A POSTROUTING -s 127.0.0.0/8 -o mydocker0 -j MASQUERADE', c: 'muted' },
      { t: '# sysctl -w net.ipv4.conf.all.route_localnet=1', c: 'dim' },
    ];
    const natp = s.panel('natp', { x: 36, y: 164, w: 644, h: 200, title: 'nat table', tag: 'iptables -t nat', tone: 'purple', lineH: 18.5 });
    function setNat(hl, strong) {
      natp.set(natLines.map((l, i) => (hl && hl.indexOf(i) !== -1) ? { t: l.t, c: 'purple', b: true } : l), hl ? { hl, hlCls: 'hl-purple' } : null);
    }
    setNat(null);

    const fltLines = [
      { t: 'filter FORWARD → DOCKER-USER (your rules) → DOCKER:', c: 'base' },
      { t: '  ACCEPT  -d 172.30.0.2 -o mydocker0 -p tcp --dport 80', c: 'base' },
      { t: '  ACCEPT  RELATED,ESTABLISHED replies (DOCKER-CT)', c: 'base' },
      { t: '  DROP    everything else entering mydocker0', c: 'base' },
      { t: 'raw PREROUTING: DROP packets for 172.30.0.2 not via mydocker0', c: 'base' },
      { t: 'docker-proxy: userspace listener :8080 → 172.30.0.2:80', c: 'base' },
    ];
    const flt = s.panel('flt', { x: 24, y: 392, w: 520, h: 148, title: 'filter + raw + proxy', tag: 'the rest of -p', tone: 'teal', lineH: 17 });
    function setFlt(hl) {
      flt.set(fltLines.map((l, i) => (hl && hl.indexOf(i) !== -1) ? { t: l.t, c: 'accent', b: true } : l), hl ? { hl } : null);
    }
    setFlt(null);

    const trace = s.panel('trace', { x: 558, y: 392, w: 418, h: 148, title: 'what happens', tag: 'trace', tone: 'sky', lineH: 20 });
    function setTrace(lines) { trace.set(lines.map((l) => (typeof l === 'string' ? { t: l, c: 'base' } : l))); }

    // ---- packets ----
    s.packet('pOut', { label: '→ :8080', tone: 'request' });
    s.packet('pIn', { label: '→ 172.30.0.2:80', tone: 'control' });
    s.packet('pR1', { label: 'hello from the web', tone: 'reply' });
    s.packet('pR2', { label: 'hello from :8080', tone: 'reply' });
    s.packet('pLocX', { label: '→ 127.0.0.1:8080', tone: 'drop' });
    s.packet('pLoc', { label: '→ 127.0.0.1:8080', tone: 'purple' });
    s.packet('pLocR', { label: 'hello from the web', tone: 'reply' });

    const on = (...ids) => ids.forEach((x) => s.reg[x].classList.add('is-active'));

    // 0 — cast
    s.step({
      name: 'The cast: a hidden web server on a “host”',
      dur: 5000,
      caption: '<b>Publish a port by hand.</b> The lab container plays “the host” at <code>172.17.0.2</code>. Inside it, a namespace <code>web</code> (<code>172.30.0.2</code>, port 80) sits behind the bridge <code>mydocker0</code> (<code>172.30.0.1</code>). Like a container with no <code>-p</code>, the web server is only reachable from inside. Another container is about to call <code>172.17.0.2:8080</code> — nothing is listening there yet.',
      init(h) {
        h.hideAll();
        setNat(null);
        setFlt(null);
        setTrace([
          { t: 'web: 172.30.0.2:80 — reachable inside only', c: 'base' },
          { t: 'host: 172.17.0.2 — nothing on :8080 yet', c: 'base' },
          { t: 'client: another container wants :8080', c: 'base' },
          { t: 'no rule → connection refused', c: 'muted' },
        ]);
        on('zHost', 'web', 'bridge', 'hoststack', 'client', 'lw', 'lh', 'lc');
      },
    });

    // 1 — DNAT rule
    s.step({
      name: '1 · DNAT: port 8080 → 172.30.0.2:80',
      dur: 6200,
      caption: '<b>First rule: DNAT traffic arriving for port 8080.</b> <code>PREROUTING</code> jumps anything addressed to a local address into a new chain <code>MYDOCKER</code>. Its rule matches TCP port 8080 arriving from outside <code>mydocker0</code> and rewrites the destination to <code>172.30.0.2:80</code>. The kernel then routes the packet out of <code>mydocker0</code> into the <code>web</code> namespace — the same DNAT idea as Lesson 4\'s router, and the same shape as Docker\'s <code>DOCKER</code> chain.',
      init(h) {
        h.hideAll();
        setNat([0, 1, 3, 4]);
        setFlt(null);
        setTrace([
          { t: 'client → 172.17.0.2:8080', c: 'base' },
          { t: 'PREROUTING → MYDOCKER', c: 'purple' },
          { t: 'DNAT dst := 172.30.0.2:80', c: 'purple', b: true },
          { t: 'routed out mydocker0 → web', c: 'good' },
        ]);
        on('client', 'hoststack', 'bridge', 'web', 'natp', 'lh', 'lw');
      },
      update(p, h) {
        h.pkt('pOut', ['client', 'hoststack'], run(p, 0.04, 0.3), 1 - seg(p, 0.32, 0.36));
        h.pkt('pIn', ['hoststack', 'bridge', 'web'], run(p, 0.36, 0.9));
      },
    });

    // 2 — reply, conntrack reverses
    s.step({
      name: 'The server answers — conntrack reverses the DNAT',
      dur: 6000,
      caption: '<b>The reply is translated back automatically.</b> The <code>web</code> server answers “hello from the web namespace” from <code>172.30.0.2:80</code>. The kernel\'s conntrack entry remembers the DNAT mapping, so on the way out it rewrites the source back to <code>172.17.0.2:8080</code>. The outside client never needs to know that a namespace at <code>172.30.0.2</code> exists.',
      init(h) {
        h.hideAll();
        setNat([4]);
        setFlt(null);
        setTrace([
          { t: 'web replies from 172.30.0.2:80', c: 'base' },
          { t: 'conntrack un-DNATs the reply', c: 'sky' },
          { t: 'src := 172.17.0.2:8080', c: 'sky', b: true },
          { t: 'client receives “hello from the web”', c: 'good' },
        ]);
        on('client', 'hoststack', 'bridge', 'web', 'natp', 'lh', 'lw', 'lc');
      },
      update(p, h) {
        h.pkt('pR1', ['web', 'bridge', 'hoststack'], run(p, 0.04, 0.46), 1 - seg(p, 0.48, 0.52));
        h.pkt('pR2', ['hoststack', 'client'], run(p, 0.54, 0.9));
      },
    });

    // 3 — localhost refused
    s.step({
      name: '2 · localhost skips PREROUTING → refused',
      dur: 5600,
      caption: '<b>But the host calling its own localhost:8080 fails.</b> Packets a machine generates itself never pass <code>PREROUTING</code> — they start at the routing decision after <code>OUTPUT</code>. So the DNAT rule is never consulted, the destination stays <code>127.0.0.1:8080</code>, nothing listens there, and <code>nc 127.0.0.1 8080</code> is refused. The fix is the <em>same</em> jump in the <code>OUTPUT</code> chain.',
      init(h) {
        h.hideAll();
        setNat([1]);
        setFlt(null);
        setTrace([
          { t: 'host: nc 127.0.0.1 8080', c: 'base' },
          { t: 'locally generated → starts at OUTPUT', c: 'warn' },
          { t: 'PREROUTING is skipped → no DNAT', c: 'bad' },
          { t: 'refused: nothing listens on host :8080', c: 'bad', b: true },
        ]);
        on('hoststack', 'natp', 'client');
      },
      update(p, h) {
        // the packet dies almost immediately: it is addressed to the host itself
        const q = run(p, 0.06, 0.3) * 0.28;
        h.pkt('pLocX', ['hoststack', 'bridge'], q, 1 - seg(p, 0.28, 0.46));
      },
    });

    // 4 — OUTPUT rule
    s.step({
      name: 'Add the rule to OUTPUT (+ route_localnet)',
      dur: 6600,
      caption: '<b>Add the same jump in <code>OUTPUT</code> — and two details.</b> Linux refuses to route packets with a <code>127.0.0.0/8</code> destination out of a non-loopback interface unless <code>net.ipv4.conf.all.route_localnet=1</code> is set; and the reply needs a <code>POSTROUTING MASQUERADE</code> for <code>127.0.0.0/8</code> leaving <code>mydocker0</code>. With those three lines, <code>nc 127.0.0.1 8080</code> prints <code>hello from the web namespace</code>. Real Docker either uses this OUTPUT rule or lets <code>docker-proxy</code> handle localhost.',
      init(h) {
        h.hideAll();
        setNat([2, 6, 7]);
        setFlt(null);
        setTrace([
          { t: 'iptables -t nat -A OUTPUT … -j MYDOCKER', c: 'accent' },
          { t: 'sysctl … route_localnet=1', c: 'base' },
          { t: 'POSTROUTING MASQ 127.0.0.0/8 → mydocker0', c: 'base' },
          { t: 'nc 127.0.0.1 8080 → hello from the web', c: 'good', b: true },
        ]);
        on('hoststack', 'bridge', 'web', 'natp', 'lh', 'lw');
      },
      update(p, h) {
        h.pkt('pLoc', ['hoststack', 'bridge', 'web'], run(p, 0.04, 0.44), 1 - seg(p, 0.45, 0.49));
        h.pkt('pLocR', ['web', 'bridge', 'hoststack'], run(p, 0.52, 0.96));
      },
    });

    // 5 — Docker's real rules
    s.step({
      name: 'Docker’s real firewall: filter, raw, docker-proxy',
      dur: 6800,
      caption: '<b>DNAT is only half of <code>-p</code>.</b> Docker also adds <em>filter</em> rules: forwarded traffic to the published container port is ACCEPTed; everything else trying to enter the bridge is DROPped (containers without <code>-p</code> are protected by this DROP, not by NAT alone). A <em>raw</em> rule drops spoofed packets addressed to a container IP that did not arrive through the bridge. And <code>docker-proxy</code>, a tiny userspace process, also listens on the host port. Your own firewall rules belong in <code>DOCKER-USER</code>, which Docker never touches.',
      init(h) {
        h.hideAll();
        setNat(null);
        setFlt([0, 1, 2, 3, 4, 5]);
        setTrace([
          { t: 'filter: only 172.30.0.2:80 ACCEPTed', c: 'base' },
          { t: 'everything else into mydocker0: DROP', c: 'base' },
          { t: 'raw: anti-spoofing DROP for 172.30.0.2', c: 'base' },
          { t: 'docker-proxy listens on host :8080 too', c: 'accent', b: true },
        ]);
        on('flt', 'bridge', 'hoststack', 'web', 'client');
      },
      update(p, h) {
        h.pkt('pOut', ['client', 'hoststack'], run(p, 0.05, 0.26), 1 - seg(p, 0.27, 0.31));
        h.pkt('pIn', ['hoststack', 'bridge', 'web'], run(p, 0.3, 0.62), 1 - seg(p, 0.64, 0.68));
      },
    });

    // 6 — full flow
    s.step({
      name: 'One -p = four pieces (whole flow)',
      dur: 7400,
      caption: '<b>Putting it together.</b> A packet to <code>172.17.0.2:8080</code> hits <code>PREROUTING</code>, jumps to <code>MYDOCKER</code> and is DNAT\'d to <code>172.30.0.2:80</code>; the <code>filter</code> table ACCEPTs the forwarded connection; the web namespace answers; conntrack rewrites the reply back to port 8080. Four pieces make one <code>-p 8080:80</code>: <strong>DNAT</strong> (PREROUTING + OUTPUT), a <strong>filter ACCEPT</strong>, a <strong>raw anti-spoofing rule</strong>, and <strong>docker-proxy</strong>. Kubernetes\' kube-proxy will reuse exactly this DNAT trick for Services (Lesson 15).',
      init(h) {
        h.hideAll();
        setNat([0, 1, 2, 3, 4, 6]);
        setFlt([0, 1, 2, 3, 4, 5]);
        setTrace([
          { t: '1  DNAT  PREROUTING + OUTPUT', c: 'purple' },
          { t: '2  filter ACCEPT for that port', c: 'accent' },
          { t: '3  raw anti-spoofing DROP', c: 'base' },
          { t: '4  docker-proxy userspace listener', c: 'warn' },
        ]);
        on('zHost', 'web', 'bridge', 'hoststack', 'client', 'lh', 'lw', 'lc', 'natp', 'flt');
      },
      update(p, h) {
        h.pkt('pOut', ['client', 'hoststack'], run(p, 0.04, 0.2), 1 - seg(p, 0.21, 0.24));
        h.pkt('pIn', ['hoststack', 'bridge', 'web'], run(p, 0.24, 0.48), 1 - seg(p, 0.5, 0.53));
        h.pkt('pR1', ['web', 'bridge', 'hoststack'], run(p, 0.56, 0.78), 1 - seg(p, 0.8, 0.83));
        h.pkt('pR2', ['hoststack', 'client'], run(p, 0.84, 0.98));
      },
    });

    return s;
  });
})();
