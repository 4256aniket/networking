/* content-d.js — Lessons 12–19 (Part D: Kubernetes networking) */
(function () {
  'use strict';
  const add = window.GUIDE.addContent;

  /* ======================================================================
     Lesson 12
     ====================================================================== */
  add(12, {
    part: 'D',
    title: 'The Kubernetes network model',
    sceneTitle: 'A flat, NAT-free pod network',
    meta: ['kind cluster', '≈ 10 min read'],
    lede: 'Everything from Docker so far hid containers behind a host IP and a published port. Kubernetes makes the opposite promise: every Pod gets its own IP, and every Pod can reach every other Pod on any node without NAT. Watch a packet cross three nodes with its source address untouched, and see the modest routing table that makes it work.',
    body: `
<p>Kubernetes does not implement networking. It writes down <strong>three rules</strong> and delegates the work to a plugin — a <strong>CNI</strong> (Lesson 14):</p>
<ol class="steps-list">
  <li><strong>Every Pod gets its own IP address</strong> — its own network namespace, exactly like a Docker container (Lesson 5).</li>
  <li><strong>Every Pod can reach every other Pod, on any node, without NAT.</strong> The receiver sees the sender's real Pod IP.</li>
  <li><strong>Agents on a node</strong> (kubelet, system daemons) <strong>can reach all Pods on that node.</strong></li>
</ol>

<p>Contrast this with Docker (Lessons 4, 7, 8): there, containers sit behind the host's IP on a private bridge and you publish ports to expose them. Kubernetes instead builds a <strong>flat, routable address space</strong> and gives each node a slice of it — the node's <strong>podCIDR</strong>.</p>

<pre data-out="The whole model in four lines"><code>node netlab-worker   172.18.0.4   podCIDR 10.244.1.0/24   pods 10.244.1.x
node netlab-worker2  172.18.0.3   podCIDR 10.244.2.0/24   pods 10.244.2.x
        "to reach 10.244.1.0/24, send to 172.18.0.4"   &lt;- a route on every node</code></pre>

<h2>Try it 1: nodes are containers, each owning a pod subnet</h2>
<p>In <code>kind</code>, each Kubernetes node is literally a Docker container on the same Docker bridge, so they all share one L2 network (<code>172.18.0.0/16</code>). A real cluster might use VMs or bare metal, but the model is identical.</p>
<pre data-cmd="Try it"><code>docker ps --format '{{.Names}}\t{{.Image}}' | grep netlab
kubectl get nodes -o custom-columns=NODE:.metadata.name,NODE_IP:.status.addresses[0].address,POD_CIDR:.spec.podCIDR</code></pre>
<pre data-out="Real output"><code>netlab-worker2        kindest/node:v1.37.0
netlab-worker         kindest/node:v1.37.0
netlab-control-plane  kindest/node:v1.37.0
NODE                   NODE_IP      POD_CIDR
netlab-control-plane   172.18.0.2   10.244.0.0/24
netlab-worker          172.18.0.4   10.244.1.0/24
netlab-worker2         172.18.0.3   10.244.2.0/24</code></pre>
<ul>
  <li>Each node's podCIDR is a non-overlapping <code>/24</code>. The CNI on a node may hand out only addresses from <em>that node's</em> range, so two Pods on different nodes can never collide.</li>
  <li>The node IP (<code>172.18.0.x</code>) and the podCIDR (<code>10.244.x.0/24</code>) are two different networks: the <strong>underlay</strong> connects nodes, the <strong>pod network</strong> connects Pods.</li>
</ul>

<h2>Try it 2: Pod to Pod across nodes — no NAT</h2>
<p><code>pods.yaml</code> places <code>server</code> on <code>netlab-worker</code> and <code>client</code> on <code>netlab-worker2</code>. The server is a tiny TCP service that replies with the address it sees as its peer.</p>
<pre data-cmd="Try it"><code>kubectl apply -f pods.yaml
kubectl wait --for=condition=Ready pod/server pod/client --timeout=120s
kubectl get pods -o wide
SIP=$(kubectl get pod server -o jsonpath='{.status.podIP}')
kubectl exec client -- sh -c "ip -brief addr | grep eth0; nc -w2 $SIP 9000"</code></pre>
<pre data-out="Real output"><code>NAME     READY   STATUS    IP           NODE
client   1/1     Running   10.244.2.4   netlab-worker2
server   1/1     Running   10.244.1.4   netlab-worker
eth0@if5         UP             10.244.2.4/24
server pod sees you as 10.244.2.4         &lt;- the client's real pod IP. No NAT.</code></pre>
<div class="callout">
  <span class="callout-tag">Docker vs Kubernetes</span>
  <p>Compare with Lesson 4, step 2: a Docker container reaching another container on a user-defined bridge saw... the other container directly <em>on that host</em>, but a container reaching the outside world was SNATed to the host. Here the packet crosses <em>three</em> nodes and no address changes at all — the server sees <code>10.244.2.4</code>, the client's own Pod IP. That fidelity matters for logs, audit trails, NetworkPolicy (Lesson 18) and anything that keys on client identity.</p>
</div>

<h2>Try it 3: how the packet gets there</h2>
<pre data-cmd="Try it"><code>kubectl exec client -- traceroute -n -w1 -q1 $SIP
docker exec netlab-worker2 ip route</code></pre>
<pre data-out="Real output"><code> 1  10.244.2.1  0.006 ms      &lt;- client's own node (worker2) acting as router
 2  172.18.0.4  0.001 ms      &lt;- the server's node (worker)
 3  10.244.1.4  0.001 ms      &lt;- the server pod

default via 172.18.0.1 dev eth0
10.244.0.0/24 via 172.18.0.2 dev eth0     &lt;- control-plane's pods: send to control-plane
10.244.1.0/24 via 172.18.0.4 dev eth0     &lt;- worker's pods: send to worker
10.244.2.4 dev veth2cbd8c62 scope host    &lt;- my local pod: straight down its veth
172.18.0.0/16 dev eth0 proto kernel scope link src 172.18.0.3</code></pre>
<ol class="steps-list">
  <li><strong>The Pod sends everything to its node.</strong> <code>client</code>'s default route points at <code>10.244.2.1</code>, its node's gateway (Lesson 14 shows the Pod's own routing table). Every packet leaves the Pod down its veth and lands in <code>netlab-worker2</code>'s network namespace.</li>
  <li><strong>Hop 1 is the client's own node.</strong> <code>netlab-worker2</code> looks up <code>10.244.1.4</code>, matches <code>10.244.1.0/24 via 172.18.0.4</code>, and forwards the packet out <code>eth0</code>, across the Docker bridge, to the worker node's IP. The kernel answers the TTL-expired probe with <code>10.244.2.1</code>, which is why hop 1 shows the Pod's gateway.</li>
  <li><strong>Hop 2 is the server's node.</strong> <code>netlab-worker</code> receives the packet, sees <code>10.244.1.4</code> in its own podCIDR, and uses the per-Pod host route <code>10.244.1.4 dev veth… scope host</code> to push it down the server Pod's veth. That forward is hop 2, <code>172.18.0.4</code>.</li>
  <li><strong>Hop 3 is the Pod itself.</strong> The packet arrives in the server's namespace — no NAT anywhere on the path. The reply follows the reverse route using the client's real source address.</li>
</ol>
<p>That is all it takes when nodes share one L2 network: <strong>plain routes, one per node</strong>, plus one host route per local Pod. No tunnel, no central router.</p>

<h2>When one L2 is not enough</h2>
<p>If nodes sit in different subnets, clouds, or regions, “send directly to the other node's IP” may not be routable. Then CNIs reach for the tools from Lesson 11 or the routing world:</p>
<div class="cards">
  <div class="card t-purple"><h4>VXLAN overlay</h4><p>Wrap each Pod packet in UDP (port 4789) addressed to the destination node, and decapsulate on arrival. Works over any IP network; costs 50 bytes of overhead (MTU 1500 → 1450). Flannel, Calico (VXLAN mode) and Cilium all offer this.</p></div>
  <div class="card t-teal"><h4>BGP routing</h4><p>Nodes peer with the physical routers (or with each other via BGP) and advertise their podCIDR as a real route. No encapsulation, native performance — Calico's default mode. Needs a network that speaks BGP.</p></div>
  <div class="card t-sky"><h4>Cloud routes</h4><p>Managed clusters (EKS, GKE, AKS) add routes for each node's pod range in the cloud's VPC route table, or use the cloud's native pod networking.</p></div>
</div>
<p>All of them satisfy the same contract: <em>Pod IP in, Pod IP out, no NAT</em>. The rest of this part — Services, DNS, Ingress, policy — is built on top of this flat network.</p>

<h2>Key takeaways</h2>
<ul class="takeaways">
  <li>Kubernetes defines rules, not plumbing: <strong>every Pod gets an IP</strong>, <strong>every Pod reaches every Pod on any node without NAT</strong>, and <strong>node agents can reach local Pods</strong>.</li>
  <li>Each node owns a non-overlapping <strong>podCIDR</strong> and gives Pods addresses only from its slice.</li>
  <li>The node is the Pod's router: every Pod's default gateway is its node, and every node has <strong>one route per other node's podCIDR</strong> plus host routes for local Pods.</li>
  <li><strong>No NAT</strong> means the server sees the client's real Pod IP — which logs, policy and debugging all rely on.</li>
  <li>On one shared L2 network plain routes suffice; across subnets/clouds CNIs use <strong>VXLAN overlays</strong> or <strong>BGP</strong>.</li>
</ul>

<h2>Check yourself</h2>
<details class="qa"><summary><span class="qn">Q1</span>Why is it important for logs and NetworkPolicy that the server sees <code>10.244.2.4</code> rather than a node IP?</summary><div class="ans"><p>Because the source address identifies the actual workload. If traffic were SNATed to a node IP, server logs could only tell you which <em>node</em> a request came from, and a NetworkPolicy selecting Pods by label/IP could not distinguish two Pods on the same node — all traffic would appear to come from the node. With the real Pod IP preserved end to end, logs, audit, rate limits and policies can be written per Pod.</p></div></details>
<details class="qa"><summary><span class="qn">Q2</span>A new node joins with podCIDR <code>10.244.3.0/24</code>. What must change on the other nodes?</summary><div class="ans"><p>Every other node needs a route saying “<code>10.244.3.0/24</code> via the new node's IP” (e.g. <code>ip route add 10.244.3.0/24 via &lt;new-node-IP&gt;</code>). In kindnet this is done automatically by the <code>kindnet</code> DaemonSet agent on each node; a CNI using an overlay needs the new node's tunnel endpoint instead, and a BGP-based CNI advertises the new podCIDR.</p></div></details>
<details class="qa"><summary><span class="qn">Q3</span>Pods are replaced all the time and get new IPs. What problem does that create?</summary><div class="ans"><p>Clients can't hard-code or rely on a Pod IP: the Pod may be rescheduled onto another node with a different IP from that node's podCIDR. You need a stable name and a stable virtual address in front of a changing set of Pods — which is exactly what a <strong>Service</strong> (Lesson 15) and <strong>ClusterIP / DNS</strong> (Lesson 16) provide.</p></div></details>
<details class="qa"><summary><span class="qn">Q4</span>Why does the first traceroute hop show <code>10.244.2.1</code> instead of the node's <code>172.18.0.3</code>?</summary><div class="ans"><p>Because the Pod's default route sends packets to the gateway <code>10.244.2.1</code>, which is an address on the node end of the Pod's veth. The node's kernel routes/forwards the packet and, when a traceroute probe's TTL expires, it replies as the router the Pod sent to — <code>10.244.2.1</code>. The next hop it forwards towards is the worker node's underlay IP <code>172.18.0.4</code>.</p></div></details>
`,
  });

  /* ======================================================================
     Lesson 13
     ====================================================================== */
  add(13, {
    part: 'D',
    title: 'Pods and the pause container',
    sceneTitle: 'One network namespace per Pod',
    meta: ['kind cluster', '≈ 9 min read'],
    lede: 'A Pod is Docker’s “share another container’s network” trick made official. All containers in a Pod see the same eth0, the same IP, the same ports and the same localhost — while keeping their own filesystems and processes. The namespace itself is held open by a tiny pause container that does nothing but sleep. See it, find it on the node, and watch two nginx containers collide on port 80.',
    body: `
<p>A <strong>Pod</strong> is one network namespace shared by one or more containers. It is exactly the <code>--network container:</code> mode from Lesson 9, made a first-class Kubernetes object. From that one sentence follow every Pod networking behaviour:</p>
<ul>
  <li>All containers in a Pod share <strong>one IP address, one set of ports and one <code>localhost</code></strong>. A sidecar (proxy, log shipper, debug tool) reaches the app at <code>127.0.0.1</code>.</li>
  <li>Two containers in one Pod <strong>cannot listen on the same port</strong> — there is only one port space.</li>
  <li>Containers still keep <strong>separate filesystems</strong> and, by default, <strong>separate process lists</strong> (separate PID namespaces). They can share more, but the network namespace is the only one every Pod shares.</li>
</ul>

<h2>Who holds the namespace? The pause container</h2>
<p>Containers start, crash and restart independently. If the app container owned the network namespace, restarting it would destroy the Pod's IP. So Kubernetes starts a tiny <strong>pause</strong> container first. It runs <code>/pause</code>, which does nothing but sleep, and it owns the network namespace. Every app container then joins that existing namespace. If <code>web</code> crashes, kubelet restarts it <em>into the same namespace</em>, and the Pod keeps its IP. Together, pause + the namespace + the IP are called the Pod's <strong>sandbox</strong>.</p>

<pre data-out="Pod = shared netns, separate everything else"><code>┌─ Pod duo · sandbox 7be626a056729 · netns net:[4026532758] ─────────────┐
│  shared: network namespace (eth0 10.244.1.5/24, :80, localhost)        │
│  ┌────────────┐   ┌──────────────┐   ┌─────────────────┐               │
│  │ pause      │   │ web (nginx)  │   │ sidecar         │               │
│  │ sleeps     │   │ listens :80  │   │ netshoot tools  │               │
│  │ own fs     │   │ own fs, PIDs │   │ own fs, PIDs    │               │
│  └────────────┘   └──────────────┘   └─────────────────┘               │
└─────────────────────────────────────────────────────────────────────────┘</code></pre>

<h2>Try it 1: sidecar → localhost → nginx</h2>
<p><code>pods.yaml</code> creates <code>duo</code> (an nginx container named <code>web</code> plus a <code>nicolaka/netshoot</code> container named <code>sidecar</code>) and <code>clash</code> (two nginx containers).</p>
<pre data-cmd="Try it"><code>kubectl apply -f pods.yaml
kubectl wait --for=condition=Ready pod/duo --timeout=120s
kubectl exec duo -c sidecar -- sh -c 'ip -brief addr | grep eth0; ss -tln | grep :80; curl -s localhost | grep title'
kubectl exec duo -c web -- ps</code></pre>
<pre data-out="Real output"><code>eth0@if6         UP             10.244.1.5/24
LISTEN 0      511          0.0.0.0:80        0.0.0.0:*     &lt;- nginx's socket, seen from the sidecar
&lt;title&gt;Welcome to nginx!&lt;/title&gt;                             &lt;- sidecar -&gt; localhost -&gt; nginx
PID   USER     TIME  COMMAND
    1 root      0:00 nginx: master process nginx -g daemon off;   &lt;- web can't see the sidecar's processes
   23 nginx     0:00 nginx: worker process</code></pre>
<ol class="steps-list">
  <li><strong>The sidecar sees the Pod's single interface.</strong> <code>ip -brief addr</code> shows <code>eth0@if6 10.244.1.5/24</code> — there is no second interface for the sidecar. Both containers look at the same <code>eth0</code>.</li>
  <li><strong>A socket opened by one container is visible to the other.</strong> <code>ss -tln</code> run <em>inside the sidecar</em> lists <code>LISTEN 0.0.0.0:80</code>, because the listening socket lives in the shared namespace. Nothing was installed or proxied; it is the same kernel socket table.</li>
  <li><strong>Traffic goes over loopback.</strong> <code>curl -s localhost</code> in the sidecar reaches <code>web</code>'s nginx and prints <code>&lt;title&gt;Welcome to nginx!&lt;/title&gt;</code>. The packet never leaves the Pod — no veth, no node, no network. That is why sidecars are cheap and fast.</li>
  <li><strong>Processes and filesystems are not shared.</strong> <code>ps</code> inside <code>web</code> shows only nginx (PID 1, the master, and PID 23, its worker). The sidecar's shell and tools are invisible to <code>web</code>: each container has its own PID namespace and its own root filesystem.</li>
</ol>

<h2>Try it 2: find the pause container on the node</h2>
<p>Nodes are Docker containers, so you can step inside one (<code>docker exec</code>) and use <code>crictl</code>, the CRI container tool kubelet itself talks to. The sandbox appears as a Pod in <code>crictl</code>; the containers appear under it.</p>
<pre data-cmd="Try it"><code>docker exec netlab-worker crictl pods --name duo
docker exec netlab-worker sh -c 'crictl ps --pod $(crictl pods --name duo -q)'
docker exec netlab-worker sh -c 'for p in $(pgrep -f "^/pause"); do echo "pause $p $(readlink /proc/$p/ns/net)"; done'
docker exec netlab-worker sh -c 'P=$(pgrep -x nginx | head -1); echo "nginx $P $(readlink /proc/$P/ns/net)"'</code></pre>
<pre data-out="Real output (trimmed)"><code>POD ID              STATE    NAME   NAMESPACE
7be626a056729       Ready    duo    default            &lt;- the sandbox (pause)
CONTAINER       IMAGE           STATE     NAME      POD ID
76bde99148c0e   9d4299bfc1d71   Running   sidecar   7be626a056729
29b5dfb7543c8   1ee6c31b82039   Running   web       7be626a056729
pause 1527 net:[4026532758]
nginx 1552 net:[4026532758]          &lt;- same namespace ID as pause: nginx joined it</code></pre>
<ul>
  <li><strong>One sandbox per Pod.</strong> <code>crictl pods --name duo</code> shows POD ID <code>7be626a056729</code> in state <code>Ready</code>. Both <code>web</code> and <code>sidecar</code> list that same POD ID — they belong to one sandbox. (Lesson 14 shows the same ID stored in the CNI's IP allocation file.)</li>
  <li><strong><code>/proc/&lt;pid&gt;/ns/net</code> is the namespace identity.</strong> On the node, the pause process (PID 1527) and the nginx process (PID 1552) point at the <em>same</em> network namespace inode, <code>net:[4026532758]</code>. That is the kernel-level proof that they share networking. A process in a different Pod would show a different number.</li>
  <li><strong>Why pause exists.</strong> Because the namespace is bound to a running process. As long as <code>/pause</code> sleeps, the namespace (and its <code>eth0</code>, IP and routes) stays alive while app containers come and go. The 2024 Kubernetes change to <code>pause</code> made it even smaller, but the idea is unchanged since the beginning.</li>
</ul>

<h2>Try it 3: two containers, one port — clash</h2>
<pre data-cmd="Try it"><code>kubectl get pod clash
kubectl logs clash -c web2</code></pre>
<pre data-out="Real output"><code>NAME    READY   STATUS   RESTARTS      AGE
clash   1/2     Error    1 (13s ago)   16s
[emerg] 1#1: bind() to 0.0.0.0:80 failed (98: Address in use)</code></pre>
<p>Both containers in <code>clash</code> are nginx and both try to bind <code>0.0.0.0:80</code>. <code>web1</code> wins; <code>web2</code> gets <code>Address in use</code> and exits; kubelet restarts it, it fails again (hence <code>RESTARTS 1</code>), and the Pod stays <code>READY 1/2</code> in <code>STATUS Error</code>. It is the same failure as <code>--network host</code> in Lesson 9, for the same reason: one shared network namespace means one shared port table. Sidecars must choose a different port, or bind only to loopback if only the main container needs to reach them.</p>
<p>Clean up when you are finished with this lesson: <code>kubectl delete -f pods.yaml</code>.</p>

<h2>Key takeaways</h2>
<ul class="takeaways">
  <li>A Pod is <strong>one network namespace shared by its containers</strong>: one IP, one port space, one <code>localhost</code>.</li>
  <li>Containers in a Pod still have <strong>separate filesystems and process lists</strong> (separate PID namespaces by default).</li>
  <li>The <strong>pause container</strong> (the sandbox) is created first, does nothing but sleep, and holds the network namespace. Restarting an app container keeps the Pod's IP.</li>
  <li>On the node, <code>crictl pods</code> shows the sandbox, <code>crictl ps --pod</code> shows its containers, and <code>/proc/&lt;pid&gt;/ns/net</code> shows they share one namespace inode.</li>
  <li>Two containers in a Pod <strong>cannot bind the same port</strong>: the second fails with <code>Address in use</code> and the Pod reports <code>READY 1/2</code>.</li>
</ul>

<h2>Check yourself</h2>
<details class="qa"><summary><span class="qn">Q1</span>Why does Kubernetes need the pause container at all?</summary><div class="ans"><p>A network namespace exists only while at least one process lives in it. The pause container is a tiny process that never exits, so it <em>owns and keeps alive</em> the Pod's network namespace (interfaces, IP, routes). App containers join that namespace and can crash, be restarted, or be replaced without destroying the Pod's identity — the IP stays put. It also provides a stable sandbox for kubelet/CRI to manage.</p></div></details>
<details class="qa"><summary><span class="qn">Q2</span>Your app listens on <code>127.0.0.1:8080</code>. Can a sidecar in the same Pod reach it? Can another Pod?</summary><div class="ans"><p>Yes for the sidecar: it shares the loopback interface, so <code>127.0.0.1:8080</code> is the same socket for both containers. No for another Pod: <code>127.0.0.1</code> is local to the Pod's namespace; traffic from other Pods arrives on <code>eth0</code>, so the app must listen on <code>0.0.0.0</code> (or the Pod IP) to be reachable from outside the Pod. That is also the mistake behind many “connection refused from other pods” bugs.</p></div></details>
<details class="qa"><summary><span class="qn">Q3</span>How would you run two web servers in one Pod?</summary><div class="ans"><p>Give them different ports in the shared namespace — e.g. nginx on <code>80</code> and a second server on <code>8080</code> (or on distinct loopback addresses/ports). A single Pod cannot have two processes both bound to <code>0.0.0.0:80</code>: the second <code>bind()</code> fails with <code>Address in use</code>, as with <code>clash</code>. If two independent web servers should both be reachable on port 80, put them in two separate Pods behind a Service, where each Pod has its own network namespace.</p></div></details>
`,
  });

  /* ======================================================================
     Lesson 14
     ====================================================================== */
  add(14, {
    part: 'D',
    title: 'CNI plugins',
    sceneTitle: 'How a Pod gets its eth0 and IP',
    meta: ['kind cluster', '≈ 10 min read'],
    lede: 'Who actually wires up a Pod? A CNI plugin. kubelet hands a fresh network namespace to a plugin binary, the plugin creates a veth pair, asks IPAM for an address from the node’s podCIDR, adds routes — and a DaemonSet agent on every node connects the nodes together. Read kindnet’s config, see what ptp built, and learn what Flannel, Calico and Cilium do differently.',
    body: `
<p>Lesson 12 gave the rules; <strong>CNI</strong> (Container Network Interface) is the contract that carries them out. When kubelet (via containerd) creates a Pod sandbox, it runs a <strong>plugin binary</strong> and effectively says: “here is a new network namespace — wire it up”. The plugin reads JSON configuration from <code>/etc/cni/net.d/</code> and lives in <code>/opt/cni/bin/</code>. Its job, for every Pod:</p>
<ol class="steps-list">
  <li><strong>Create a veth pair</strong> — one end goes into the Pod's namespace as <code>eth0</code> (Lesson 6), the other stays on the node.</li>
  <li><strong>Pick an IP</strong> from the node's podCIDR — this part is called <strong>IPAM</strong> (IP address management).</li>
  <li><strong>Set up routes</strong> so the Pod reaches the rest of the cluster and the node reaches the Pod (Lesson 12).</li>
  <li><strong>On delete, undo it all</strong> — the plugin is called again with <code>DEL</code>, removes the veth and releases the IP.</li>
</ol>

<p>A “CNI” such as <strong>kindnet</strong>, Flannel, Calico or Cilium is usually two parts: the <strong>plugin binaries</strong> that wire individual Pods, plus a <strong>DaemonSet agent</strong> on every node that programs cross-node routes or tunnels — and often NetworkPolicy (Lesson 18).</p>

<pre data-out="Where everything lives on a node"><code>/opt/cni/bin/          plugin binaries:  ptp   host-local   portmap   loopback ...
/etc/cni/net.d/        config:           10-kindnet.conflist  (plugin list + IPAM range)
/run/cni-ipam-state/   IPAM state:       one file per allocated IP + lock + last_reserved_ip.0

kubelet → containerd → reads conflist → runs ADD(ptp) → ADD(portmap)   on Pod create
                                      → runs DEL(...)                 on Pod delete</code></pre>

<h2>Try it 1: read kindnet's configuration</h2>
<pre data-cmd="Try it"><code>docker exec netlab-worker sh -c 'ls /etc/cni/net.d/; cat /etc/cni/net.d/*.conflist; ls /opt/cni/bin/'</code></pre>
<pre data-out="Real output (trimmed)"><code>10-kindnet.conflist
{ "cniVersion": "0.3.1", "name": "kindnet",
  "plugins": [
    { "type": "ptp",                                   &lt;- plugin 1: point-to-point veth into the pod
      "ipMasq": false,
      "ipam": { "type": "host-local",                  &lt;- IPAM: hand out IPs from a local range
                "dataDir": "/run/cni-ipam-state",
                "routes": [ { "dst": "0.0.0.0/0" } ],
                "ranges": [ [ { "subnet": "10.244.1.0/24" } ] ] },   &lt;- this node's podCIDR
      "mtu": 1500 },
    { "type": "portmap", "capabilities": { "portMappings": true } }  &lt;- plugin 2: hostPort support (DNAT, Lesson 7)
  ] }
host-local  loopback  portmap  ptp           &lt;- the binaries</code></pre>
<ul>
  <li><strong>Plugins run in order.</strong> <code>ptp</code> wires the Pod's interface and routes; its embedded <code>ipam</code> block of type <code>host-local</code> allocates the IP; then <code>portmap</code> sets up any <code>hostPort</code> mappings (the same DNAT idea as Lesson 7 — Ingress in Lesson 17 uses it).</li>
  <li><strong><code>ipMasq: false</code>.</strong> Traffic leaving Pods is <em>not</em> masqueraded by the Pod's veth — preserving the no-NAT rule from Lesson 12.</li>
  <li><strong>The range is the node's podCIDR.</strong> <code>host-local</code> may only hand out addresses from <code>10.244.1.0/24</code> on <code>netlab-worker</code>; another node has its own config and range.</li>
  <li><strong>ADD and DEL.</strong> containerd calls the binaries with an operation (<code>ADD</code> / <code>DEL</code>), the network namespace, the interface name (<code>eth0</code>) and the config. The plugin returns the interface details and routes; kubelet records them in the Pod's status.</li>
</ul>

<h2>Try it 2: what ptp + host-local built</h2>
<pre data-cmd="Try it"><code>kubectl apply -f ../13-pods/pods.yaml   # gives us some pods (duo) on netlab-worker
docker exec netlab-worker sh -c 'ip -brief addr | grep veth; ip route | grep veth; ls /run/cni-ipam-state/kindnet/; cat /run/cni-ipam-state/kindnet/10.244.1.5'</code></pre>
<pre data-out="Real output"><code>vethb4500b26@if2 UP             10.244.1.1/32     &lt;- node end of each pod's veth, all with the gateway IP
veth49dbb818@if2 UP             10.244.1.1/32
10.244.1.4 dev vethb4500b26 scope host            &lt;- one /32 route per local pod
10.244.1.5 dev veth49dbb818 scope host
10.244.1.4  10.244.1.5  last_reserved_ip.0  lock  &lt;- host-local IPAM: one file per allocated IP
7be626a0567291f3b9a1f27ddfb36106fd4560b6052d2e6d9b539006589c0772   &lt;- ...containing the pod sandbox ID (duo's, see Lesson 13)</code></pre>
<ol class="steps-list">
  <li><strong>Each Pod gets its own veth pair.</strong> The node end is named <code>veth&lt;random&gt;</code>; the Pod end is the Pod's <code>eth0</code>. The node end has <code>10.244.1.1/32</code> — the same gateway IP on every local Pod's veth, which is why every Pod's default route points to <code>10.244.1.1</code>.</li>
  <li><strong>One /32 host route per Pod.</strong> <code>10.244.1.5 dev veth49dbb818 scope host</code> says: to reach the Pod at <code>.5</code>, just send the packet down this veth. Same for <code>.4</code> via its own veth. This is what made hop 2 of Lesson 12's traceroute work.</li>
  <li><strong>No bridge.</strong> Notice there is no <code>cni0</code>/<code>docker0</code> here. <code>ptp</code> builds a <strong>routed point-to-point link</strong> per Pod instead of plugging Pods into a switch. Both designs are common (Lesson 6's bridge and this routed style); the node's routing table does the switching.</li>
  <li><strong>There is no conventional subnet on the veth.</strong> The <code>10.244.1.1/32</code> address plus the <code>/32</code> routes are enough because the node forwards between Pod veths; nothing needs ARP on a shared bridge.</li>
</ol>

<h2>Try it 3: host-local IPAM — a file per allocated IP</h2>
<p><code>host-local</code> is deliberately simple: it reads its configured range, finds a free address, and writes a file named after the IP in its data directory. The contents are the sandbox ID of the Pod that owns it.</p>
<pre data-out="/run/cni-ipam-state/kindnet/"><code>10.244.1.4                 # file name = allocated IP; content = sandbox ID
10.244.1.5                 # content = 7be626a056729… (duo's sandbox, Lesson 13)
last_reserved_ip.0         # round-robin hint so the next Pod gets a fresh address
lock                       # serialises concurrent allocations on this node</code></pre>
<p>When the Pod is deleted, the <code>DEL</code> call makes <code>host-local</code> remove the file and the address goes back to the pool. Because each node has a different range (from its podCIDR), two nodes can never allocate the same IP — that is the IPAM half of the no-overlap guarantee.</p>

<h2>Try it 4: from inside a Pod, everything goes to the node</h2>
<pre data-cmd="Try it"><code>kubectl exec client -- ip route</code></pre>
<pre data-out="Real output"><code>default via 10.244.2.1 dev eth0
10.244.2.0/24 via 10.244.2.1 dev eth0 src 10.244.2.4
10.244.2.1 dev eth0 scope link src 10.244.2.4</code></pre>
<p>The <code>client</code> Pod from Lesson 12 has only three routes, all pointing at its node's gateway <code>10.244.2.1</code>: a default route, its own podCIDR via the same gateway, and a link-scope route to the gateway itself so it can ARP/reach it on <code>eth0</code>. The Pod never knows which nodes exist or which subnet other Pods live in — it simply sends everything to the node, and the node's routing table (Lesson 12) forwards it, either down a local veth or across the underlay to another node.</p>

<h2>Try it 5: the DaemonSet half</h2>
<pre data-cmd="Try it"><code>kubectl -n kube-system get ds kindnet
docker exec netlab-worker ip -d link show type vxlan | wc -l     # 0: no overlay in kindnet</code></pre>
<pre data-out="Real output"><code>NAME      DESIRED   CURRENT   READY   UP-TO-DATE   AVAILABLE   NODE SELECTOR
kindnet   3         3         3       3            3           kubernetes.io/os=linux
0</code></pre>
<p>The <code>kindnet</code> DaemonSet runs one agent Pod on every node (3 desired, 3 ready). The plugin binaries only know how to wire Pods on their own node; the <strong>agent</strong> is the part that watches Nodes and the podCIDRs, and installs the cross-node routes from Lesson 12 (<code>10.244.X.0/24 via &lt;node IP&gt;</code>). The <code>0</code> shows kindnet creates no VXLAN interface — it relies entirely on plain routes because all kind nodes share one L2 Docker network.</p>

<h2>The CNI landscape</h2>
<div class="table-wrap"><table>
  <thead><tr><th>CNI</th><th>Cross-node traffic</th><th>NetworkPolicy</th><th>Notes</th></tr></thead>
  <tbody>
    <tr><td><strong>kindnet</strong></td><td>plain routes (one per node)</td><td>yes (recent versions)</td><td>kind's default, minimal</td></tr>
    <tr><td><strong>Flannel</strong></td><td>VXLAN overlay</td><td>no</td><td>simple</td></tr>
    <tr><td><strong>Calico</strong></td><td>BGP routes or VXLAN/IPIP</td><td>yes</td><td>iptables or eBPF</td></tr>
    <tr><td><strong>Cilium</strong></td><td>VXLAN/Geneve or native routes</td><td>yes, also L7</td><td>eBPF instead of iptables, can replace kube-proxy</td></tr>
  </tbody>
</table></div>
<div class="callout warn">
  <span class="callout-tag">Why the choice matters</span>
  <p>The CNI decides how packets cross nodes (plain routes vs overlay, and therefore MTU and performance), whether NetworkPolicy is enforced at all (Flannel ignores it), and sometimes whether kube-proxy is needed (Cilium). It is the single most consequential networking choice in a cluster — and from the application's point of view, invisible: the contract stays “Pod IP in, Pod IP out, no NAT”.</p>
</div>
<p>Clean up when done: <code>kubectl delete -f ../13-pods/pods.yaml</code>.</p>

<h2>Key takeaways</h2>
<ul class="takeaways">
  <li><strong>CNI is a contract</strong>: kubelet/containerd hands a network namespace to a plugin binary; the plugin wires <code>eth0</code>, allocates an IP, adds routes, and undoes it on <code>DEL</code>.</li>
  <li>Binaries live in <code>/opt/cni/bin/</code>, configuration in <code>/etc/cni/net.d/</code>. kindnet = <code>ptp</code> + <code>host-local</code> IPAM + <code>portmap</code>, plus a <strong>kindnet DaemonSet</strong> on every node.</li>
  <li><code>ptp</code> builds a <strong>veth pair per Pod</strong> and a <strong>/32 host route</strong> to the Pod — no bridge; the node routes between veths. The node's end carries the gateway IP (.1) for every Pod on the node.</li>
  <li><code>host-local</code> allocates from the node's podCIDR and keeps <strong>one file per IP</strong> (named by IP, containing the sandbox ID) in <code>/run/cni-ipam-state/</code>.</li>
  <li>Inside a Pod, <strong>everything goes to the node's gateway</strong>; the CNI DaemonSet on each node installs one route per other node's podCIDR.</li>
</ul>

<h2>Check yourself</h2>
<details class="qa"><summary><span class="qn">Q1</span>Who calls the CNI plugin, and when?</summary><div class="ans"><p>kubelet, via the container runtime (containerd/CRI), calls the CNI plugin when it creates a Pod sandbox (before the app containers start — <code>ADD</code>), and again when the sandbox is torn down (<code>DEL</code>). The runtime reads the <code>.conflist</code> in <code>/etc/cni/net.d/</code>, runs the listed plugins in order against the new network namespace, and records the returned IP/routes. The CNI is not a long-running per-Pod process: the binaries are short-lived commands; the DaemonSet agent is what keeps cluster-wide routes up to date.</p></div></details>
<details class="qa"><summary><span class="qn">Q2</span>What would break if two nodes got overlapping podCIDRs?</summary><div class="ans"><p>Routing would be ambiguous. If both node A and node B handed out <code>10.244.1.x</code>, a node's route for <code>10.244.1.0/24</code> can only point at one next hop, so Pods on the other node become unreachable — and IPs collide cluster-wide, breaking the no-NAT rule, Services/EndpointSlices, NetworkPolicy and DNS records. Kubernetes' controller manager assigns each node a unique podCIDR precisely to prevent this; the CNI must be configured to use only its node's range.</p></div></details>
<details class="qa"><summary><span class="qn">Q3</span>Why might a cloud cluster prefer an overlay CNI over kindnet's plain routes?</summary><div class="ans"><p>Plain routes rely on every node being able to send IP packets directly to every other node's underlay IP on one shared L2 network. In a cloud VPC, nodes may sit in different subnets or availability zones, and the cloud network won't route arbitrary podCIDRs. An overlay (VXLAN/Geneve, e.g. Flannel, Calico VXLAN, Cilium) wraps Pod packets in ordinary UDP between node IPs, so it works over any routable IP network. The cost is encapsulation overhead (50 bytes → lower MTU) and slightly more complexity; managed clouds sometimes offer native routing (BGP/cloud routes) to avoid the overlay instead.</p></div></details>
<details class="qa"><summary><span class="qn">Q4</span>Why does every local Pod share the node-end gateway IP <code>10.244.1.1</code>, yet the Pods don't conflict?</summary><div class="ans"><p>Because each Pod is on its own point-to-point veth link to the node, not on a shared bridge. Each Pod's <code>10.244.1.1</code> is the node end of <em>that Pod's</em> veth, and the node reaches the Pod by a <code>/32</code> host route out that specific veth. From the Pod's perspective there is exactly one neighbour (its gateway); the node's routing table decides which veth a packet leaves by.</p></div></details>
`,
  });

  /* ======================================================================
     Lesson 15
     ====================================================================== */
  add(15, {
    part: 'D',
    title: 'Services and kube-proxy',
    sceneTitle: 'A stable VIP in front of moving Pods',
    meta: ['kind cluster', '≈ 11 min read'],
    lede: 'Pod IPs change every time a Pod is replaced. A Service gives a label-selected set of Pods one stable virtual IP and port, and every node’s kube-proxy turns that into DNAT rules. Watch a ClusterIP pick one of three Pods at random with iptables probabilities, see conntrack pin the connection, understand why ping fails, and follow a NodePort request in from outside.',
    body: `
<p>Pods are disposable: they get new names and new IPs whenever they are replaced (Lesson 12, Q3). A <strong>Service</strong> solves that by giving a label-selected group of Pods <strong>one stable virtual IP (ClusterIP) and port</strong>.</p>
<ul>
  <li><strong>EndpointSlices</strong> keep the list of current <em>Ready</em> Pod IPs behind a Service, updated automatically as Pods come and go.</li>
  <li><strong>kube-proxy</strong> runs on every node and turns each Service into <strong>DNAT rules</strong> (the same mechanism you wrote by hand in Lesson 7): “a packet to <code>ClusterIP:80</code> → pick a Pod and rewrite the destination to <code>podIP:8080</code>”. It uses iptables by default; nftables and IPVS modes exist, and Cilium can replace it with eBPF.</li>
  <li>The ClusterIP is <strong>not assigned to any network interface</strong>. It exists only as rules in the kernel.</li>
</ul>

<div class="table-wrap"><table>
  <thead><tr><th>Type</th><th>Reachable from</th><th>How</th></tr></thead>
  <tbody>
    <tr><td><code>ClusterIP</code> (default)</td><td>inside the cluster</td><td>virtual IP + DNAT rules on every node</td></tr>
    <tr><td><code>NodePort</code></td><td>outside, via <strong>any node's IP:30000–32767</strong></td><td>ClusterIP + an extra DNAT on that port on every node (+ SNAT)</td></tr>
    <tr><td><code>LoadBalancer</code></td><td>outside, via a cloud load balancer's IP</td><td>NodePort + the cloud provider creates the LB (stays <code>&lt;pending&gt;</code> on kind unless you add cloud-provider-kind or MetalLB)</td></tr>
    <tr><td>headless (<code>clusterIP: None</code>)</td><td>inside</td><td>no virtual IP; DNS returns the Pod IPs directly (Lesson 16)</td></tr>
  </tbody>
</table></div>

<h2>Try it 1: Services, EndpointSlices, and three echo Pods</h2>
<p><code>services.yaml</code> creates a Deployment of three <code>echo</code> Pods — each replies with its own pod name and the client address it sees — plus three Services. The <code>client</code> Pod from Lesson 12 should still be running.</p>
<pre data-cmd="Try it"><code>kubectl apply -f services.yaml
kubectl rollout status deploy/echo
kubectl get pods -l app=echo -o wide
kubectl get svc
kubectl get endpointslices -l kubernetes.io/service-name=echo</code></pre>
<pre data-out="Real output (trimmed)"><code>echo-54c5d4bdb9-f4pdv   1/1  Running   10.244.1.8    netlab-worker
echo-54c5d4bdb9-hxb4j   1/1  Running   10.244.2.11   netlab-worker2
echo-54c5d4bdb9-knkfq   1/1  Running   10.244.2.10   netlab-worker2
NAME            TYPE        CLUSTER-IP      PORT(S)
echo            ClusterIP   10.103.11.96    80/TCP
echo-headless   ClusterIP   None            8080/TCP
echo-nodeport   NodePort    10.100.38.114   80:30080/TCP
NAME         ADDRESSTYPE   PORTS   ENDPOINTS
echo-q4r8z   IPv4          8080    10.244.2.10,10.244.1.8,10.244.2.11</code></pre>
<ul>
  <li><strong>The Service selects Pods by label.</strong> <code>echo</code> has selector <code>app=echo</code> and port <code>80</code> → <code>targetPort: 8080</code>. The EndpointSlice lists the three Ready Pod IPs on port <code>8080</code>. Pods that fail readiness are removed automatically.</li>
  <li><strong>Three different ways to expose the same Pods.</strong> <code>echo</code> is a normal ClusterIP Service; <code>echo-headless</code> has <code>clusterIP: None</code> (no VIP — Lesson 16 explains what DNS returns); <code>echo-nodeport</code> adds node port <code>30080</code>.</li>
</ul>

<h2>Try it 2: ClusterIP spreads requests</h2>
<pre data-cmd="Try it"><code>kubectl exec client -- sh -c 'for i in $(seq 8); do curl -s http://echo; done'</code></pre>
<pre data-out="Real output"><code>pod=echo-54c5d4bdb9-f4pdv client=10.244.2.4
pod=echo-54c5d4bdb9-knkfq client=10.244.2.4
pod=echo-54c5d4bdb9-hxb4j client=10.244.2.4
pod=echo-54c5d4bdb9-knkfq client=10.244.2.4
...</code></pre>
<p>Each request lands on a random Pod, and every Pod sees the client's real Pod IP <code>10.244.2.4</code> — kube-proxy rewrites the destination, not the source. Notice the name <code>http://echo</code> worked: the <code>client</code> Pod's DNS resolver turned <code>echo</code> into the ClusterIP <code>10.103.11.96</code> (Lesson 16).</p>

<h2>Try it 3: the ClusterIP lives on no interface — it is iptables</h2>
<pre data-cmd="Try it"><code>CIP=$(kubectl get svc echo -o jsonpath='{.spec.clusterIP}')
docker exec netlab-worker2 sh -c "ip addr | grep -c $CIP"        # 0
kubectl exec client -- ping -c1 -W1 $CIP                          # fails: only TCP port 80 is DNATed
docker exec netlab-worker2 sh -c "iptables-save -t nat | grep 'default/echo' | grep -v 'headless\|nodeport'"</code></pre>
<pre data-out="Real output (trimmed and ordered)"><code>-A KUBE-SERVICES -d 10.103.11.96/32 -p tcp --dport 80 -j KUBE-SVC-HV6DMF63W6MGLRDE        &lt;- "is it for the echo Service?"
-A KUBE-SVC-HV6DMF63W6MGLRDE ... -m statistic --mode random --probability 0.33333333349 -j KUBE-SEP-NQ5M3TP6J7EQPHPA
-A KUBE-SVC-HV6DMF63W6MGLRDE ... -m statistic --mode random --probability 0.50000000000 -j KUBE-SEP-3ESIKTKG2CCDWXXM
-A KUBE-SVC-HV6DMF63W6MGLRDE ... -j KUBE-SEP-P4Z5LPIQGXXSVYTL                               &lt;- 1/3, then 1/2 of the rest, then the rest
-A KUBE-SEP-NQ5M3TP6J7EQPHPA -p tcp -j DNAT --to-destination 10.244.1.8:8080                &lt;- one chain per pod ("service endpoint")
-A KUBE-SEP-3ESIKTKG2CCDWXXM -p tcp -j DNAT --to-destination 10.244.2.10:8080
-A KUBE-SEP-P4Z5LPIQGXXSVYTL -p tcp -j DNAT --to-destination 10.244.2.11:8080</code></pre>
<ol class="steps-list">
  <li><strong>No interface owns <code>10.103.11.96</code>.</strong> <code>ip addr | grep -c</code> returns <code>0</code>. The address only exists as a match condition in the <code>nat</code> table's <code>KUBE-SERVICES</code> chain on every node. That is why a Pod on <em>any</em> node can reach it even though nothing “hosts” it.</li>
  <li><strong>First rule: match the Service.</strong> <code>-d 10.103.11.96/32 -p tcp --dport 80</code> jumps to the Service's own chain <code>KUBE-SVC-HV6D…</code>. Other protocols and ports (like ICMP) never match, which is why <code>ping</code> fails: there is no route to the VIP and no ICMP rule.</li>
  <li><strong>Second: weighted random choice.</strong> <code>--probability 0.33333333349</code> picks the first endpoint chain with probability ⅓; if not, the next rule picks the second with ½ of the remaining traffic (½ × ⅔ = ⅓); the final rule catches the rest (⅓). The odd numbers are how iptables implements an <strong>equal 1/3 split</strong> with sequential rules. Scaling to 5 Pods makes kube-proxy rewrite these probabilities as 1/5, 1/4, 1/3, 1/2, rest.</li>
  <li><strong>Third: DNAT to the Pod.</strong> Each <code>KUBE-SEP-…</code> chain (“service endpoint”) rewrites the destination to <code>podIP:8080</code> — the port mapping <code>80 → 8080</code> happens here. The packet then travels over the flat Pod network (Lesson 12).</li>
  <li><strong>Who writes these rules?</strong> kube-proxy on every node watches Services and EndpointSlices and rewrites the chains whenever endpoints change. You never edit them by hand.</li>
</ol>

<h3>conntrack remembers which Pod each connection got</h3>
<pre data-cmd="Try it"><code>docker exec netlab-worker2 sh -c "conntrack -L -d $CIP"</code></pre>
<pre data-out="Real output"><code>tcp 6 112 TIME_WAIT src=10.244.2.4 dst=10.103.11.96 sport=46290 dport=80 src=10.244.1.8 dst=10.244.2.4 sport=8080 dport=46290 [ASSURED]</code></pre>
<p>The connection was asked for <code>10.103.11.96:80</code> and answered by <code>10.244.1.8:8080</code>. Because only the <em>first</em> packet of a connection runs through the random DNAT rules, conntrack stores the mapping: later packets of the same connection skip the random choice and go to the same Pod, and replies are reverse-NATed so the client sees the ClusterIP as the source. A connection stays pinned to one Pod; a new connection makes a new random choice. That is also why the three echo Pods' replies arrive intact even though the client only ever addressed the VIP.</p>

<h2>Try it 4: NodePort — reach a Service from outside</h2>
<p><code>kind-config.yaml</code> maps host port <code>30080</code> to the control-plane node's port <code>30080</code> (what <code>docker run -p 30080:30080</code> does — Lesson 7).</p>
<pre data-cmd="Try it"><code>for i in 1 2 3; do curl -s localhost:30080; done</code></pre>
<pre data-out="Real output"><code>pod=echo-54c5d4bdb9-hxb4j client=172.18.0.2
pod=echo-54c5d4bdb9-hxb4j client=172.18.0.2
pod=echo-54c5d4bdb9-knkfq client=172.18.0.2</code></pre>
<ul>
  <li><strong>Any node answers.</strong> No echo Pod runs on the control-plane, yet the request succeeds. The node DNATs the NodePort to the Service (ClusterIP) and then to <em>any</em> Pod behind it, wherever it lives.</li>
  <li><strong>The client address changed to a node IP.</strong> The Pods see <code>client=172.18.0.2</code>, not the real caller. When traffic enters through a NodePort and the chosen Pod is on another node, the node also <strong>SNATs</strong> the source to its own IP so the reply comes back through it. Your original source address is lost.</li>
  <li><strong>Keeping the real IP.</strong> Setting <code>externalTrafficPolicy: Local</code> makes a node send NodePort traffic only to local Pods and skip the SNAT — the Pod then sees the real client IP. The trade-off: a node with no local echo Pod drops the connection, so load balancers must target only nodes that run Pods.</li>
</ul>
<p>Clean up: <code>kubectl delete -f services.yaml</code>.</p>

<h2>Key takeaways</h2>
<ul class="takeaways">
  <li>A <strong>Service</strong> selects Pods by label and gives them a stable <strong>ClusterIP and port</strong>; <strong>EndpointSlices</strong> track the Ready Pod IPs and target port.</li>
  <li><strong>kube-proxy</strong> runs on every node and turns the Service into iptables rules: <code>KUBE-SERVICES</code> → <code>KUBE-SVC</code> (random choice) → <code>KUBE-SEP</code> (DNAT to a Pod IP and targetPort).</li>
  <li>The ClusterIP is <strong>not assigned to any interface</strong>; it exists only as DNAT rules, which is why <code>ping</code> it fails (only TCP 80 is matched).</li>
  <li><strong>conntrack</strong> remembers the chosen Pod for the life of each connection and un-NATs replies, so a connection is pinned and appears to talk to the ClusterIP.</li>
  <li><strong>NodePort</strong> opens the same port (30000–32767) on every node and forwards to any Pod, <strong>SNATing</strong> the source to a node IP; <code>externalTrafficPolicy: Local</code> preserves the client IP at the cost of dropping on nodes without local Pods. <strong>LoadBalancer</strong> builds on NodePort; <strong>headless</strong> has no VIP.</li>
</ul>

<h2>Check yourself</h2>
<details class="qa"><summary><span class="qn">Q1</span>You scale <code>echo</code> to 5 replicas. What changes in the iptables rules, and who changes them?</summary><div class="ans"><p>kube-proxy on every node notices the new Ready Pods (via EndpointSlices), adds two more <code>KUBE-SEP</code> chains with DNAT to the new Pod IPs, and rewrites the random probabilities in <code>KUBE-SVC</code> to split equally five ways (0.2, 0.25, 0.333…, 0.5, remainder). You don't touch iptables; kube-proxy owns those chains.</p></div></details>
<details class="qa"><summary><span class="qn">Q2</span>Why does <code>ping &lt;ClusterIP&gt;</code> fail while <code>curl</code> works?</summary><div class="ans"><p>The ClusterIP is not configured on any interface, so there is no host to answer ICMP. kube-proxy only installed DNAT rules matching <code>-p tcp --dport 80</code> for this Service. An ICMP echo request matches no rule and the kernel has no route for the VIP, so it fails. TCP traffic to port 80 matches and gets DNATed to a Pod. (The same logic explains why other ports fail unless the Service exposes them.)</p></div></details>
<details class="qa"><summary><span class="qn">Q3</span>A Pod isn't Ready yet. Does it get traffic from the Service?</summary><div class="ans"><p>No. EndpointSlices include only Ready (and optionally serving) endpoints. The Service controller removes non-Ready Pods from the slice; kube-proxy then removes their <code>KUBE-SEP</code> rules, so no random choice can land on a Pod that cannot serve yet. Readiness probes (not just “Running”) therefore directly control Service load balancing.</p></div></details>
<details class="qa"><summary><span class="qn">Q4</span>Why does the echo Pod see <code>client=172.18.0.2</code> through the NodePort but <code>client=10.244.2.4</code> through the ClusterIP?</summary><div class="ans"><p>ClusterIP traffic stays inside the cluster and only the destination is DNATed, so the source Pod IP is preserved. NodePort traffic enters from outside; when the chosen Pod is not local to the entry node (or because of how kube-proxy handles external traffic), the node SNATs the source address to its own node IP so return traffic comes back through the node that performed the DNAT. Hence the Pod sees a node IP. <code>externalTrafficPolicy: Local</code> avoids the SNAT by only routing to local Pods.</p></div></details>
`,
  });

  /* ======================================================================
     Lesson 16
     ====================================================================== */
  add(16, {
    part: 'D',
    title: 'CoreDNS and service discovery',
    sceneTitle: 'How “curl http://echo” finds a Pod',
    meta: ['kind cluster', '≈ 10 min read'],
    lede: 'Every Pod’s resolv.conf points at one address: 10.96.0.10, the kube-dns Service in front of CoreDNS. CoreDNS answers cluster names from the Kubernetes API — ClusterIPs, headless Pod IPs, SRV records, Pod names — and forwards everything else upstream. Watch the search list turn “echo” into “echo.default.svc.cluster.local”, see why ndots:5 costs four queries for an internet name, and read the Corefile.',
    body: `
<p><strong>CoreDNS</strong> runs as Pods behind the Service <code>kube-dns</code> at <code>10.96.0.10</code>, and every Pod's <code>/etc/resolv.conf</code> points at it. It is the cluster's DNS server, and it is itself just another Service (ClusterIP + kube-proxy rules, Lesson 15). What it answers:</p>

<div class="table-wrap"><table>
  <thead><tr><th>Name queried</th><th>Answer</th></tr></thead>
  <tbody>
    <tr><td><code>&lt;svc&gt;.&lt;namespace&gt;.svc.cluster.local</code></td><td>the Service's <strong>ClusterIP</strong></td></tr>
    <tr><td>same, for a <strong>headless</strong> Service</td><td><strong>every ready Pod IP</strong></td></tr>
    <tr><td><code>_&lt;port&gt;._&lt;proto&gt;.&lt;svc&gt;.&lt;ns&gt;.svc.cluster.local</code> (SRV)</td><td>port + target names, for named ports</td></tr>
    <tr><td><code>&lt;a-b-c-d&gt;.&lt;ns&gt;.pod.cluster.local</code></td><td>that Pod's IP</td></tr>
    <tr><td>anything else</td><td>forwarded to the node's upstream DNS</td></tr>
  </tbody>
</table></div>

<p>Two pieces of configuration make short names work:</p>
<ul>
  <li>The <strong><code>search</code> list</strong> lets you write just <code>echo</code> (same namespace) or <code>cart.shop</code> (another namespace).</li>
  <li><strong><code>ndots:5</code></strong>: any name with <strong>fewer than 5 dots</strong> is tried with <em>every search suffix first</em>, before the name itself is queried. Great for short cluster names — wasteful for <code>www.example.com</code> (2 dots), which triggers three failed lookups before the real one.</li>
</ul>

<h2>Try it 1: resolv.conf and the search list</h2>
<p>Setup: a <code>cart</code> Service in a new namespace <code>shop</code> (a Service with no Pods behind it is fine for DNS — the ClusterIP exists and CoreDNS records it). Needs <code>client</code> from Lesson 12 and the echo Services from Lesson 15.</p>
<pre data-cmd="Try it"><code>kubectl create namespace shop
kubectl -n shop create service clusterip cart --tcp=80:8080
kubectl exec client -- cat /etc/resolv.conf</code></pre>
<pre data-out="Real output"><code>search default.svc.cluster.local svc.cluster.local cluster.local
nameserver 10.96.0.10
options ndots:5</code></pre>
<p>Every Pod gets the same three lines (the search path starts with its own namespace). The resolver reads them top to bottom: names go to <code>10.96.0.10</code>; short names get suffixes appended from the <code>search</code> list; <code>ndots:5</code> controls when.</p>

<h2>Try it 2: short names, namespaces and FQDNs</h2>
<pre data-cmd="Try it"><code>kubectl exec client -- sh -c 'dig +short echo.default.svc.cluster.local; nslookup echo; nslookup cart; nslookup cart.shop'</code></pre>
<pre data-out="Real output (trimmed)"><code>10.103.11.96                               &lt;- full name
Name:	echo.default.svc.cluster.local     &lt;- "echo" + first search suffix
Address: 10.103.11.96
** server can't find cart: NXDOMAIN        &lt;- cart is in another namespace
Name:	cart.shop.svc.cluster.local        &lt;- "cart.shop" + "svc.cluster.local"
Address: 10.100.198.4</code></pre>
<ol class="steps-list">
  <li><strong>FQDN wins.</strong> <code>echo.default.svc.cluster.local</code> has 4 dots... and ends with the root — it is queried exactly as written and returns the ClusterIP <code>10.103.11.96</code>.</li>
  <li><strong><code>echo</code> has no dots (&lt; 5),</strong> so the resolver tries <code>echo.default.svc.cluster.local</code> first (the Pod's own namespace). CoreDNS answers <code>10.103.11.96</code> — done. If it had not existed, the resolver would also try <code>echo.svc.cluster.local</code> and <code>echo.cluster.local</code>.</li>
  <li><strong><code>cart</code> fails with NXDOMAIN.</strong> The search list only starts in <code>default</code>: it tries <code>cart.default.svc.cluster.local</code> (no such Service), then <code>cart.svc…</code>, then <code>cart.cluster.local</code> — none exist because <code>cart</code> lives in namespace <code>shop</code>.</li>
  <li><strong><code>cart.shop</code> works.</strong> The first suffix gives <code>cart.shop.default.svc.cluster.local</code> (no), the second gives <code>cart.shop.svc.cluster.local</code> (yes) → <code>10.100.198.4</code>. In general, <code>&lt;svc&gt;.&lt;namespace&gt;</code> reaches another namespace from anywhere in the cluster.</li>
</ol>

<h2>Try it 3: headless Services, SRV records, and Pod names</h2>
<pre data-cmd="Try it"><code>kubectl exec client -- dig +short echo-headless.default.svc.cluster.local
kubectl exec client -- dig +noall +answer SRV echo-headless.default.svc.cluster.local
kubectl exec client -- dig +short 10-244-1-8.default.pod.cluster.local</code></pre>
<pre data-out="Real output"><code>10.244.1.8
10.244.2.10
10.244.2.11
echo-headless.default.svc.cluster.local. 30 IN SRV 0 33 8080 10-244-2-10.echo-headless.default.svc.cluster.local.
echo-headless.default.svc.cluster.local. 30 IN SRV 0 33 8080 10-244-1-8.echo-headless.default.svc.cluster.local.
echo-headless.default.svc.cluster.local. 30 IN SRV 0 33 8080 10-244-2-11.echo-headless.default.svc.cluster.local.
10.244.1.8</code></pre>
<ul>
  <li><strong>Normal Service → one VIP.</strong> <code>echo</code> resolves to <code>10.103.11.96</code>, the ClusterIP; the client never learns which Pods exist.</li>
  <li><strong>Headless Service → every Pod IP.</strong> <code>echo-headless</code> has <code>clusterIP: None</code>, so CoreDNS returns the three Pod IPs directly. No VIP, no kube-proxy DNAT; the client talks straight to Pods and chooses one itself (or tries them in order).</li>
  <li><strong>SRV records add the port and per-Pod target names.</strong> Each entry <code>0 33 8080 &lt;target&gt;</code> carries port <code>8080</code> and a target like <code>10-244-2-10.echo-headless.default.svc.cluster.local</code> (Pod IP with dots → dashes). This is how clients discover ports and individual instances — and why <strong>StatefulSets</strong> (databases) use headless Services: each Pod gets a stable DNS name, so you can address one exact replica.</li>
  <li><strong>Every Pod has a name too.</strong> <code>10-244-1-8.default.pod.cluster.local</code> resolves to <code>10.244.1.8</code> (enabled by <code>pods insecure</code> in the Corefile).</li>
</ul>

<h2>Try it 4: watch ndots:5 waste four queries on one name</h2>
<p><code>dnsdebug.yaml</code> runs a Pod with <code>dig</code>. <code>dig +search +showsearch</code> prints every query the resolver tries on our behalf:</p>
<pre data-cmd="Try it"><code>kubectl apply -f dnsdebug.yaml
kubectl exec dnsdebug -- dig +search +showsearch +noall +question +comments www.example.com | grep -E "^;www|status"</code></pre>
<pre data-out="Real output"><code>status: NXDOMAIN   ;www.example.com.default.svc.cluster.local. IN A
status: NXDOMAIN   ;www.example.com.svc.cluster.local.         IN A
status: NXDOMAIN   ;www.example.com.cluster.local.             IN A
                   ;www.example.com.                           IN A      &lt;- finally the real name</code></pre>
<ol class="steps-list">
  <li><strong><code>www.example.com</code> has 2 dots — fewer than <code>ndots:5</code>.</strong> So the resolver treats it as a candidate short name and appends each search suffix in turn: <code>www.example.com.default.svc.cluster.local</code>, <code>…svc.cluster.local</code>, <code>…cluster.local</code>. CoreDNS has no such names and answers <code>NXDOMAIN</code> to all three.</li>
  <li><strong>Then the bare name is tried.</strong> The fourth query is for <code>www.example.com.</code> itself, which CoreDNS forwards upstream (the last line also shows NXDOMAIN in the recording only because internet DNS was blocked there; on a normal machine it returns an address).</li>
  <li><strong>Cost.</strong> Four round trips for every lookup. An app calling <code>api.stripe.com</code> thousands of times per minute multiplies DNS load and adds latency to the first lookup of every new connection (the resolver caches, but TTLs expire).</li>
  <li><strong>Two fixes.</strong> End external names with a <strong>trailing dot</strong> (<code>www.example.com.</code>) — it is then treated as absolute and queried once. Or lower <code>ndots</code> (e.g. <code>ndots:2</code>) via <code>dnsConfig</code> in the Pod spec, at the cost of an extra query for two-part cluster names like <code>cart.shop</code>.</li>
</ol>

<h2>Try it 5: inside CoreDNS — the Corefile</h2>
<pre data-cmd="Try it"><code>kubectl -n kube-system get svc kube-dns
kubectl -n kube-system get cm coredns -o jsonpath='{.data.Corefile}'</code></pre>
<pre data-out="Real output (trimmed)"><code>kube-dns   ClusterIP   10.96.0.10   53/UDP,53/TCP,9153/TCP
.:53 {
    kubernetes cluster.local in-addr.arpa ip6.arpa {   &lt;- answer cluster names from the API
       pods insecure
       ttl 30
    }
    forward . /etc/resolv.conf                          &lt;- everything else goes upstream
    cache 30
    loadbalance                                         &lt;- shuffle multi-record answers
}</code></pre>
<ul>
  <li><strong><code>kube-dns</code> is a normal Service.</strong> CoreDNS Pods sit behind its ClusterIP <code>10.96.0.10</code> on port 53 (UDP and TCP). A Pod's DNS query is just a packet to that ClusterIP, DNATed by kube-proxy (Lesson 15) to a CoreDNS Pod.</li>
  <li><strong><code>kubernetes</code> plugin.</strong> Serves <code>cluster.local</code> (and reverse lookups for <code>in-addr.arpa</code>/<code>ip6.arpa</code>) from the Kubernetes API: Services, EndpointSlices, Pods. <code>pods insecure</code> enables Pod name records without needing a verified namespace; <code>ttl 30</code> means resolvers may cache answers for 30 seconds.</li>
  <li><strong><code>forward . /etc/resolv.conf</code>.</strong> Any name outside the cluster zones is forwarded to the upstream servers in the node's resolv.conf — that is how external names resolve.</li>
  <li><strong><code>cache 30</code></strong> caches upstream answers briefly; <strong><code>loadbalance</code></strong> shuffles the order of multi-record answers (like a headless Service's three Pod IPs) so clients spread across Pods instead of always picking the first.</li>
  <li><strong>What a lookup looks like end to end.</strong> Pod's resolver → UDP packet to <code>10.96.0.10:53</code> → kube-proxy DNAT to a CoreDNS Pod → CoreDNS checks the <code>kubernetes</code> plugin (answers from its API watch cache) or forwards upstream → reply travels back → the Pod connects to the returned IP (a ClusterIP or a Pod IP).</li>
</ul>
<p>Clean up: <code>kubectl delete -f dnsdebug.yaml; kubectl delete namespace shop</code></p>

<h2>Key takeaways</h2>
<ul class="takeaways">
  <li><strong>CoreDNS</strong> runs behind the <code>kube-dns</code> Service at <code>10.96.0.10</code>; every Pod's <code>/etc/resolv.conf</code> points there with a <strong>search list</strong> and <strong><code>ndots:5</code></strong>.</li>
  <li>Short names are expanded with the search suffixes in order: <code>&lt;name&gt;.&lt;own-ns&gt;.svc.cluster.local</code>, then <code>svc.cluster.local</code>, then <code>cluster.local</code>. Use <code>&lt;svc&gt;.&lt;ns&gt;</code> or the FQDN cross-namespace.</li>
  <li>A ClusterIP Service resolves to its <strong>VIP</strong>; a <strong>headless</strong> Service resolves to <strong>every ready Pod IP</strong> and also publishes <strong>SRV</strong> records (port + per-Pod target). Pods can also be looked up as <code>&lt;ip-dashed&gt;.&lt;ns&gt;.pod.cluster.local</code>.</li>
  <li><strong><code>ndots:5</code></strong> makes external names with fewer than 5 dots cost up to 3 extra <code>NXDOMAIN</code> queries. Fix with a trailing dot or lower <code>ndots</code> via <code>dnsConfig</code>.</li>
  <li>The <strong>Corefile</strong>: <code>kubernetes cluster.local</code> answers cluster names from the API, <code>forward . /etc/resolv.conf</code> sends the rest upstream, <code>cache 30</code> and <code>loadbalance</code> add caching and answer shuffling.</li>
</ul>

<h2>Check yourself</h2>
<details class="qa"><summary><span class="qn">Q1</span>From namespace <code>shop</code>, what's the shortest name that reaches the <code>echo</code> Service?</summary><div class="ans"><p>Not <code>echo</code>: Pods in <code>shop</code> have <code>search shop.svc.cluster.local svc.cluster.local cluster.local</code>, so <code>echo</code> would try <code>echo.shop.svc.cluster.local</code> (doesn't exist) and then <code>echo.svc.cluster.local</code> (doesn't exist — that has no namespace label). You need <code>echo.default</code> (first suffix gives <code>echo.default.svc.cluster.local</code> ✓) or the FQDN <code>echo.default.svc.cluster.local</code>. So the shortest working name is <code>echo.default</code> (or <code>echo.default.svc</code> etc.).</p></div></details>
<details class="qa"><summary><span class="qn">Q2</span>An app makes thousands of calls to <code>api.stripe.com</code>. Why might it put extra load on CoreDNS, and what are two fixes?</summary><div class="ans"><p>Because <code>api.stripe.com</code> has 2 dots, fewer than <code>ndots:5</code>, so each uncached lookup triggers three fruitless <code>*.default.svc.cluster.local</code>, <code>*.svc.cluster.local</code>, <code>*.cluster.local</code> queries before the real one — four CoreDNS queries per name resolution, plus upstream forwarding. Fixes: (1) append a trailing dot (<code>api.stripe.com.</code>) so the name is treated as absolute and queried once; (2) lower <code>ndots</code> (e.g. <code>ndots:2</code>) via the Pod's <code>dnsConfig</code>, or set a higher <code>ndots</code>-aware name; also caching in the app / connection pooling reduces lookup frequency.</p></div></details>
<details class="qa"><summary><span class="qn">Q3</span>When would you use a headless Service instead of a normal one?</summary><div class="ans"><p>When clients need to address <em>individual</em> Pods rather than a random one behind a VIP: StatefulSets such as databases or clustered systems (Kafka, ZooKeeper, Cassandra, replicated Postgres) where each replica has a stable identity and peers must find each other by name; service-discovery clients that want the full Pod list to do their own load balancing or sharding; and protocols where a single connection must stick to one backend or where Pod-to-Pod discovery matters. The headless Service returns all ready Pod IPs (and SRV records with port/target) instead of one ClusterIP.</p></div></details>
<details class="qa"><summary><span class="qn">Q4</span>Why does CoreDNS live behind a Service itself?</summary><div class="ans"><p>Because CoreDNS is just Pods, and Pods move and get new IPs. Putting the <code>kube-dns</code> Service (<code>10.96.0.10</code>) in front gives every Pod one fixed DNS server address that never changes; kube-proxy DNATs queries to whichever CoreDNS Pods are Ready. That is the same “stable VIP in front of moving Pods” pattern (Lesson 15) applied to DNS.</p></div></details>
`,
  });

  /* ======================================================================
     Lesson 17
     ====================================================================== */
  add(17, {
    part: 'D',
    title: 'Ingress (and Gateway API)',
    sceneTitle: 'One port, many sites: HTTP routing',
    meta: ['kind cluster', '≈ 11 min read'],
    lede: 'A Service load-balances IP and port — layer 4. Websites need layer 7: route by Host header and path, terminate TLS, serve many apps behind one address. An Ingress object holds the rules; an Ingress controller (Traefik here) is the reverse proxy that watches and applies them. Follow a request from localhost:8088 through the CNI hostPort DNAT to Traefik and straight to a Pod IP.',
    body: `
<p>A Service gives you <strong>L4</strong> load balancing: one virtual IP and port, forwarded to a Pod. It cannot read an HTTP request. Real websites need <strong>L7 routing</strong>:</p>
<ul>
  <li><code>shop.example.com</code> → shop Pods, <code>www.example.com/blog</code> → blog Pods;</li>
  <li>one public IP and port for many apps;</li>
  <li>TLS certificates terminated in one place.</li>
</ul>

<p>Kubernetes splits this into two objects:</p>
<div class="cards">
  <div class="card t-purple"><h4>Ingress — the rules</h4><p>A declarative list: “for this host and path, send to that Service (and port)”. Just data — an Ingress object with no controller does <strong>nothing</strong>.</p></div>
  <div class="card t-orange"><h4>Ingress controller — the proxy</h4><p>A reverse-proxy Pod (Traefik, NGINX, HAProxy, Envoy…) that <em>watches</em> Ingress objects and EndpointSlices, configures itself, and forwards requests to the matching Pods. Traffic reaches it via a LoadBalancer/NodePort Service — or in this lab via a <code>hostPort</code> on one node.</p></div>
</div>

<pre data-out="The path of one request"><code>curl -H "Host: shop.localtest.me" localhost:8088
   │ kind port map (host :8088 → control-plane container :80)
   ▼
control-plane node :80 ──hostPort DNAT (CNI portmap, Lesson 14)──► Traefik pod (10.244.0.5:80)
   │ reads Host header + path, picks a backend from Ingress rules
   ▼
shop pod 10.244.1.10:8080   (directly — not via the shop ClusterIP)</code></pre>

<h2>Try it 1: install the controller and the apps</h2>
<pre data-cmd="Try it"><code>kubectl apply -f ingress-controller.yaml   # Traefik + RBAC + IngressClass, on the control-plane node
kubectl apply -f apps.yaml                 # "shop" (2 pods) and "blog" (1 pod), their Services, and an Ingress
kubectl -n ingress rollout status deploy/traefik
kubectl get ingress</code></pre>
<pre data-out="Real output"><code>NAME   CLASS     HOSTS                                PORTS   AGE
web    traefik   shop.localtest.me,www.localtest.me   80      5s</code></pre>
<ul>
  <li><strong>Traefik runs on the control-plane node with a <code>hostPort: 80</code></strong> (and RBAC to watch Services, EndpointSlices, Ingresses and IngressClasses — the controller needs permission to read exactly those objects). <code>kind-config.yaml</code> maps your host's port <code>8088</code> to the control-plane container's port <code>80</code>.</li>
  <li><strong><code>*.localtest.me</code> is public DNS that resolves to <code>127.0.0.1</code></strong> — handy for browsers. For our curl tests we set the <code>Host</code> header by hand, so DNS does not even matter.</li>
</ul>

<h2>Try it 2: route by Host header and path</h2>
<pre data-cmd="Try it"><code>for h in "shop.localtest.me /" "shop.localtest.me /" "www.localtest.me /blog" "www.localtest.me /shop/cart" "www.localtest.me /other" "unknown.localtest.me /"; do
  set -- $h; printf "%-22s %-12s -> " $1 $2; curl -s -H "Host: $1" -w " [%{http_code}]" localhost:8088$2 | tr -d '\n'; echo
done</code></pre>
<pre data-out="Real output"><code>shop.localtest.me      /            -> app=shop pod=shop-57d849cd5c-w4xcc [200]
shop.localtest.me      /            -> app=shop pod=shop-57d849cd5c-9x2hk [200]   &lt;- load-balanced over 2 pods
www.localtest.me       /blog        -> app=blog pod=blog-6c8dcb8b49-phpxm [200]   &lt;- path routing
www.localtest.me       /shop/cart   -> app=shop pod=shop-57d849cd5c-w4xcc [200]   &lt;- Prefix match
www.localtest.me       /other       -> 404 page not found [404]                   &lt;- no rule matched
unknown.localtest.me   /            -> 404 page not found [404]                   &lt;- unknown host</code></pre>
<ol class="steps-list">
  <li><strong>The <code>Host</code> header picks the site.</strong> <code>Host: shop.localtest.me</code> matches the first Ingress rule, which points at the <code>shop</code> Service. Traefik load-balances across <code>shop</code>'s two ready Pods: two identical requests return different pod names (<code>w4xcc</code>, <code>9x2hk</code>).</li>
  <li><strong>The path picks the app within a site.</strong> For <code>Host: www.localtest.me</code>, <code>/blog</code> is a <code>Prefix</code> match → the <code>blog</code> Service → <code>blog-…-phpxm</code>. <code>/shop/cart</code> matches the Prefix <code>/shop</code> → the <code>shop</code> Service. The path as written is passed to the backend (the Prefix is matched, not stripped, unless a middleware says so).</li>
  <li><strong>Same IP and port, different backends.</strong> Only the HTTP <code>Host</code> header and path changed. A Service (L4) sees just IP and port and could never make this decision — that is the entire reason Ingress exists.</li>
  <li><strong>No rule → 404.</strong> <code>www.localtest.me /other</code> matches no path under that host; <code>unknown.localtest.me /</code> matches no host. Traefik itself answers <code>404 page not found</code>. A missing Ingress rule is a routing miss, not an outage.</li>
</ol>

<h2>Try it 3: where did the request really go?</h2>
<pre data-cmd="Try it"><code>kubectl -n ingress logs deploy/traefik --tail=3</code></pre>
<pre data-out="Real output (trimmed)"><code>172.18.0.1 - - "GET /shop/cart HTTP/1.1" 200 ... "default-web-www-localtest-me-shop@kubernetes" "http://10.244.1.10:8080" 1ms
172.18.0.1 - - "GET /other HTTP/1.1" 404 ...</code></pre>
<ul>
  <li><strong>The backend is a Pod IP: <code>http://10.244.1.10:8080</code>.</strong> It is <em>not</em> the <code>shop</code> Service's ClusterIP. Traefik watches EndpointSlices (that's why its RBAC includes <code>endpointslices</code>) and load-balances <strong>straight to ready Pods</strong> — skipping kube-proxy's DNAT hop (Lesson 15) on the backend leg. No double load-balancing, one fewer NAT.</li>
  <li><strong>The client is <code>172.18.0.1</code></strong>, the Docker gateway on the kind network, because the request went through the hostPort DNAT/SNAT (Lesson 7) — not the Pod's real address. Controllers that need the true client IP rely on <code>X-Forwarded-For</code> instead.</li>
  <li><strong>The 404 line shows the same proxy answering misses itself.</strong> Only matched requests are forwarded to Pods.</li>
  <li><strong>How Traefik knows endpoints.</strong> It watches the Kubernetes API: Ingress objects → routing rules; Services → port/targetPort; EndpointSlices → current ready Pod IPs. When a Pod is replaced, the proxy updates its backend pool without any restart.</li>
</ul>

<h2>Try it 4: the hostPort plumbing — and what comes next</h2>
<pre data-cmd="Try it"><code>docker exec netlab-control-plane sh -c "iptables-save -t nat | grep CNI-HOSTPORT"</code></pre>
<pre data-out="Real output"><code>-A PREROUTING -m addrtype --dst-type LOCAL -j CNI-HOSTPORT-DNAT
-A OUTPUT -m addrtype --dst-type LOCAL -j CNI-HOSTPORT-DNAT</code></pre>
<ol class="steps-list">
  <li><strong>kind maps host 8088 → control-plane container 80.</strong> That is Docker port publishing on the node container itself (Lesson 7): <code>docker run -p 8088:80</code>.</li>
  <li><strong>Inside the node, a packet for local port 80 hits <code>CNI-HOSTPORT-DNAT</code>.</strong> The <code>portmap</code> CNI plugin (Lesson 14) installed these rules for Traefik's <code>hostPort: 80</code>, chained from both <code>PREROUTING</code> (packets arriving from outside) and <code>OUTPUT</code> (packets from the node itself, e.g. the kind port map's DNAT). It rewrites the destination to the Traefik Pod's IP, <code>10.244.0.5:80</code>.</li>
  <li><strong>Exactly the same pattern as <code>docker run -p</code>.</strong> The only difference is the target is a Pod IP chosen dynamically by the CNI, not a container on <code>docker0</code>. This is how a single node port lets an L7 proxy receive all external traffic; in a cloud you would instead put a LoadBalancer Service in front of the controller.</li>
  <li><strong>TLS.</strong> To serve <code>https://shop.example.com</code> you add a <code>tls:</code> section to the Ingress and reference a <code>Secret</code> containing the certificate and key (or use cert-manager to obtain one). The controller terminates TLS and forwards plain HTTP to the Pod.</li>
</ol>

<div class="callout info">
  <span class="callout-tag">Gateway API — the successor</span>
  <p><strong>Gateway API</strong> splits what Ingress crammed into one object and adds what it lacked. <code>GatewayClass</code> and <code>Gateway</code> describe the shared load balancer/listener and are owned by the platform team; <code>HTTPRoute</code> (and <code>TCPRoute</code>, <code>TLSRoute</code>, <code>GRPCRoute</code>) describe routing and are owned by app teams. Header matching, weighted traffic splitting (canaries), cross-namespace references and TCP/gRPC routing are built in. New projects should prefer it. Also note that the popular <strong>ingress-nginx</strong> controller was retired by the Kubernetes project in 2026, one reason this course uses Traefik.</p>
</div>
<p>Clean up: <code>kubectl delete -f apps.yaml -f ingress-controller.yaml</code></p>

<h2>Key takeaways</h2>
<ul class="takeaways">
  <li>Services are <strong>L4</strong> (IP + port). <strong>Ingress</strong> adds <strong>L7</strong> routing by <strong>Host header</strong> and <strong>path</strong>, plus TLS.</li>
  <li>An <strong>Ingress object is only rules</strong>; an <strong>Ingress controller</strong> (Traefik, Envoy, HAProxy…) is the reverse-proxy Pod that watches Ingresses and EndpointSlices and applies them.</li>
  <li>Controllers load-balance <strong>directly to Pod IPs</strong>, skipping the ClusterIP on the backend hop; they discover Pods from EndpointSlices.</li>
  <li>Traffic reaches the controller through a Service (LoadBalancer/NodePort) or a <code>hostPort</code>; here kind maps host <code>8088 → node :80</code> and the CNI <code>portmap</code> plugin's <code>CNI-HOSTPORT-DNAT</code> rules DNAT node :80 → Traefik Pod — the same idea as Docker <code>-p</code>.</li>
  <li><strong>Gateway API</strong> is the successor: <code>GatewayClass</code>/<code>Gateway</code> by the platform team, <code>HTTPRoute</code> by app teams, with header matching, traffic splitting and more protocols.</li>
</ul>

<h2>Check yourself</h2>
<details class="qa"><summary><span class="qn">Q1</span>Why is an Ingress object useless without a controller?</summary><div class="ans"><p>An Ingress is only declarative routing data — host/path → Service rules. Nothing in the Kubernetes control plane acts on it by itself. An Ingress controller (Traefik, Envoy, HAProxy, etc.) must be installed, watch Ingress objects and Endpoints, and configure itself as a reverse proxy to actually forward requests. Without a controller, the rules sit in etcd and traffic has nowhere to go.</p></div></details>
<details class="qa"><summary><span class="qn">Q2</span>How does Traefik know which Pod IPs to use, and why might it skip the ClusterIP?</summary><div class="ans"><p>Traefik watches the Kubernetes API — Services and EndpointSlices (granted by its ClusterRole) — so it always has the current list of ready Pod IPs and the target port. It can send requests directly to a Pod IP:8080 instead of going through the Service ClusterIP because it is already the load balancer: using the ClusterIP would add a second, redundant random load-balancing hop through kube-proxy DNAT (and break nothing, but waste a NAT and lose direct endpoint health control).</p></div></details>
<details class="qa"><summary><span class="qn">Q3</span>What would you add to serve <code>https://shop.example.com</code>?</summary><div class="ans"><p>A <code>tls:</code> section in the Ingress (listing <code>shop.example.com</code> and a <code>secretName</code>) plus a TLS <code>Secret</code> in the same namespace containing a certificate and key for that hostname — created manually or automatically by cert-manager (e.g. with Let's Encrypt). The controller then listens on 443, terminates TLS using that Secret, and forwards plain HTTP to the Pods.</p></div></details>
<details class="qa"><summary><span class="qn">Q4</span>Why did Traefik's access log show <code>172.18.0.1</code> instead of the caller's IP?</summary><div class="ans"><p>Because the request went through the kind port map and the CNI hostPort DNAT/SNAT (and Docker's publishing on the node) before reaching the Traefik Pod. Those translations replace the source address with the node/bridge gateway (<code>172.18.0.1</code> on the kind network). Real client-IP preservation would need <code>externalTrafficPolicy: Local</code> on a Service-based front door, or using the controller's <code>X-Forwarded-For</code> header handling.</p></div></details>
`,
  });

  /* ======================================================================
     Lesson 18
     ====================================================================== */
  add(18, {
    part: 'D',
    title: 'NetworkPolicy (firewalling pods)',
    sceneTitle: 'Labels, ports and a gate in front of the database',
    meta: ['kind cluster', '≈ 10 min read'],
    lede: 'By default every Pod can reach every Pod. A NetworkPolicy switches a selected set of Pods to deny-by-default for ingress and/or egress, then adds back exactly the peers and ports you allow — chosen by labels, namespaces and ports, never by IP. Watch an intruder get dropped silently, become “legitimate” by gaining a label, and lose everything but DNS when an egress policy locks it down.',
    body: `
<p>Lesson 12's flat network is wonderfully simple — and wide open: <strong>by default every Pod can talk to every Pod</strong>, on any port. A <strong>NetworkPolicy</strong> selects Pods by label and declares which traffic they may receive (<code>Ingress</code>) and/or send (<code>Egress</code>).</p>

<div class="cards">
  <div class="card t-red"><h4>Once selected → deny by default</h4><p>As soon as <em>any</em> policy selects a Pod for a direction (<code>Ingress</code> or <code>Egress</code>), that direction becomes deny-by-default for that Pod, except what policies allow. Policies only <strong>add allows</strong>, and multiple policies combine as a <strong>union</strong>.</p></div>
  <div class="card t-purple"><h4>Peers are labels, namespaces, ports</h4><p><code>podSelector</code> (Pods in the same namespace), <code>namespaceSelector</code> (all Pods / selected namespaces; combine both in one <code>from</code>/<code>to</code> entry for “Pods with label X in namespace Y”), and <code>ipBlock</code> (CIDR ranges) — plus <code>ports</code>.</p></div>
</div>

<ul>
  <li><strong>Replies are always allowed.</strong> The enforcement is stateful (conntrack, Lesson 4): the firewall accepts <code>RELATED,ESTABLISHED</code> packets, so you only write rules for the direction that starts a connection.</li>
  <li><strong>The API server stores policies; the CNI enforces them.</strong> A CNI without policy support (classic Flannel) silently ignores every NetworkPolicy. If nothing changes after you apply one, check the CNI first.</li>
  <li><strong>Policies select by labels</strong>, not names or IPs. Anyone who can relabel a Pod can change who is allowed — which is why RBAC on labels matters.</li>
</ul>

<h2>Try it 1: wide open by default</h2>
<p><code>pods.yaml</code> creates <code>db</code> (listening on 5432, labelled <code>app=db</code>), <code>api</code> (labelled <code>role=api</code>) and <code>intruder</code> (no labels). A small shell function runs <code>nc</code> from each client Pod to the database.</p>
<pre data-cmd="Try it"><code>kubectl apply -f pods.yaml
kubectl wait --for=condition=Ready pod/db pod/api pod/intruder
DB=$(kubectl get pod db -o jsonpath='{.status.podIP}')
t(){ printf "%-9s -> db:5432  " $1; kubectl exec $1 -- sh -c "nc -w2 $DB 5432 || echo '(timed out)'"; }
t api; t intruder</code></pre>
<pre data-out="Real output"><code>api       -> db:5432  db says hi
intruder  -> db:5432  db says hi          &lt;- wide open by default</code></pre>
<p>No policy selects <code>db</code>, so nothing filters anything. Both Pods — regardless of labels — connect and get <code>db says hi</code>.</p>

<h2>Try it 2: allow only <code>role=api</code> into db</h2>
<pre data-out="db-policy.yaml"><code>apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: db-allow-api-only
spec:
  podSelector:
    matchLabels: {app: db}       # the pods this policy protects
  policyTypes: [Ingress]
  ingress:
    - from:
        - podSelector:
            matchLabels: {role: api}
      ports:
        - {protocol: TCP, port: 5432}</code></pre>
<pre data-cmd="Try it"><code>kubectl apply -f db-policy.yaml; sleep 5
t api; t intruder</code></pre>
<pre data-out="Real output"><code>api       -> db:5432  db says hi
intruder  -> db:5432  (timed out)         &lt;- dropped silently: a timeout, not "refused" (Lesson 1)</code></pre>
<ol class="steps-list">
  <li><strong>The policy selects <code>app=db</code> for <code>Ingress</code>.</strong> That single selection flips <code>db</code> to deny-by-default for incoming traffic, then adds one allowed door: source Pods with <code>role=api</code>, TCP port 5432.</li>
  <li><strong><code>api</code> matches</strong>, so its connection is allowed and <code>db says hi</code> comes back. The reply is allowed automatically because conntrack marks it as part of an established connection.</li>
  <li><strong><code>intruder</code> is dropped silently.</strong> <code>nc</code> waits two seconds and prints <code>(timed out)</code> — no TCP reset, no ICMP error. That is the policy's signature: unlike a closed port (“connection refused”), a <strong>timeout</strong> usually means a firewall or policy dropped the packet (Lesson 19 uses exactly this clue).</li>
  <li><strong>Union of allows.</strong> If you added a second policy selecting <code>app=db</code> that also allowed a metrics Pod on port 9100, the effective policy would allow <code>role=api:5432</code> <em>or</em> <code>metrics:9100</code>. Policies never conflict or subtract; they only add.</li>
</ol>

<h2>Try it 3: labels are the identity</h2>
<pre data-cmd="Try it"><code>kubectl label pod intruder role=api; sleep 5; t intruder
kubectl label pod intruder role-</code></pre>
<pre data-out="Real output"><code>intruder  -> db:5432  db says hi          &lt;- it now "is" an api pod</code></pre>
<p>Give <code>intruder</code> the label <code>role=api</code> and the very next attempt succeeds: the policy selects by label, so as far as <code>db</code> and the firewall are concerned it now <em>is</em> an api Pod. Its name, image, node and IP never changed. Removing the label (<code>role-</code>) blocks it again. This is the point of label-based policy — and the reason <strong>RBAC on who can label or create Pods is security-critical</strong>: anyone with <code>patch</code> on Pods can grant themselves access by adding a label.</p>

<h2>Try it 4: egress — lock a Pod down to DNS only</h2>
<pre data-out="egress-policy.yaml (trimmed)"><code>kind: NetworkPolicy
metadata: {name: locked-egress}
spec:
  podSelector:
    matchLabels: {locked: "true"}
  policyTypes: [Egress]
  egress:
    - to:
        - namespaceSelector: {}
          podSelector:
            matchLabels: {k8s-app: kube-dns}
      ports:
        - {protocol: UDP, port: 53}
        - {protocol: TCP, port: 53}</code></pre>
<pre data-cmd="Try it"><code>kubectl apply -f egress-policy.yaml
kubectl label pod intruder locked=true role=api; sleep 5
kubectl exec intruder -- sh -c "nslookup echo.default.svc.cluster.local | grep Address | tail -1; nc -w2 $DB 5432 || echo '(timed out)'; curl -s -m2 http://echo || echo '(timed out)'"
kubectl label pod intruder locked- role-</code></pre>
<pre data-out="Real output"><code>Address: 10.103.11.96        &lt;- DNS still allowed
(timed out)                  &lt;- db blocked: its egress is denied, even though db's ingress policy would allow role=api
(timed out)                  &lt;- Services too</code></pre>
<ol class="steps-list">
  <li><strong>Egress rules govern where a Pod may send.</strong> <code>locked-egress</code> selects Pods labelled <code>locked=true</code> for <code>Egress</code>, makes outgoing traffic deny-by-default, and allows only DNS: destination Pods with <code>k8s-app=kube-dns</code> in <em>any</em> namespace (<code>namespaceSelector: {}</code> + <code>podSelector</code> in the same <code>to</code> entry means AND — namespace anything, Pod label kube-dns), UDP/TCP port 53.</li>
  <li><strong>DNS survives</strong> because of that rule: <code>nslookup echo.default.svc.cluster.local</code> reaches CoreDNS (Lesson 16) and returns the ClusterIP <code>10.103.11.96</code>.</li>
  <li><strong>Everything else is dropped.</strong> <code>intruder</code> has both <code>locked=true</code> and <code>role=api</code>; <code>db</code>'s ingress policy would happily allow it, <em>and</em> <code>echo</code> has no policy at all. But its own egress is denied, so both connections time out. <strong>Traffic must be allowed on both ends</strong>: egress from the sender and ingress at the receiver.</li>
  <li><strong>Always allow DNS when restricting egress</strong>, or every name lookup fails too and debugging becomes confusing (an app hitting a timeout might actually be failing at DNS).</li>
</ol>

<h2>Try it 5: who enforces it?</h2>
<pre data-cmd="Try it"><code>kubectl describe networkpolicy db-allow-api-only</code></pre>
<pre data-out="Real output"><code>  PodSelector:     app=db
  Allowing ingress traffic:
    To Port: 5432/TCP
    From:
      PodSelector: role=api
  Not affecting egress traffic</code></pre>
<ul>
  <li><strong>kindnet enforces policies with nftables</strong> (its built-in <code>kube-network-policies</code> engine), so that is what a recent kind cluster uses. The sandbox used to record the lesson ran a kernel lacking an nftables feature kindnet needs, so policies were silently <em>not</em> enforced at first — a perfect live demonstration of “the CNI must support it”. Adding <strong>kube-router in firewall-only mode</strong> (<code>kube-router-firewall.yaml</code>, iptables + ipsets) made them work.</li>
  <li><strong>The rules are readable.</strong> With kube-router, <code>iptables-save | grep KUBE-NWPLCY</code> on a node shows the chains. Two lines explain the whole model:
    <pre data-out="iptables on a node"><code>-A KUBE-NWPLCY-COMMON ... --ctstate INVALID -j DROP
-A KUBE-NWPLCY-COMMON ... "rule for stateful firewall for pod" ... --ctstate RELATED,ESTABLISHED -j ACCEPT   &lt;- replies always OK</code></pre>
  </li>
  <li><strong>Flannel</strong> has no policy support at all: applying a policy on a Flannel cluster does nothing. Calico, Cilium and modern kindnet do enforce; Cilium can even enforce at L7 (HTTP method/path).</li>
  <li>If <code>intruder</code> still connects after you apply <code>db-policy.yaml</code>, check the CNI first (on the course cluster: <code>kubectl apply -f kube-router-firewall.yaml</code>).</li>
</ul>
<p>Clean up: <code>kubectl delete -f egress-policy.yaml -f db-policy.yaml -f pods.yaml</code></p>

<h2>Key takeaways</h2>
<ul class="takeaways">
  <li>Default is <strong>allow all</strong>. Once any policy selects a Pod for a direction (<code>Ingress</code>/<code>Egress</code>), that direction becomes <strong>deny-by-default</strong>, plus whatever the policies allow.</li>
  <li>Policies only <strong>add allows</strong> and combine as a <strong>union</strong>. Peers are chosen by <strong>labels</strong> (<code>podSelector</code>, <code>namespaceSelector</code>, <code>ipBlock</code>) and ports — never by Pod name or IP.</li>
  <li><strong>Replies are always allowed</strong> because the firewall is stateful (<code>RELATED,ESTABLISHED</code>). Traffic must be allowed at <strong>both ends</strong>: egress from the sender, ingress at the receiver.</li>
  <li>A dropped packet shows up as a <strong>timeout</strong>, not “connection refused”.</li>
  <li>The API server only stores policies; <strong>the CNI enforces them</strong>. Flannel ignores them; kindnet uses nftables; kube-router uses iptables; Cilium uses eBPF. Anyone who can change Pod labels can change who is allowed.</li>
</ul>

<h2>Check yourself</h2>
<details class="qa"><summary><span class="qn">Q1</span>You apply a policy selecting <code>app=db</code> with <code>policyTypes: [Ingress]</code> and an empty <code>ingress:</code> list. What can reach <code>db</code>?</summary><div class="ans"><p>Nothing (no new incoming connections). Selecting the Pod for <code>Ingress</code> switches that direction to deny-by-default, and with no <code>ingress</code> rules there is nothing to allow. Established connections' replies are still allowed. Egress from <code>db</code> is unaffected because the policy only covers <code>Ingress</code>. This is the standard “default-deny ingress” pattern.</p></div></details>
<details class="qa"><summary><span class="qn">Q2</span>Why did the egress-locked Pod still resolve DNS?</summary><div class="ans"><p>Because <code>locked-egress</code> explicitly allows egress to CoreDNS: in the same <code>to</code> entry, <code>namespaceSelector: {}</code> (any namespace) and <code>podSelector: {k8s-app: kube-dns}</code> (CoreDNS Pods) with ports UDP 53 and TCP 53. DNS queries match that rule and are allowed; <code>db</code> and <code>echo</code> on other ports/hosts do not, so they are dropped. (Replies from CoreDNS are allowed as established traffic.)</p></div></details>
<details class="qa"><summary><span class="qn">Q3</span>You apply a perfect policy and nothing changes. What's the first thing to check?</summary><div class="ans"><p>The CNI. NetworkPolicy objects are only stored by the API server; the network plugin must enforce them. If your CNI doesn't support policy (e.g. Flannel) or its enforcement component isn't working (kernel feature missing, agent not running), the policy is silently ignored. Check which CNI is installed and whether its policy engine is active (in this course's sandbox, applying <code>kube-router-firewall.yaml</code> fixed it). Also verify the Pod labels actually match the policy selectors and the policy is in the same namespace as the selected Pods.</p></div></details>
<details class="qa"><summary><span class="qn">Q4</span>Why can an attacker with permission to patch Pods bypass a label-based policy?</summary><div class="ans"><p>Because the policy's <code>from</code> selector matches on labels, not identity. If the intruder can add <code>role=api</code> to its own Pod (or create a Pod with that label), the policy treats it as an allowed peer — exactly as the experiment showed (<code>kubectl label pod intruder role=api</code> → allowed). That's why RBAC should restrict who can create/update Pods and labels (and why admission policies or separate namespaces help).</p></div></details>
`,
  });

  /* ======================================================================
     Lesson 19
     ====================================================================== */
  add(19, {
    part: 'D',
    title: 'Debugging toolkit',
    sceneTitle: 'A triage ladder and two broken Services',
    meta: ['kind cluster', '≈ 11 min read'],
    lede: 'Networking bugs look alike and have different causes. A fixed bottom-up ladder — Pod Ready, DNS, endpoints, pod IP and port, listening socket, policy, packets — turns guesswork into elimination. Attach debug containers without rebuilding images, sniff inside a Pod with tcpdump, tunnel past the network with port-forward, and crack two Services that “look fine”.',
    body: `
<p>When “service X can’t reach Y”, the fastest path is a fixed order of questions, each one from a lesson in this course. Start at the bottom (is the Pod even healthy?) and climb. Stop at the first rung that fails.</p>

<div class="table-wrap"><table>
  <thead><tr><th>#</th><th>Question</th><th>Command</th><th>Lesson</th></tr></thead>
  <tbody>
    <tr><td>1</td><td>Is the Pod <strong>Running and Ready</strong>?</td><td><code>kubectl get pod -o wide</code></td><td>13</td></tr>
    <tr><td>2</td><td>Does the <strong>name resolve</strong>?</td><td><code>kubectl exec c -- nslookup y</code></td><td>3, 16</td></tr>
    <tr><td>3</td><td>Does the Service have <strong>endpoints</strong>?</td><td><code>kubectl get endpointslices -l kubernetes.io/service-name=y</code></td><td>15</td></tr>
    <tr><td>4</td><td>Does the <strong>Pod IP</strong> answer on the <strong>targetPort</strong>?</td><td><code>kubectl exec c -- curl podIP:port</code></td><td>12</td></tr>
    <tr><td>5</td><td>Is the app listening on <strong>0.0.0.0</strong> and the right port?</td><td><code>ss -tlnp</code> inside the Pod</td><td>1, 9</td></tr>
    <tr><td>6</td><td>Is a <strong>NetworkPolicy</strong> dropping it?</td><td><code>kubectl get netpol -A</code>; a timeout instead of “refused”</td><td>18</td></tr>
    <tr><td>7</td><td>What actually crosses the wire?</td><td><code>tcpdump</code> in the Pod or on the node</td><td>2</td></tr>
  </tbody>
</table></div>

<div class="cards">
  <div class="card t-red"><h4>refused (curl exit 7)</h4><p>You reached the IP, and something actively said no: nothing is listening on that port, or a <strong>REJECT</strong> rule answered (e.g. a Service with no endpoints). Fails <em>immediately</em>.</p></div>
  <div class="card t-amber"><h4>timeout</h4><p>Packets were dropped somewhere and nothing answered: a <strong>NetworkPolicy</strong> (Lesson 18), routing, or a firewall. Silent — <code>curl</code> hangs until it times out.</p></div>
  <div class="card t-purple"><h4>NXDOMAIN</h4><p>The <strong>DNS name does not exist</strong>: wrong namespace, typo, or a Service that isn't there (Lesson 16).</p></div>
</div>

<h2>Tool 1: ephemeral debug containers (<code>kubectl debug</code>)</h2>
<p>Production images are stripped: no shell, no <code>ss</code>, no <code>tcpdump</code>, no <code>curl</code>. You do not rebuild the image. <code>kubectl debug</code> adds an <strong>ephemeral container</strong> running <code>nicolaka/netshoot</code> <em>into the target Pod's namespaces</em> — the same sharing as Lesson 9's <code>--network container:</code> and Lesson 13's shared Pod network namespace.</p>
<pre data-cmd="Try it"><code>TP=$(kubectl -n ingress get pod -l app=traefik -o name)
kubectl -n ingress exec $TP -- sh -c 'which ss tcpdump curl'      # nothing there
kubectl -n ingress debug -it $TP --image=nicolaka/netshoot --target=traefik -- sh
#   inside:  ss -tlnp ; ip -brief addr</code></pre>
<pre data-out="Real output"><code>command terminated with exit code 1                         &lt;- no tools in the traefik image
State  Recv-Q Send-Q Local Address:Port Peer Address:Port Process
LISTEN 0      4096         0.0.0.0:80        0.0.0.0:*    users:(("traefik",pid=1,fd=5))   &lt;- netshoot sees traefik's socket AND process
eth0@if6         UP             10.244.0.5/24</code></pre>
<ul>
  <li><strong><code>--target=traefik</code> shares the process namespace too</strong>, so <code>ss -tlnp</code> shows not just the listening socket (shared <em>network</em> namespace) but the owning process <code>traefik, pid=1</code>. Without <code>--target</code> you'd share only the network namespace and process names would be missing. You also see the Pod's single <code>eth0</code>: <code>10.244.0.5/24</code>.</li>
  <li><strong>Ephemeral containers don't restart and can't be removed</strong> without recreating the Pod; they are for debugging, not for production features.</li>
  <li><strong>Debugging the node.</strong> <code>kubectl debug node/netlab-worker -it --image=nicolaka/netshoot --profile=sysadmin</code> starts a Pod with <code>hostNetwork</code> and privileged access in the node's namespaces. Inside, <code>ip route</code> shows kindnet's work from Lesson 12 and 14:
    <pre data-out="inside kubectl debug node/..."><code>default via 172.18.0.1 dev eth0
10.244.0.0/24 via 172.18.0.2 dev eth0       &lt;- kindnet's cross-node routes (Lesson 12)
10.244.1.4 dev vethb4500b26 scope host      &lt;- local pods (Lesson 14)</code></pre>
    On kind you can equivalently <code>docker exec -it netlab-worker bash</code>. Remember to delete the <code>node-debugger-…</code> Pods afterwards.</li>
</ul>

<h2>tcpdump inside a Pod</h2>
<pre data-cmd="Try it"><code>EP=$(kubectl get pod -l app=echo -o name | head -1); EIP=$(kubectl get $EP -o jsonpath='{.status.podIP}')
kubectl debug -it $EP --image=nicolaka/netshoot --target=echo -- tcpdump -nni eth0 -c6 tcp port 8080
# in a second terminal:
kubectl exec client -- curl -s http://$EIP:8080</code></pre>
<pre data-out="Real output (trimmed)"><code>IP 10.244.2.4.47660 &gt; 10.244.1.8.8080: Flags [S], ...          &lt;- SYN from the client pod
IP 10.244.1.8.8080 &gt; 10.244.2.4.47660: Flags [S.], ...         &lt;- SYN-ACK
IP 10.244.2.4.47660 &gt; 10.244.1.8.8080: Flags [.], ack 1, ...   &lt;- connected
IP 10.244.2.4.47660 &gt; 10.244.1.8.8080: Flags [P.], length 79: HTTP: GET / HTTP/1.1
IP 10.244.1.8.8080 &gt; 10.244.2.4.47660: Flags [P.], length 61: HTTP: HTTP/1.0 200 OK
6 packets captured</code></pre>
<p>This is rung 7 — ground truth. If the SYN arrives but no SYN-ACK leaves, the problem is inside the Pod (nothing listening, or bound to <code>127.0.0.1</code> only). If the SYN never arrives, the drop is earlier: routing, Service DNAT, or a NetworkPolicy. A full handshake plus a <code>200 OK</code> proves the network path works and the fault is above it (DNS, Service selector, policy).</p>

<h2>Tool 2: port-forward — skip the network entirely</h2>
<pre data-cmd="Try it"><code>kubectl port-forward svc/echo 18080:80 &amp;
curl -s localhost:18080</code></pre>
<pre data-out="Real output"><code>pod=echo-54c5d4bdb9-knkfq client=127.0.0.1</code></pre>
<p>The tunnel goes from your machine through the API server and kubelet straight into the Pod's network namespace — no Service DNAT, no kube-proxy, no NetworkPolicy (the connection is made from the Pod's own loopback). That is why the Pod sees <code>client=127.0.0.1</code>. It is a decisive test: <strong>if port-forward works but the Service does not, the app is fine and the problem is in Services, policy or DNS.</strong> (If port-forward also fails, look at the app: rung 1 and rung 5.)</p>

<h2>Exercise: two broken Services</h2>
<p><code>broken.yaml</code> defines two Services that look healthy. Needs the echo Deployment from Lesson 15.</p>
<pre data-out="broken.yaml (trimmed)"><code>kind: Service
metadata: {name: broken-selector}
spec:
  selector: {app: ech0}          # typo: zero instead of "o"
  ports: [{port: 80, targetPort: 8080}]
---
kind: Service
metadata: {name: broken-port}
spec:
  selector: {app: echo}
  ports: [{port: 80, targetPort: 80}]   # pods listen on 8080, not 80</code></pre>
<pre data-cmd="Try it"><code>kubectl apply -f broken.yaml
for s in broken-selector broken-port echo; do kubectl exec client -- sh -c "curl -s -m3 http://$s; echo rc=\$?"; done
kubectl get endpointslices -l 'kubernetes.io/service-name in (broken-selector,broken-port,echo)'</code></pre>
<pre data-out="Real output"><code>broken-port      rc=7                 &lt;- curl exit 7 = couldn't connect
echo             pod=echo-54c5d4bdb9-hxb4j client=10.244.2.4 rc=0
NAME                    ADDRESSTYPE   PORTS     ENDPOINTS
broken-port-t2rqj       IPv4          80        10.244.2.11,10.244.2.10,10.244.1.8    &lt;- endpoints OK, but port 80
broken-selector-2xdj5   IPv4          &lt;unset&gt;   &lt;unset&gt;                               &lt;- NO endpoints
echo-q4r8z              IPv4          8080      10.244.2.10,10.244.1.8,10.244.2.11</code></pre>
<ol class="steps-list">
  <li><strong>broken-selector — rung 3 fails: no endpoints.</strong> The EndpointSlice shows <code>PORTS &lt;unset&gt;</code> and <code>ENDPOINTS &lt;unset&gt;</code>. Its selector is <code>app: ech0</code> (a zero instead of the letter “o”), so it matches no Pods. With zero endpoints, kube-proxy installs a REJECT rule instead of DNAT:
    <pre data-out="iptables-save -t nat | grep broken-selector"><code>-A KUBE-SERVICES -d 10.104.208.56/32 -p tcp -m comment --comment "default/broken-selector has no endpoints" -m tcp --dport 80 -j REJECT --reject-with icmp-port-unreachable</code></pre>
    So <code>curl</code> fails immediately with <code>rc=7</code> (connection refused). (In the recording sandbox a network proxy answered this particular request, so its curl line wasn't shown there; on a normal cluster you get exit 7 at once.) Fix: selector <code>app: echo</code>.</li>
  <li><strong>broken-port — rung 3 passes, rung 4 fails.</strong> Endpoints <em>do</em> exist — all three echo Pod IPs — but on port <code>80</code>. kube-proxy DNATs the connection to <code>podIP:80</code>; the Pod's kernel replies with a TCP reset because nothing is bound to port 80 (echo listens on <code>8080</code>). That's <code>rc=7</code> again, but this time the request reached the Pod. Compare the Service's <code>targetPort</code> with the Pod's <code>containerPort</code>: <code>kubectl get svc broken-port -o jsonpath='{.spec.ports[0].targetPort}'</code> → <code>80</code>, Pod listens on <code>8080</code>. Fix: <code>targetPort: 8080</code>.</li>
  <li><strong>echo — healthy.</strong> It returns a pod name, the real client IP and <code>rc=0</code>. EndpointSlice port <code>8080</code>, matching the container.</li>
  <li><strong>Fix and re-test.</strong> Patch both Services, wait a moment for kube-proxy to rewrite its rules, and re-run the loop — all three should return a pod name with <code>rc=0</code>. Clean up: <code>kubectl delete -f broken.yaml</code>.</li>
</ol>

<div class="callout info">
  <span class="callout-tag">The course in one habit</span>
  <p>Every Kubernetes networking feature you met is built from the primitives of Lessons 1–7: namespaces, veth pairs, bridges, routes, DNAT/SNAT, conntrack and DNS. When something breaks, do not guess at the Kubernetes layer — go down to the packet. <code>ss</code>, <code>tcpdump</code>, <code>ip route</code>, <code>iptables-save</code>, <code>conntrack</code> and <code>dig</code> still work inside Pods and nodes, and they tell you what the higher layers are actually doing.</p>
</div>
<p>Done with the lab? <code>kind delete cluster --name netlab</code> removes everything.</p>

<h2>Key takeaways</h2>
<ul class="takeaways">
  <li>Debug <strong>bottom-up</strong>: Pod Running &amp; Ready → DNS resolves → Service has endpoints → Pod IP answers on targetPort → app listens on <code>0.0.0.0</code> and the right port → NetworkPolicy → tcpdump.</li>
  <li>Read the error: <strong>refused (rc=7)</strong> = reached the IP, nothing listening or a REJECT rule; <strong>timeout</strong> = silently dropped (policy/routing/firewall); <strong>NXDOMAIN</strong> = no such DNS name.</li>
  <li><code>kubectl debug --image=nicolaka/netshoot --target=…</code> joins a running Pod's network and PID namespaces without changing its image; <code>kubectl debug node/… --profile=sysadmin</code> gives a host-network node shell.</li>
  <li><code>tcpdump</code> inside the Pod shows the truth: SYN / SYN-ACK / ACK / GET / 200 OK — or where it stops. <code>kubectl port-forward</code> bypasses Services and policy via the API server + kubelet, isolating app vs network faults.</li>
  <li>Service bugs are usually in one of three fields: <strong>selector</strong> (no endpoints → REJECT), <strong>targetPort</strong> (endpoints on the wrong port → refused), or <strong>NetworkPolicy</strong> (dropped → timeout).</li>
</ul>

<h2>Check yourself</h2>
<details class="qa"><summary><span class="qn">Q1</span>Curl to a Service times out, but curl to a Pod IP works. Which two things do you suspect?</summary><div class="ans"><p>First, <strong>DNS</strong> — if the name resolved to the wrong IP or failed slowly, check with <code>nslookup</code> / <code>dig</code>. Second, <strong>the Service path</strong>: if DNS resolves but the ClusterIP times out while the Pod IP works, suspect a <strong>NetworkPolicy</strong> (dropping the connection to the Pod or the Service traffic via egress — timeouts suggest policy) or missing/broken kube-proxy rules/endpoints. Also check that the Service's <code>targetPort</code> matches the Pod's listening port: if it pointed to a closed port you'd get “refused”, not a timeout — so a timeout points more toward a policy or routing drop than a wrong port.</p></div></details>
<details class="qa"><summary><span class="qn">Q2</span>Port-forward works, the Service doesn't, and endpoints are listed. What's next?</summary><div class="ans"><p>Since port-forward works, the app is listening and healthy; since endpoints are listed, the selector matches. Check the remaining Service-path pieces: (1) the Service's <code>port</code>/<code>targetPort</code> vs the port the app listens on and the port in the EndpointSlice; (2) <strong>NetworkPolicy</strong> that drops traffic from your client Pod to the target Pod (a timeout — remember egress and ingress both matter); (3) whether the client resolves the Service name correctly (DNS); (4) kube-proxy rules on the node (<code>iptables-save -t nat | grep KUBE-SVC</code>) if the ClusterIP itself is unreachable. tcpdump inside the target Pod tells you whether packets arrive at all.</p></div></details>
<details class="qa"><summary><span class="qn">Q3</span>Why use <code>kubectl debug</code> instead of adding tools to your app's image?</summary><div class="ans"><p>Adding <code>ss</code>, <code>tcpdump</code>, <code>curl</code> etc. to a production image bloats it and increases attack surface (more binaries, more vulnerabilities). Ephemeral debug containers attach a tool-rich image (netshoot) into the running Pod's namespaces only when needed, leave the app image untouched, don't restart the Pod, and are clearly temporary. They also see the app's real network and PID namespace, which is exactly what you need to diagnose it.</p></div></details>
<details class="qa"><summary><span class="qn">Q4</span>Inside a Pod, <code>tcpdump</code> shows SYN packets arriving but no SYN-ACK leaving. Where is the fault?</summary><div class="ans"><p>Inside the Pod's own namespace/application. The network path and any NetworkPolicy in front of the Pod delivered the SYN, so routing, Service DNAT and policy are working. The kernel didn't answer because nothing is listening on that port, or the app is bound only to <code>127.0.0.1</code> instead of <code>0.0.0.0</code> (or to a different port). Check with <code>ss -tlnp</code> inside the Pod (rung 5) and fix the bind address/port or the Service's <code>targetPort</code>.</p></div></details>
`,
  });
})();
