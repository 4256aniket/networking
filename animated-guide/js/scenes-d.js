/* scenes-d.js — Lessons 12–19 (Part D: Kubernetes networking) */
(function () {
  'use strict';
  const { Stage, util } = window.GUIDE;
  const { seg, ease, easeOut, easeIn, lerp, clamp } = util;
  const run = (p, a, b, f) => (f || ease)(seg(p, a, b));

  /* ======================================================================
     Lesson 12 — The Kubernetes network model
     ====================================================================== */
  GUIDE.addScene(12, function (host) {
    const s = new Stage(host, { label: 'A kind cluster with three nodes, each owning a podCIDR, and a client pod on worker2 reaching a server pod on worker across plain node routes with no NAT' });

    s.zone('zCluster', { x: 24, y: 24, w: 952, h: 268, tone: 'muted', label: 'kind cluster', sub: 'flat pod network — reachable without NAT' });
    s.zone('zCtrl', { x: 36, y: 58, w: 280, h: 206, tone: 'sky', label: 'control-plane', sub: '10.244.0.0/24' });
    s.zone('zW', { x: 360, y: 58, w: 280, h: 206, tone: 'teal', label: 'netlab-worker', sub: '10.244.1.0/24' });
    s.zone('zW2', { x: 684, y: 58, w: 280, h: 206, tone: 'teal', label: 'netlab-worker2', sub: '10.244.2.0/24' });

    s.node('ctrlPod', { x: 56, y: 96, w: 240, h: 52, kind: 'dns', title: 'coredns', sub: '10.244.0.2', titleSize: 13.5, subSize: 10 });
    s.node('ctrlGw', { x: 56, y: 194, w: 240, h: 52, kind: 'router', title: 'control-plane', sub: '172.18.0.2', titleSize: 13.5, subSize: 10 });

    s.node('server', { x: 380, y: 96, w: 240, h: 52, kind: 'pod', title: 'server', sub: '10.244.1.4', titleSize: 13.5, subSize: 10 });
    s.node('wGw', { x: 380, y: 194, w: 240, h: 52, kind: 'router', title: 'netlab-worker', sub: '172.18.0.4', titleSize: 13.5, subSize: 10 });

    s.node('client', { x: 704, y: 96, w: 240, h: 52, kind: 'pod', title: 'client', sub: '10.244.2.4', titleSize: 13.5, subSize: 10 });
    s.node('w2Gw', { x: 704, y: 194, w: 240, h: 52, kind: 'router', title: 'netlab-worker2', sub: '172.18.0.3', titleSize: 13.5, subSize: 10 });

    s.link('lCtrl', 'ctrlPod', 'ctrlGw', { tone: 'sky' });
    s.link('lSrv', 'server', 'wGw', { tone: 'teal' });
    s.link('lCli', 'client', 'w2Gw', { tone: 'teal' });
    s.link('lUnder', 'wGw', 'w2Gw', { tone: 'amber', width: 2.4 });
    s.chip('underChip', 587, 159, 'underlay 172.18.0.0/16', { tone: 'amber', fs: 9.5, w: 150, h: 22 });

    const NODE_LINES = [
      { t: 'control-plane   172.18.0.2   10.244.0.0/24', c: 'sky' },
      { t: 'netlab-worker   172.18.0.4   10.244.1.0/24', c: 'teal' },
      { t: 'netlab-worker2  172.18.0.3   10.244.2.0/24', c: 'teal' },
      { t: 'every node gets its own slice of the pod network', c: 'muted' },
    ];
    const ROUTE_LINES = [
      { t: '10.244.0.0/24 via 172.18.0.2 dev eth0', c: 'sky' },
      { t: '10.244.1.0/24 via 172.18.0.4 dev eth0', c: 'teal' },
      { t: '10.244.2.4 dev veth2cbd8c62 scope host', c: 'purple' },
      { t: '172.18.0.0/16 dev eth0 src 172.18.0.3', c: 'muted' },
    ];

    const nodeP = s.panel('nodeP', { x: 24, y: 298, w: 470, h: 118, title: 'nodes own a slice of the pod network', tag: 'kubectl get nodes', tone: 'sky', lineH: 18.5 });
    const routeP = s.panel('routeP', { x: 506, y: 298, w: 470, h: 118, title: 'routes on netlab-worker2', tag: 'ip route', tone: 'teal', lineH: 18.5 });
    const trace = s.panel('trace', { x: 24, y: 424, w: 952, h: 120, title: 'what happens', tag: 'trace', tone: 'sky', lineH: 18.5 });
    function setTrace(lines) { trace.set(lines.map((l) => (typeof l === 'string' ? { t: l, c: 'base' } : l))); }

    s.packet('pFwd', { tone: 'purple', r: 7 });
    s.packet('pReply', { tone: 'reply', r: 7 });
    s.packet('pTrace', { tone: 'control', r: 7 });

    const on = (...ids) => ids.forEach((x) => s.reg[x].classList.add('is-active'));

    // 0 — cast
    s.step({
      name: 'A flat, routable pod network',
      dur: 6000,
      caption: '<b>Kubernetes does not implement networking — it sets rules.</b> Every Pod gets its own IP (its own network namespace, Lesson 5), every Pod can reach every other Pod on any node <em>without NAT</em>, and the receiver sees the sender’s real Pod IP. Here a kind cluster of three nodes (each node is a Docker container) has <code>client</code> on <code>netlab-worker2</code> and <code>server</code> on <code>netlab-worker</code>. Compare with Docker, where containers hide behind the host’s IP and you publish ports.',
      init(h) {
        h.hideAll();
        nodeP.set(NODE_LINES);
        routeP.set(ROUTE_LINES);
        setTrace([
          { t: 'rules: (1) every pod has its own IP  (2) every pod reaches every pod — no NAT', c: 'base' },
          { t: '        (3) kubelet / node daemons can reach all pods on their node', c: 'base' },
          { t: 'each node owns a slice of the pod network: its podCIDR', c: 'accent' },
        ]);
        on('zCluster', 'zCtrl', 'zW', 'zW2', 'ctrlPod', 'ctrlGw', 'server', 'wGw', 'client', 'w2Gw', 'lCtrl', 'lSrv', 'lCli', 'lUnder', 'underChip');
      },
    });

    // 1 — nodes and podCIDRs
    s.step({
      name: 'Nodes are containers, each with a podCIDR',
      dur: 6000,
      caption: '<b>Each node gets a non-overlapping subnet.</b> <code>kind</code> runs the nodes as Docker containers on one bridge, and the pod network is carved into <code>/24</code>s: control-plane <code>10.244.0.0/24</code>, worker <code>10.244.1.0/24</code>, worker2 <code>10.244.2.0/24</code>. Inside each node, the CNI (Lesson 14) hands Pods addresses from that node’s slice only — <code>server</code> gets <code>10.244.1.4</code>, <code>client</code> gets <code>10.244.2.4</code>.',
      init(h) {
        h.hideAll();
        nodeP.set(NODE_LINES, { hl: [0, 1, 2] });
        routeP.set(ROUTE_LINES);
        setTrace([
          { t: '$ kubectl get nodes -o custom-columns=NODE:.metadata.name,NODE_IP:.status.addresses[0].address,POD_CIDR:.spec.podCIDR', c: 'accent' },
          { t: 'netlab-control-plane  172.18.0.2  10.244.0.0/24', c: 'sky' },
          { t: 'netlab-worker         172.18.0.4  10.244.1.0/24', c: 'teal' },
          { t: 'netlab-worker2        172.18.0.3  10.244.2.0/24', c: 'teal', b: true },
        ]);
        on('zCluster', 'zCtrl', 'zW', 'zW2', 'ctrlPod', 'ctrlGw', 'server', 'wGw', 'client', 'w2Gw', 'lCtrl', 'lSrv', 'lCli', 'lUnder', 'underChip');
        h.active('zCtrl', true); h.active('zW', true); h.active('zW2', true);
      },
    });

    // 2 — pod to pod without NAT
    s.step({
      name: 'Pod to pod across nodes — no NAT',
      dur: 7600,
      caption: '<b>Source and destination stay Pod IPs the whole way.</b> <code>client</code> (<code>10.244.2.4</code>) opens a TCP connection to <code>server</code> (<code>10.244.1.4</code>): the packet leaves via the node’s veth, is routed by <code>netlab-worker2</code> across the underlay to <code>netlab-worker</code>, and is delivered down the server pod’s veth. Nothing rewrites the source address, so the server prints <code>server pod sees you as 10.244.2.4</code> — the client’s real Pod IP, not a node IP.',
      init(h) {
        h.hideAll();
        nodeP.set(NODE_LINES);
        routeP.set(ROUTE_LINES, { hl: [1, 2] });
        setTrace([
          { t: '$ kubectl exec client -- sh -c "nc -w2 10.244.1.4 9000"', c: 'accent' },
          { t: 'server pod sees you as 10.244.2.4   ← client’s REAL pod IP', c: 'good', b: true },
          { t: 'src stays 10.244.2.4 end to end: no NAT, no port publishing', c: 'base' },
          { t: 'contrast Docker (Lesson 4): the server saw the router/host address', c: 'muted' },
        ]);
        on('zW', 'zW2', 'client', 'w2Gw', 'wGw', 'server', 'lCli', 'lUnder', 'lSrv', 'routeP');
      },
      update(p, h) {
        h.pkt('pFwd', ['client', 'w2Gw', 'wGw', 'server'], run(p, 0.03, 0.44), 1 - seg(p, 0.45, 0.48));
        h.pkt('pReply', ['server', 'wGw', 'w2Gw', 'client'], run(p, 0.54, 0.96));
      },
    });

    // 3 — how the packet gets there
    s.step({
      name: 'Three hops: node, node, pod',
      dur: 7200,
      caption: '<b>The node is the Pod’s router.</b> From inside, every Pod sends everything to its node’s gateway (<code>10.244.2.1</code>). <code>traceroute</code> shows the path: hop 1 is <code>client</code>’s own node, hop 2 is the <code>server</code>’s node (<code>172.18.0.4</code>), hop 3 is the server Pod. On <code>netlab-worker2</code>, <code>ip route</code> explains it: the podCIDRs of other nodes are reached <code>via</code> those nodes’ IPs, and a local Pod gets a host route straight down its veth. Because all nodes share one L2 Docker network, <em>plain routes — one per node — are enough</em>.',
      init(h) {
        h.hideAll();
        nodeP.set(NODE_LINES);
        routeP.set(ROUTE_LINES, { hl: [0, 1, 2, 3] });
        setTrace([
          { t: '$ kubectl exec client -- traceroute -n -w1 -q1 10.244.1.4', c: 'accent' },
          { t: ' 1  10.244.2.1  0.006 ms   ← client’s own node (worker2) acting as router', c: 'sky' },
          { t: ' 2  172.18.0.4  0.001 ms   ← the server’s node (worker)', c: 'amber' },
          { t: ' 3  10.244.1.4  0.001 ms   ← the server pod', c: 'purple', b: true },
        ]);
        on('zW', 'zW2', 'client', 'w2Gw', 'wGw', 'server', 'lCli', 'lUnder', 'lSrv', 'routeP');
      },
      update(p, h) {
        h.pkt('pTrace', ['client', 'w2Gw', 'wGw', 'server'], run(p, 0.08, 0.9));
      },
    });

    // 4 — plain routes or overlay
    s.step({
      name: 'Plain routes — and when you need an overlay',
      dur: 6400,
      caption: '<b>One route per node is the whole trick on a shared L2 network.</b> Add a node with <code>10.244.3.0/24</code> and every other node needs one new route: “<code>10.244.3.0/24 via &lt;new node IP&gt;</code>”. When nodes do <em>not</em> share one L2 network — different subnets, clouds, regions — plain routes no longer work, so CNIs use an overlay such as VXLAN (Lesson 11) or BGP instead. Either way the contract is the same: Pod IP in, Pod IP out, no NAT.',
      init(h) {
        h.hideAll();
        nodeP.set(NODE_LINES);
        routeP.set(ROUTE_LINES, { hl: [0, 1], hlCls: 'hl-warn' });
        setTrace([
          { t: 'nodes share one L2 network (Docker bridge 172.18.0.0/16) → one plain route per node', c: 'base' },
          { t: 'new node 10.244.3.0/24 joins → add “10.244.3.0/24 via <new node IP>” everywhere', c: 'warn' },
          { t: 'different subnets / clouds → VXLAN overlay (Lesson 11) or BGP instead', c: 'accent' },
          { t: 'every node must know every podCIDR; the reward is a flat, NAT-free pod network', c: 'good' },
        ]);
        on('zCluster', 'zCtrl', 'zW', 'zW2', 'ctrlPod', 'ctrlGw', 'server', 'wGw', 'client', 'w2Gw', 'lCtrl', 'lSrv', 'lCli', 'lUnder', 'underChip');
        h.active('wGw', true); h.active('w2Gw', true);
      },
    });

    return s;
  });

  /* ======================================================================
     Lesson 13 — Pods and the pause container
     ====================================================================== */
  GUIDE.addScene(13, function (host) {
    const s = new Stage(host, { label: 'A pod duo with pause, web and sidecar sharing one network namespace on netlab-worker, and a pod clash whose two nginx containers fight over port 80' });

    s.zone('zNode', { x: 24, y: 24, w: 952, h: 258, tone: 'muted', label: 'netlab-worker', sub: 'node · containerd + kubelet' });
    s.zone('zDuo', { x: 40, y: 56, w: 600, h: 214, tone: 'pod', label: 'pod duo', sub: '10.244.1.5 · Running' });
    s.zone('zNet', { x: 56, y: 90, w: 568, h: 106, tone: 'pod', label: 'shared network namespace', sub: 'eth0@if6 · 10.244.1.5/24' });

    s.node('pause', { x: 68, y: 124, w: 132, h: 56, kind: 'pause', title: 'pause', sub: 'sandbox', titleSize: 13.5, subSize: 10 });
    s.node('web', { x: 226, y: 124, w: 168, h: 56, kind: 'pod', title: 'web · nginx', sub: ':80', titleSize: 13.5, subSize: 10 });
    s.node('sidecar', { x: 430, y: 124, w: 180, h: 56, kind: 'app', title: 'sidecar', sub: 'netshoot', titleSize: 13.5, subSize: 10 });

    s.link('lPause', 'pause', 'web', { tone: 'purple', dashed: true, width: 2.2 });
    s.link('lLocal', 'web', 'sidecar', { tone: 'purple', dashed: true, width: 2.2 });

    s.chip('duoChip1', 56, 208, 'one IP: 10.244.1.5', { tone: 'purple', fs: 10.5, w: 170 });
    s.chip('duoChip2', 236, 208, 'one port space: :80', { tone: 'sky', fs: 10.5, w: 180 });
    s.chip('duoChip3', 426, 208, 'localhost between containers', { tone: 'ok', fs: 10.5, w: 198 });

    s.zone('zClash', { x: 656, y: 56, w: 304, h: 214, tone: 'red', label: 'pod clash', sub: '1/2 Error' });
    s.node('web1', { x: 672, y: 108, w: 126, h: 56, kind: 'pod', title: 'web1', sub: 'nginx :80', titleSize: 13, subSize: 9.5 });
    s.node('web2', { x: 814, y: 108, w: 126, h: 56, kind: 'pod', title: 'web2', sub: 'nginx :80', titleSize: 13, subSize: 9.5 });
    s.chip('clashChip', 672, 188, 'bind 0.0.0.0:80 → Address in use', { tone: 'bad', fs: 10, w: 268 });

    const PS_LINES = [
      { t: 'PID   USER     COMMAND', c: 'muted' },
      { t: '  1   root     nginx: master process nginx -g daemon off;', c: 'good' },
      { t: ' 23   nginx    nginx: worker process', c: 'base' },
      { t: 'sidecar processes invisible: only the netns is shared', c: 'muted' },
    ];
    const CR_LINES = [
      { t: 'pause 1527  net:[4026532758]', c: 'purple' },
      { t: 'nginx 1552  net:[4026532758]   ← same netns ID', c: 'good' },
      { t: 'crictl ps --pod 7be626a056729 → web + sidecar', c: 'base' },
      { t: 'one sandbox (pause) per pod — created first', c: 'muted' },
    ];

    const psP = s.panel('psP', { x: 24, y: 294, w: 466, h: 120, title: 'separate filesystems & process lists', tag: 'kubectl exec duo -c web -- ps', tone: 'purple', lineH: 18.5 });
    const crP = s.panel('crP', { x: 506, y: 294, w: 470, h: 120, title: 'on the node: crictl + /proc', tag: 'pause holds the namespace', tone: 'sky', lineH: 18.5 });
    const trace = s.panel('trace', { x: 24, y: 424, w: 952, h: 120, title: 'what happens', tag: 'trace', tone: 'sky', lineH: 18.5 });
    function setTrace(lines) { trace.set(lines.map((l) => (typeof l === 'string' ? { t: l, c: 'base' } : l))); }

    s.packet('pLocal', { tone: 'purple', r: 7 });
    s.packet('pLocalR', { tone: 'reply', r: 7 });

    const on = (...ids) => ids.forEach((x) => s.reg[x].classList.add('is-active'));

    // 0 — cast
    s.step({
      name: 'A pod is a shared network namespace',
      dur: 6000,
      caption: '<b>A Pod is Docker’s <code>--network container:</code> mode made official (Lesson 9).</b> On <code>netlab-worker</code>, pod <code>duo</code> runs two containers — <code>web</code> (nginx) and <code>sidecar</code> (netshoot) — that share <em>one</em> network namespace with one IP, one set of ports and one <code>localhost</code>. The namespace is created and held by a tiny <code>pause</code> container. Next to it, pod <code>clash</code> shows what happens when two containers both want port 80.',
      init(h) {
        h.hideAll();
        psP.set(PS_LINES);
        crP.set(CR_LINES);
        setTrace([
          { t: 'pod = 1+ containers sharing ONE network namespace (one IP, one port space)', c: 'base' },
          { t: 'the namespace is held by the pause container (the “sandbox”)', c: 'purple' },
          { t: 'containers still keep their own filesystems and process lists', c: 'base' },
        ]);
        on('zNode', 'zDuo', 'zNet', 'pause', 'web', 'sidecar', 'lPause', 'lLocal', 'duoChip1', 'duoChip2', 'duoChip3', 'zClash', 'web1', 'web2', 'clashChip');
      },
    });

    // 1 — sidecar reaches nginx over localhost
    s.step({
      name: 'Sidecar → localhost → nginx',
      dur: 6600,
      caption: '<b>Inside the Pod, containers talk over <code>localhost</code>.</b> The <code>sidecar</code> runs <code>ip -brief addr</code> and sees <code>eth0@if6 10.244.1.5/24</code> — the Pod’s single interface. <code>ss -tln</code> shows <code>web</code>’s nginx listening on <code>0.0.0.0:80</code>, and <code>curl -s localhost</code> returns <code>&lt;title&gt;Welcome to nginx!&lt;/title&gt;</code>. There is no veth between the two containers: the traffic goes through the shared loopback and port space.',
      init(h) {
        h.hideAll();
        psP.set(PS_LINES);
        crP.set(CR_LINES);
        setTrace([
          { t: '$ kubectl exec duo -c sidecar -- sh -c "ip -brief addr | grep eth0; ss -tln | grep :80; curl -s localhost | grep title"', c: 'accent' },
          { t: 'eth0@if6         UP             10.244.1.5/24', c: 'purple' },
          { t: 'LISTEN 0  511   0.0.0.0:80   0.0.0.0:*    ← nginx’s socket, seen from the sidecar', c: 'sky' },
          { t: '<title>Welcome to nginx!</title>    ← sidecar → localhost → nginx', c: 'good', b: true },
        ]);
        on('zDuo', 'zNet', 'web', 'sidecar', 'lLocal', 'duoChip1', 'duoChip2', 'duoChip3');
      },
      update(p, h) {
        h.pkt('pLocal', ['sidecar', 'web'], run(p, 0.08, 0.46), 1 - seg(p, 0.47, 0.51));
        h.pkt('pLocalR', ['web', 'sidecar'], run(p, 0.58, 0.92));
      },
    });

    // 2 — separate filesystems and process lists
    s.step({
      name: 'Everything shared except files and processes',
      dur: 6200,
      caption: '<b>Only the network namespace is shared.</b> <code>kubectl exec duo -c web -- ps</code> lists only nginx (PID 1, the master, plus its worker) — <code>web</code> cannot see the sidecar’s processes, because each container still has its own PID namespace and its own filesystem. But both see the same <code>eth0</code>, the same IP and the same sockets. That combination — separate root filesystems, one network namespace — is exactly what makes sidecars work.',
      init(h) {
        h.hideAll();
        psP.set(PS_LINES, { hl: [1, 2] });
        crP.set(CR_LINES);
        setTrace([
          { t: 'web has its own PID namespace + filesystem: ps shows only nginx', c: 'base' },
          { t: 'sidecar has its own filesystem + processes (ip, ss, curl, tcpdump)', c: 'base' },
          { t: 'both share the network namespace: eth0, IP 10.244.1.5, port space, localhost', c: 'purple', b: true },
          { t: 'sidecar = a tool-rich container bolted onto the app’s network', c: 'good' },
        ]);
        on('zDuo', 'zNet', 'web', 'sidecar', 'lLocal', 'duoChip1', 'duoChip2', 'duoChip3', 'psP');
      },
    });

    // 3 — pause holds the namespace
    s.step({
      name: 'The pause container holds the namespace',
      dur: 7600,
      caption: '<b><code>pause</code> is the Pod’s anchor.</b> It is started first, does nothing but sleep, and owns the network namespace. <code>web</code> and <code>sidecar</code> are then created <em>into</em> that namespace — on the node, <code>/proc/&lt;pid&gt;/ns/net</code> shows <code>pause 1527</code> and <code>nginx 1552</code> with the same <code>net:[4026532758]</code> ID. When an app container crashes, kubelet restarts it into the same namespace, so the Pod keeps its IP <code>10.244.1.5</code>. <code>crictl pods --name duo</code> shows the sandbox <code>7be626a056729</code>, and <code>crictl ps --pod</code> lists both containers under it.',
      init(h) {
        h.hideAll();
        psP.set(PS_LINES);
        crP.set(CR_LINES, { hl: [0, 1, 2] });
        setTrace([
          { t: 'pause starts first, sleeps, holds the network namespace (sandbox)', c: 'purple' },
          { t: 'pause 1527 net:[4026532758]  ·  nginx 1552 net:[4026532758]  ← joined it', c: 'sky' },
          { t: 'web crashes → kubelet restarts it into the SAME netns → IP stays 10.244.1.5', c: 'good', b: true },
          { t: 'crictl pods → 7be626a056729 Ready duo · crictl ps --pod → sidecar + web', c: 'base' },
        ]);
        on('zDuo', 'zNet', 'pause', 'web', 'sidecar', 'lPause', 'lLocal', 'crP');
      },
    });

    // 4 — clash: two containers, one port
    s.step({
      name: 'Two containers, one port: clash',
      dur: 6400,
      caption: '<b>One namespace means one port space.</b> Pod <code>clash</code> runs two nginx containers, <code>web1</code> and <code>web2</code>. The first binds <code>0.0.0.0:80</code>; the second tries the same address and port in the same namespace and dies with <code>bind() to 0.0.0.0:80 failed (98: Address in use)</code>. <code>kubectl get pod clash</code> reports <code>READY 1/2  STATUS Error  RESTARTS 1</code>. It is the same failure as Lesson 9’s host-mode nginx, for the same reason.',
      init(h) {
        h.hideAll();
        psP.set(PS_LINES);
        crP.set(CR_LINES);
        setTrace([
          { t: 'pod clash: web1 and web2 are both nginx and both bind 0.0.0.0:80', c: 'base' },
          { t: '[emerg] bind() to 0.0.0.0:80 failed (98: Address in use)', c: 'bad', b: true },
          { t: 'kubectl get pod clash → READY 1/2   STATUS Error   RESTARTS 1 (13s ago)', c: 'bad' },
          { t: 'one shared port space per pod — sidecars pick a different port', c: 'muted' },
        ]);
        on('zClash', 'web1', 'web2', 'clashChip', 'zNode');
        on('pause', 'web', 'sidecar');
        h.dim('zDuo', true); h.dim('zNet', true);
        h.dim('web', true); h.dim('sidecar', true); h.dim('pause', true);
        h.dim('lPause', true); h.dim('lLocal', true);
      },
    });

    return s;
  });

  /* ======================================================================
     Lesson 14 — CNI plugins
     ====================================================================== */
  GUIDE.addScene(14, function (host) {
    const s = new Stage(host, { label: 'Inside a kind node: kubelet calls the ptp CNI plugin, which uses host-local IPAM to allocate an IP from the podCIDR, builds a veth pair and adds a /32 route, while portmap handles hostPort and a DaemonSet programs cross-node routes' });

    s.zone('zNode', { x: 24, y: 24, w: 952, h: 230, tone: 'muted', label: 'netlab-worker', sub: 'kubelet → containerd → CNI plugin' });

    // row 1: control path
    s.node('kubelet', { x: 40, y: 74, w: 150, h: 58, kind: 'host', title: 'kubelet', sub: 'containerd', titleSize: 13.5, subSize: 10.5 });
    s.node('ptp', { x: 220, y: 74, w: 180, h: 58, kind: 'app', title: 'ptp plugin', sub: 'veth pair + routes', titleSize: 13.5, subSize: 10 });
    s.node('ipam', { x: 430, y: 74, w: 170, h: 58, kind: 'db', title: 'host-local', sub: 'IPAM · /run/…', titleSize: 13.5, subSize: 10 });
    s.node('portmap', { x: 630, y: 74, w: 170, h: 58, kind: 'app', title: 'portmap', sub: 'hostPort → DNAT', titleSize: 13.5, subSize: 10 });
    s.chip('dsChip', 822, 92, 'kindnet DaemonSet', { tone: 'sky', fs: 10.5, w: 138 });

    // row 2: the data path built by ptp
    s.node('duo', { x: 40, y: 156, w: 190, h: 56, kind: 'pod', title: 'pod duo · eth0', sub: '10.244.1.5', titleSize: 12.5, subSize: 10 });
    s.node('vethN', { x: 260, y: 156, w: 210, h: 56, kind: 'plain', icon: false, align: 'center', title: 'veth49dbb818', sub: 'node end · 10.244.1.1/32', titleSize: 12.5, subSize: 9.5 });
    s.node('nodeRt', { x: 500, y: 156, w: 310, h: 56, kind: 'router', title: 'node routes', sub: '10.244.1.5 dev veth49dbb818 scope host', titleSize: 13, subSize: 9 });
    s.chip('ptpChip', 40, 220, 'no bridge — ptp = routed point-to-point', { tone: 'teal', fs: 10, w: 300 });
    s.chip('pmChip', 700, 220, 'portmap → CNI-HOSTPORT (Lesson 17)', { tone: 'orange', fs: 10, w: 286 });

    s.link('lK', 'kubelet', 'ptp', { tone: 'teal' });
    s.link('lIpam', 'ptp', 'ipam', { tone: 'purple', dashed: true, width: 2.2 });
    s.link('lVethPair', 'duo', 'vethN', { tone: 'teal' });
    s.link('lVethRt', 'vethN', 'nodeRt', { tone: 'amber' });

    const CONF_LINES = [
      { t: '{ "type": "ptp", "ipMasq": false, "mtu": 1500,', c: 'base' },
      { t: '  "ipam": { "type": "host-local",', c: 'sky' },
      { t: '    "ranges": [[{ "subnet": "10.244.1.0/24" }]] } },', c: 'sky' },
      { t: '{ "type": "portmap", "capabilities": {"portMappings": true} }', c: 'teal' },
      { t: 'plugins run in order; the range = this node’s podCIDR', c: 'muted' },
    ];
    const RT_LINES = [
      { t: 'vethb4500b26@if2 UP   10.244.1.1/32', c: 'teal' },
      { t: 'veth49dbb818@if2 UP   10.244.1.1/32', c: 'teal' },
      { t: '10.244.1.5 dev veth49dbb818 scope host', c: 'purple' },
      { t: '10.244.1.4 dev vethb4500b26 scope host', c: 'purple' },
      { t: '/run/cni-ipam-state/kindnet/10.244.1.5 → sandbox ID', c: 'muted' },
    ];
    const PODRT_LINES = [
      { t: 'default via 10.244.2.1 dev eth0', c: 'amber' },
      { t: '10.244.2.0/24 via 10.244.2.1 dev eth0 src 10.244.2.4', c: 'base' },
      { t: '10.244.2.1 dev eth0 scope link src 10.244.2.4', c: 'base' },
      { t: 'the node is the pod’s router — it forwards everything', c: 'muted' },
    ];

    const confP = s.panel('confP', { x: 24, y: 264, w: 500, h: 144, title: '10-kindnet.conflist', tag: '/etc/cni/net.d', tone: 'purple', lineH: 18.5 });
    const rtP = s.panel('rtP', { x: 540, y: 264, w: 436, h: 144, title: 'what ptp + host-local built', tag: 'node: ip route · ipam', tone: 'teal', lineH: 18.5 });
    const trace = s.panel('trace', { x: 24, y: 418, w: 952, h: 126, title: 'what happens', tag: 'trace', tone: 'sky', lineH: 18.5 });
    function setTrace(lines) { trace.set(lines.map((l) => (typeof l === 'string' ? { t: l, c: 'base' } : l))); }

    s.packet('pCall', { tone: 'control', r: 7 });
    s.packet('pPod', { tone: 'purple', r: 7 });
    s.packet('pNode', { tone: 'reply', r: 7 });
    s.packet('pRep', { tone: 'reply', r: 7 });

    const on = (...ids) => ids.forEach((x) => s.reg[x].classList.add('is-active'));

    // 0 — cast
    s.step({
      name: 'CNI: a contract for wiring up a pod',
      dur: 6200,
      caption: '<b>CNI (Container Network Interface) is a simple contract.</b> When kubelet (via containerd) creates a Pod sandbox, it runs a <em>plugin binary</em> and says “here is a new network namespace — wire it up”. Plugins live in <code>/opt/cni/bin/</code> and read JSON config from <code>/etc/cni/net.d/</code>. kind’s default CNI, <strong>kindnet</strong>, is three plugins — <code>ptp</code> (veth + routes), <code>host-local</code> (IPAM) and <code>portmap</code> (hostPort) — plus a DaemonSet agent on every node that programs cross-node routes.',
      init(h) {
        h.hideAll();
        confP.set(CONF_LINES);
        rtP.setTag('node: ip route · ipam'); rtP.set(RT_LINES);
        setTrace([
          { t: 'CNI = contract: kubelet hands a netns to a plugin binary → eth0 + IP + routes', c: 'base' },
          { t: 'binaries in /opt/cni/bin · JSON config in /etc/cni/net.d', c: 'base' },
          { t: 'kindnet = ptp + host-local + portmap  +  a DaemonSet agent on every node', c: 'accent' },
        ]);
        on('zNode', 'kubelet', 'ptp', 'ipam', 'portmap', 'dsChip', 'duo', 'vethN', 'nodeRt', 'lK', 'lIpam', 'lVethPair', 'lVethRt', 'ptpChip', 'pmChip');
      },
    });

    // 1 — the contract: plugin binaries and config
    s.step({
      name: 'kubelet + containerd call the plugin',
      dur: 6600,
      caption: '<b>Config in, namespace in, wired pod out.</b> <code>10-kindnet.conflist</code> lists the plugins to run in order: <code>ptp</code> with <code>ipMasq: false</code> (no NAT — Lesson 12’s rule) and an <code>ipam</code> block of type <code>host-local</code> with this node’s range <code>10.244.1.0/24</code>, followed by <code>portmap</code> for hostPort support. containerd invokes each binary with <code>ADD &lt;netns&gt; eth0 &lt;config&gt;</code>; on deletion it calls <code>DEL</code>, and the plugin undoes everything.',
      init(h) {
        h.hideAll();
        confP.set(CONF_LINES, { hl: [0, 1, 2, 3] });
        rtP.setTag('node: ip route · ipam'); rtP.set(RT_LINES);
        setTrace([
          { t: '$ ls /opt/cni/bin → host-local  loopback  portmap  ptp', c: 'accent' },
          { t: 'containerd reads 10-kindnet.conflist and runs plugins in order', c: 'base' },
          { t: 'ADD <netns> eth0 <config> → plugin returns: eth0 + IP + routes', c: 'sky' },
          { t: 'DEL on pod delete → plugin removes veth and releases the IP', c: 'muted' },
        ]);
        on('zNode', 'kubelet', 'ptp', 'ipam', 'portmap', 'dsChip', 'confP', 'lK', 'lIpam');
        h.dim('duo', true); h.dim('vethN', true); h.dim('nodeRt', true); h.dim('lVethPair', true); h.dim('lVethRt', true); h.dim('ptpChip', true); h.dim('pmChip', true);
      },
      update(p, h) {
        h.pkt('pCall', ['kubelet', 'ptp', 'ipam'], run(p, 0.08, 0.8));
      },
    });

    // 2 — what ptp built
    s.step({
      name: 'ptp: a veth pair and one /32 route per pod',
      dur: 7200,
      caption: '<b>No bridge — a routed point-to-point link.</b> <code>ptp</code> creates a veth pair: one end becomes <code>eth0</code> in the Pod (<code>10.244.1.5</code>), the other stays on the node as <code>veth49dbb818</code> with address <code>10.244.1.1/32</code> — the same gateway IP for every local Pod. For each Pod the plugin adds a <code>/32</code> host route: <code>10.244.1.5 dev veth49dbb818 scope host</code> (and <code>.4</code> via another veth). Because it is a routed link rather than a switch like <code>docker0</code>, the node just looks up the route and forwards the packet down the right veth. Both designs are common.',
      init(h) {
        h.hideAll();
        confP.set(CONF_LINES);
        rtP.setTag('node: ip route · ipam'); rtP.set(RT_LINES, { hl: [0, 1, 2, 3] });
        setTrace([
          { t: 'veth49dbb818@if2 UP  10.244.1.1/32    ← node end of the pod’s veth (no bridge)', c: 'teal' },
          { t: '10.244.1.5 dev veth49dbb818 scope host   ← /32 route for this pod', c: 'purple' },
          { t: 'pod eth0@if… is the other end of the same cable', c: 'base' },
          { t: 'node route lookup → veth → pod; pod sends everything to gateway 10.244.1.1', c: 'good' },
        ]);
        on('zNode', 'duo', 'vethN', 'nodeRt', 'lVethPair', 'lVethRt', 'rtP', 'ptpChip');
        h.active('duo', true); h.active('vethN', true);
      },
      update(p, h) {
        h.pkt('pPod', ['duo', 'vethN'], run(p, 0.06, 0.32), 1 - seg(p, 0.33, 0.36));
        h.pkt('pNode', ['vethN', 'nodeRt'], run(p, 0.38, 0.62), 1 - seg(p, 0.63, 0.66));
        h.pkt('pRep', ['nodeRt', 'vethN', 'duo'], run(p, 0.7, 0.96));
      },
    });

    // 3 — host-local IPAM
    s.step({
      name: 'host-local IPAM: a file per allocated IP',
      dur: 6600,
      caption: '<b>Who hands out the IP? <code>host-local</code>.</b> It allocates from the configured range — the node’s podCIDR <code>10.244.1.0/24</code> — and remembers every allocation in <code>/run/cni-ipam-state/kindnet/</code>. One file per allocated address (here <code>10.244.1.4</code> and <code>10.244.1.5</code>), each containing the Pod sandbox ID (duo’s is <code>7be626a056729…</code>, from Lesson 13), plus <code>last_reserved_ip.0</code> and <code>lock</code>. When the Pod is deleted, <code>DEL</code> frees the file and the IP returns to the pool.',
      init(h) {
        h.hideAll();
        confP.set(CONF_LINES, { hl: [1, 2] });
        rtP.setTag('node: ip route · ipam'); rtP.set(RT_LINES, { hl: [4] });
        setTrace([
          { t: '$ ls /run/cni-ipam-state/kindnet/ → 10.244.1.4  10.244.1.5  lock  last_reserved_ip.0', c: 'accent' },
          { t: '$ cat /run/cni-ipam-state/kindnet/10.244.1.5 → 7be626a0567291f3… (duo’s sandbox ID)', c: 'purple' },
          { t: 'one file per allocated IP + a lock; DEL releases the address back to the pool', c: 'base' },
          { t: 'range = this node’s podCIDR; other nodes use their own range → no overlaps', c: 'good' },
        ]);
        on('zNode', 'kubelet', 'ptp', 'ipam', 'rtP', 'confP', 'dsChip');
        h.dim('duo', true); h.dim('vethN', true); h.dim('nodeRt', true); h.dim('lVethPair', true); h.dim('lVethRt', true); h.dim('ptpChip', true); h.dim('pmChip', true);
      },
      update(p, h) {
        h.pkt('pCall', ['ptp', 'ipam'], run(p, 0.1, 0.7));
      },
    });

    // 4 — from inside a pod
    s.step({
      name: 'Inside any pod: everything goes to the node',
      dur: 6000,
      caption: '<b>Look from inside a Pod and the design is obvious.</b> The <code>client</code> Pod from Lesson 12 (on <code>netlab-worker2</code>) has just three routes: a default via <code>10.244.2.1</code> (its node’s gateway), the podCIDR via the same gateway, and a link-scope route to <code>10.244.2.1</code> itself on <code>eth0</code>. The Pod never needs to know about other nodes or subnets: it hands every packet to the node, and the node’s routing table (Lesson 12) does the rest. That is why two CNI plugins must agree on routes and IP ranges.',
      init(h) {
        h.hideAll();
        confP.set(CONF_LINES);
        rtP.setTag('pod client: ip route'); rtP.set(PODRT_LINES, { hl: [0, 1] });
        setTrace([
          { t: '$ kubectl exec client -- ip route', c: 'accent' },
          { t: 'default via 10.244.2.1 dev eth0', c: 'amber' },
          { t: '10.244.2.0/24 via 10.244.2.1 dev eth0 src 10.244.2.4', c: 'base' },
          { t: 'everything goes to the node (10.244.2.1) → the node routes it (Lesson 12)', c: 'good', b: true },
        ]);
        on('rtP', 'zNode', 'kubelet', 'ptp', 'portmap', 'dsChip', 'pmChip');
        h.dim('duo', true); h.dim('vethN', true); h.dim('nodeRt', true); h.dim('lVethPair', true); h.dim('lVethRt', true); h.dim('ptpChip', true);
      },
    });

    // 5 — the DaemonSet half
    s.step({
      name: 'The DaemonSet half: one agent per node',
      dur: 6400,
      caption: '<b>A “CNI” is the binaries plus an agent on every node.</b> <code>kubectl -n kube-system get ds kindnet</code> shows 3 desired / 3 ready — one <code>kindnet</code> Pod per node. That agent watches Nodes and adds the cross-node routes you saw in Lesson 12 (<code>10.244.X.0/24 via &lt;node IP&gt;</code>). In kindnet there is no overlay: <code>ip -d link show type vxlan</code> returns nothing. Other CNIs make different choices: Flannel uses VXLAN and ignores NetworkPolicy, Calico uses BGP or VXLAN with iptables/eBPF, Cilium uses eBPF and can replace kube-proxy.',
      init(h) {
        h.hideAll();
        confP.set(CONF_LINES);
        rtP.setTag('node: ip route · ipam'); rtP.set(RT_LINES);
        setTrace([
          { t: '$ kubectl -n kube-system get ds kindnet → DESIRED 3  CURRENT 3  READY 3  UP-TO-DATE 3', c: 'accent' },
          { t: '$ docker exec netlab-worker ip -d link show type vxlan | wc -l → 0', c: 'base' },
          { t: 'agent watches nodes → adds 10.244.X.0/24 via <node IP> to every node', c: 'sky' },
          { t: 'Flannel VXLAN (no policy) · Calico BGP/VXLAN (policy) · Cilium eBPF (L7, no kube-proxy)', c: 'muted' },
        ]);
        on('dsChip', 'portmap', 'pmChip', 'zNode');
        h.dim('kubelet', true); h.dim('ptp', true); h.dim('ipam', true); h.dim('duo', true); h.dim('vethN', true); h.dim('nodeRt', true);
        h.dim('lK', true); h.dim('lIpam', true); h.dim('lVethPair', true); h.dim('lVethRt', true); h.dim('ptpChip', true);
      },
    });

    return s;
  });

  /* ======================================================================
     Lesson 15 — Services and kube-proxy
     ====================================================================== */
  GUIDE.addScene(15, function (host) {
    const s = new Stage(host, { label: 'A client pod curls the echo ClusterIP Service; kube-proxy DNATs each connection to a random echo pod via KUBE-SERVICES and KUBE-SVC chains, conntrack remembers the choice, and a NodePort exposes the same pods outside the cluster' });

    s.zone('zCluster', { x: 24, y: 24, w: 952, h: 236, tone: 'muted', label: 'cluster', sub: 'every node runs kube-proxy' });

    s.node('client', { x: 40, y: 76, w: 160, h: 58, kind: 'pod', title: 'client', sub: '10.244.2.4', titleSize: 13.5, subSize: 10 });
    s.node('svc', { x: 238, y: 72, w: 204, h: 66, kind: 'service', title: 'echo', sub: 'ClusterIP 10.103.11.96:80', titleSize: 14, subSize: 9.5 });
    s.node('kp', { x: 40, y: 156, w: 172, h: 56, kind: 'gateway', title: 'kube-proxy', sub: 'DNAT on every node', titleSize: 13.5, subSize: 9.5 });
    s.node('np', { x: 238, y: 150, w: 204, h: 58, kind: 'gateway', title: 'any node :30080', sub: 'NodePort → DNAT + SNAT', titleSize: 13, subSize: 9.5 });

    s.node('e1', { x: 590, y: 56, w: 190, h: 50, kind: 'pod', title: 'echo-…-f4pdv', sub: '10.244.1.8:8080', titleSize: 12.5, subSize: 9.5 });
    s.node('e2', { x: 590, y: 116, w: 190, h: 50, kind: 'pod', title: 'echo-…-knkfq', sub: '10.244.2.10:8080', titleSize: 12.5, subSize: 9.5 });
    s.node('e3', { x: 590, y: 176, w: 190, h: 50, kind: 'pod', title: 'echo-…-hxb4j', sub: '10.244.2.11:8080', titleSize: 12.5, subSize: 9.5 });
    s.chip('hlChip', 812, 100, 'endpoints: 3 ready pods', { tone: 'purple', fs: 10, w: 146, h: 22 });
    s.chip('tpChip', 812, 132, 'port 80 → targetPort 8080', { tone: 'sky', fs: 10, w: 146, h: 22 });

    s.link('lCS', 'client', 'svc', { tone: 'teal' });
    s.link('lKP', 'kp', 'np', { tone: 'amber', dashed: true, width: 2 });
    s.link('lNP', 'np', 'svc', { tone: 'amber', width: 2.2 });
    s.link('lS1', 'svc', 'e1', { tone: 'pink', width: 1.8 });
    s.link('lS2', 'svc', 'e2', { tone: 'pink', width: 1.8 });
    s.link('lS3', 'svc', 'e3', { tone: 'pink', width: 1.8 });

    const IPT_BASE = [
      { t: 'KUBE-SERVICES: -d 10.103.11.96/32 tcp/80 → KUBE-SVC-HV6D…', c: 'base' },
      { t: 'KUBE-SVC-HV6D…: random 0.333 → KUBE-SEP-NQ5M…', c: 'sky' },
      { t: '                 random 0.500 → KUBE-SEP-3ESI…', c: 'sky' },
      { t: '                 remaining   → KUBE-SEP-P4Z5…', c: 'sky' },
      { t: 'KUBE-SEP-NQ5M…: DNAT → 10.244.1.8:8080', c: 'good' },
    ];
    const EP_BASE = [
      { t: 'echo            ClusterIP   10.103.11.96    80/TCP', c: 'pink' },
      { t: 'echo-headless   ClusterIP   None            8080/TCP', c: 'purple' },
      { t: 'echo-nodeport   NodePort    10.100.38.114   80:30080/TCP', c: 'amber' },
      { t: 'EndpointSlice echo  8080: .2.10, .1.8, .2.11', c: 'good' },
      { t: 'selector app=echo · only Ready pods are listed', c: 'muted' },
    ];
    const CT_BASE = [
      { t: 'tcp 6 112 TIME_WAIT', c: 'muted' },
      { t: 'orig:  src=10.244.2.4:46290 dst=10.103.11.96:80', c: 'base' },
      { t: 'reply: src=10.244.1.8:8080  dst=10.244.2.4:46290', c: 'good' },
      { t: 'conntrack remembers which pod each connection got', c: 'muted' },
    ];
    const TYPES = [
      { t: 'ClusterIP     inside the cluster · VIP + DNAT on every node', c: 'pink' },
      { t: 'NodePort      outside via any node :30000–32767 · + SNAT', c: 'amber' },
      { t: 'LoadBalancer  NodePort + cloud LB (pending on kind)', c: 'sky' },
      { t: 'headless      no VIP · DNS returns the pod IPs (Lesson 16)', c: 'purple' },
      { t: 'echo Service: port 80 → targetPort 8080 · 3 endpoints', c: 'muted' },
    ];

    const iptP = s.panel('iptP', { x: 24, y: 270, w: 500, h: 144, title: 'iptables on every node (nat)', tag: 'KUBE-SERVICES → KUBE-SVC → KUBE-SEP', tone: 'purple', lineH: 18.5 });
    const ctP = s.panel('ctP', { x: 540, y: 270, w: 436, h: 144, title: 'conntrack & Service types', tag: 'stateful DNAT', tone: 'teal', lineH: 18.5 });
    const trace = s.panel('trace', { x: 24, y: 424, w: 952, h: 120, title: 'what happens', tag: 'trace', tone: 'sky', lineH: 18.5 });
    function setTrace(lines) { trace.set(lines.map((l) => (typeof l === 'string' ? { t: l, c: 'base' } : l))); }

    s.packet('pCurl', { label: 'curl echo', tone: 'request', fs: 11 });
    s.packet('pCurl2', { label: 'curl echo', tone: 'request', fs: 11 });
    s.packet('pD1', { tone: 'pink', r: 6.5 });
    s.packet('pD2', { tone: 'pink', r: 6.5 });
    s.packet('pR1', { tone: 'reply', r: 6.5 });
    s.packet('pR2', { tone: 'reply', r: 6.5 });
    s.packet('pPing', { label: 'ping', tone: 'drop', fs: 11 });
    s.packet('pNP', { label: '→ :30080', tone: 'control', fs: 11 });
    s.packet('pNPR', { tone: 'reply', r: 6.5 });

    const on = (...ids) => ids.forEach((x) => s.reg[x].classList.add('is-active'));

    // 0 — cast
    s.step({
      name: 'A stable VIP in front of moving pods',
      dur: 6200,
      caption: '<b>Pods come and go and get new IPs (Lesson 12).</b> A <strong>Service</strong> gives a label-selected set of pods one stable virtual IP and port. Here <code>echo</code> has three ready pods (“echo” replies with its pod name and the client address it sees), and the Service <code>echo</code> is <code>10.103.11.96:80</code>. <code>kube-proxy</code> runs on every node and turns that Service into DNAT rules. <code>echo-nodeport</code> adds a port on every node (<code>30080</code>), and <code>echo-headless</code> has no VIP at all.',
      init(h) {
        h.hideAll();
        iptP.set(IPT_BASE);
        ctP.set(EP_BASE);
        setTrace([
          { t: 'Service = label selector + stable (ClusterIP, port) → currently 3 echo pods', c: 'base' },
          { t: 'EndpointSlices track the ready pod IPs behind it', c: 'purple' },
          { t: 'kube-proxy on EVERY node: ClusterIP:80 → DNAT → podIP:8080 (Lesson 7)', c: 'accent' },
        ]);
        on('zCluster', 'client', 'svc', 'kp', 'np', 'e1', 'e2', 'e3', 'lCS', 'lKP', 'lNP', 'lS1', 'lS2', 'lS3', 'hlChip', 'tpChip');
      },
    });

    // 1 — service, endpoints
    s.step({
      name: 'Endpoints: a selector picks the ready pods',
      dur: 6400,
      caption: '<b>The Service does not list pods by hand.</b> It has a selector, <code>app=echo</code>, and the control plane keeps an <strong>EndpointSlice</strong> of the matching Ready pods: here <code>10.244.2.10</code>, <code>10.244.1.8</code> and <code>10.244.2.11</code>, all on port <code>8080</code> (the pods’ <code>containerPort</code>), while the Service itself listens on port <code>80</code> → <code>targetPort: 8080</code>. Pods that are not Ready are left out. Scale to 5 replicas and the slice simply grows.',
      init(h) {
        h.hideAll();
        iptP.set(IPT_BASE);
        ctP.set(EP_BASE, { hl: [3, 4] });
        setTrace([
          { t: '$ kubectl get svc → echo ClusterIP 10.103.11.96 80/TCP · echo-headless None 8080 · echo-nodeport 80:30080', c: 'accent' },
          { t: '$ kubectl get endpointslices -l kubernetes.io/service-name=echo', c: 'accent' },
          { t: 'echo-q4r8z   IPv4   8080   10.244.2.10, 10.244.1.8, 10.244.2.11', c: 'good' },
          { t: 'the slice is updated automatically as pods become Ready / go away', c: 'base' },
        ]);
        on('zCluster', 'svc', 'e1', 'e2', 'e3', 'lS1', 'lS2', 'lS3', 'hlChip', 'tpChip', 'ctP');
        h.active('e1', true); h.active('e2', true); h.active('e3', true);
      },
    });

    // 2 — ClusterIP spreads requests via DNAT
    s.step({
      name: 'ClusterIP: one virtual IP, random DNAT per connection',
      dur: 8600,
      caption: '<b>The ClusterIP is not configured on any interface — it is iptables rules.</b> A packet to <code>10.103.11.96:80</code> hits <code>KUBE-SERVICES</code>, jumps to the Service’s <code>KUBE-SVC-…</code> chain, which picks one of three <code>KUBE-SEP-…</code> chains with probabilities <code>1/3</code>, then <code>1/2</code> of the rest, then the rest — an equal <code>1/3</code> each. The chosen <code>KUBE-SEP</code> chain DNATs the destination to that pod’s <code>10.244.x.y:8080</code>. The pods still see the client’s real Pod IP <code>10.244.2.4</code>. Run <code>curl http://echo</code> repeatedly and the pod name changes every time.',
      init(h) {
        h.hideAll();
        iptP.set(IPT_BASE, { hl: [0, 1, 2, 3, 4] });
        ctP.set(CT_BASE);
        setTrace([
          { t: '$ for i in $(seq 8); do curl -s http://echo; done', c: 'accent' },
          { t: 'pod=echo-54c5d4bdb9-f4pdv client=10.244.2.4   ← 1/3 chance', c: 'good' },
          { t: 'pod=echo-54c5d4bdb9-knkfq client=10.244.2.4   ← next connection, another pod', c: 'good' },
          { t: 'virtual IP is never assigned — iptables rewrites dst to podIP:8080', c: 'base' },
        ]);
        on('client', 'svc', 'e1', 'e2', 'e3', 'lCS', 'lS1', 'lS2', 'lS3', 'iptP', 'kp');
      },
      update(p, h) {
        // call 1 → e1
        h.pkt('pCurl', ['client', 'svc'], run(p, 0.02, 0.2), 1 - seg(p, 0.21, 0.25));
        h.pkt('pD1', ['svc', 'e1'], run(p, 0.24, 0.38), 1 - seg(p, 0.39, 0.43));
        h.pkt('pR1', ['e1', 'svc', 'client'], run(p, 0.42, 0.58));
        // call 2 → e2
        h.pkt('pCurl2', ['client', 'svc'], run(p, 0.52, 0.68), 1 - seg(p, 0.69, 0.73));
        h.pkt('pD2', ['svc', 'e2'], run(p, 0.72, 0.84), 1 - seg(p, 0.85, 0.89));
        h.pkt('pR2', ['e2', 'svc', 'client'], run(p, 0.88, 0.99));
      },
    });

    // 3 — ping fails; conntrack remembers
    s.step({
      name: 'Ping fails — only TCP 80 is DNATed; conntrack remembers',
      dur: 7000,
      caption: '<b>A ClusterIP only exists for the protocols and ports in the rules.</b> <code>ping 10.103.11.96</code> fails: nothing owns that address, and kube-proxy only installed a DNAT rule for TCP port 80, so the ICMP echo goes nowhere. For TCP, <strong>conntrack</strong> records the translation: the original tuple <code>10.244.2.4:46290 → 10.103.11.96:80</code> and the reply tuple <code>10.244.1.8:8080 → 10.244.2.4:46290</code>. That entry is what makes replies come back with the ClusterIP as the source and keeps a connection pinned to the same pod (Lesson 4).',
      init(h) {
        h.hideAll();
        iptP.set(IPT_BASE, { hl: [0], hlCls: 'hl-bad' });
        ctP.set(CT_BASE, { hl: [1, 2] });
        setTrace([
          { t: '$ docker exec netlab-worker2 sh -c "ip addr | grep -c 10.103.11.96" → 0   (no interface owns the VIP)', c: 'base' },
          { t: '$ kubectl exec client -- ping -c1 -W1 10.103.11.96 → 100% packet loss', c: 'bad', b: true },
          { t: 'conntrack -L -d 10.103.11.96 → src=10.244.2.4 dst=10.103.11.96 dport=80', c: 'purple' },
          { t: 'reply mapping src=10.244.1.8 dst=10.244.2.4 sport=8080 dport=46290 [ASSURED]', c: 'good' },
        ]);
        on('client', 'svc', 'lCS', 'ctP', 'kp');
      },
      update(p, h) {
        h.pkt('pPing', ['client', 'svc'], run(p, 0.08, 0.42), 1 - seg(p, 0.38, 0.5));
      },
    });

    // 4 — NodePort
    s.step({
      name: 'NodePort: in from outside through any node',
      dur: 7200,
      caption: '<b>NodePort adds one more DNAT, plus a SNAT.</b> The kind config maps host port <code>30080</code> to the control-plane node’s port <code>30080</code>. <code>curl localhost:30080</code> arrives at a node that runs no echo pod at all — and still gets an answer, because every node forwards NodePort traffic to any pod behind the Service. Notice the pod’s reply: <code>client=172.18.0.2</code>, a node IP, not the real caller — the node also <strong>SNATs</strong> the traffic so replies return through it. <code>externalTrafficPolicy: Local</code> keeps the real client IP, but then nodes without a local pod drop the traffic.',
      init(h) {
        h.hideAll();
        iptP.set(IPT_BASE);
        ctP.set(TYPES, { hl: [1] });
        setTrace([
          { t: '$ for i in 1 2 3; do curl -s localhost:30080; done', c: 'accent' },
          { t: 'pod=echo-54c5d4bdb9-hxb4j client=172.18.0.2', c: 'good' },
          { t: 'pod=echo-54c5d4bdb9-knkfq client=172.18.0.2   ← SNATed: client is the node IP', c: 'warn' },
          { t: 'any node :30080 → DNAT to ClusterIP → DNAT to a pod · reply re-SNATed', c: 'base' },
        ]);
        on('np', 'lNP', 'lKP', 'svc', 'e1', 'e2', 'e3', 'lS1', 'lS2', 'lS3', 'ctP');
        h.active('np', true);
      },
      update(p, h) {
        h.pkt('pNP', [[10, 180], 'np', 'svc', 'e1'], run(p, 0.04, 0.5), 1 - seg(p, 0.51, 0.55));
        h.pkt('pNPR', ['e1', 'svc', 'np', [10, 180]], run(p, 0.62, 0.97));
      },
    });

    // 5 — types recap
    s.step({
      name: 'Four ways to expose a Service',
      dur: 6600,
      caption: '<b>One Service object, four reachability models.</b> <code>ClusterIP</code> (the default) gives a virtual IP reachable inside the cluster, DNATed by every node’s kube-proxy. <code>NodePort</code> builds on ClusterIP and opens the same port (30000–32767, here 30080) on every node. <code>LoadBalancer</code> builds on NodePort and asks the cloud provider for a load balancer — on kind it stays <code>&lt;pending&gt;</code> unless you install something like MetalLB or cloud-provider-kind. And a <strong>headless</strong> Service (<code>clusterIP: None</code>) has no VIP at all: DNS returns the pod IPs directly (Lesson 16) — what StatefulSets use.',
      init(h) {
        h.hideAll();
        iptP.set(IPT_BASE);
        ctP.set(TYPES, { hl: [0, 1, 2, 3] });
        setTrace([
          { t: 'ClusterIP: virtual IP + DNAT on every node — the building block for the rest', c: 'base' },
          { t: 'NodePort: ClusterIP + a port on every node; SNAT hides the real client', c: 'warn' },
          { t: 'LoadBalancer: NodePort + cloud LB (needs a provider; <pending> on kind)', c: 'sky' },
          { t: 'headless: no VIP, no kube-proxy rules — DNS returns the pod IPs directly', c: 'purple', b: true },
        ]);
        on('zCluster', 'client', 'svc', 'kp', 'np', 'e1', 'e2', 'e3', 'lCS', 'lKP', 'lNP', 'lS1', 'lS2', 'lS3', 'hlChip', 'tpChip', 'ctP');
      },
    });

    return s;
  });

  /* ======================================================================
     Lesson 16 — CoreDNS and service discovery
     ====================================================================== */
  GUIDE.addScene(16, function (host) {
    const s = new Stage(host, { label: 'Every pod queries CoreDNS at 10.96.0.10 using its search list and ndots:5; CoreDNS answers cluster Service names from the Kubernetes API, returns pod IPs for headless Services, and forwards other names upstream' });

    s.zone('zCluster', { x: 24, y: 24, w: 952, h: 244, tone: 'muted', label: 'cluster DNS', sub: 'every pod resolves through 10.96.0.10' });

    s.node('client', { x: 44, y: 76, w: 170, h: 58, kind: 'pod', title: 'client', sub: '10.244.2.4', titleSize: 13.5, subSize: 10 });
    s.chip('rChip1', 44, 150, 'nameserver 10.96.0.10', { tone: 'purple', fs: 10, w: 170 });
    s.chip('rChip2', 44, 180, 'ndots:5 · search ×3', { tone: 'sky', fs: 10, w: 170 });

    s.node('dns', { x: 272, y: 62, w: 200, h: 74, kind: 'dns', title: 'CoreDNS', sub: 'kube-dns 10.96.0.10', titleSize: 14.5, subSize: 10 });
    s.node('up', { x: 282, y: 176, w: 180, h: 56, kind: 'cloud', title: 'upstream DNS', sub: 'node /etc/resolv.conf', titleSize: 13, subSize: 9.5 });

    s.node('echo', { x: 586, y: 50, w: 190, h: 50, kind: 'service', title: 'echo', sub: '10.103.11.96', titleSize: 13.5, subSize: 9.5 });
    s.node('headless', { x: 586, y: 108, w: 190, h: 50, kind: 'service', title: 'echo-headless', sub: '3 pod IPs · SRV · :8080', titleSize: 13, subSize: 9.5 });
    s.node('cart', { x: 586, y: 166, w: 190, h: 50, kind: 'service', title: 'cart.shop', sub: '10.100.198.4', titleSize: 13.5, subSize: 9.5 });

    s.link('lQ', 'client', 'dns', { tone: 'purple' });
    s.link('lUp', 'dns', 'up', { tone: 'muted', dashed: true, width: 2 });
    s.link('lE', 'dns', 'echo', { tone: 'pink', width: 1.8 });
    s.link('lH', 'dns', 'headless', { tone: 'purple', width: 1.8 });
    s.link('lC', 'dns', 'cart', { tone: 'pink', width: 1.8 });

    const RES_BASE = [
      { t: 'search default.svc.cluster.local svc.cluster.local cluster.local', c: 'base' },
      { t: 'nameserver 10.96.0.10', c: 'purple' },
      { t: 'options ndots:5', c: 'warn' },
      { t: 'short name: try suffixes in order (same ns → svc → cluster)', c: 'muted' },
      { t: 'name with ≥ 5 dots or a trailing dot: queried as-is', c: 'muted' },
    ];
    const CORE_BASE = [
      { t: '.:53 {', c: 'base' },
      { t: '  kubernetes cluster.local in-addr.arpa ip6.arpa {', c: 'sky' },
      { t: '    pods insecure   ttl 30', c: 'sky' },
      { t: '  }', c: 'sky' },
      { t: '  forward . /etc/resolv.conf   cache 30   loadbalance', c: 'teal' },
    ];

    const resP = s.panel('resP', { x: 24, y: 280, w: 500, h: 136, title: 'resolv.conf inside every pod', tag: 'kubectl exec client -- cat /etc/resolv.conf', tone: 'purple', lineH: 18.5 });
    const coreP = s.panel('coreP', { x: 540, y: 280, w: 436, h: 136, title: 'CoreDNS Corefile', tag: 'kube-system/coredns', tone: 'teal', lineH: 18.5 });
    const trace = s.panel('trace', { x: 24, y: 426, w: 952, h: 118, title: 'what happens', tag: 'trace', tone: 'sky', lineH: 18.5 });
    function setTrace(lines) { trace.set(lines.map((l) => (typeof l === 'string' ? { t: l, c: 'base' } : l))); }

    s.packet('pQ1', { tone: 'dns', r: 6.5 });
    s.packet('pA1', { tone: 'reply', r: 6.5 });
    s.packet('pQ2', { tone: 'drop', r: 6.5 });
    s.packet('pQ3', { tone: 'dns', r: 6.5 });
    s.packet('pA3', { tone: 'reply', r: 6.5 });
    s.packet('pW1', { tone: 'dns', r: 6.5 });
    s.packet('pW2', { tone: 'dns', r: 6.5 });
    s.packet('pW3', { tone: 'dns', r: 6.5 });
    s.packet('pW4', { label: 'www.example.com.', tone: 'dns', fs: 10.5 });
    s.packet('pUpQ', { tone: 'dns', r: 6.5 });
    s.packet('pUpA', { tone: 'reply', r: 6.5 });

    const on = (...ids) => ids.forEach((x) => s.reg[x].classList.add('is-active'));

    // 0 — cast
    s.step({
      name: 'Cluster DNS: one resolver for every pod',
      dur: 6000,
      caption: '<b>CoreDNS runs as Pods behind the Service <code>kube-dns</code> at <code>10.96.0.10</code></b>, and every Pod’s <code>/etc/resolv.conf</code> points at it. It answers Kubernetes names — Services in any namespace, headless Services, SRV records, pod names — and forwards everything else to the node’s upstream DNS. Here the <code>client</code> pod needs to find <code>echo</code> (ClusterIP <code>10.103.11.96</code>), <code>echo-headless</code> (three pods), and <code>cart</code> in namespace <code>shop</code>.',
      init(h) {
        h.hideAll();
        resP.set(RES_BASE);
        coreP.set(CORE_BASE);
        setTrace([
          { t: 'CoreDNS pods ← Service kube-dns 10.96.0.10:53 (UDP/TCP)', c: 'purple' },
          { t: 'every pod’s resolv.conf: nameserver 10.96.0.10 + search list + ndots:5', c: 'base' },
          { t: 'cluster names answered from the API; everything else forwarded upstream', c: 'accent' },
        ]);
        on('zCluster', 'client', 'dns', 'up', 'echo', 'headless', 'cart', 'lQ', 'lUp', 'lE', 'lH', 'lC', 'rChip1', 'rChip2');
      },
    });

    // 1 — resolv.conf & search list
    s.step({
      name: 'resolv.conf: nameserver, search list, ndots:5',
      dur: 7400,
      caption: '<b>The search list is how short names work.</b> A Pod asking for <code>echo</code> actually tries <code>echo.default.svc.cluster.local</code> first (its own namespace), then <code>echo.svc.cluster.local</code>, then <code>echo.cluster.local</code>. CoreDNS answers the first: <code>10.103.11.96</code>, the Service’s ClusterIP. A fully qualified name like <code>echo.default.svc.cluster.local</code> works from anywhere. <code>cart</code> returns <code>NXDOMAIN</code> in namespace <code>default</code> — <code>cart</code> lives in namespace <code>shop</code>, so the short name only searches <code>default</code>.',
      init(h) {
        h.hideAll();
        resP.set(RES_BASE, { hl: [0, 1, 2] });
        coreP.set(CORE_BASE);
        setTrace([
          { t: '$ cat /etc/resolv.conf → search default.svc.cluster.local svc.cluster.local cluster.local', c: 'accent' },
          { t: 'nameserver 10.96.0.10  ·  options ndots:5', c: 'purple' },
          { t: '$ dig +short echo.default.svc.cluster.local → 10.103.11.96', c: 'good' },
          { t: '$ nslookup cart → ** server can’t find cart: NXDOMAIN   (cart is in namespace shop)', c: 'bad' },
        ]);
        on('client', 'dns', 'echo', 'lQ', 'lE', 'resP');
      },
      update(p, h) {
        h.pkt('pQ1', ['client', 'dns'], run(p, 0.04, 0.32), 1 - seg(p, 0.33, 0.36));
        h.pkt('pA1', ['dns', 'client'], run(p, 0.4, 0.64));
        h.pkt('pQ2', ['client', 'dns'], run(p, 0.7, 0.95), 1 - seg(p, 0.9, 0.97));
      },
    });

    // 2 — short names, namespaces, FQDNs
    s.step({
      name: 'Short names, namespaces, FQDNs',
      dur: 7400,
      caption: '<b>One rule explains all the lookups.</b> A name with fewer than 5 dots is tried with each search suffix first, in order: <code>default.svc.cluster.local</code>, <code>svc.cluster.local</code>, <code>cluster.local</code>. So <code>echo</code> becomes <code>echo.default.svc.cluster.local</code> → <code>10.103.11.96</code>. <code>cart</code> fails, because the first suffix makes it <code>cart.default…</code> and there is no cart in <code>default</code>. But <code>cart.shop</code> has a dot, so the second suffix produces <code>cart.shop.svc.cluster.local</code> → <code>10.100.198.4</code> — a Service in another namespace. Cross-namespace clients use <code>&lt;svc&gt;.&lt;ns&gt;</code> or the FQDN.',
      init(h) {
        h.hideAll();
        resP.set(RES_BASE, { hl: [0, 3] });
        coreP.set(CORE_BASE);
        setTrace([
          { t: '$ nslookup echo → Name: echo.default.svc.cluster.local   Address: 10.103.11.96', c: 'good' },
          { t: '$ nslookup cart → NXDOMAIN   (cart.default.svc.cluster.local does not exist)', c: 'bad' },
          { t: '$ nslookup cart.shop → Name: cart.shop.svc.cluster.local   Address: 10.100.198.4', c: 'good', b: true },
          { t: 'short name + suffix = magic · <svc>.<ns> reaches another namespace', c: 'muted' },
        ]);
        on('client', 'dns', 'echo', 'cart', 'lQ', 'lE', 'lC', 'resP');
        h.active('cart', true);
      },
      update(p, h) {
        h.pkt('pQ1', ['client', 'dns'], run(p, 0.03, 0.26), 1 - seg(p, 0.27, 0.3));
        h.pkt('pA1', ['dns', 'client'], run(p, 0.32, 0.5));
        h.pkt('pQ3', ['client', 'dns'], run(p, 0.56, 0.76), 1 - seg(p, 0.77, 0.8));
        h.pkt('pA3', ['dns', 'client'], run(p, 0.83, 0.97));
      },
    });

    // 3 — answer types
    s.step({
      name: 'What CoreDNS answers: VIPs, headless pod IPs, SRV, pod names',
      dur: 7600,
      caption: '<b>Different Service types get different answers.</b> A normal Service name returns its ClusterIP — one address. A <strong>headless</strong> Service (<code>clusterIP: None</code>) returns every ready pod IP: <code>10.244.1.8</code>, <code>10.244.2.10</code>, <code>10.244.2.11</code>. For it, CoreDNS also publishes <strong>SRV</strong> records with the port (<code>8080</code>) and per-pod target names like <code>10-244-2-10.echo-headless.default.svc.cluster.local</code>, and you can look up any pod directly as <code>10-244-1-8.default.pod.cluster.local</code>. That is how StatefulSets and databases let clients address one exact pod instead of a random one.',
      init(h) {
        h.hideAll();
        resP.set(RES_BASE, { hl: [1] });
        coreP.set(CORE_BASE, { hl: [1, 2] });
        setTrace([
          { t: 'echo → A 10.103.11.96   (ClusterIP: one virtual IP, kube-proxy DNATs it)', c: 'pink' },
          { t: 'echo-headless → 10.244.1.8 · 10.244.2.10 · 10.244.2.11   (every Ready pod)', c: 'purple' },
          { t: 'SRV → 0 33 8080 10-244-2-10.echo-headless.default.svc.cluster.local.', c: 'sky' },
          { t: '10-244-1-8.default.pod.cluster.local → 10.244.1.8', c: 'good', b: true },
        ]);
        on('client', 'dns', 'echo', 'headless', 'lQ', 'lE', 'lH', 'coreP');
        h.active('headless', true);
      },
      update(p, h) {
        h.pkt('pQ1', ['client', 'dns'], run(p, 0.03, 0.26), 1 - seg(p, 0.27, 0.3));
        h.pkt('pA1', ['dns', 'client'], run(p, 0.32, 0.5));
        h.pkt('pQ3', ['client', 'dns'], run(p, 0.56, 0.76), 1 - seg(p, 0.77, 0.8));
        h.pkt('pA3', ['dns', 'client'], run(p, 0.83, 0.97));
      },
    });

    // 4 — ndots:5 in action
    s.step({
      name: 'ndots:5: four queries for one external name',
      dur: 8400,
      caption: '<b><code>ndots:5</code> is good for short cluster names and wasteful for the internet.</b> <code>www.example.com</code> has 2 dots — fewer than 5 — so before asking for the name itself, the resolver tries all three search suffixes. <code>dig +search +showsearch</code> shows the four queries: <code>www.example.com.default.svc.cluster.local</code>, <code>…svc.cluster.local</code>, <code>…cluster.local</code>, and finally <code>www.example.com.</code> — the first three answer <code>NXDOMAIN</code> from CoreDNS. For an app calling <code>api.stripe.com</code> in a loop, that is 4× the DNS load and latency. Fixes: end external names with a trailing dot (only 1 query), or lower <code>ndots</code> with <code>dnsConfig</code> in the Pod spec.',
      init(h) {
        h.hideAll();
        resP.set(RES_BASE, { hl: [2, 3, 4], hlCls: 'hl-warn' });
        coreP.set(CORE_BASE, { hl: [4] });
        setTrace([
          { t: 'www.example.com = 2 dots (< 5) → append search suffix 1 → NXDOMAIN', c: 'warn' },
          { t: 'suffix 2 → www.example.com.svc.cluster.local → NXDOMAIN', c: 'warn' },
          { t: 'suffix 3 → www.example.com.cluster.local → NXDOMAIN', c: 'warn' },
          { t: 'www.example.com. → finally the real name (4 queries; 1 with a trailing dot)', c: 'good', b: true },
        ]);
        on('client', 'dns', 'up', 'lQ', 'lUp', 'resP');
      },
      update(p, h) {
        h.pkt('pW1', ['client', 'dns'], run(p, 0.02, 0.2), 1 - seg(p, 0.2, 0.23));
        h.pkt('pW2', ['client', 'dns'], run(p, 0.26, 0.44), 1 - seg(p, 0.44, 0.47));
        h.pkt('pW3', ['client', 'dns'], run(p, 0.5, 0.68), 1 - seg(p, 0.68, 0.71));
        h.pkt('pW4', ['client', 'dns', 'up'], run(p, 0.74, 0.97));
      },
    });

    // 5 — Corefile
    s.step({
      name: 'Inside CoreDNS: kubernetes plugin + forward',
      dur: 6800,
      caption: '<b>The Corefile says it all.</b> The <code>kubernetes</code> plugin serves <code>cluster.local</code> (and reverse zones) from the Kubernetes API: Services, headless pod sets, SRV records, and pod names (<code>pods insecure</code>, TTL 30 s). <code>forward . /etc/resolv.conf</code> sends anything else to the node’s upstream resolver, <code>cache 30</code> caches answers, and <code>loadbalance</code> shuffles multi-record answers so clients spread across headless pods. CoreDNS Pods are themselves behind the <code>kube-dns</code> Service <code>10.96.0.10</code> — a Service like any other, with a ClusterIP and kube-proxy rules.',
      init(h) {
        h.hideAll();
        resP.set(RES_BASE);
        coreP.set(CORE_BASE, { hl: [0, 1, 2, 3, 4] });
        setTrace([
          { t: '$ kubectl -n kube-system get svc kube-dns → 10.96.0.10 · 53/UDP, 53/TCP, 9153/TCP', c: 'accent' },
          { t: 'kubernetes cluster.local → answers from the API (Services, pods, SRV), ttl 30', c: 'sky' },
          { t: 'forward . /etc/resolv.conf → everything else to the upstream resolver', c: 'teal' },
          { t: 'cache 30 · loadbalance shuffles multi-record answers (headless spread)', c: 'good', b: true },
        ]);
        on('dns', 'up', 'client', 'lQ', 'lUp', 'echo', 'headless', 'cart', 'lE', 'lH', 'lC', 'coreP');
      },
      update(p, h) {
        h.pkt('pUpQ', ['client', 'dns', 'up'], run(p, 0.06, 0.46), 1 - seg(p, 0.47, 0.5));
        h.pkt('pUpA', ['up', 'dns', 'client'], run(p, 0.56, 0.94));
      },
    });

    return s;
  });

  /* ======================================================================
     Lesson 17 — Ingress (and Gateway API)
     ====================================================================== */
  GUIDE.addScene(17, function (host) {
    const s = new Stage(host, { label: 'An HTTP request from localhost:8088 through the kind port map and the CNI hostPort DNAT to Traefik, which routes by Host header and path directly to shop and blog pods' });

    s.zone('zHost', { x: 24, y: 24, w: 206, h: 232, tone: 'muted', label: 'your machine', sub: 'curl :8088' });
    s.zone('zNode', { x: 246, y: 24, w: 730, h: 232, tone: 'sky', label: 'control-plane node (kind)', sub: 'port map 8088 → :80' });

    s.node('user', { x: 42, y: 76, w: 170, h: 62, kind: 'user', title: 'curl', sub: 'requests :8088', titleSize: 14, subSize: 10 });
    s.chip('uChip1', 42, 154, 'Host: shop.localtest.me', { tone: 'purple', fs: 9.5, w: 170 });
    s.chip('uChip2', 42, 184, '*.localtest.me → 127.0.0.1', { tone: 'muted', fs: 9.5, w: 170 });

    s.node('node80', { x: 264, y: 82, w: 176, h: 64, kind: 'gateway', title: 'node :80', sub: 'hostPort → portmap', titleSize: 13.5, subSize: 9.5 });
    s.node('traefik', { x: 462, y: 80, w: 186, h: 68, kind: 'proxy', title: 'Traefik', sub: 'L7 router · :80', titleSize: 14.5, subSize: 10 });

    s.node('shop1', { x: 704, y: 60, w: 250, h: 48, kind: 'pod', title: 'shop-…-w4xcc', sub: 'app=shop · 10.244.1.10:8080', titleSize: 13, subSize: 9 });
    s.node('shop2', { x: 704, y: 112, w: 250, h: 48, kind: 'pod', title: 'shop-…-9x2hk', sub: 'app=shop · :8080', titleSize: 13, subSize: 9 });
    s.node('blog', { x: 704, y: 164, w: 250, h: 48, kind: 'pod', title: 'blog-…-phpxm', sub: 'app=blog · :8080', titleSize: 13, subSize: 9 });

    s.chip('pmChip', 264, 166, 'CNI-HOSTPORT-DNAT', { tone: 'amber', fs: 10, w: 176 });
    s.chip('l7Chip', 462, 166, 'Host + path → backend', { tone: 'orange', fs: 10, w: 186 });
    s.chip('skipChip', 462, 198, '→ pod IP :8080 (ClusterIP skipped)', { tone: 'purple', fs: 9.5, w: 186 });

    s.link('lHost', 'user', 'node80', { tone: 'teal' });
    s.link('lHP', 'node80', 'traefik', { tone: 'amber', width: 2.2 });
    s.link('lT1', 'traefik', 'shop1', { tone: 'orange', width: 1.8 });
    s.link('lT2', 'traefik', 'shop2', { tone: 'orange', width: 1.8 });
    s.link('lT3', 'traefik', 'blog', { tone: 'orange', width: 1.8 });

    const ING_BASE = [
      { t: 'host shop.localtest.me   /      → shop:80 (Prefix)', c: 'pink' },
      { t: 'host www.localtest.me    /blog  → blog:80 (Prefix)', c: 'sky' },
      { t: '                          /shop  → shop:80 (Prefix)', c: 'pink' },
      { t: 'no rule matches → 404 page not found', c: 'muted' },
      { t: 'Ingress = rules only · a controller must watch and apply them', c: 'muted' },
    ];
    const LOG_BASE = [
      { t: 'access log: "GET /shop/cart HTTP/1.1" 200 … 1ms', c: 'base' },
      { t: 'backend "http://10.244.1.10:8080"  ← a pod IP', c: 'orange' },
      { t: 'client 172.18.0.1 (Docker gateway, hostPort SNAT)', c: 'sky' },
      { t: 'same IP :8088 → different apps by Host + path (L7)', c: 'good' },
    ];
    const NAT_LINES = [
      { t: '-A PREROUTING -m addrtype --dst-type LOCAL → CNI-HOSTPORT-DNAT', c: 'base', size: 11.2 },
      { t: '-A OUTPUT     -m addrtype --dst-type LOCAL → CNI-HOSTPORT-DNAT', c: 'base', size: 11.2 },
      { t: 'CNI-HOSTPORT-DNAT: node :80 → Traefik pod 10.244.0.5:80', c: 'amber' },
      { t: 'same pattern as Docker -p (Lesson 7) — hostPort for pods', c: 'muted' },
    ];

    const ingP = s.panel('ingP', { x: 24, y: 268, w: 500, h: 138, title: 'Ingress web — the rules', tag: 'ingressClassName: traefik', tone: 'purple', lineH: 18.5 });
    const logP = s.panel('logP', { x: 540, y: 268, w: 436, h: 138, title: 'access log & plumbing', tag: 'traefik logs · iptables', tone: 'teal', lineH: 18.5 });
    const trace = s.panel('trace', { x: 24, y: 416, w: 952, h: 126, title: 'what happens', tag: 'trace', tone: 'sky', lineH: 18.5 });
    function setTrace(lines) { trace.set(lines.map((l) => (typeof l === 'string' ? { t: l, c: 'base' } : l))); }

    s.packet('pShop1', { label: 'GET /', tone: 'request', fs: 11 });
    s.packet('pShop2', { label: 'GET /', tone: 'request', fs: 11 });
    s.packet('pBlog', { label: 'GET /blog', tone: 'request', fs: 11 });
    s.packet('pCart', { label: 'GET /shop/cart', tone: 'request', fs: 10.5 });
    s.packet('pOther', { label: 'GET /other', tone: 'drop', fs: 10.5 });
    s.packet('pUnknown', { label: 'unknown host', tone: 'drop', fs: 10.5 });
    s.packet('pR1', { tone: 'reply', r: 6.5 });
    s.packet('pR2', { tone: 'reply', r: 6.5 });
    s.packet('pHP', { tone: 'control', r: 6.5 });

    const on = (...ids) => ids.forEach((x) => s.reg[x].classList.add('is-active'));

    // 0 — cast
    s.step({
      name: 'Services are L4; websites need L7',
      dur: 6200,
      caption: '<b>A Service balances IP and port — it cannot read HTTP.</b> Real sites need routing by <strong>Host header</strong> and <strong>path</strong>, TLS, and one public address for many apps. An <strong>Ingress</strong> object is just the routing rules; an <strong>Ingress controller</strong> — here Traefik — is a reverse-proxy Pod that watches Ingress objects and configures itself. Without a controller, an Ingress does nothing. Traffic reaches Traefik through the control-plane node’s port 80: kind maps host port <code>8088</code> to it, and a <code>hostPort</code> on the Traefik Pod catches it via the CNI <code>portmap</code> plugin (Lesson 14). Two apps, <code>shop</code> (2 pods) and <code>blog</code> (1 pod), sit behind it.',
      init(h) {
        h.hideAll();
        ingP.set(ING_BASE);
        logP.set(LOG_BASE);
        setTrace([
          { t: 'Service = L4 (IP + port). Websites need L7: Host header + path, TLS', c: 'base' },
          { t: 'Ingress object = rules · Ingress controller (Traefik) = the reverse proxy', c: 'base' },
          { t: 'curl localhost:8088 → kind port map → node :80 → hostPort DNAT → Traefik', c: 'accent' },
        ]);
        on('zHost', 'zNode', 'user', 'node80', 'traefik', 'shop1', 'shop2', 'blog', 'lHost', 'lHP', 'lT1', 'lT2', 'lT3', 'uChip1', 'uChip2', 'pmChip', 'l7Chip', 'skipChip');
      },
    });

    // 1 — host routing + load balancing
    s.step({
      name: 'Host routing: shop.localtest.me → shop pods',
      dur: 7600,
      caption: '<b>The Host header picks the backend.</b> Both requests go to the same IP and port (<code>localhost:8088/</code>), but with <code>Host: shop.localtest.me</code>, which matches the first Ingress rule → Service <code>shop</code>. Traefik load-balances across the two ready shop pods, so two identical requests return different pod names: <code>shop-…-w4xcc</code> and <code>shop-…-9x2hk</code> (both <code>[200]</code>). <code>*.localtest.me</code> resolves to <code>127.0.0.1</code> publicly, but we set the <code>Host</code> header by hand with <code>curl -H</code> so no DNS is needed.',
      init(h) {
        h.hideAll();
        ingP.set(ING_BASE, { hl: [0] });
        logP.set(LOG_BASE);
        setTrace([
          { t: '$ curl -H "Host: shop.localtest.me" localhost:8088/', c: 'accent' },
          { t: 'app=shop pod=shop-57d849cd5c-w4xcc [200]', c: 'good' },
          { t: 'app=shop pod=shop-57d849cd5c-9x2hk [200]   ← 2nd request, other pod', c: 'good' },
          { t: 'one Host → the shop Service/pods; the controller load-balances them', c: 'base' },
        ]);
        on('user', 'node80', 'traefik', 'shop1', 'shop2', 'lHost', 'lHP', 'lT1', 'lT2', 'ingP', 'uChip1');
      },
      update(p, h) {
        h.pkt('pShop1', ['user', 'node80', 'traefik', 'shop1'], run(p, 0.03, 0.38), 1 - seg(p, 0.39, 0.42));
        h.pkt('pR1', ['shop1', 'traefik', 'node80', 'user'], run(p, 0.42, 0.5));
        h.pkt('pShop2', ['user', 'node80', 'traefik', 'shop2'], run(p, 0.53, 0.86), 1 - seg(p, 0.87, 0.9));
        h.pkt('pR2', ['shop2', 'traefik', 'node80', 'user'], run(p, 0.9, 0.99));
      },
    });

    // 2 — path routing
    s.step({
      name: 'Path routing: /blog → blog, /shop → shop',
      dur: 7600,
      caption: '<b>Host <code>www.localtest.me</code> has two path rules.</b> <code>/blog</code> is a <code>Prefix</code> match → Service <code>blog</code>, which returns <code>app=blog pod=blog-…-phpxm</code>. <code>/shop/cart</code> matches the Prefix <code>/shop</code> → Service <code>shop</code> (note: the path is passed through; Traefik picks the backend, it does not strip the prefix unless you add a middleware). Same IP, same port, same Host — only the URL path differs. A Service (L4) only sees IP and port, so it could never do this; that is the whole reason Ingress exists.',
      init(h) {
        h.hideAll();
        ingP.set(ING_BASE, { hl: [1, 2] });
        logP.set(LOG_BASE);
        setTrace([
          { t: '$ curl -H "Host: www.localtest.me" localhost:8088/blog', c: 'accent' },
          { t: 'app=blog pod=blog-6c8dcb8b49-phpxm [200]     ← /blog Prefix → blog', c: 'good' },
          { t: '$ curl -H "Host: www.localtest.me" localhost:8088/shop/cart', c: 'accent' },
          { t: 'app=shop pod=shop-57d849cd5c-w4xcc [200]     ← /shop Prefix → shop', c: 'good', b: true },
        ]);
        on('user', 'node80', 'traefik', 'shop1', 'blog', 'lHost', 'lHP', 'lT1', 'lT3', 'ingP');
      },
      update(p, h) {
        h.pkt('pBlog', ['user', 'node80', 'traefik', 'blog'], run(p, 0.03, 0.38), 1 - seg(p, 0.39, 0.42));
        h.pkt('pR1', ['blog', 'traefik', 'node80', 'user'], run(p, 0.42, 0.5));
        h.pkt('pCart', ['user', 'node80', 'traefik', 'shop1'], run(p, 0.54, 0.88), 1 - seg(p, 0.89, 0.92));
        h.pkt('pR2', ['shop1', 'traefik', 'node80', 'user'], run(p, 0.92, 0.99));
      },
    });

    // 3 — 404s and the access log / direct-to-pod
    s.step({
      name: '404s — and where the request really went',
      dur: 8200,
      caption: '<b>No matching rule means 404, not a crash.</b> <code>www.localtest.me /other</code> matches no path and <code>unknown.localtest.me /</code> matches no host, so Traefik itself answers <code>404 page not found</code>. When a request does match, look at Traefik’s access log: <code>"GET /shop/cart HTTP/1.1" 200 … "http://10.244.1.10:8080" 1ms</code>. The backend is <code>10.244.1.10:8080</code> — a <strong>Pod IP</strong>, not the <code>shop</code> Service’s ClusterIP. Traefik watches EndpointSlices and load-balances straight to ready pods, skipping kube-proxy’s DNAT (Lesson 15) on the backend hop. The client shows as <code>172.18.0.1</code>, the Docker gateway, because of the hostPort DNAT/SNAT.',
      init(h) {
        h.hideAll();
        ingP.set(ING_BASE, { hl: [3] });
        logP.set(LOG_BASE, { hl: [0, 1, 2] });
        setTrace([
          { t: 'www.localtest.me /other  → 404 page not found [404]   ← no path matched', c: 'bad' },
          { t: 'unknown.localtest.me /    → 404 page not found [404]   ← unknown host', c: 'bad' },
          { t: 'traefik log: "GET /shop/cart HTTP/1.1" 200 … "http://10.244.1.10:8080" 1ms', c: 'accent' },
          { t: 'backend = 10.244.1.10:8080 (a POD IP) · client = 172.18.0.1 (SNATed gateway)', c: 'good', b: true },
        ]);
        on('user', 'node80', 'traefik', 'shop1', 'lHost', 'lHP', 'lT1', 'ingP', 'logP');
        h.active('shop1', true);
      },
      update(p, h) {
        h.pkt('pOther', ['user', 'node80', 'traefik'], run(p, 0.03, 0.24), 1 - seg(p, 0.22, 0.3));
        h.pkt('pUnknown', ['user', 'node80', 'traefik'], run(p, 0.3, 0.46), 1 - seg(p, 0.44, 0.5));
        h.pkt('pCart', ['user', 'node80', 'traefik', 'shop1'], run(p, 0.56, 0.88), 1 - seg(p, 0.89, 0.92));
        h.pkt('pR1', ['shop1', 'traefik', 'node80', 'user'], run(p, 0.92, 0.99));
      },
    });

    // 4 — hostPort plumbing + Gateway API
    s.step({
      name: 'hostPort plumbing — and the Gateway API',
      dur: 6800,
      caption: '<b>Getting to Traefik is Docker-style port publishing again.</b> kind maps your host’s <code>8088</code> to the control-plane container’s port <code>80</code>; inside that node, the CNI <code>portmap</code> plugin (Lesson 14) installed <code>CNI-HOSTPORT-DNAT</code> rules, chained from <code>PREROUTING</code> and <code>OUTPUT</code> for any local-destination packet. They DNAT node port 80 to the Traefik Pod at <code>10.244.0.5:80</code> — exactly the pattern of <code>docker run -p</code> (Lesson 7). For new projects, the <strong>Gateway API</strong> is the successor to Ingress: <code>GatewayClass</code> and <code>Gateway</code> owned by the platform team, <code>HTTPRoute</code> owned by app teams, with header matching, traffic splitting and TCP/gRPC routes built in.',
      init(h) {
        h.hideAll();
        ingP.set(ING_BASE);
        logP.set(NAT_LINES, { hl: [0, 1, 2] });
        setTrace([
          { t: 'kind port map: localhost:8088 → control-plane container :80', c: 'base' },
          { t: '$ iptables-save -t nat | grep CNI-HOSTPORT → PREROUTING / OUTPUT chains', c: 'accent' },
          { t: 'CNI portmap DNATs node :80 → Traefik pod 10.244.0.5:80 (same as Docker -p)', c: 'amber' },
          { t: 'Gateway API: GatewayClass / Gateway (platform) + HTTPRoute (app team) — successor', c: 'purple' },
        ]);
        on('node80', 'traefik', 'lHP', 'pmChip', 'l7Chip', 'logP', 'zNode', 'user', 'lHost');
      },
      update(p, h) {
        h.pkt('pHP', [[10, 107], 'user', 'node80', 'traefik'], run(p, 0.08, 0.75));
      },
    });

    return s;
  });

  /* ======================================================================
     Lesson 18 — NetworkPolicy (firewalling pods)
     ====================================================================== */
  GUIDE.addScene(18, function (host) {
    const s = new Stage(host, { label: 'Pods api and intruder try to reach db on port 5432: open by default, then locked to role=api by a NetworkPolicy gate, then relabelled, then restricted by an egress policy that only allows DNS' });

    s.zone('zNs', { x: 24, y: 24, w: 952, h: 250, tone: 'muted', label: 'namespace default', sub: 'flat by default — policies are opt-in' });

    s.node('api', { x: 40, y: 64, w: 160, h: 58, kind: 'pod', title: 'api', sub: 'role=api', titleSize: 13.5, subSize: 10 });
    s.node('intruder', { x: 40, y: 148, w: 160, h: 58, kind: 'pod', title: 'intruder', sub: 'no labels', titleSize: 13.5, subSize: 10 });
    const labChip = s.chip('labChip', 40, 220, 'labels: (none)', { tone: 'warn', fs: 10.5, w: 160 });

    s.node('pol', { x: 270, y: 92, w: 190, h: 78, kind: 'shield', title: 'NetworkPolicy', sub: 'db-allow-api-only', titleSize: 13.5, subSize: 9.5 });
    s.node('db', { x: 768, y: 96, w: 176, h: 70, kind: 'db', title: 'db', sub: 'app=db · :5432', titleSize: 14.5, subSize: 10 });
    s.node('dns', { x: 286, y: 194, w: 170, h: 48, kind: 'dns', title: 'CoreDNS', sub: '10.96.0.10:53', titleSize: 13, subSize: 9.5 });
    s.node('echo', { x: 520, y: 194, w: 160, h: 48, kind: 'service', title: 'echo', sub: '10.103.11.96:80', titleSize: 13, subSize: 9.5 });

    s.link('lApi', 'api', 'pol', { tone: 'teal' });
    s.link('lInt', 'intruder', 'pol', { tone: 'amber' });
    s.link('lDb', 'pol', 'db', { tone: 'teal', width: 2.2 });
    s.link('lDns', 'intruder', 'dns', { tone: 'purple', dashed: true, width: 1.8 });

    const POL_BASE = [
      { t: 'podSelector: { app: db }        ← the pods protected', c: 'muted' },
      { t: 'policyTypes: [Ingress]', c: 'base' },
      { t: 'ingress:', c: 'base' },
      { t: '- from: [{ podSelector: { role: api } }]', c: 'good' },
      { t: '  ports: [{ protocol: TCP, port: 5432 }]', c: 'good' },
    ];
    const LOGIC_BASE = [
      { t: 'default: every pod ↔ every pod (open)', c: 'base' },
      { t: 'after db-policy: db allows only role=api on 5432', c: 'good' },
      { t: 'api → db:5432        db says hi', c: 'good' },
      { t: 'intruder → db:5432   (timed out)  ← dropped, not refused', c: 'bad' },
      { t: 'policies only ADD allows; they combine as a union', c: 'muted' },
    ];
    const EGRESS_LINES = [
      { t: 'locked-egress: podSelector { locked: "true" }', c: 'warn' },
      { t: 'policyTypes: [Egress] → deny all egress, except:', c: 'base' },
      { t: 'to kube-dns (k8s-app=kube-dns), UDP/TCP 53 only', c: 'purple' },
      { t: 'db blocked (egress) · echo blocked (egress) · DNS OK', c: 'good' },
      { t: 'traffic must be allowed at BOTH ends: egress + ingress', c: 'accent' },
    ];

    const polP = s.panel('polP', { x: 24, y: 282, w: 500, h: 136, title: 'NetworkPolicy db-allow-api-only', tag: 'Ingress · TCP 5432', tone: 'red', lineH: 18.5 });
    const logicP = s.panel('logicP', { x: 540, y: 282, w: 436, h: 136, title: 'policy logic', tag: 'labels + ports', tone: 'teal', lineH: 18.5 });
    const trace = s.panel('trace', { x: 24, y: 426, w: 952, h: 118, title: 'what happens', tag: 'trace', tone: 'sky', lineH: 18.5 });
    function setTrace(lines) { trace.set(lines.map((l) => (typeof l === 'string' ? { t: l, c: 'base' } : l))); }

    s.packet('pApi', { tone: 'request', r: 6.5 });
    s.packet('pApiR', { tone: 'reply', r: 6.5 });
    s.packet('pInt', { tone: 'request', r: 6.5 });
    s.packet('pIntR', { tone: 'reply', r: 6.5 });
    s.packet('pIntX', { tone: 'drop', r: 7 });
    s.packet('pInt2', { tone: 'request', r: 6.5 });
    s.packet('pInt2R', { tone: 'reply', r: 6.5 });
    s.packet('pInt3', { tone: 'drop', r: 7 });
    s.packet('pDns', { tone: 'dns', r: 6.5 });
    s.packet('pDnsR', { tone: 'reply', r: 6.5 });
    s.packet('pEchoX', { tone: 'drop', r: 7 });

    const on = (...ids) => ids.forEach((x) => s.reg[x].classList.add('is-active'));
    const setIntruder = (h, sub, label) => {
      h.node('intruder').setSub(sub);
      labChip.set(label);
    };

    // 0 — cast
    s.step({
      name: 'Flat network by default — policy is opt-in',
      dur: 6000,
      caption: '<b>By default every Pod can reach every Pod</b> (Lesson 12’s flat network). A <strong>NetworkPolicy</strong> selects Pods by <em>label</em> and says which traffic they may receive (<code>Ingress</code>) and/or send (<code>Egress</code>). Here <code>db</code> (labelled <code>app=db</code>, listening on 5432) is tried by <code>api</code> (<code>role=api</code>) and by <code>intruder</code> (no labels). The policies are YAML objects stored by the Kubernetes API — but <em>the CNI enforces them</em>; if your CNI does not support policy, they are silently ignored.',
      init(h) {
        h.hideAll();
        setIntruder(h, 'no labels', 'labels: (none)');
        polP.set(POL_BASE);
        logicP.set(LOGIC_BASE);
        setTrace([
          { t: 'default: every pod reaches every pod (flat network, Lesson 12)', c: 'base' },
          { t: 'NetworkPolicy = label selector + allowed peers/ports (ingress and/or egress)', c: 'base' },
          { t: 'the API server stores policies; the CNI (kindnet, kube-router…) enforces', c: 'accent' },
        ]);
        on('zNs', 'api', 'intruder', 'labChip', 'pol', 'db', 'dns', 'echo', 'lApi', 'lInt', 'lDb', 'lDns');
      },
    });

    // 1 — before policy: wide open
    s.step({
      name: 'Before the policy: wide open',
      dur: 6800,
      caption: '<b>No policy selects <code>db</code>, so everything is allowed.</b> <code>api</code> runs <code>nc -w2 $DB 5432</code> and gets <code>db says hi</code>. <code>intruder</code> runs the same command and also gets <code>db says hi</code> — no labels needed, no ports to open. This is the starting point for every Pod in a cluster that has no NetworkPolicy objects. Watch what changes when one policy is applied.',
      init(h) {
        h.hideAll();
        setIntruder(h, 'no labels', 'labels: (none)');
        polP.set(POL_BASE);
        logicP.set(LOGIC_BASE, { hl: [0, 2] });
        setTrace([
          { t: '$ kubectl exec api -- nc -w2 $DB 5432      → db says hi', c: 'good' },
          { t: '$ kubectl exec intruder -- nc -w2 $DB 5432 → db says hi', c: 'good' },
          { t: 'no policy selects db → every pod may connect on any port', c: 'base' },
          { t: 'next: allow only role=api into db on 5432', c: 'muted' },
        ]);
        on('api', 'intruder', 'db', 'lApi', 'lInt', 'lDb', 'logicP');
      },
      update(p, h) {
        h.pkt('pApi', ['api', 'pol', 'db'], run(p, 0.03, 0.32), 1 - seg(p, 0.33, 0.36));
        h.pkt('pApiR', ['db', 'pol', 'api'], run(p, 0.38, 0.55));
        h.pkt('pInt', ['intruder', 'pol', 'db'], run(p, 0.56, 0.8), 1 - seg(p, 0.81, 0.84));
        h.pkt('pIntR', ['db', 'pol', 'intruder'], run(p, 0.86, 0.98));
      },
    });

    // 2 — allow only role=api into db
    s.step({
      name: 'Allow only role=api into db on 5432',
      dur: 7400,
      caption: '<b>One policy flips <code>db</code> to deny-by-default.</b> <code>db-allow-api-only</code> selects <code>app=db</code> for <code>Ingress</code> and allows only peers with <code>role=api</code> on TCP 5432. <code>api</code> still gets <code>db says hi</code>. <code>intruder</code> is dropped <em>silently</em>: <code>nc</code> waits and prints <code>(timed out)</code> — not “connection refused”. That distinction matters when debugging (Lesson 19): refused means something answered; a timeout often means a policy dropped it. Policies only add allows, and traffic must be allowed at the receiver (ingress); replies are allowed automatically because the firewall is stateful (conntrack, Lesson 4).',
      init(h) {
        h.hideAll();
        setIntruder(h, 'no labels', 'labels: (none)');
        polP.set(POL_BASE, { hl: [3, 4] });
        logicP.set(LOGIC_BASE, { hl: [1, 2, 3] });
        setTrace([
          { t: 'api → db:5432         db says hi            (role=api matches)', c: 'good' },
          { t: 'intruder → db:5432    (timed out)           ← dropped silently', c: 'bad', b: true },
          { t: 'once selected for Ingress: deny by default, except what policies allow', c: 'base' },
          { t: 'replies always allowed — stateful firewall: RELATED,ESTABLISHED ACCEPT', c: 'muted' },
        ]);
        on('api', 'intruder', 'db', 'pol', 'lApi', 'lInt', 'lDb', 'polP', 'logicP');
        h.active('pol', true);
      },
      update(p, h) {
        h.pkt('pApi', ['api', 'pol', 'db'], run(p, 0.03, 0.26), 1 - seg(p, 0.27, 0.3));
        h.pkt('pApiR', ['db', 'pol', 'api'], run(p, 0.32, 0.46));
        h.pkt('pInt', ['intruder', 'pol'], run(p, 0.52, 0.74), 1 - seg(p, 0.72, 0.82));
        h.pkt('pIntX', ['intruder', 'pol'], run(p, 0.86, 0.97), 1 - seg(p, 0.93, 0.98));
      },
    });

    // 3 — labels are the identity
    s.step({
      name: 'Labels are the identity',
      dur: 7600,
      caption: '<b>Policies select by labels, not names or IPs.</b> Give <code>intruder</code> the label <code>role=api</code> and suddenly it <em>is</em> an api Pod as far as every policy is concerned: the next <code>nc</code> gets <code>db says hi</code>. Remove the label (<code>kubectl label pod intruder role-</code>) and the connection times out again. Nothing about the Pod’s IP, node or image changed — only a key/value pair. That is why RBAC on who can label and create Pods matters: anyone who can set labels can change who is allowed.',
      init(h) {
        h.hideAll();
        setIntruder(h, 'role=api', 'role=api');
        polP.set(POL_BASE, { hl: [3, 4] });
        logicP.set(LOGIC_BASE, { hl: [1, 2, 3] });
        setTrace([
          { t: '$ kubectl label pod intruder role=api; sleep 5; nc db 5432 → db says hi', c: 'good' },
          { t: 'same pod, same IP — only the label changed, and it now matches', c: 'base' },
          { t: '$ kubectl label pod intruder role- → blocked again (timed out)', c: 'bad' },
          { t: 'identity = labels · anyone who can set labels changes who is allowed', c: 'warn', b: true },
        ]);
        on('intruder', 'pol', 'db', 'lInt', 'lDb', 'labChip', 'logicP');
        h.active('intruder', true);
      },
      update(p, h) {
        h.pkt('pInt2', ['intruder', 'pol', 'db'], run(p, 0.04, 0.32), 1 - seg(p, 0.33, 0.36));
        h.pkt('pInt2R', ['db', 'pol', 'intruder'], run(p, 0.38, 0.54));
        h.pkt('pInt3', ['intruder', 'pol'], run(p, 0.68, 0.94), 1 - seg(p, 0.88, 0.97));
      },
    });

    // 4 — egress lockdown
    s.step({
      name: 'Egress: lock a pod down to DNS only',
      dur: 8200,
      caption: '<b>Egress policies restrict where a Pod may send traffic.</b> <code>locked-egress</code> selects <code>locked=true</code> and allows outgoing traffic to one place only: CoreDNS (namespaceSelector <code>{}</code> + <code>k8s-app=kube-dns</code>, UDP/TCP 53). Our <code>intruder</code> has <code>locked=true</code> <em>and</em> <code>role=api</code>, so <code>db</code>’s ingress policy would let it in — yet it still times out, because its own egress is denied. So does <code>curl http://echo</code>. DNS still works: <code>nslookup echo.default.svc.cluster.local</code> returns <code>10.103.11.96</code>. Traffic must be allowed on <strong>both ends</strong>; always allow DNS when restricting egress, or everything breaks in confusing ways.',
      init(h) {
        h.hideAll();
        setIntruder(h, 'locked · role=api', 'locked=true');
        polP.set(POL_BASE);
        logicP.set(EGRESS_LINES, { hl: [1, 2, 3] });
        setTrace([
          { t: 'intruder has locked=true + role=api: db ingress policy would allow it…', c: 'base' },
          { t: '…but egress policy denies it → db: (timed out) · echo: (timed out)', c: 'bad' },
          { t: 'nslookup echo.default.svc.cluster.local → 10.103.11.96   (DNS allowed)', c: 'good', b: true },
          { t: 'allowed on BOTH ends: egress from sender + ingress at receiver', c: 'warn' },
        ]);
        on('intruder', 'labChip', 'dns', 'lDns', 'echo', 'logicP');
        h.active('intruder', true);
      },
      update(p, h) {
        h.pkt('pDns', ['intruder', 'dns'], run(p, 0.03, 0.2), 1 - seg(p, 0.21, 0.24));
        h.pkt('pDnsR', ['dns', 'intruder'], run(p, 0.26, 0.4));
        h.pkt('pIntX', ['intruder', 'pol'], run(p, 0.46, 0.62), 1 - seg(p, 0.58, 0.68));
        h.pkt('pEchoX', ['intruder', [240, 258], [490, 258], 'echo'], run(p, 0.7, 0.93), 1 - seg(p, 0.84, 0.95));
      },
    });

    // 5 — enforcement
    s.step({
      name: 'Who enforces it? The CNI',
      dur: 6600,
      caption: '<b>The API server only stores policies; the CNI makes them real.</b> On kind, <code>kindnet</code> enforces them with nftables (its built-in kube-network-policies engine). If your kernel lacks the feature it needs, policies are silently <em>not</em> enforced — a perfect illustration of the rule that the CNI must support NetworkPolicy. In the lesson’s sandbox, <code>kube-router</code> in firewall-only mode (iptables + ipsets) was added; its rules are readable: <code>KUBE-NWPLCY-COMMON … --ctstate RELATED,ESTABLISHED -j ACCEPT</code> (replies always OK) and <code>--ctstate INVALID -j DROP</code>. Flannel, by contrast, has no policy support at all — if <code>intruder</code> still connects after applying a policy, check the CNI first.',
      init(h) {
        h.hideAll();
        setIntruder(h, 'locked · role=api', 'locked=true');
        polP.set(POL_BASE);
        logicP.set(LOGIC_BASE, { hl: [0, 1, 4] });
        setTrace([
          { t: 'the API server stores NetworkPolicy objects — the CNI enforces them', c: 'base' },
          { t: 'kindnet: nftables (kube-network-policies) · lab: kube-router iptables + ipsets', c: 'accent' },
          { t: 'KUBE-NWPLCY-COMMON … --ctstate RELATED,ESTABLISHED -j ACCEPT  (replies OK)', c: 'good' },
          { t: 'Flannel: no policy support → policies are silently ignored', c: 'bad' },
        ]);
        on('zNs', 'api', 'intruder', 'db', 'dns', 'echo', 'pol', 'logicP', 'labChip');
        h.active('pol', true);
      },
    });

    return s;
  });

  /* ======================================================================
     Lesson 19 — Debugging toolkit
     ====================================================================== */
  GUIDE.addScene(19, function (host) {
    const s = new Stage(host, { label: 'Debugging two broken echo Services: broken-selector has no endpoints so kube-proxy REJECTs it, broken-port DNATs to port 80 where nothing listens, and the healthy echo Service works; a triage ladder and debugging tools sit below' });

    s.zone('zCluster', { x: 24, y: 24, w: 952, h: 214, tone: 'muted', label: 'cluster' });

    s.node('client', { x: 44, y: 76, w: 150, h: 56, kind: 'pod', title: 'client', sub: '10.244.2.4', titleSize: 13.5, subSize: 10 });
    s.node('bSel', { x: 230, y: 40, w: 210, h: 56, kind: 'service', title: 'broken-selector', sub: 'ClusterIP · 0 endpoints', titleSize: 13, subSize: 9.5 });
    s.node('bPort', { x: 230, y: 104, w: 210, h: 56, kind: 'service', title: 'broken-port', sub: '80 → targetPort 80', titleSize: 13, subSize: 9.5 });
    s.node('echo', { x: 230, y: 168, w: 210, h: 52, kind: 'service', title: 'echo', sub: '80 → targetPort 8080', titleSize: 13, subSize: 9.5 });

    s.node('e1', { x: 700, y: 44, w: 250, h: 46, kind: 'pod', title: 'echo-…-f4pdv', sub: '10.244.1.8:8080', titleSize: 12.5, subSize: 9.5 });
    s.node('e2', { x: 700, y: 98, w: 250, h: 46, kind: 'pod', title: 'echo-…-knkfq', sub: '10.244.2.10:8080', titleSize: 12.5, subSize: 9.5 });
    s.node('e3', { x: 700, y: 152, w: 250, h: 46, kind: 'pod', title: 'echo-…-hxb4j', sub: '10.244.2.11:8080', titleSize: 12.5, subSize: 9.5 });

    s.chip('selChip', 456, 50, 'selector app: ech0 → 0 pods', { tone: 'bad', fs: 10, w: 196 });
    s.chip('portChip', 456, 114, 'targetPort 80 ≠ 8080', { tone: 'bad', fs: 10, w: 196 });

    s.link('lC1', 'client', 'bSel', { tone: 'teal' });
    s.link('lC2', 'client', 'bPort', { tone: 'teal' });
    s.link('lC3', 'client', 'echo', { tone: 'teal' });
    s.link('lE1', 'echo', 'e1', { tone: 'muted', width: 1.4 });
    s.link('lE2', 'echo', 'e2', { tone: 'muted', width: 1.4 });
    s.link('lE3', 'echo', 'e3', { tone: 'muted', width: 1.4 });
    s.link('lBP1', 'bPort', 'e1', { tone: 'red', dashed: true, width: 1.4 });
    s.link('lBP2', 'bPort', 'e2', { tone: 'red', dashed: true, width: 1.4 });
    s.link('lBP3', 'bPort', 'e3', { tone: 'red', dashed: true, width: 1.4 });

    const LADDER = [
      { t: '1  pod Running and Ready?     kubectl get pod -o wide', c: 'base' },
      { t: '2  does the name resolve?     nslookup y', c: 'base' },
      { t: '3  Service has endpoints?     get endpointslices', c: 'base' },
      { t: '4  pod IP answers on port?    curl podIP:port', c: 'base' },
      { t: '5  app listens 0.0.0.0?       ss -tlnp', c: 'base' },
      { t: '6  NetworkPolicy dropping?    get netpol -A', c: 'base' },
      { t: '7  what crosses the wire?     tcpdump', c: 'base' },
      { t: 'refused = reached, nothing listening (or REJECT)', c: 'bad', b: true },
      { t: 'timeout = dropped somewhere · NXDOMAIN = no such name', c: 'warn' },
    ];
    const TOOLS = [
      { t: 'kubectl debug -it $EP --image=nicolaka/netshoot --target=echo', c: 'purple', size: 11.5 },
      { t: 'kubectl debug node/netlab-worker -it --image=nicolaka/netshoot', c: 'base', size: 11.5 },
      { t: 'kubectl port-forward svc/echo 18080:80  → curl localhost:18080', c: 'sky', size: 11.5 },
      { t: 'tcpdump -nni eth0 -c6 tcp port 8080  (inside debug container)', c: 'base', size: 11.5 },
      { t: '--target shares netns + PID ns → ss -tlnp shows the app’s PID', c: 'muted', size: 11.5 },
    ];

    const ladder = s.panel('ladder', { x: 24, y: 250, w: 444, h: 290, title: 'triage ladder — bottom-up', tag: 'the method', tone: 'sky', lineH: 25.5 });
    const toolsP = s.panel('toolsP', { x: 480, y: 250, w: 496, h: 138, title: 'tools', tag: 'debug without rebuilding', tone: 'purple', lineH: 18.5 });
    const trace = s.panel('trace', { x: 480, y: 398, w: 496, h: 142, title: 'what happens', tag: 'trace', tone: 'sky', lineH: 18.5 });
    function setTrace(lines) {
      trace.set(lines.map((l) => {
        const o = typeof l === 'string' ? { t: l, c: 'base' } : l;
        return Object.assign({ size: 11.5 }, o);
      }));
    }

    s.packet('pSel', { label: 'curl broken-selector', tone: 'drop', fs: 10 });
    s.packet('pPort', { label: 'curl broken-port', tone: 'drop', fs: 10 });
    s.packet('pEcho', { label: 'curl echo', tone: 'request', fs: 10.5 });
    s.packet('pEchoR', { tone: 'reply', r: 6.5 });
    s.packet('pDbg', { label: 'GET /', tone: 'request', fs: 10.5 });
    s.packet('pDbgR', { tone: 'reply', r: 6.5 });
    s.packet('pPF', { label: 'port-forward', tone: 'purple', fs: 10.5 });
    s.packet('pPFr', { tone: 'reply', r: 6.5 });

    const on = (...ids) => ids.forEach((x) => s.reg[x].classList.add('is-active'));
    const hideBP = (h) => { h.opacity('lBP1', 0); h.opacity('lBP2', 0); h.opacity('lBP3', 0); };

    // 0 — cast
    s.step({
      name: 'The method: walk the layers bottom-up',
      dur: 6400,
      caption: '<b>When “service X can’t reach Y”, check in a fixed order.</b> The ladder on the left maps each question to a lesson: Is the Pod Running <em>and Ready</em>? Does the name resolve? Does the Service have endpoints? Does the Pod IP answer on the targetPort? Is the app listening on <code>0.0.0.0</code> and the right port? Is a NetworkPolicy dropping packets? What actually crosses the wire? Here <code>client</code> calls three Services that look alike: <code>broken-selector</code>, <code>broken-port</code> and a healthy <code>echo</code> over three echo pods. The bottom-up method finds the fault fast.',
      init(h) {
        h.hideAll();
        hideBP(h);
        ladder.set(LADDER);
        toolsP.set(TOOLS);
        setTrace([
          { t: 'when X can’t reach Y: walk the layers bottom-up', c: 'base' },
          { t: 'broken-selector: selector app=ech0 (typo) → no endpoints → REJECT', c: 'bad' },
          { t: 'broken-port: endpoints exist, but targetPort 80 ≠ pod port 8080', c: 'bad' },
        ]);
        on('zCluster', 'client', 'bSel', 'bPort', 'echo', 'e1', 'e2', 'e3', 'lC1', 'lC2', 'lC3', 'lE1', 'lE2', 'lE3', 'selChip', 'portChip');
      },
    });

    // 1 — read the error
    s.step({
      name: 'Read the error: refused, timeout, NXDOMAIN',
      dur: 6600,
      caption: '<b>The error message tells you which rung to check.</b> <strong>Connection refused</strong> means you reached the IP and nothing was listening (or a REJECT rule answered for it) — <code>curl</code> exits <code>7</code> immediately. A <strong>timeout</strong> means packets were dropped somewhere: a NetworkPolicy (Lesson 18), routing or a firewall — silence, not a refusal. <strong>NXDOMAIN</strong> means the name does not exist: wrong namespace or a typo. In the lab, <code>broken-selector</code> fails immediately with exit code 7 because kube-proxy installed a REJECT rule when the Service had no endpoints.',
      init(h) {
        h.hideAll();
        hideBP(h);
        ladder.set(LADDER, { hl: [7, 8], hlCls: 'hl-warn' });
        toolsP.set(TOOLS);
        setTrace([
          { t: 'refused (curl rc=7): reached the IP, nothing listening — or REJECT', c: 'bad' },
          { t: 'timeout: dropped silently — NetworkPolicy, routing or firewall', c: 'warn' },
          { t: 'NXDOMAIN: the name does not exist (wrong namespace / typo)', c: 'purple' },
          { t: 'broken-selector fails immediately: REJECT → curl exit code 7', c: 'base' },
        ]);
        on('client', 'bSel', 'lC1', 'selChip', 'ladder');
      },
      update(p, h) {
        h.pkt('pSel', ['client', 'bSel'], run(p, 0.12, 0.62), 1 - seg(p, 0.54, 0.66));
      },
    });

    // 2 — broken-selector
    s.step({
      name: 'broken-selector: no endpoints → REJECT',
      dur: 7400,
      caption: '<b>Rung 3: does the Service have endpoints?</b> <code>EndpointSlice</code> <code>broken-selector</code> shows <code>PORTS &lt;unset&gt;</code>, <code>ENDPOINTS &lt;unset&gt;</code> — none. Its selector in <code>broken.yaml</code> is <code>app: ech0</code> — a zero instead of the letter “o” — so it matches no pods. With zero endpoints, kube-proxy has nothing to DNAT to, so it installs a <code>REJECT</code> rule: <code>-A KUBE-SERVICES -d 10.104.208.56/32 … "default/broken-selector has no endpoints" … -j REJECT --reject-with icmp-port-unreachable</code>. That is why <code>curl</code> fails immediately with <code>rc=7</code> (connection refused) instead of hanging. Fix: correct the selector to <code>app: echo</code>.',
      init(h) {
        h.hideAll();
        hideBP(h);
        ladder.set(LADDER, { hl: [2], hlCls: 'hl-bad' });
        toolsP.set(TOOLS);
        setTrace([
          { t: '$ curl http://broken-selector; echo rc=$? → rc=7', c: 'bad', b: true },
          { t: 'EndpointSlice broken-selector: PORTS <unset> ENDPOINTS <unset>', c: 'base' },
          { t: 'selector app: ech0 (zero) matches no pods → 0 endpoints', c: 'warn' },
          { t: 'kube-proxy adds REJECT (icmp-port-unreachable): exit 7 at once', c: 'base' },
        ]);
        on('client', 'bSel', 'lC1', 'selChip', 'ladder');
        h.active('bSel', true);
      },
      update(p, h) {
        h.pkt('pSel', ['client', 'bSel'], run(p, 0.1, 0.62), 1 - seg(p, 0.55, 0.68));
      },
    });

    // 3 — broken-port
    s.step({
      name: 'broken-port: endpoints exist, but on port 80',
      dur: 7400,
      caption: '<b>Rung 3 passes; rung 4 fails.</b> <code>broken-port</code>’s EndpointSlice <em>does</em> list all three echo pods — but on port <code>80</code>, because its Service says <code>targetPort: 80</code> while the pods listen on <code>8080</code>. Connection to the Service is accepted, DNAT rewrites it to <code>podIP:80</code>, and the pod’s kernel answers with a TCP reset because nothing is bound there — <code>curl</code> exits <code>7</code> again, but now it reached the pod. The fix is one line: <code>targetPort: 8080</code>. Compare the Service’s <code>targetPort</code> with the Pod’s <code>containerPort</code>.',
      init(h) {
        h.hideAll();
        h.opacity('lBP1', 1); h.opacity('lBP2', 1); h.opacity('lBP3', 1);
        ladder.set(LADDER, { hl: [3], hlCls: 'hl-bad' });
        toolsP.set(TOOLS);
        setTrace([
          { t: 'broken-port-t2rqj  IPv4  80  10.244.2.11, .2.10, .1.8', c: 'warn' },
          { t: 'endpoints exist — on port 80, but the pods listen on 8080', c: 'bad' },
          { t: 'curl broken-port → rc=7 refused: DNAT lands on pod :80', c: 'bad', b: true },
          { t: 'compare svc targetPort 80 with pod containerPort 8080', c: 'base' },
        ]);
        on('client', 'bPort', 'lC2', 'portChip', 'ladder');
        on('e1', 'e2', 'e3');
        h.active('bPort', true);
        h.active('e2', true);
      },
      update(p, h) {
        h.pkt('pPort', ['client', 'bPort', 'e2'], run(p, 0.04, 0.5), 1 - seg(p, 0.44, 0.58));
      },
    });

    // 4 — kubectl debug + tcpdump
    s.step({
      name: 'kubectl debug + tcpdump: see what the pod sees',
      dur: 7200,
      caption: '<b>Rung 7: look at the packets.</b> Production images often contain no tools — the Traefik image has neither <code>ss</code>, <code>tcpdump</code> nor <code>curl</code>. <code>kubectl debug</code> attaches an ephemeral container running <code>nicolaka/netshoot</code> into the target Pod’s namespaces (Lesson 9’s <code>container:</code> mode, Lesson 13’s shared Pod netns). <code>ss -tlnp</code> shows the app’s own socket and process; with <code>--target</code> the PID namespace is shared too, so you even see the app’s PID. Then <code>tcpdump -nni eth0 -c6 tcp port 8080</code> inside a pod shows the whole handshake and the HTTP exchange: SYN, SYN-ACK, ACK, <code>GET /</code>, <code>HTTP/1.0 200 OK</code> — six packets. For node-level checks, <code>kubectl debug node/netlab-worker --profile=sysadmin</code> runs in the node’s network namespace.',
      init(h) {
        h.hideAll();
        hideBP(h);
        ladder.set(LADDER, { hl: [6], hlCls: 'hl-purple' });
        toolsP.set(TOOLS, { hl: [0, 3, 4], hlCls: 'hl-purple' });
        setTrace([
          { t: 'kubectl debug … --target=echo → ss -tlnp shows the app socket', c: 'purple' },
          { t: 'LISTEN 0.0.0.0:8080 users:(("socat",pid=1,fd=5))', c: 'good' },
          { t: 'tcpdump -nni eth0 -c6 → SYN, SYN-ACK, ACK, GET /, 200 OK', c: 'sky' },
          { t: '--target shares the PID namespace: you see the app’s own PID 1', c: 'base' },
        ]);
        on('client', 'e2', 'lE2', 'toolsP', 'ladder');
        h.active('e2', true);
      },
      update(p, h) {
        h.pkt('pDbg', ['client', 'e2'], run(p, 0.06, 0.48), 1 - seg(p, 0.49, 0.53));
        h.pkt('pDbgR', ['e2', 'client'], run(p, 0.58, 0.92));
      },
    });

    // 5 — port-forward, fix and recap
    s.step({
      name: 'port-forward — and fixing the two Services',
      dur: 8200,
      caption: '<b>Port-forward bypasses the network stack between Pods entirely.</b> <code>kubectl port-forward svc/echo 18080:80</code> tunnels through the API server and kubelet straight into a pod’s namespace; <code>curl localhost:18080</code> returns <code>pod=echo-…-knkfq client=127.0.0.1</code> — the pod sees loopback. If port-forward works but the Service does not, the app itself is fine and the fault is in Services, policy or DNS. Fix the two Services (<code>broken-selector</code>: selector <code>app: echo</code>; <code>broken-port</code>: <code>targetPort: 8080</code>) and re-run the loop: all three should print a pod name and <code>rc=0</code>. That is the whole course in one habit: use the lower-layer tools from Lessons 1–7 to see what the higher layers (Services, DNS, Ingress, policy) are doing.',
      init(h) {
        h.hideAll();
        hideBP(h);
        ladder.set(LADDER, { hl: [0, 1, 2, 3, 4, 5, 6], hlCls: 'hl-sky' });
        toolsP.set(TOOLS, { hl: [2], hlCls: 'hl-sky' });
        setTrace([
          { t: '$ kubectl port-forward svc/echo 18080:80 & curl localhost:18080', c: 'accent' },
          { t: 'pod=echo-…-knkfq client=127.0.0.1   (API server → kubelet)', c: 'good' },
          { t: 'port-forward OK, Service fails → app fine: check DNS/Service/policy', c: 'base' },
          { t: 'fix: selector app: echo · targetPort: 8080 → healthy again', c: 'good', b: true },
        ]);
        on('client', 'echo', 'e2', 'lC3', 'lE2', 'toolsP', 'ladder');
        h.active('echo', true); h.active('e2', true);
      },
      update(p, h) {
        h.pkt('pPF', ['client', 'e2'], run(p, 0.06, 0.5), 1 - seg(p, 0.51, 0.55));
        h.pkt('pPFr', ['e2', 'client'], run(p, 0.6, 0.92));
      },
    });

    return s;
  });
})();
