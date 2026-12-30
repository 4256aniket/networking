/* scenes-a.js — Lessons 1–4 (Part A: Fundamentals) */
(function () {
  'use strict';
  const { Stage, util } = window.GUIDE;
  const { seg, ease, easeOut, easeIn, lerp, clamp } = util;
  const run = (p, a, b, f) => (f || ease)(seg(p, a, b));

  /* ======================================================================
     Lesson 1 — IP addresses, subnets, routes & ports
     ====================================================================== */
  GUIDE.addScene(1, function (host) {
    const s = new Stage(host, { label: 'A container sending packets directly, via its gateway, to local ports and to loopback' });

    // ---- c1 (left zone) ----
    s.zone('z1', { x: 30, y: 28, w: 296, h: 488, tone: 'teal', label: 'container c1 · own stack', sub: 'netns' });
    s.node('c1', { x: 44, y: 64, w: 266, h: 78, kind: 'container', title: 'container c1', sub: 'eth0 · 172.17.0.2/16' });
    s.node('lo', { x: 44, y: 168, w: 126, h: 58, kind: 'container', icon: false, title: 'lo', sub: '127.0.0.1/8', titleSize: 13.5 });
    s.node('app', { x: 184, y: 168, w: 126, h: 58, kind: 'app', icon: false, title: 'web :8080', sub: 'LISTEN', titleSize: 13.5 });

    const rt = s.panel('rt', { x: 44, y: 236, w: 266, h: 116, title: 'route table', tag: 'ip route', tone: 'teal', lineH: 20.5 });
    const rt16 = [
      { t: 'default via 172.17.0.1', c: 'base' },
      { t: '172.17.0.0/16 dev eth0', c: 'base' },
      { t: '127.0.0.0/8 dev lo', c: 'base' },
    ];
    const rt24 = [
      { t: 'default via 172.17.0.1', c: 'base' },
      { t: '172.17.0.0/24 dev eth0', c: 'warn' },
      { t: '127.0.0.0/8 dev lo', c: 'base' },
    ];
    const cidrLines = [
      { t: '172.17.5.9 — a neighbour?', c: 'white', b: true },
      { t: '/16: net 172.17.0.0 → direct', c: 'good' },
      { t: '/24: net 172.17.5.0 → gateway', c: 'bad' },
      { t: '65,534 usable hosts in a /16', c: 'muted' },
    ];
    const cidr = s.panel('cidr', { x: 44, y: 360, w: 266, h: 140, title: 'subnet math', tag: 'CIDR', tone: 'sky', lineH: 21 });
    cidr.set(cidrLines);

    // waypoints: packets hop across the bridge below its label, and loop above lo/app
    const VIA = { at: 'bridge', dy: 46 };
    const LOOP_TOP = [[107, 155], [247, 155]];

    // ---- network ----
    s.node('bridge', { x: 424, y: 66, w: 240, h: 78, kind: 'bridge', title: 'docker0 bridge', sub: '172.17.0.1 · gateway' });
    s.node('cloud', { x: 752, y: 56, w: 212, h: 92, kind: 'cloud', title: 'the internet', sub: '8.8.8.8:443' });
    s.node('c2', { x: 534, y: 236, w: 196, h: 80, kind: 'container', title: 'container c2', sub: '172.17.0.3/16' });
    s.node('c3', { x: 768, y: 236, w: 196, h: 80, kind: 'container', title: 'container c3', sub: '172.17.0.4/16' });

    s.link('ll1', 'c1', 'lo', { tone: 'teal', dashed: true });
    s.link('ll2', 'lo', 'app', { tone: 'teal', dashed: true });
    s.link('l1', 'c1', 'bridge', { tone: 'base' });
    s.link('l2', 'bridge', 'c2', { tone: 'base' });
    s.link('l3', 'bridge', 'c3', { tone: 'base' });
    s.link('l4', 'bridge', 'cloud', { tone: 'base' });

    s.chip('p8080', 536, 330, 'web :8080 · listening', { tone: 'ok', fs: 11, w: 192 });
    s.chip('p9090', 536, 362, 'admin :9090 · nothing there', { tone: 'bad', fs: 11, w: 192 });

    const insp = s.panel('insp', { x: 424, y: 406, w: 540, h: 130, title: 'packet inspector', tag: 'what c1 decides', tone: 'teal', lineH: 20.5 });
    function showInsp(l1, l2, l3, hl) {
      insp.set([{ t: l1, c: 'white' }, { t: l2, c: 'muted' }, { t: l3, c: 'muted' }], typeof hl === 'number' ? { hl } : null);
    }

    s.packet('pk1', { label: '→ 172.17.0.3:8080', tone: 'request' });
    s.packet('pk2', { label: 'GET /', tone: 'request' });
    s.packet('pk2r', { label: '200 OK', tone: 'reply' });
    s.packet('pk3', { label: '→ .3:9090', tone: 'request' });
    s.packet('pk3r', { label: 'RST ← refused', tone: 'drop' });
    s.packet('pk4', { label: '→ 8.8.8.8:443', tone: 'request' });
    s.packet('pk4b', { label: '→ 8.8.8.8:443', tone: 'request' });
    s.packet('pk4r', { label: '← reply', tone: 'reply' });
    s.packet('pk4rb', { label: '← reply', tone: 'reply' });
    s.packet('pk5', { label: '→ 127.0.0.1:8080', tone: 'purple' });
    s.packet('pk5r', { label: 'hello', tone: 'reply' });

    const on = (...ids) => ids.forEach((x) => s.reg[x].classList.add('is-active'));

    // 0 — IP + subnet
    s.step({
      name: 'IP + subnet',
      dur: 4200,
      caption: '<b>Every container is a tiny machine with its own IP.</b> <code>c1</code> is <code>172.17.0.2/16</code>: the first 16 bits are the network (<code>172.17</code>), the rest identify the host (<code>0.2</code>). Anything from <code>172.17.0.0</code> to <code>172.17.255.254</code> is a direct neighbour. Its route table holds just three rules: the local subnet, loopback, and a default gateway for everything else.',
      init(h) {
        h.hideAll();
        rt.set(rt16, { hl: 1 });
        cidr.set(cidrLines);
        showInsp('IP 172.17.0.2 · subnet /16 · gateway 172.17.0.1', 'network 172.17.0.0 · usable hosts 172.17.0.1 – 172.17.255.254', 'a port picks the process; 0.0.0.0:8080 = all interfaces');
        on('c1', 'z1', 'app', 'lo');
      },
    });

    // 1 — same subnet: direct
    s.step({
      name: 'Same subnet → direct',
      dur: 4300,
      caption: '<b>Same subnet → send directly.</b> c1 compares the destination <code>172.17.0.3</code> with its own network <code>172.17.0.0/16</code>: it matches the directly-connected route. The frame leaves <code>eth0</code> and reaches c2 without the gateway <code>172.17.0.1</code> ever being consulted.',
      init(h) {
        h.hideAll();
        rt.set(rt16, { hl: 1 });
        showInsp('dst 172.17.0.3:8080   src 172.17.0.2:41234', 'lookup 172.17.0.3 → matches 172.17.0.0/16 → eth0', 'send directly to c2 (the bridge only switches at layer 2)');
        on('c1', 'c2', 'l1', 'l2', 'z1');
      },
      update(p, h) {
        h.pkt('pk1', ['c1', VIA, 'c2'], run(p, 0.06, 0.9));
      },
    });

    // 2 — port 8080 answers
    s.step({
      name: 'Port 8080: someone is listening',
      dur: 4600,
      caption: '<b>The IP gets the packet to c2; the port picks the program.</b> c2 has a socket in <code>LISTEN</code> state on <code>0.0.0.0:8080</code>, so its web app receives the request and sends a response. c1\'s source port <code>41234</code> was picked randomly from the <em>ephemeral</em> range so replies can find their way back.',
      init(h) {
        h.hideAll();
        rt.set(rt16, { hl: 1 });
        showInsp('dst 172.17.0.3:8080 → socket 0.0.0.0:8080 is listening', 'the web process accepts the connection → sends “200 OK”', 'two containers can both use :8080 because each has its own port space');
        on('c2', 'c1', 'l1', 'l2');
        h.active('p8080', true);
      },
      update(p, h) {
        h.active('p8080', true);
        h.pkt('pk2', ['c1', VIA, 'c2'], run(p, 0.05, 0.42));
        h.pkt('pk2r', ['c2', VIA, 'c1'], run(p, 0.52, 0.95));
      },
    });

    // 3 — port 9090 refused
    s.step({
      name: 'Port 9090: connection refused',
      dur: 5000,
      caption: '<b>Nothing listens on c2:9090, so the kernel answers with a TCP RST.</b> That is <code>Connection refused</code>: the IP was reachable, the port was not open. A <em>timeout</em> means something else — the packet was silently dropped on the way (a firewall, a missing route, a dead host). Telling those two apart is half of network debugging.',
      init(h) {
        h.hideAll();
        rt.set(rt16, { hl: 1 });
        showInsp('dst 172.17.0.3:9090 → no socket is listening on 9090', 'c2\'s kernel replies with TCP RST → “Connection refused”', 'timeout instead = dropped silently somewhere on the path');
        on('c2', 'c1', 'l1', 'l2');
        h.active('p9090', true);
      },
      update(p, h) {
        h.pkt('pk3', ['c1', VIA, 'c2'], run(p, 0.04, 0.42), 1 - seg(p, 0.42, 0.46));
        h.pkt('pk3r', ['c2', VIA, 'c1'], run(p, 0.48, 0.94));
      },
    });

    // 4 — off-subnet: default gateway
    s.step({
      name: 'Off-subnet → default gateway',
      dur: 5000,
      caption: '<b>Anywhere else → the default gateway.</b> <code>8.8.8.8</code> is not in <code>172.17.0.0/16</code> and no other route matches, so the <em>default</em> route wins. c1 sends the frame to the gateway <code>172.17.0.1</code> (the host\'s bridge); the gateway forwards it toward the internet and remembers the flow so replies get back to c1.',
      init(h) {
        h.hideAll();
        rt.set(rt16, { hl: 0 });
        showInsp('dst 8.8.8.8:443 → no local match → default route', 'gateway = 172.17.0.1 (the docker0 bridge on the host)', 'the gateway forwards it out; NAT on the host rewrites the source');
        on('c1', 'bridge', 'cloud', 'l1', 'l4');
      },
      update(p, h) {
        // leg 1: c1 hands the packet to the gateway; leg 2: the gateway forwards it
        h.pkt('pk4', ['c1', 'bridge'], run(p, 0.03, 0.3), 1 - seg(p, 0.3, 0.34));
        h.pkt('pk4b', ['bridge', 'cloud'], run(p, 0.36, 0.58), 1 - seg(p, 0.58, 0.62));
        h.pkt('pk4r', ['cloud', 'bridge'], run(p, 0.64, 0.8), 1 - seg(p, 0.8, 0.84));
        h.pkt('pk4rb', ['bridge', 'c1'], run(p, 0.84, 0.98));
      },
    });

    // 5 — loopback
    s.step({
      name: 'Loopback stays inside',
      dur: 4600,
      caption: '<b><code>127.0.0.1</code> never leaves the container.</b> The route table sends <code>127.0.0.0/8</code> to the loopback interface <code>lo</code>, so the packet goes from c1 straight to its own listener on :8080. On your laptop <code>localhost</code> means your laptop; inside c1 it means c1 — and from c2, <code>127.0.0.1</code> would mean c2, not c1.',
      init(h) {
        h.hideAll();
        rt.set(rt16, { hl: 2 });
        showInsp('dst 127.0.0.1:8080 → matches 127.0.0.0/8 → dev lo', 'stays inside c1\'s network stack — never touches eth0', 'each container has its own loopback: localhost means “this container”');
        on('c1', 'lo', 'app', 'll1', 'll2', 'z1');
      },
      update(p, h) {
        // travel in the corridor above lo/app so the pill never hides their labels
        h.pkt('pk5', ['c1', LOOP_TOP[0], LOOP_TOP[1], 'app'], run(p, 0.05, 0.6), 1 - seg(p, 0.6, 0.64));
        h.pkt('pk5r', ['app', LOOP_TOP[1], LOOP_TOP[0], 'c1'], run(p, 0.66, 0.96));
      },
    });

    // 6 — /16 vs /24
    s.step({
      name: '/16 vs /24: same address, different answer',
      dur: 5600,
      caption: '<b>Same address, different mask, different answer.</b> Is <code>172.17.5.9</code> a neighbour of c1? With <code>/16</code> the network is <code>172.17.0.0</code>, so yes — send direct. With <code>/24</code> c1 is in <code>172.17.0.0/24</code> while the target is in <code>172.17.5.0/24</code>, so no — it would leave through the gateway. c1\'s route table changes with it (right). The mask, not the address alone, decides.',
      init(h) {
        h.hideAll();
        rt.set(rt24, { hl: 0 });
        cidr.set(cidrLines, { hl: [1, 2] });
        showInsp('the subnet mask decides what “local” means', 'with /16: 172.17.5.9 is local → direct via eth0', 'with /24: 172.17.5.9 is remote → default via 172.17.0.1');
        on('c1', 'cidr', 'z1');
      },
    });

    return s;
  });

  /* ======================================================================
     Lesson 2 — Layers, packets & ARP
     ====================================================================== */
  GUIDE.addScene(2, function (host) {
    const s = new Stage(host, { label: 'Encapsulation layers, an ARP broadcast and reply, ping and a TCP handshake between two containers' });

    // ---- encapsulation strip (top) ----
    s.node('encEth', { x: 40, y: 22, w: 218, h: 64, kind: 'bridge', icon: false, title: 'Ethernet frame', sub: 'MAC addresses · L2', titleSize: 14 });
    s.node('encIp', { x: 272, y: 22, w: 218, h: 64, kind: 'router', icon: false, title: 'IP packet', sub: 'IP addresses · L3', titleSize: 14 });
    s.node('encTcp', { x: 504, y: 22, w: 218, h: 64, kind: 'pod', icon: false, title: 'TCP segment', sub: 'ports + seq · L4', titleSize: 14 });
    s.node('encApp', { x: 736, y: 22, w: 218, h: 64, kind: 'proxy', icon: false, title: 'HTTP data', sub: 'your request · L7', titleSize: 14 });
    s.text('plus1', 265, 60, '+', { anchor: 'middle', cls: 'ft-dim ft-bold ft-big' });
    s.text('plus2', 497, 60, '+', { anchor: 'middle', cls: 'ft-dim ft-bold ft-big' });
    s.text('plus3', 729, 60, '+', { anchor: 'middle', cls: 'ft-dim ft-bold ft-big' });
    s.text('encNote', 40, 110, 'encapsulation: each layer wraps the one above it', { cls: 'ft-mono ft-small ft-muted' });
    s.text('encNote2', 960, 110, 'a frame ⊃ a packet ⊃ a segment ⊃ your data', { anchor: 'end', cls: 'ft-mono ft-small ft-muted' });

    // ---- hosts ----
    s.node('hosta', { x: 40, y: 140, w: 200, h: 80, kind: 'container', title: 'hosta', sub: '172.18.0.3/16' });
    s.node('hostc', { x: 410, y: 144, w: 180, h: 72, kind: 'container', title: 'hostc', sub: '172.18.0.4/16' });
    s.node('hostb', { x: 760, y: 140, w: 200, h: 80, kind: 'container', title: 'hostb', sub: '172.18.0.2/16' });

    // ---- the L2 segment (a bus) ----
    s.link('dropA', 'hosta', [140, 330], { tone: 'sky' });
    s.link('dropC', 'hostc', [500, 330], { tone: 'sky' });
    s.link('dropB', 'hostb', [860, 330], { tone: 'sky' });
    s.link('bus', [70, 330], [930, 330], { tone: 'sky', width: 9, cls: 'bus' });
    s.text('busLabel', 500, 362, 'L2 segment  “l2”  —  one broadcast domain, one subnet 172.18.0.0/16', { anchor: 'middle', cls: 'ft-mono ft-small ft-muted' });

    // ---- panels ----
    const neigh = s.panel('neigh', { x: 40, y: 386, w: 404, h: 154, title: 'neighbour table on hosta', tag: 'ip neigh', tone: 'teal', lineH: 20.5 });
    const info = s.panel('info', { x: 540, y: 386, w: 420, h: 154, title: 'under the microscope', tag: 'L2 → L7', tone: 'sky', lineH: 20.5 });
    const EMPTY = [{ t: '(empty — hosta knows nobody\'s MAC yet)', c: 'muted' }];
    const CACHED = [
      { t: '172.18.0.2 dev eth0', c: 'base' },
      { t: 'lladdr 2a:22:2d:f8:ab:82 REACHABLE', c: 'accent' },
      { t: 'cached → no more broadcasts for hostb', c: 'muted' },
    ];
    function infoSet(a, b, c, hl) {
      info.set([{ t: a, c: 'white' }, { t: b, c: 'muted' }, { t: c, c: 'muted' }], typeof hl === 'number' ? { hl } : null);
    }

    // ---- packets ----
    s.packet('arpQ1', { label: 'ARP: who has 172.18.0.2?', tone: 'request' });
    s.packet('arpQ2', { label: 'ARP: who has 172.18.0.2?', tone: 'request' });
    s.packet('arpR', { label: '172.18.0.2 is at 2a:22:…', tone: 'reply' });
    s.packet('icmpQ', { label: 'ICMP echo request', tone: 'control' });
    s.packet('icmpR', { label: 'ICMP echo reply', tone: 'reply' });
    s.packet('syn', { label: 'SYN seq=1000', tone: 'request' });
    s.packet('synack', { label: 'SYN-ACK seq=5000 ack=1001', tone: 'reply' });
    s.packet('ack', { label: 'ACK ack=5001', tone: 'request' });
    s.packet('get', { label: 'GET / HTTP/1.1', tone: 'dns' });
    s.packet('ok', { label: 'HTTP/1.1 200 OK', tone: 'reply' });
    s.packet('fin', { label: 'FIN', tone: 'request' });
    s.packet('finack', { label: 'FIN-ACK', tone: 'reply' });

    const on = (...ids) => ids.forEach((x) => s.reg[x].classList.add('is-active'));
    const P = (a, x) => [a, [x, 330]];
    const toB = (x) => [x, 330];

    // 0 — layers
    s.step({
      name: 'Four layers, four kinds of address',
      dur: 5200,
      caption: '<b>Networking is a stack of layers.</b> Each layer adds its own header — that is <em>encapsulation</em>. An <span class="hi-teal">Ethernet frame</span> (MAC addresses, L2) carries an <span class="hi-amber">IP packet</span> (IP addresses, L3), which carries a <span class="hi-purple">TCP segment</span> (ports, L4), which carries your <span class="hi-amber">HTTP data</span> (L7). Watch the strip at the top light up the layer each step is about.',
      init(h) {
        h.hideAll();
        neigh.set(EMPTY);
        infoSet('Application (HTTP, DNS) → Transport (TCP/UDP)', 'Internet (IP, ICMP) → Link (Ethernet, MAC)', 'on the wire: frame ⊃ packet ⊃ segment ⊃ data');
        on('encEth', 'encIp', 'encTcp', 'encApp');
      },
    });

    // 1 — ARP request
    s.step({
      name: 'ARP request: “who has 172.18.0.2?”',
      dur: 5400,
      caption: '<b>ARP glues L3 to L2.</b> hosta knows hostb\'s IP, but not its MAC address. So it <em>broadcasts</em> an ARP request to <code>ff:ff:ff:ff:ff:ff</code>: every machine on the L2 segment receives it, and only the owner of <code>172.18.0.2</code> answers. Notice this is a link-layer conversation — the request itself has no IP header.',
      init(h) {
        h.hideAll();
        neigh.set(EMPTY);
        infoSet('“who has 172.18.0.2? tell 172.18.0.3”', 'destination MAC = ff:ff:ff:ff:ff:ff (broadcast)', 'every host on the segment gets a copy');
        on('encEth', 'hosta', 'hostb', 'hostc', 'bus', 'dropA', 'dropB', 'dropC');
      },
      update(p, h) {
        h.pkt('arpQ1', ['hosta', toB(140), toB(860), 'hostb'], run(p, 0.05, 0.66));
        h.pkt('arpQ2', ['hosta', toB(140), toB(500), 'hostc'], run(p, 0.05, 0.5), 1 - seg(p, 0.56, 0.66));
      },
    });

    // 2 — ARP reply + cache
    s.step({
      name: 'ARP reply: unicast + cache',
      dur: 4800,
      caption: '<b>The owner answers directly.</b> hostb sends a unicast ARP reply containing its MAC address. hosta stores the mapping in its <em>neighbour table</em> (<code>ip neigh</code>), so every later packet to <code>172.18.0.2</code> can be wrapped in a frame immediately — no more broadcasts until the entry expires.',
      init(h) {
        h.hideAll();
        neigh.set(CACHED, { hl: 1 });
        infoSet('“172.18.0.2 is at 2a:22:2d:f8:ab:82”', 'unicast reply — only hosta\'s MAC is addressed', 'hosta caches it → no ARP next time');
        on('encEth', 'hosta', 'hostb', 'bus', 'dropA', 'dropB', 'neigh');
      },
      update(p, h) {
        h.pkt('arpR', ['hostb', toB(860), toB(140), 'hosta'], run(p, 0.06, 0.8));
      },
    });

    // 3 — ICMP inside Ethernet
    s.step({
      name: 'Ping: an L3 packet inside an L2 frame',
      dur: 5000,
      caption: '<b>Now the real IP packet flows.</b> <code>ping</code> sends an ICMP echo request from <code>172.18.0.3</code> to <code>172.18.0.2</code>; hostb echoes it back. The IP packet (L3) is wrapped in an Ethernet frame whose destination MAC is hostb\'s — already known from the neighbour table, so no ARP is needed this time.',
      init(h) {
        h.hideAll();
        neigh.set(CACHED);
        infoSet('ICMP echo request: 172.18.0.3 → 172.18.0.2', 'wrapped in a frame addressed to hostb\'s MAC', 'neighbour table entry reused → no broadcast');
        on('encEth', 'encIp', 'hosta', 'hostb', 'bus', 'dropA', 'dropB');
      },
      update(p, h) {
        h.pkt('icmpQ', ['hosta', toB(140), toB(860), 'hostb'], run(p, 0.05, 0.44));
        h.pkt('icmpR', ['hostb', toB(860), toB(140), 'hosta'], run(p, 0.52, 0.95));
      },
    });

    // 4 — TCP handshake
    s.step({
      name: 'TCP 3-way handshake',
      dur: 5800,
      caption: '<b>Before any HTTP bytes flow, TCP opens a connection</b> with a three-way handshake: <code>SYN</code> → <code>SYN-ACK</code> → <code>ACK</code>. hosta picks a random <em>ephemeral</em> source port (say 48448) and connects to port 80. From now on the connection is identified by the 4-tuple <code>172.18.0.3:48448 ↔ 172.18.0.2:80</code>. UDP would skip all of this.',
      init(h) {
        h.hideAll();
        neigh.set(CACHED);
        infoSet('client 172.18.0.3:48448 → server 172.18.0.2:80', 'SYN → SYN-ACK → ACK, sequence numbers synced', 'connection = one 4-tuple, two directions');
        on('encTcp', 'encIp', 'hosta', 'hostb', 'bus', 'dropA', 'dropB');
      },
      update(p, h) {
        h.pkt('syn', ['hosta', toB(140), toB(860), 'hostb'], run(p, 0.04, 0.27));
        h.pkt('synack', ['hostb', toB(860), toB(140), 'hosta'], run(p, 0.33, 0.54));
        h.pkt('ack', ['hosta', toB(140), toB(860), 'hostb'], run(p, 0.6, 0.78));
      },
    });

    // 5 — HTTP
    s.step({
      name: 'HTTP: data inside the segment',
      dur: 5200,
      caption: '<b>The application talks over the established connection.</b> hosta sends <code>GET / HTTP/1.1</code> as TCP payload; nginx answers <code>HTTP/1.1 200 OK</code>. Each TCP segment is inside an IP packet, inside an Ethernet frame. In <code>tcpdump</code> you would see the port pair <code>.48448 &gt; .80</code> on every line.',
      init(h) {
        h.hideAll();
        neigh.set(CACHED);
        infoSet('GET / HTTP/1.1 → HTTP/1.1 200 OK (nginx)', 'L7 data rides inside L4 → L3 → L2', 'every layer re-adds its header around the data');
        on('encEth', 'encIp', 'encTcp', 'encApp', 'hosta', 'hostb', 'bus', 'dropA', 'dropB');
      },
      update(p, h) {
        h.pkt('get', ['hosta', toB(140), toB(860), 'hostb'], run(p, 0.05, 0.4));
        h.pkt('ok', ['hostb', toB(860), toB(140), 'hosta'], run(p, 0.5, 0.93), 1 - seg(p, 0.93, 0.97));
      },
    });

    // 6 — FIN + wrap-up
    s.step({
      name: 'Closing with FIN',
      dur: 5400,
      caption: '<b>Closing takes a FIN, and the reply is acknowledged.</b> That is the whole lifecycle you just watched: ARP (L2) learned a MAC, IP (L3) carried the packet, TCP (L4) opened, carried and closed the connection, and HTTP (L7) did the actual work. A Docker bridge is exactly one L2 segment like this one — which is why containers on the same user-defined network can ARP for each other.',
      init(h) {
        h.hideAll();
        neigh.set(CACHED);
        infoSet('tcpdump -e prints the MAC header too', 'ARP frames are broadcast; the rest are unicast', 'a Docker bridge network = one L2 segment');
        on('encEth', 'hosta', 'hostb', 'bus', 'dropA', 'dropB');
      },
      update(p, h) {
        h.pkt('fin', ['hosta', toB(140), toB(860), 'hostb'], run(p, 0.06, 0.4));
        h.pkt('finack', ['hostb', toB(860), toB(140), 'hosta'], run(p, 0.5, 0.9));
      },
    });

    return s;
  });

  /* ======================================================================
     Lesson 3 — DNS
     ====================================================================== */
  GUIDE.addScene(3, function (host) {
    const s = new Stage(host, { label: 'A container resolving names with /etc/hosts, Docker embedded DNS at 127.0.0.11 and upstream DNS' });

    // ---- app's zone ----
    s.zone('zApp', { x: 30, y: 30, w: 272, h: 486, tone: 'teal', label: 'container app', sub: 'netns' });
    s.node('app', { x: 44, y: 64, w: 244, h: 64, kind: 'app', title: 'app process', sub: 'getaddrinfo(“websrv”)' });
    s.node('stub', { x: 44, y: 140, w: 244, h: 56, kind: 'container', icon: false, title: 'stub resolver', sub: 'libc · reads hosts + resolv.conf', titleSize: 13.5 });
    const resolv = s.panel('resolv', { x: 44, y: 208, w: 244, h: 140, title: '/etc/resolv.conf', tag: 'who to ask', tone: 'teal', lineH: 20.5 });
    const hosts = s.panel('hosts', { x: 44, y: 360, w: 244, h: 96, title: '/etc/hosts', tag: 'checked first', tone: 'purple', lineH: 20.5 });
    const resBase = [
      { t: 'nameserver 127.0.0.11', c: 'accent' },
      { t: 'options timeout:2 attempts:3', c: 'muted' },
      { t: 'options ndots:0', c: 'muted' },
    ];
    const resSearch = [
      { t: 'nameserver 127.0.0.11', c: 'accent' },
      { t: 'search corp.example', c: 'purple' },
      { t: 'options timeout:2 attempts:3', c: 'muted' },
      { t: 'options ndots:0', c: 'warn' },
    ];
    const hostsLines = [{ t: '127.0.0.1  localhost', c: 'base' }, { t: '10.9.9.9   api.internal', c: 'base' }];
    resolv.set(resBase);
    hosts.set(hostsLines);
    const searchChip = s.chip('searchChip', 44, 472, 'search corp.example', { tone: 'purple', w: 244 });

    // ---- DNS servers ----
    s.node('dns', { x: 380, y: 88, w: 240, h: 88, kind: 'dns', title: 'Docker embedded DNS', sub: '127.0.0.11:53', titleSize: 13.5, subSize: 11 });
    s.node('up', { x: 740, y: 86, w: 220, h: 88, kind: 'cloud', title: 'upstream DNS', sub: 'host’s resolvers', titleSize: 14 });
    s.link('lAppStub', 'app', 'stub', { tone: 'teal' });
    s.link('lStubDns', 'stub', 'dns', { tone: 'base', label: 'UDP 53' });
    s.link('lDnsUp', 'dns', 'up', { tone: 'base' });

    const recLines = [
      { t: 'websrv     A  172.18.0.2', c: 'base' },
      { t: 'database   A  172.18.0.3', c: 'base' },
      { t: 'api        A  172.18.0.3', c: 'base' },
      { t: 'api        A  172.18.0.4', c: 'base' },
      { t: 'api        A  172.18.0.2', c: 'base' },
    ];
    const records = s.panel('records', { x: 356, y: 208, w: 300, h: 184, title: 'Docker DNS zone', tag: 'names on “l2”', tone: 'purple', lineH: 20.5 });
    function rec(hl) {
      records.set(recLines.map((r, i) => (Array.isArray(hl) ? hl.includes(i) : hl === i) ? { t: r.t, c: 'purple', b: true } : r), typeof hl === 'number' ? { hl, hlCls: 'hl-purple' } : null);
    }
    const term = s.panel('term', { x: 680, y: 208, w: 280, h: 250, title: 'terminal', tag: 'inside app', tone: 'sky', lineH: 21 });
    function termSet(lines) {
      term.set(lines.map((ln) => typeof ln === 'string' ? (ln.startsWith('$') ? { t: ln, c: 'accent' } : { t: ln, c: 'base' }) : ln));
    }
    s.text('dnsTypes1', 680, 486, 'A = IPv4 · AAAA = IPv6 · CNAME = alias', { cls: 'ft-mono ft-small ft-muted' });
    s.text('dnsTypes2', 680, 506, 'SRV = host + port · PTR = reverse lookup', { cls: 'ft-mono ft-small ft-muted' });
    s.text('dnsTypes3', 680, 526, 'every answer carries a TTL (seconds to cache)', { cls: 'ft-mono ft-small ft-dim' });

    // ---- packets ----
    s.packet('pHostQ', { label: 'api.internal ?', tone: 'request' });
    s.packet('pHostR', { label: '10.9.9.9 · local', tone: 'reply' });
    s.packet('q1', { label: 'websrv ? A', tone: 'dns' });
    s.packet('r1', { label: 'A 172.18.0.2 · TTL 600', tone: 'reply' });
    s.packet('q2', { label: 'database ? A', tone: 'dns' });
    s.packet('r2', { label: 'A 172.18.0.3', tone: 'reply' });
    s.packet('q3', { label: 'api ? A', tone: 'dns' });
    s.packet('r3a', { label: 'A 172.18.0.2', tone: 'reply' });
    s.packet('r3b', { label: 'A 172.18.0.3', tone: 'reply' });
    s.packet('r3c', { label: 'A 172.18.0.4', tone: 'reply' });
    s.packet('q4', { label: 'nosuchthing ? A', tone: 'dns' });
    s.packet('r4', { label: 'NXDOMAIN', tone: 'drop' });
    s.packet('q5', { label: 'example.com ?', tone: 'dns' });
    s.packet('q5b', { label: 'example.com ?', tone: 'dns' });
    s.packet('r5b', { label: 'A 93.184.216.34', tone: 'reply' });
    s.packet('r5', { label: 'A 93.184.216.34', tone: 'reply' });

    const on = (...ids) => ids.forEach((x) => s.reg[x].classList.add('is-active'));

    // 0 — the cast
    s.step({
      name: 'The cast: app → stub resolver → DNS',
      dur: 5000,
      caption: '<b>DNS turns names into IP addresses.</b> Every lookup goes <em>app → stub resolver → DNS server → answer</em>. The stub resolver is libc: it reads <code>/etc/hosts</code> first, then asks the <code>nameserver</code> from <code>/etc/resolv.conf</code>. On a user-defined Docker network that nameserver is <code>127.0.0.11</code> — Docker\'s embedded DNS, sitting inside your container\'s namespace.',
      init(h) {
        h.hideAll();
        h.show('searchChip', false);
        resolv.set(resBase);
        hosts.set(hostsLines);
        rec(null);
        termSet(['$ curl http://websrv', '  needs an IP for “websrv” first', '  app → stub resolver → DNS → answer']);
        on('app', 'stub', 'dns', 'zApp');
      },
    });

    // 1 — /etc/hosts first
    s.step({
      name: '/etc/hosts wins, no DNS needed',
      dur: 4800,
      caption: '<b>The stub resolver checks <code>/etc/hosts</code> before sending any query.</b> A line like <code>10.9.9.9 api.internal</code> (added with <code>docker run --add-host api.internal:10.9.9.9</code>) is answered locally in microseconds. No packet ever reaches a DNS server — which also means the answer is frozen until the container restarts.',
      init(h) {
        h.hideAll();
        h.show('searchChip', false);
        resolv.set(resBase);
        hosts.set(hostsLines.map((l, i) => i === 1 ? { t: l.t, c: 'purple', b: true } : l), { hl: 1, hlCls: 'hl-purple' });
        rec(null);
        termSet(['$ getent hosts api.internal', '10.9.9.9    api.internal', '# /etc/hosts — no DNS needed']);
        on('app', 'stub', 'hosts', 'zApp');
      },
      update(p, h) {
        h.pkt('pHostQ', ['app', 'stub'], run(p, 0.06, 0.4), 1 - seg(p, 0.4, 0.46));
        h.pkt('pHostR', ['stub', 'app'], run(p, 0.5, 0.86));
      },
    });

    // 2 — embedded DNS: websrv
    s.step({
      name: 'Container name → A record (websrv)',
      dur: 5400,
      caption: '<b>Not in <code>/etc/hosts</code>? Ask <code>127.0.0.11</code>.</b> Docker\'s embedded DNS knows the container names, network aliases and service names on the networks this container is attached to. <code>websrv</code> resolves to a single <code>A</code> record, <code>172.18.0.2</code>, with a TTL of 600 seconds — the client may cache it for 10 minutes.',
      init(h) {
        h.hideAll();
        h.show('searchChip', false);
        resolv.set(resBase);
        hosts.set(hostsLines);
        rec(0);
        termSet(['$ dig +short websrv', '172.18.0.2', '$ dig +noall +answer websrv', 'websrv. 600 IN A 172.18.0.2']);
        on('app', 'stub', 'dns', 'lStubDns');
      },
      update(p, h) {
        h.pkt('q1', ['stub', 'dns'], run(p, 0.04, 0.36), 1 - seg(p, 0.36, 0.4));
        h.pkt('r1', ['dns', 'stub'], run(p, 0.44, 0.9));
      },
    });

    // 3 — alias
    s.step({
      name: 'Network alias → A record (database)',
      dur: 5000,
      caption: '<b>Aliases give a container extra names.</b> <code>dbsrv</code> was started with <code>--network-alias database</code>, so the embedded DNS answers <code>database</code> with <code>dbsrv</code>\'s IP, <code>172.18.0.3</code>. Both names work: one is the container name, the other a DNS alias valid on the networks where it was attached.',
      init(h) {
        h.hideAll();
        h.show('searchChip', false);
        resolv.set(resBase);
        hosts.set(hostsLines);
        rec(1);
        termSet(['$ dig +short database', '172.18.0.3', '# dbsrv was started with', '#   --network-alias database']);
        on('app', 'stub', 'dns', 'lStubDns');
      },
      update(p, h) {
        h.pkt('q2', ['stub', 'dns'], run(p, 0.04, 0.36), 1 - seg(p, 0.36, 0.4));
        h.pkt('r2', ['dns', 'stub'], run(p, 0.44, 0.9));
      },
    });

    // 4 — many A records
    s.step({
      name: 'One name, several A records (api)',
      dur: 5600,
      caption: '<b>Several containers can share one alias.</b> Three containers named <code>api1</code>, <code>api2</code>, <code>api3</code> all carry the alias <code>api</code>, so one DNS query returns three A records. That is DNS round-robin — “poor man\'s load balancing”: clients usually just take the first address, and TTL caching keeps them stuck on it. Kubernetes Services solve this properly with one stable virtual IP (Lesson 15).',
      init(h) {
        h.hideAll();
        h.show('searchChip', false);
        resolv.set(resBase);
        hosts.set(hostsLines);
        rec([2, 3, 4]);
        termSet(['$ dig +short api', '172.18.0.3', '172.18.0.4', '172.18.0.2', '# three containers, one name']);
        on('app', 'stub', 'dns', 'lStubDns', 'records');
      },
      update(p, h) {
        h.pkt('q3', ['stub', 'dns'], run(p, 0.04, 0.3), 1 - seg(p, 0.3, 0.34));
        h.pkt('r3a', ['dns', 'stub'], run(p, 0.38, 0.62));
        h.pkt('r3b', ['dns', 'stub'], run(p, 0.5, 0.74));
        h.pkt('r3c', ['dns', 'stub'], run(p, 0.62, 0.88));
      },
    });

    // 5 — NXDOMAIN
    s.step({
      name: 'Unknown name → NXDOMAIN',
      dur: 5000,
      caption: '<b>No such name anywhere → <code>NXDOMAIN</code>.</b> Docker\'s DNS has no record for <code>nosuchthing</code> and the upstream can\'t resolve it either, so it answers “this name does not exist”. The app surfaces that as <code>bad address</code> or <code>Name or service not known</code> — very different from “connection refused”, which means the name resolved fine but nothing listened.',
      init(h) {
        h.hideAll();
        h.show('searchChip', false);
        resolv.set(resBase);
        hosts.set(hostsLines);
        rec(null);
        termSet(['$ dig +short nosuchthing', ';; status: NXDOMAIN', '# name does not exist', '→ ping: bad address \'nosuchthing\'']);
        on('app', 'stub', 'dns', 'lStubDns');
      },
      update(p, h) {
        h.pkt('q4', ['stub', 'dns'], run(p, 0.04, 0.38), 1 - seg(p, 0.38, 0.42));
        h.pkt('r4', ['dns', 'stub'], run(p, 0.46, 0.9));
      },
    });

    // 6 — upstream
    s.step({
      name: 'Anything else → forward upstream',
      dur: 6000,
      caption: '<b>Docker\'s DNS only knows local names; the rest is forwarded.</b> A query for <code>example.com</code> goes to the embedded DNS, which forwards it to the host\'s upstream resolvers, then relays the answer back. The embedded DNS caches it for the TTL, so the next container asking the same question is answered instantly.',
      init(h) {
        h.hideAll();
        h.show('searchChip', false);
        resolv.set(resBase);
        hosts.set(hostsLines);
        rec(null);
        termSet(['$ dig +short example.com', '93.184.216.34', '# not a local name: forwarded', '# to the host’s upstream DNS']);
        on('app', 'stub', 'dns', 'up', 'lStubDns', 'lDnsUp');
      },
      update(p, h) {
        h.pkt('q5', ['stub', 'dns'], run(p, 0.04, 0.22), 1 - seg(p, 0.22, 0.26));
        h.pkt('q5b', ['dns', 'up'], run(p, 0.28, 0.48), 1 - seg(p, 0.48, 0.52));
        h.pkt('r5b', ['up', 'dns'], run(p, 0.56, 0.74), 1 - seg(p, 0.74, 0.78));
        h.pkt('r5', ['dns', 'stub'], run(p, 0.8, 0.97));
      },
    });

    // 7 — search + ndots
    s.step({
      name: 'resolv.conf knobs: search and ndots',
      dur: 5800,
      caption: '<b><code>search</code> appends suffixes; <code>ndots</code> decides when.</b> With <code>--dns-search corp.example</code>, asking for <code>db</code> can become a query for <code>db.corp.example</code>. Because Docker sets <code>ndots:0</code>, the bare name <code>db.</code> is tried first, then the suffix is appended. Kubernetes flips this with <code>ndots:5</code> (Lesson 16). <code>--dns 1.1.1.1</code> replaces <code>127.0.0.11</code> entirely — and local container names stop resolving.',
      init(h) {
        h.hideAll();
        resolv.set(resSearch, { hl: [1, 3], hlCls: 'hl-purple' });
        hosts.set(hostsLines);
        rec(null);
        termSet(['$ getent hosts db  (search list)', '1. “db.” → NXDOMAIN (ndots:0 first)', '2. “db.corp.example.” → answer', '# with ndots:1 the order flips']);
        h.show('searchChip', true);
        on('app', 'stub', 'dns', 'resolv', 'searchChip');
      },
    });

    return s;
  });

  /* ======================================================================
     Lesson 4 — NAT & firewalls
     ====================================================================== */
  GUIDE.addScene(4, function (host) {
    const s = new Stage(host, { label: 'A laptop behind a NAT router: a lost reply without NAT, masquerade with conntrack, and DNAT port forwarding' });

    // ---- zones ----
    s.zone('zLan', { x: 20, y: 28, w: 216, h: 190, tone: 'teal', label: 'LAN', sub: '10.0.0.0/24' });
    s.zone('zWan', { x: 764, y: 28, w: 216, h: 190, tone: 'amber', label: 'WAN', sub: '198.51.100.0/24' });

    // ---- machines ----
    s.node('laptop', { x: 36, y: 72, w: 184, h: 78, kind: 'host', title: 'laptop', sub: '10.0.0.2' });
    s.node('router', { x: 372, y: 48, w: 256, h: 104, kind: 'router', title: 'router', sub: 'lan0 · 10.0.0.1', sub2: 'wan0 · 198.51.100.1', titleSize: 14.5, subSize: 11, sub2Size: 11 });
    s.node('server', { x: 780, y: 72, w: 184, h: 78, kind: 'host', title: 'server', sub: '198.51.100.10' });

    s.link('lLan', 'laptop', 'router', { tone: 'teal' });
    s.link('lWan', 'router', 'server', { tone: 'amber' });
    s.text('labLan', 296, 146, 'lan', { anchor: 'middle', cls: 'ft-mono ft-small ft-muted' });
    s.text('labWan', 704, 146, 'wan', { anchor: 'middle', cls: 'ft-mono ft-small ft-muted' });

    s.chip('laptopWeb', 46, 160, 'web :80 waits for DNAT', { tone: 'muted', fs: 10.5, w: 164 });

    // translation status chip under the router
    const xlat = s.chip('xlat', 360, 168, 'no translation', { tone: 'info', fs: 11.5, w: 280 });

    // ---- panels ----
    const log = s.panel('log', { x: 24, y: 232, w: 286, h: 156, title: 'what happens', tag: 'trace', tone: 'teal', lineH: 20.5 });
    const ct = s.panel('ct', { x: 326, y: 232, w: 368, h: 156, title: 'conntrack', tag: 'router', tone: 'sky', lineH: 19.5 });
    const rules = s.panel('rules', { x: 712, y: 232, w: 268, h: 156, title: 'iptables -t nat', tag: 'router', tone: 'purple', lineH: 19 });

    const nfLines = [
      { t: 'in ─► PREROUTING (nat: DNAT) ─► route ─┬─► INPUT (filter) ─► local process', c: 'base' },
      { t: '                                       └─► FORWARD (filter) ─► POSTROUTING (nat: SNAT) ─► out', c: 'base' },
      { t: 'local process ─► OUTPUT (filter) ─► POSTROUTING (nat: SNAT) ─► out', c: 'base' },
      { t: 'block containers → 10.0.0.0/8 : FORWARD chain in the filter table (Docker: the DOCKER-USER chain)', c: 'muted' },
    ];
    const nf = s.panel('nf', { x: 24, y: 402, w: 956, h: 140, title: 'netfilter: packets walk a fixed path through the chains', tag: 'tables & chains', tone: 'purple', lineH: 22 });
    nf.set(nfLines);

    const RULES = [
      { t: '-A POSTROUTING -s 10.0.0.0/24', c: 'base' },
      { t: '   -o wan0 -j MASQUERADE', c: 'base' },
      { t: '-A PREROUTING -i wan0 -p tcp', c: 'base' },
      { t: '   --dport 8080 -j DNAT', c: 'base' },
      { t: '   --to-destination 10.0.0.2:80', c: 'base' },
    ];
    function setRules(hl) {
      rules.set(RULES.map((r, i) => (hl || []).indexOf(i) !== -1 ? { t: r.t, c: 'purple', b: true } : r), hl ? { hl, hlCls: 'hl-purple' } : null);
    }
    setRules(null);

    const CT_EMPTY = [{ t: '(empty)', c: 'muted' }];
    const CT_SNAT = [
      { t: 'tcp 6 119 TIME_WAIT', c: 'muted' },
      { t: 'orig  src=10.0.0.2 dst=198.51.100.10', c: 'base' },
      { t: '      sport=42046 dport=9000', c: 'base' },
      { t: 'reply src=198.51.100.10 dst=198.51.100.1', c: 'accent' },
      { t: '      sport=9000 dport=42046 [ASSURED]', c: 'accent' },
    ];
    const CT_DNAT = [
      { t: 'tcp 6 118 ESTABLISHED', c: 'muted' },
      { t: 'orig  src=198.51.100.10 dst=198.51.100.1', c: 'base' },
      { t: '      sport=51234 dport=8080', c: 'base' },
      { t: ' xlat dst=10.0.0.2 dport=80', c: 'purple' },
      { t: 'reply src=10.0.0.2 dst=198.51.100.10', c: 'accent' },
    ];
    ct.set(CT_EMPTY);

    function setLog(lines) { log.set(lines.map((l) => (typeof l === 'string' ? { t: l, c: 'base' } : l))); }
    function setNF(hl) { nf.set(nfLines, hl ? { hl, hlCls: 'hl-purple' } : null); }

    // ---- packets ----
    s.packet('p1', { label: 'SYN → 198.51.100.10:9000', tone: 'request' });
    s.packet('pBack', { label: 'reply → 10.0.0.2 ?', tone: 'drop' });
    s.packet('pS1', { label: 'SYN src 10.0.0.2', tone: 'request' });
    s.packet('pS2', { label: 'SYN src 198.51.100.1', tone: 'control' });
    s.packet('pS3', { label: 'SYN-ACK → 198.51.100.1', tone: 'reply' });
    s.packet('pS4', { label: 'SYN-ACK → 10.0.0.2', tone: 'reply' });
    s.packet('pD1', { label: '→ 198.51.100.1:8080', tone: 'request' });
    s.packet('pD2', { label: '→ 10.0.0.2:80', tone: 'control' });
    s.packet('pD3', { label: 'hello from the laptop', tone: 'reply' });
    s.packet('pD4', { label: 'hello (from :8080)', tone: 'reply' });

    const on = (...ids) => ids.forEach((x) => s.reg[x].classList.add('is-active'));
    const ALL = ['laptop', 'router', 'server', 'lLan', 'lWan', 'zLan', 'zWan'];

    // 0 — the cast
    s.step({
      name: 'Three machines, one problem',
      dur: 4600,
      caption: '<b>Three machines, two cables.</b> The <span class="hi-teal">laptop 10.0.0.2</span> is on a private LAN; the <span class="hi-amber">server 198.51.100.10</span> is “the internet”. The router sits in both worlds: <code>lan0 10.0.0.1</code> faces the laptop, <code>wan0 198.51.100.1</code> faces the server. Watch what happens when the laptop tries to reach the server — with no NAT first.',
      init(h) {
        h.hideAll();
        setLog([{ t: 'laptop 10.0.0.2 — LAN', c: 'base' }, { t: 'router 10.0.0.1 | 198.51.100.1', c: 'base' }, { t: 'server 198.51.100.10 — WAN', c: 'base' }]);
        ct.set(CT_EMPTY);
        setRules(null);
        setNF(null);
        xlat.set('no translation');
        on(...ALL, 'laptopWeb');
      },
    });

    // 1 — no NAT: reply lost
    s.step({
      name: 'Without NAT the reply is lost',
      dur: 5400,
      caption: '<b>No NAT → no answer.</b> The SYN reaches the server, but the server replies to destination <code>10.0.0.2</code> — a private address it has no route to. The reply is lost, and the laptop\'s connection just times out. This is why private addresses need translation to talk to the outside world.',
      init(h) {
        h.hideAll();
        setLog([{ t: 'laptop → 198.51.100.10:9000', c: 'base' }, { t: 'server replies to 10.0.0.2 …', c: 'base' }, { t: '✕ no route back → timeout', c: 'bad', b: true }]);
        ct.set(CT_EMPTY);
        setRules(null);
        setNF([1]);
        xlat.set('no translation');
        on(...ALL, 'nf');
      },
      update(p, h) {
        h.pkt('p1', ['laptop', 'router', 'server'], run(p, 0.04, 0.44), 1 - seg(p, 0.44, 0.48));
        h.pkt('pBack', ['server', 'router'], run(p, 0.52, 0.8), 1 - seg(p, 0.76, 0.86));
      },
    });

    // 2 — SNAT / masquerade
    s.step({
      name: 'SNAT: masquerade on the way out',
      dur: 6200,
      caption: '<b>Masquerade rewrites the source.</b> The rule <code>-A POSTROUTING -s 10.0.0.0/24 -o wan0 -j MASQUERADE</code> replaces <code>10.0.0.2</code> with the router\'s WAN address <code>198.51.100.1</code> as the packet leaves <code>wan0</code>. Now the server replies to the router — which knows from conntrack whose connection it was, and hands it back to <code>10.0.0.2</code>.',
      init(h) {
        h.hideAll();
        setLog([{ t: 'SYN  src 10.0.0.2 → router', c: 'base' }, { t: 'POSTROUTING: src := 198.51.100.1', c: 'good' }, { t: 'server sees 198.51.100.1', c: 'good', b: true }, { t: 'reply → router → 10.0.0.2', c: 'base' }]);
        ct.set(CT_EMPTY);
        setRules([0, 1]);
        setNF([1]);
        xlat.set('SNAT  10.0.0.2  →  198.51.100.1');
        on(...ALL, 'rules', 'nf');
      },
      update(p, h) {
        h.pkt('pS1', ['laptop', 'router'], run(p, 0.04, 0.26), 1 - seg(p, 0.26, 0.3));
        h.pkt('pS2', ['router', 'server'], run(p, 0.3, 0.5), 1 - seg(p, 0.5, 0.54));
        h.pkt('pS3', ['server', 'router'], run(p, 0.58, 0.76), 1 - seg(p, 0.76, 0.8));
        h.pkt('pS4', ['router', 'laptop'], run(p, 0.8, 0.96));
      },
    });

    // 3 — conntrack
    s.step({
      name: 'conntrack remembers so replies find their way back',
      dur: 6000,
      caption: '<b>conntrack is the memory of NAT.</b> Every translated connection gets two halves: the original tuple and the expected reply tuple. When a packet from the server arrives for <code>198.51.100.1:42046</code>, it matches the reply half, so the router rewrites the destination back to <code>10.0.0.2:42046</code> automatically — no extra rule needed. That is why NAT works only for connections started from inside (or DNAT rules you wrote).',
      init(h) {
        h.hideAll();
        setLog([{ t: 'entry has two halves:', c: 'base' }, { t: 'orig  = laptop → server', c: 'base' }, { t: 'reply = server → router', c: 'accent', b: true }, { t: 'reply matched → dst := 10.0.0.2', c: 'good' }]);
        ct.set(CT_SNAT, { hl: [3, 4], hlCls: 'hl-sky' });
        setRules([0, 1]);
        setNF([1]);
        xlat.set('SNAT  10.0.0.2  ↔  198.51.100.1');
        on('router', 'server', 'laptop', 'ct', 'zWan');
      },
      update(p, h) {
        h.pkt('pS3', ['server', 'router'], run(p, 0.04, 0.32), 1 - seg(p, 0.32, 0.36));
        h.pkt('pS4', ['router', 'laptop'], run(p, 0.46, 0.86));
      },
    });

    // 4 — DNAT port forward
    s.step({
      name: 'DNAT: port-forwarding router:8080 → laptop:80',
      dur: 6400,
      caption: '<b>DNAT lets the outside in.</b> An outside client — here the WAN server — connects to <code>198.51.100.1:8080</code>. The <code>PREROUTING</code> rule matches the port and rewrites the destination to <code>10.0.0.2:80</code>, so the packet is routed to the laptop. The laptop\'s web server answers, and conntrack reverses the translation, so the outside sees a reply from <code>198.51.100.1:8080</code>. This is exactly what <code>docker run -p 8080:80</code> does on your host.',
      init(h) {
        h.hideAll();
        setLog([{ t: 'client → 198.51.100.1:8080', c: 'base' }, { t: 'PREROUTING: dst := 10.0.0.2:80', c: 'purple', b: true }, { t: 'laptop :80 answers', c: 'base' }, { t: 'hello from the laptop web server', c: 'good' }]);
        ct.set(CT_DNAT, { hl: [3], hlCls: 'hl-purple' });
        setRules([2, 3, 4]);
        setNF([0, 1]);
        xlat.set('DNAT  :8080  →  10.0.0.2:80');
        on(...ALL, 'laptopWeb', 'rules', 'nf', 'ct');
      },
      update(p, h) {
        h.pkt('pD1', ['server', 'router'], run(p, 0.04, 0.26), 1 - seg(p, 0.26, 0.3));
        h.pkt('pD2', ['router', 'laptop'], run(p, 0.3, 0.5), 1 - seg(p, 0.5, 0.54));
        h.pkt('pD3', ['laptop', 'router'], run(p, 0.6, 0.74), 1 - seg(p, 0.74, 0.78));
        h.pkt('pD4', ['router', 'server'], run(p, 0.8, 0.96));
      },
    });

    // 5 — the whole picture
    s.step({
      name: 'The whole picture: two rules, one table',
      dur: 6400,
      caption: '<b>All of NAT is two rules and one table.</b> One <code>PREROUTING</code> DNAT rule for inbound port forwarding and one <code>POSTROUTING</code> MASQUERADE rule for outbound access; <code>conntrack</code> fills in everything else. Docker\'s host has the very same rule — <code>-A POSTROUTING -s 172.17.0.0/16 ! -o docker0 -j MASQUERADE</code> — which is how containers reach the internet.',
      init(h) {
        h.hideAll();
        setLog([{ t: 'outbound: MASQUERADE', c: 'good' }, { t: 'inbound : DNAT (port forward)', c: 'purple', b: true }, { t: 'both rely on conntrack', c: 'sky' }, { t: 'Docker: -s 172.17.0.0/16 MASQUERADE', c: 'muted', size: 10.5 }]);
        ct.set(CT_SNAT, { hl: [1, 3], hlCls: 'hl-sky' });
        setRules([0, 1, 2, 3, 4]);
        setNF([0, 1, 2]);
        xlat.set('SNAT outbound  ·  DNAT inbound');
        on(...ALL, 'rules', 'ct', 'nf', 'laptopWeb');
      },
    });

    // 6 — netfilter
    s.step({
      name: 'netfilter: tables, chains and where to block',
      dur: 6400,
      caption: '<b>Everything happens in netfilter.</b> Incoming packets hit <code>PREROUTING</code> (nat: DNAT) → routing decision → either <code>INPUT</code> (for this machine) or <code>FORWARD</code> (filter) → <code>POSTROUTING</code> (nat: SNAT). Locally generated traffic starts at <code>OUTPUT</code>. To block containers from reaching <code>10.0.0.0/8</code>, a rule goes in the <code>FORWARD</code> chain of the <code>filter</code> table — in Docker, the <code>DOCKER-USER</code> chain.',
      init(h) {
        h.hideAll();
        setLog([{ t: 'in  → PREROUTING → route', c: 'base' }, { t: '    → INPUT | FORWARD', c: 'base' }, { t: '    → POSTROUTING → out', c: 'base' }, { t: 'block 10.0.0.0/8: FORWARD (filter)', c: 'warn', b: true }]);
        ct.set(CT_EMPTY);
        setRules(null);
        setNF([0, 1, 2, 3]);
        xlat.set('nat table = addresses · filter = allow/drop');
        on('router', 'nf', 'laptop', 'server');
      },
    });

    return s;
  });
})();
