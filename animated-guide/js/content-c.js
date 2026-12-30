/* content-c.js — Lessons 8–11 (Part C: Docker networking in depth) */
(function () {
  'use strict';
  const add = window.GUIDE.addContent;

  /* ======================================================================
     Lesson 8
     ====================================================================== */
  add(8, {
    part: 'C',
    title: 'Docker bridge networks',
    sceneTitle: 'Default bridge vs user-defined bridge',
    meta: ['Docker lab', '≈ 9 min read'],
    lede: 'Lessons 5–7 built a bridge network by hand. Docker does the same thing in four steps — and adds one crucial choice: the default bridge gives you IPs only, while a user-defined network gives you DNS by name, isolation, and predictable subnets. Watch both in action, then see why “just use a user-defined network” is the #1 Docker networking tip.',
    body: `
<p>You now know everything Docker does when it starts a container with networking. It:</p>
<ol class="steps-list">
  <li><strong>creates or reuses a bridge</strong> — <code>docker0</code> for the default network, <code>br-&lt;id&gt;</code> for each network you create;</li>
  <li><strong>creates a veth pair per container</strong> — one end becomes the container's <code>eth0</code>, the other plugs into the bridge;</li>
  <li><strong>gives the bridge an IP</strong> (the gateway, e.g. <code>172.17.0.1</code>) and adds a <strong>MASQUERADE</strong> rule so containers can reach the internet;</li>
  <li><strong>adds DNAT rules</strong> for <code>-p HOST:CONTAINER</code> so a host port forwards to the container's port (Lesson 7).</li>
</ol>

<pre data-out="A Docker bridge network from Lesson 6's point of view"><code>   container a1          container a2
   eth0 172.17.0.2       eth0 172.17.0.3
       │ (veth)              │ (veth)
  ─────┴────── docker0 (172.17.0.1) ──────┴─────   host
                      │  NAT (masquerade)
                    host eth0 → internet</code></pre>

<h2>The one table to remember</h2>
<div class="table-wrap"><table>
  <thead><tr><th></th><th>default <code>bridge</code></th><th>user-defined (<code>docker network create</code>)</th></tr></thead>
  <tbody>
    <tr><td>Reach others by IP</td><td>yes</td><td>yes</td></tr>
    <tr><td>Reach others by <strong>name</strong></td><td><strong>no</strong></td><td>yes — embedded DNS at <code>127.0.0.11</code></td></tr>
    <tr><td>Isolated from other networks</td><td>—</td><td>yes</td></tr>
  </tbody>
</table></div>
<div class="callout">
  <span class="callout-tag">The #1 Docker networking gotcha</span>
  <p><code>docker run</code> without <code>--network</code> puts the container on the <strong>default bridge</strong>, where names don't resolve. Compose always creates a user-defined network, which is why service names “just work” there. In your own <code>docker run</code> commands, make a network and pass <code>--network</code>.</p>
</div>

<h2>Worked example 1: default bridge — IP works, names don't</h2>
<pre data-cmd="Try it"><code>docker run -d --name a1 alpine:3.20 sleep 3600
docker run -d --name a2 alpine:3.20 sleep 3600
docker exec a1 ping -c1 $(docker inspect -f '{{.NetworkSettings.Networks.bridge.IPAddress}}' a2)
docker exec a1 ping -c1 a2</code></pre>
<pre data-out="Real output"><code>64 bytes from 172.17.0.3: seq=0 ttl=64 time=0.122 ms
1 packets transmitted, 1 packets received, 0% packet loss
ping: bad address 'a2'</code></pre>
<ul>
  <li><code>a1</code> and <code>a2</code> are both on <code>docker0</code> (<code>172.17.0.0/16</code>), so their IPs reach each other directly through the bridge (Lesson 6).</li>
  <li><code>ping a2</code> asks the name resolver, which on the default bridge knows nothing about container names → <code>bad address</code>. The IP is the only handle you have.</li>
</ul>

<h2>Worked example 2: user-defined network — DNS by container name</h2>
<pre data-cmd="Try it"><code>docker network create labnet
docker run -d --name web    --network labnet nginx:alpine
docker run -d --name client --network labnet alpine:3.20 sleep 3600
docker exec client cat /etc/resolv.conf
docker exec client nslookup web
docker exec client wget -qO- http://web | head -4</code></pre>
<pre data-out="Real output"><code>nameserver 127.0.0.11          &lt;- Docker's embedded DNS server
...
Name:	web
Address: 172.18.0.2            &lt;- new network = new subnet 172.18.0.0/16
...
&lt;title&gt;Welcome to nginx!&lt;/title&gt;</code></pre>
<p>What changed:</p>
<ul>
  <li><strong>A new bridge and subnet.</strong> <code>labnet</code> becomes a new bridge <code>br-812d6711e2f5</code> with gateway <code>172.18.0.1</code> — a new <code>/16</code>, separate from <code>docker0</code>.</li>
  <li><strong>Embedded DNS at <code>127.0.0.11</code>.</strong> Every container's <code>/etc/resolv.conf</code> points at a tiny resolver that Docker runs <em>inside the container's network namespace</em>. It knows the names of containers on networks this container is attached to. So <code>web</code> becomes an A record → <code>172.18.0.2</code>, and <code>wget http://web</code> works without IPs.</li>
  <li><strong>The name is not a broadcast.</strong> Docker's DNS is a real resolver, not NetBIOS. If the name isn't in its registry for your networks, you get <code>NXDOMAIN</code> (or “bad address”).</li>
</ul>

<h2>Worked example 3: isolation between networks — and the fix</h2>
<pre data-cmd="Try it"><code>docker exec a1 ping -c1 -W1 $(docker inspect -f '{{.NetworkSettings.Networks.labnet.IPAddress}}' web)</code></pre>
<pre data-out="Real output"><code>1 packets transmitted, 0 packets received, 100% packet loss</code></pre>
<p><code>a1</code> (on <code>bridge</code>) cannot reach <code>web</code> (on <code>labnet</code>), even by IP. Two separate bridges are two separate L2 worlds, and Docker installs <code>FORWARD</code> rules (the <code>DOCKER-ISOLATION</code> chains) that drop traffic between different bridges. Attach <code>a1</code> to both networks and it works:</p>
<pre data-cmd="Try it"><code>docker network connect labnet a1
docker exec a1 wget -qO- http://web | grep title</code></pre>
<pre data-out="Real output"><code>&lt;title&gt;Welcome to nginx!&lt;/title&gt;</code></pre>
<p><code>docker network connect labnet a1</code> creates a <em>second</em> veth pair: <code>a1</code> now has <code>eth0</code> on <code>docker0</code> and <code>eth1</code> on <code>labnet</code>, two IPs, and DNS on both networks. It's the same pattern as the api and debug containers in Lesson 10.</p>

<h2>See the bridges and the cables on the host</h2>
<pre data-cmd="Try it"><code>docker run --rm --network host nicolaka/netshoot bridge link</code></pre>
<pre data-out="Real output (trimmed)"><code>14: veth5c1e54a@ifb0: ... master docker0 state forwarding
15: veth6e10b89@ifb0: ... master docker0 state forwarding
17: vethf88a638@ifb0: ... master br-812d6711e2f5 state forwarding
18: veth9dfd4df@ifb0: ... master br-812d6711e2f5 state forwarding</code></pre>
<p>One veth per container, each plugged (<code>master</code>) into its network's bridge. <code>br-812d6711e2f5</code> is <code>labnet</code> — its network ID starts with <code>812d6711e2f5</code>. A container attached to two networks shows up as two veths.</p>

<h2>Port publishing is just NAT</h2>
<pre data-cmd="Try it"><code>docker run -d --name pub -p 8080:80 nginx:alpine
curl -s localhost:8080 | grep title
sudo iptables -t nat -S DOCKER        # or: sudo nft list ruleset | grep dnat</code></pre>
<pre data-out="Real output"><code>&lt;title&gt;Welcome to nginx!&lt;/title&gt;
-A DOCKER ! -i docker0 -p tcp -m tcp --dport 8080 -j DNAT --to-destination 172.17.0.4:80</code></pre>
<p>Read the rule in English: <em>“packets arriving on host port 8080 (not from docker0 itself): rewrite the destination to <code>172.17.0.4:80</code>.”</em> That single DNAT rule is all <code>-p</code> does on the packet path — conntrack rewrites replies back, and the filter/raw rules from Lesson 7 protect the rest.</p>
<div class="callout info">
  <span class="callout-tag">Docker Desktop (Mac/Windows)</span>
  <p>These commands run inside Docker's hidden Linux VM, so inspect iptables with <code>docker run --rm --privileged --network host nicolaka/netshoot iptables -t nat -S DOCKER</code>. The rules are the same; “localhost” is the VM's localhost, which Docker Desktop forwards from your machine.</p>
</div>

<h2>The same idea with Compose: two networks</h2>
<p><code>08-docker-bridge/compose.yaml</code> puts <code>client</code> on <code>frontend</code>, <code>db</code> on <code>backend</code>, and <code>web</code> on both:</p>
<pre data-out="08-docker-bridge/compose.yaml"><code>services:
  web:    { image: nginx:alpine, networks: [frontend, backend] }
  db:     { image: alpine:3.20,  networks: [backend] }
  client: { image: alpine:3.20,  networks: [frontend] }</code></pre>
<pre data-cmd="Try it"><code>cd 08-docker-bridge
docker compose up -d
docker compose exec client wget -qO- http://web | grep title   # works (shared frontend)
docker compose exec client ping -c1 -W1 db                       # fails: not on backend
docker compose exec web ping -c1 -W1 db                          # works (shared backend)
docker compose down</code></pre>
<pre data-out="Real output"><code>&lt;title&gt;Welcome to nginx!&lt;/title&gt;
ping: bad address 'db'
64 bytes from 172.18.0.3: seq=0 ttl=64 time=0.062 ms</code></pre>
<p>Notice <code>client</code> doesn't even get a DNS answer for <code>db</code>: Docker's DNS only knows names on networks you're attached to. So the database is invisible — by name <em>and</em> by route — to the public-facing tier. That's the classic way to keep a database off the internet-facing network.</p>

<h2>Key takeaways</h2>
<ul class="takeaways">
  <li>A Docker bridge network = bridge + gateway IP + a veth per container + MASQUERADE for outbound + DNAT for <code>-p</code>. It's Lessons 5–7 automated.</li>
  <li>The <strong>default bridge</strong> (<code>docker0</code>) has no DNS: IPs work, names like <code>a2</code> fail with <code>bad address</code>.</li>
  <li>A <strong>user-defined network</strong> gets its own bridge, its own subnet, embedded DNS at <code>127.0.0.11</code>, and isolation from other networks.</li>
  <li>Containers on different bridges cannot reach each other; attach a container to both with <code>docker network connect</code> to bridge the gap.</li>
  <li>Docker's DNS only answers names on networks the container is attached to — which is how Compose keeps tiers apart.</li>
</ul>

<h2>Check yourself</h2>
<details class="qa"><summary><span class="qn">Q1</span>Why does <code>ping a2</code> fail on the default bridge but <code>ping web</code> works on <code>labnet</code>?</summary><div class="ans"><p>The default bridge has no name-resolution service for container names, so the only way to reach <code>a2</code> is by IP. A user-defined network runs Docker's embedded DNS server: every container's <code>/etc/resolv.conf</code> points at <code>127.0.0.11</code>, which returns the IP of any container name attached to the same network. That's why <code>web</code> resolves inside <code>labnet</code>.</p></div></details>
<details class="qa"><summary><span class="qn">Q2</span>What is the other end of a container's <code>eth0</code>?</summary><div class="ans"><p>The host end of its veth pair — an interface on the host like <code>veth5c1e54a</code>, enslaved (<code>master</code>) to the container's bridge (<code>docker0</code> or <code>br-&lt;id&gt;</code>). The container sees it as <code>eth0@ifN</code>, where <code>N</code> is the host interface's index. Anything written to <code>eth0</code> appears at the host veth and goes into the bridge (Lesson 6).</p></div></details>
<details class="qa"><summary><span class="qn">Q3</span>If you publish <code>-p 8080:80</code> twice for two containers, what happens and why?</summary><div class="ans"><p>The second command fails with an error like <code>Bind for 0.0.0.0:8080 failed: port is already allocated</code>. Docker has already created a host-side listener/binding on port 8080 (DNAT rules and docker-proxy) for the first container, and two sockets cannot listen on the same host port and address. You must pick a different host port (e.g. <code>-p 8081:80</code>) — the container ports can both be 80 because each container has its own network namespace. (With <code>-p 127.0.0.1:8080:80</code> vs another IP you could bind different host addresses, but not the same one.)</p></div></details>
<details class="qa"><summary><span class="qn">Q4</span>Two Compose projects both have a service called <code>db</code>. Can they see each other? Why not?</summary><div class="ans"><p>No. Each Compose project gets its own networks prefixed with the project name (e.g. <code>projectA_default</code> and <code>projectB_default</code>), so each project's embedded DNS only answers its own service names. The containers are also on different bridges with different subnets, and Docker's isolation rules drop traffic between bridges. To share a service, define an <code>external: true</code> network that both projects join explicitly; then both projects' containers can resolve names on that shared network (and service-name collisions become your responsibility).</p></div></details>
`,
  });

  /* ======================================================================
     Lesson 9
     ====================================================================== */
  add(9, {
    part: 'C',
    title: 'Network modes: bridge, host, none, container',
    sceneTitle: 'One flag, four kinds of network namespace',
    meta: ['Docker lab', '≈ 7 min read'],
    lede: 'Docker has one knob that decides almost everything about a container’s network: which network namespace it gets. Own namespace wired to a bridge, the host’s namespace, a loopback-only island, or another container’s namespace — four modes, and one of them turns out to be exactly what a Kubernetes Pod is.',
    body: `
<p><code>docker run --network &lt;mode&gt;</code> decides <strong>which network namespace</strong> (Lesson 5) the container gets. Everything else — having an IP at all, whether <code>-p</code> matters, whether ports conflict — follows from that choice.</p>

<div class="table-wrap"><table>
  <thead><tr><th>Mode</th><th>Namespace</th><th>Use it for</th></tr></thead>
  <tbody>
    <tr><td><code>bridge</code> (default) or a user network</td><td>its own, wired to a bridge (Lessons 6–8)</td><td>almost everything</td></tr>
    <tr><td><code>host</code></td><td><strong>the host's own</strong> namespace: no isolation, no NAT, <code>-p</code> ignored</td><td>max performance, tools that must see host interfaces</td></tr>
    <tr><td><code>none</code></td><td>its own, with only <code>lo</code></td><td>fully offline jobs, security</td></tr>
    <tr><td><code>container:&lt;name&gt;</code></td><td><strong>another container's</strong> namespace, shared</td><td>sidecars and debugging. <strong>This is exactly what a Kubernetes Pod is.</strong></td></tr>
  </tbody>
</table></div>

<h2>Worked example 1: <code>none</code> — an island</h2>
<pre data-cmd="Try it"><code>docker run --rm --network none nicolaka/netshoot sh -c 'ip -brief addr; ip route; ping -c1 -W1 172.17.0.1'</code></pre>
<pre data-out="Real output"><code>lo               UNKNOWN        127.0.0.1/8
ping: connect: Network unreachable          &lt;- no eth0, no routes at all</code></pre>
<ul>
  <li><code>ip -brief addr</code> shows only <code>lo</code> — no <code>eth0</code>, no veth. <code>ip route</code> is empty: there is no default route and no subnet route.</li>
  <li><code>ping 172.17.0.1</code> fails immediately with <code>Network unreachable</code> — the kernel has no route to send the packet through, exactly like Lesson 5's fresh namespace (Docker does bring <code>lo</code> up for you).</li>
  <li>Use it for offline batch jobs, cryptography/key-generation containers, or anything that must be provably unable to phone home.</li>
</ul>

<h2>Worked example 2: <code>host</code> — no namespace of its own</h2>
<pre data-cmd="Try it"><code>docker run --rm --network host nicolaka/netshoot ip -brief addr
docker run -d --name hweb --network host nginx:alpine       # listens on the HOST's port 80
curl -s localhost:80 | grep title
docker run --rm --network host nginx:alpine                 # a second one on port 80?
docker run --rm --network host -p 9999:80 alpine:3.20 true
docker rm -f hweb</code></pre>
<pre data-out="Real output"><code>lo               UNKNOWN        127.0.0.1/8
eth0             UP             192.0.2.2/24          &lt;- the host's real NIC
docker0          DOWN           172.17.0.1/16         &lt;- the host's bridge
&lt;title&gt;Welcome to nginx!&lt;/title&gt;
[emerg] bind() to 0.0.0.0:80 failed (98: Address in use)     &lt;- shared port space = conflicts
WARNING: Published ports are discarded when using host network mode</code></pre>
<p>What to notice:</p>
<ol class="steps-list">
  <li><strong>It sees the host.</strong> <code>eth0</code> is the host's NIC, <code>docker0</code> is the host's bridge, <code>lo</code> is the host's loopback. No <code>@ifN</code> veth, no new IP — this container <em>is</em> the host as far as networking goes.</li>
  <li><strong>No NAT, no port mapping.</strong> nginx binds <code>0.0.0.0:80</code> directly on the host, so <code>curl localhost:80</code> works with no <code>-p</code>. Passing <code>-p 9999:80</code> prints <code>WARNING: Published ports are discarded when using host network mode</code> — there is no separate namespace to forward into.</li>
  <li><strong>Shared port space means conflicts.</strong> A second host-mode nginx tries to bind the same <code>0.0.0.0:80</code> and dies with <code>Address in use</code>. Compare with Lesson 1's Q3: in bridge mode each container has its own port space, so ten containers can all listen on 80.</li>
  <li><strong>Performance and visibility.</strong> Skipping NAT and veths is marginally faster and lets tools like <code>tcpdump</code> see host interfaces — a common reason to run a network debugger with <code>--network host</code>.</li>
</ol>
<div class="callout info">
  <span class="callout-tag">Docker Desktop (Mac/Windows)</span>
  <p>“host” is Docker's hidden Linux VM, not your laptop. Your container shares the VM's interfaces and ports, which Docker Desktop then forwards to your machine.</p>
</div>

<h2>Worked example 3: <code>container:&lt;name&gt;</code> — share another container's namespace</h2>
<pre data-cmd="Try it"><code>docker run -d --name app nginx:alpine
docker run --rm --network container:app nicolaka/netshoot sh -c 'ip -brief addr; ss -tln; curl -s localhost | grep title'
docker rm -f app</code></pre>
<pre data-out="Real output"><code>lo               UNKNOWN        127.0.0.1/8
eth0@if118       UP             172.17.0.2/16           &lt;- app's IP, app's interface
LISTEN 0      511          0.0.0.0:80        0.0.0.0:*  &lt;- app's nginx socket
&lt;title&gt;Welcome to nginx!&lt;/title&gt;                         &lt;- reached via localhost!</code></pre>
<ul>
  <li>The netshoot container has its <strong>own filesystem and processes</strong> (it runs bash, <code>ip</code>, <code>ss</code>, <code>curl</code>), but it was not given a new veth or IP. Its network namespace is <code>app</code>'s namespace.</li>
  <li>So it sees <code>app</code>'s <code>eth0@if118</code>, <code>app</code>'s IP <code>172.17.0.2</code>, <code>app</code>'s listening socket on port 80, and <code>curl localhost</code> reaches <code>app</code>'s nginx.</li>
  <li>This is how you debug an image that has no tools: attach a tool-rich container to its namespace instead of rebuilding the image.</li>
</ul>

<div class="callout purple">
  <span class="callout-tag">This is a Kubernetes Pod</span>
  <p>Containers in a Pod share <strong>one network namespace</strong>: one IP, one port space, <code>localhost</code> between them, and sidecars join the same way (<code>kubectl debug</code>, Lesson 19). That's all a Pod's networking is — Lesson 13 shows it built from a <code>pause</code> container holding the namespace.</p>
  <p>Consequences: (1) containers in the same Pod talk over <code>localhost</code>; (2) they cannot both bind the same port — the second fails with <code>Address in use</code>; (3) a sidecar proxy (like Envoy) can capture a Pod's traffic because it shares the namespace.</p>
</div>

<h2>Key takeaways</h2>
<ul class="takeaways">
  <li><code>--network</code> picks the network namespace: own+bridge (default), host's, loopback-only, or another container's.</li>
  <li><strong>bridge</strong>: own namespace, own IP and ports, veth to a bridge, NAT out; use it for almost everything.</li>
  <li><strong>host</strong>: no new namespace, sees the host's interfaces and ports, <code>-p</code> is ignored, port conflicts are real.</li>
  <li><strong>none</strong>: only <code>lo</code>, no routes, no connectivity — a true network island.</li>
  <li><strong>container:&lt;name&gt;</strong>: another container's namespace — localhost works, same ports, own filesystem/processes. This is the Kubernetes Pod model and the basis for sidecar debugging.</li>
</ul>

<h2>Check yourself</h2>
<details class="qa"><summary><span class="qn">Q1</span>Why are published ports ignored in host mode?</summary><div class="ans"><p><code>-p</code> works by creating DNAT rules that forward traffic arriving at a host port to a <em>different</em> network namespace (the container's own). In host mode there is no separate namespace: the container's nginx is already listening directly on the host's <code>0.0.0.0:80</code>, reachable as the host's port 80. There is nothing to translate to, so Docker prints a warning and discards the mapping.</p></div></details>
<details class="qa"><summary><span class="qn">Q2</span>Your app container has no <code>curl</code> or <code>tcpdump</code>. How do you debug its network without rebuilding it?</summary><div class="ans"><p>Run a tool container attached to the app's network namespace: <code>docker run --rm -it --network container:app nicolaka/netshoot</code> (on Kubernetes: <code>kubectl debug -it pod/app --image=nicolaka/netshoot --target=app</code>; or <code>nsenter -t &lt;PID&gt; -n</code> from the host as in Lesson 5). Because it shares the namespace, <code>ip addr</code>, <code>ss -tln</code>, <code>curl localhost:80</code>, <code>tcpdump -i eth0</code> all see exactly what the app sees.</p></div></details>
<details class="qa"><summary><span class="qn">Q3</span>Two containers share a namespace via <code>container:</code>. One listens on 8080. Can the other also listen on 8080?</summary><div class="ans"><p>No. Sharing a network namespace means sharing one TCP/UDP port space. The second process trying to bind <code>0.0.0.0:8080</code> (or any address on 8080) gets <code>Address already in use</code>. If the first process bound only a specific IP (e.g. <code>127.0.0.1:8080</code>), the second might bind a different address on the same port, but on the same address the port is taken. This is why sidecars in a Pod choose different ports (or bind different interfaces).</p></div></details>
`,
  });

  /* ======================================================================
     Lesson 10
     ====================================================================== */
  add(10, {
    part: 'C',
    title: 'Compose networking',
    sceneTitle: 'The shop: two networks, replicas, an internal backend and a sidecar',
    meta: ['Docker Compose lab', '≈ 9 min read'],
    lede: 'Compose is Lesson 8 automated, with a small “shop” that shows every trick at once: a public proxy, two api replicas on two networks, a database pinned inside an internal network with no way out, and a debug sidecar that borrows api’s namespace. Watch DNS, isolation and sharing play together.',
    body: `
<p>Docker Compose is Lesson 8 automated:</p>
<ul>
  <li><strong>Each project gets user-defined networks</strong> — named <code>&lt;project&gt;_default</code>, or <code>&lt;project&gt;_&lt;name&gt;</code> for the ones you declare (<code>shop_frontend</code>, <code>shop_backend</code>). Service names therefore resolve via Docker's embedded DNS (Lesson 3).</li>
  <li><strong><code>replicas: N</code> creates N containers</strong> behind one service name; the name returns <em>all</em> their IPs (DNS round-robin / load balancing).</li>
  <li><strong><code>aliases</code> adds extra DNS names</strong> on one network; <strong><code>ipv4_address</code> pins an IP</strong> (requires an <code>ipam</code> subnet).</li>
  <li><strong><code>internal: true</code> = a network with no gateway and no NAT</strong> (Lesson 4/6): containers on it can talk to each other but not outside.</li>
  <li><strong><code>network_mode: "service:x"</code></strong> is Lesson 9's <code>container:x</code> mode: share another service's network namespace.</li>
  <li><strong>Two Compose projects are isolated</strong> unless they share an <code>external: true</code> network.</li>
</ul>

<h2>The lab: a small shop</h2>
<pre data-out="the topology"><code>                 :8081
                   │
  [proxy] ──frontend── [api x2] ──backend (internal)── [db 10.50.0.50]
                          └── [debug] shares api's namespace</code></pre>
<pre data-cmd="Try it"><code>cd 10-compose-networking
docker compose -p shop up -d
docker network ls | grep shop
docker compose -p shop ps</code></pre>
<pre data-out="Real output"><code>shop_backend
shop_frontend
shop-api-1	80/tcp
shop-api-2	80/tcp
shop-db-1
shop-debug-1
shop-proxy-1	0.0.0.0:8081-&gt;80/tcp</code></pre>
<p>Why <code>-p shop</code>? The project name prefixes every network and container. The <code>ports: ["8081:80"]</code> on proxy is the only published port — <code>0.0.0.0:8081-&gt;80/tcp</code> means host port 8081 is DNAT'ed to proxy's port 80 (Lesson 7/8). Everything else is reachable only inside the Compose networks.</p>

<h2>Who can see whom: service DNS</h2>
<pre data-cmd="Try it"><code>docker compose -p shop exec proxy sh -c 'nslookup api; nslookup db'
docker compose -p shop exec proxy wget -qO- http://api | grep title</code></pre>
<pre data-out="Real output (trimmed)"><code>Address: 172.18.0.4        &lt;- "api" = both replicas
Address: 172.18.0.3
** server can't find db: NXDOMAIN       &lt;- proxy isn't on backend, so db doesn't exist for it
&lt;title&gt;Welcome to nginx!&lt;/title&gt;</code></pre>
<ul>
  <li><strong><code>api</code> returns two addresses</strong> — one per replica — because the service has two containers on the frontend network. A client asking for <code>api</code> can get either; <code>wget http://api</code> reaches nginx's welcome page.</li>
  <li><strong><code>db</code> is <code>NXDOMAIN</code> for proxy.</strong> Docker's embedded DNS answers only for names on networks the asking container is attached to. Proxy is on <code>frontend</code>; <code>db</code> is only on <code>backend</code> — so the name doesn't exist here, and the IP isn't reachable either.</li>
  <li><strong>api sits on both networks</strong>: it can resolve <code>db</code> (to <code>10.50.0.50</code>) and reach it, and it also answers to <code>api-internal</code> on the backend. It is the only bridge between the tiers.</li>
</ul>

<h2>The internal network has no way out</h2>
<pre data-cmd="Try it"><code>docker compose -p shop exec db sh -c 'nslookup api-internal; ip addr show eth0 | grep inet; ip route; wget -T2 -qO- http://example.com; ping -c1 -W1 172.17.0.1'</code></pre>
<pre data-out="Real output"><code>Address: 10.50.0.2          &lt;- the alias, only valid on backend
Address: 10.50.0.3
    inet 10.50.0.50/24 ...  &lt;- the pinned address
10.50.0.0/24 dev eth0 scope link  src 10.50.0.50     &lt;- NO default route
wget: bad address 'example.com'
ping: sendto: Network unreachable</code></pre>
<ol class="steps-list">
  <li><strong>Pinned IP.</strong> <code>ipv4_address: 10.50.0.50</code> in Compose, together with <code>ipam: subnet: 10.50.0.0/24</code>, gives db a fixed address on the backend. The alias <code>api-internal</code> resolves only on backend — from db it returns the api replicas' backend IPs <code>10.50.0.2</code> and <code>10.50.0.3</code>.</li>
  <li><strong>No default route.</strong> Compare with a normal container's <code>default via 172.18.0.1</code>. <code>internal: true</code> simply doesn't provide a gateway. The only route is the automatically created link route for <code>10.50.0.0/24</code>.</li>
  <li><strong>No gateway → no NAT → no outside.</strong> <code>wget example.com</code> fails with <code>bad address</code> (no DNS? actually no route to the resolver) and <code>ping 172.17.0.1</code> says <code>Network unreachable</code> straight away. In Lesson 4/6 terms: the masquerade rule has nothing to work with because there is no default gateway to send packets to.</li>
  <li><strong>Still reachable inside.</strong> db can talk to api and api-internal on the same <code>/24</code>. That's all a database needs.</li>
</ol>

<h2>A debug sidecar sharing api's namespace</h2>
<pre data-out="compose.yaml (excerpt)"><code>debug:
  image: nicolaka/netshoot
  command: sleep 3600
  network_mode: "service:api"</code></pre>
<pre data-cmd="Try it"><code>docker compose -p shop exec debug sh -c 'ip -brief addr | grep eth; ss -tln | grep :80'</code></pre>
<pre data-out="Real output"><code>eth0@if125       UP             10.50.0.3/24     &lt;- api's backend leg
eth1@if126       UP             172.18.0.4/16    &lt;- api's frontend leg
LISTEN 0      511          0.0.0.0:80         0.0.0.0:*    &lt;- api's nginx</code></pre>
<ul>
  <li><code>network_mode: "service:api"</code> is Lesson 9's <code>container:</code> mode: <code>debug</code> has its own filesystem and processes but shares one api container's network namespace.</li>
  <li>That's why it sees two interfaces: <code>eth0</code> (api's veth into <code>shop_backend</code>, <code>10.50.0.3</code>) and <code>eth1</code> (api's veth into <code>shop_frontend</code>, <code>172.18.0.4</code>). One container on two networks = two veth legs (Lesson 6), one per bridge.</li>
  <li><code>ss -tln</code> shows api's nginx listening on <code>0.0.0.0:80</code>; <code>curl localhost</code> from debug reaches it. And because it shares api's namespace, it can also reach <code>db</code> over the backend leg.</li>
  <li>Note: the replicas are two containers; a service-level <code>network_mode</code> attaches to one of them (the Compose-managed api container).</li>
</ul>

<p>Clean up with <code>docker compose -p shop down</code>.</p>

<h2>Key takeaways</h2>
<ul class="takeaways">
  <li>Compose creates one user-defined network per declared network, prefixed with the project name (<code>shop_frontend</code>, <code>shop_backend</code>); service names resolve only within shared networks.</li>
  <li>A service with <code>replicas: N</code> has N containers behind one DNS name; lookups return all their IPs.</li>
  <li><code>aliases</code> add extra names on one network (e.g. <code>api-internal</code>); <code>ipv4_address</code> pins an IP inside an <code>ipam</code> subnet.</li>
  <li><code>internal: true</code> removes the default gateway/NAT: containers on that network talk only to each other — no internet, no other networks.</li>
  <li><code>network_mode: "service:x"</code> shares x's network namespace (two veths, one IP set, shared localhost) — the Compose spelling of a Pod-like sidecar.</li>
  <li>Different Compose projects are isolated unless they join an <code>external: true</code> network.</li>
</ul>

<h2>Check yourself</h2>
<details class="qa"><summary><span class="qn">Q1</span>Why does <code>nslookup db</code> fail from proxy but work from api?</summary><div class="ans"><p>Docker's embedded DNS (127.0.0.11) only knows names of containers on networks the querying container is attached to. Proxy is attached only to <code>shop_frontend</code>; db is attached only to <code>shop_backend</code>, so db's name isn't in proxy's DNS view → NXDOMAIN. api is attached to both networks, so from api the query is allowed and returns db's IP <code>10.50.0.50</code>. Even without DNS, proxy has no interface or route on <code>10.50.0.0/24</code>, so it couldn't reach db by IP either.</p></div></details>
<details class="qa"><summary><span class="qn">Q2</span>How would you let a second Compose project reach this <code>db</code>?</summary><div class="ans"><p>Share a network explicitly. Make the backend network created by one project and mark it <code>external: true</code> in the other project (for example define <code>shop_backend</code> with <code>name: shop_backend</code> and <code>external: true</code> in project B), then attach B's client service to it. Both projects' containers join the same bridge/subnet, and Docker DNS then resolves service/alias names on that shared network for containers attached to it — so B's client could resolve <code>api-internal</code> or a network alias like <code>db</code> you assign to the database container. With Compose that's usually done with <code>external: true</code> plus a fixed <code>name:</code> on the network.</p></div></details>
<details class="qa"><summary><span class="qn">Q3</span>What exactly does <code>internal: true</code> remove, in terms of Lessons 4 and 6?</summary><div class="ans"><p>It removes the gateway (no default route on the containers and no NAT/masquerade path out) — the L3 exit from the bridge is gone. Containers keep their veths, bridge membership, subnet and mutual connectivity (Lesson 6), and they keep DNS for names on that network, but there is no <code>default via …</code> route and no masquerade to the host's outside interface. Without a default route, packets to any non-local subnet fail immediately with “Network unreachable”; the host's isolation rules and missing NAT ensure nothing leaks out.</p></div></details>
`,
  });

  /* ======================================================================
     Lesson 11
     ====================================================================== */
  add(11, {
    part: 'C',
    title: 'Multi-host: overlay (VXLAN), macvlan & ipvlan',
    sceneTitle: 'A packet inside a packet',
    meta: ['VXLAN lab', '≈ 10 min read'],
    lede: 'A bridge only spans one host. To put containers on different machines into one subnet you either tunnel their frames between hosts (VXLAN overlay) or put them directly onto the physical LAN (macvlan/ipvlan). Watch a container ping ride inside a UDP packet, see the 50-byte cost in the MTU, and learn when to skip the tunnel altogether.',
    body: `
<p>Everything so far lived on one Linux machine. A bridge forwards frames between ports on <em>that</em> host. When containers run on several machines, a bridge alone cannot give them one subnet. The industry's answers fall into two families:</p>

<div class="cards">
  <div class="card t-purple"><h4>Overlay — VXLAN</h4><p>Wrap each container frame inside a UDP packet (port <strong>4789</strong>) addressed to the other host. The physical network — the <strong>underlay</strong> — only sees host-to-host UDP. Each overlay has an ID, the <strong>VNI</strong>. Costs <strong>50 bytes</strong> of headers, so the inner MTU drops (1500 → 1450). Used by Docker Swarm, Flannel, Calico (VXLAN mode), Cilium, and Kubernetes CNIs.</p></div>
  <div class="card t-teal"><h4>macvlan / ipvlan</h4><p>No tunnel. Containers get addresses <strong>directly on the physical LAN</strong>, as if they were real machines. macvlan gives each container its own MAC; ipvlan shares the host's MAC. Gotcha: the host itself can't reach its own macvlan containers (unless you add a macvlan interface on the host).</p></div>
</div>

<h2>Try it 1: build VXLAN by hand</h2>
<p><code>vxlan-lab.sh</code> creates two “hosts” joined by an underlay cable, each with a bridge + a vxlan interface + one “container”:</p>
<pre data-out="the topology"><code>ctrA 10.200.0.1 ─ br0 ─ vxlan100 ─ hostA 192.168.50.1 ════ 192.168.50.2 hostB ─ vxlan100 ─ br0 ─ ctrB 10.200.0.2</code></pre>
<pre data-cmd="Try it"><code>cd 11-overlay-macvlan
docker run --rm --privileged -v "$PWD":/lab nicolaka/netshoot sh /lab/vxlan-lab.sh</code></pre>
<pre data-out="Real output"><code>### hostA knows nothing about 10.200.0.0/24 (no route on the underlay):
192.168.50.0/24 dev ua proto kernel scope link src 192.168.50.1
### ctrA -&gt; ctrB across 'hosts'
1 packets transmitted, 1 received, 0% packet loss, time 0ms
### what the underlay actually carried (tcpdump on hostA's real NIC):
IP 192.168.50.1.53510 &gt; 192.168.50.2.4789: VXLAN, flags [I] (0x08), vni 100   &lt;- outer: host to host, UDP
IP 10.200.0.1 &gt; 10.200.0.2: ICMP echo request, id 46, seq 1, length 64        &lt;- inner: container to container
IP 192.168.50.2.53510 &gt; 192.168.50.1.4789: VXLAN, flags [I] (0x08), vni 100
IP 10.200.0.2 &gt; 10.200.0.1: ICMP echo reply, id 46, seq 1, length 64
### vxlan interface details
vxlan id 100 remote 192.168.50.2 dev ua srcport 0 0 dstport 4789
### MTU: VXLAN adds 50 bytes of headers
mtu 1500     &lt;- underlay
mtu 1450     &lt;- overlay</code></pre>

<p>Read the output like a story:</p>
<ol class="steps-list">
  <li><strong>The underlay has no route to <code>10.200.0.0/24</code>.</strong> hostA's routing table only knows <code>192.168.50.0/24</code>. So a container packet addressed to <code>10.200.0.2</code> cannot simply be sent — the underlay has never heard of that subnet.</li>
  <li><strong>Encapsulation.</strong> On hostA, the container's frame enters <code>br0</code> and hits <code>vxlan100</code>. That interface wraps it in a new packet: outer source <code>192.168.50.1</code>, outer destination <code>192.168.50.2</code>, UDP destination port <strong>4789</strong>, and VXLAN header with <strong>VNI 100</strong>. The underlay just routes this UDP packet between two hosts.</li>
  <li><strong>Decapsulation.</strong> On hostB, <code>vxlan100</code> receives the UDP packet, sees VNI 100, strips the outer headers, and delivers the original inner frame to <code>br0</code> and then to <code>ctrB</code>.</li>
  <li><strong>tcpdump shows both layers.</strong> The outer line is host-to-host UDP with a VXLAN header; the indented inner line is the original container-to-container ICMP. That is the whole idea: <em>a packet inside a packet</em>.</li>
  <li><strong>Both directions use the same VNI.</strong> The reply is wrapped identically (source <code>192.168.50.2</code>, destination <code>192.168.50.1</code>, VNI 100) and <code>ping</code> reports <code>1 received, 0% packet loss</code>. The VNI is what makes one UDP tunnel carry separate isolated virtual networks (100, 101, …).</li>
  <li><strong>MTU cost.</strong> VXLAN adds 50 bytes: outer Ethernet (14) + outer IPv4 (20) + UDP (8) + VXLAN header (8). So a 1500-byte underlay gives the overlay interface <code>mtu 1450</code>. If the overlay or containers ignore this, large packets get dropped and TCP hangs on big responses (e.g. an HTTP page loads halfway, <code>ping</code> is fine). Fixes: set the MTU correctly, or clamp TCP MSS.</li>
</ol>

<h2>Try it 2: Docker's real overlay is the same thing</h2>
<p>Docker's built-in overlay driver needs Swarm mode (one node is enough to try it):</p>
<pre data-cmd="Try it"><code>docker swarm init
docker network create -d overlay --attachable ovnet
docker network inspect ovnet -f '{{.Driver}} {{.Scope}} {{(index .IPAM.Config 0).Subnet}} vni={{index .Options "com.docker.network.driver.overlay.vxlanid_list"}}'
docker run -d --name ov1 --network ovnet alpine:3.20 sleep 600
docker run -d --name ov2 --network ovnet alpine:3.20 sleep 600
docker exec ov1 sh -c 'ip addr | grep -E "^[0-9]+:|inet "; ip route; ping -c1 ov2'
# peek into the hidden namespace Docker created for the overlay:
docker run --rm --privileged --pid host --network host -v /var/run/docker/netns:/netns nicolaka/netshoot \
  sh -c 'for f in /netns/1-*; do nsenter --net=$f ip -d link show type vxlan; nsenter --net=$f bridge link; done'</code></pre>
<pre data-out="Real output (trimmed)"><code>overlay swarm 10.0.1.0/24 vni=4097
149: eth0@if150: ... mtu 1450 ...        &lt;- overlay leg (MTU 1450, like our lab)
    inet 10.0.1.2/24
151: eth1@if152: ... mtu 1500 ...        &lt;- docker_gwbridge leg, for internet access
    inet 172.18.0.3/16
default via 172.18.0.1 dev eth1
1 packets transmitted, 1 packets received, 0% packet loss
146: vxlan0 ... vxlan id 4097 ... dstport 4789          &lt;- same as vxlan100 in our lab
146: vxlan0: ... master br0 state forwarding
150: veth1@if149: ... mtu 1450 master br0 state forwarding    &lt;- ov1's cable</code></pre>
<ul>
  <li><strong>Same design, hidden away.</strong> Docker built <code>br0</code> + <code>vxlan0</code> (VNI 4097, UDP 4789) inside a hidden network namespace. You can <code>nsenter</code> into it — the same trick as Lesson 5 — and see the exact interfaces our lab built by hand.</li>
  <li><strong>Two legs per container.</strong> <code>eth0</code> at MTU <strong>1450</strong> is the overlay leg (<code>10.0.1.2/24</code>, same subnet as <code>ov2</code> on the other node); <code>eth1</code> at MTU <strong>1500</strong> plugs into <code>docker_gwbridge</code> with the default route — that's how overlay containers get outbound internet access without sending it through the tunnel.</li>
  <li><strong>VNI 4097.</strong> Docker picked a VNI for this network and reports it in <code>com.docker.network.driver.overlay.vxlanid_list</code>. Every host in the Swarm uses the same VNI to tunnel this network's frames.</li>
  <li><strong>Overlay in the wild.</strong> Flannel, Calico (VXLAN mode) and Cilium all run this same encap/decap scheme. Kubernetes CNI plugins are Lesson 14's topic.</li>
</ul>
<p>Clean up: <code>docker rm -f ov1 ov2; docker network rm ovnet; docker swarm leave --force</code>.</p>

<h2>Try it 3: macvlan — containers as real LAN machines</h2>
<p>Use your LAN's subnet and NIC (<code>ip route</code> shows them, e.g. <code>192.168.1.0/24</code> on <code>eth0</code>/<code>enp3s0</code>). Pick an <code>--ip-range</code> outside your router's DHCP pool. (Linux only; not on Docker Desktop.)</p>
<pre data-cmd="Try it"><code>docker network create -d macvlan --subnet 192.0.2.0/24 --gateway 192.0.2.1 --ip-range 192.0.2.128/25 -o parent=eth0 mvnet
docker run -d --name mv1 --network mvnet alpine:3.20 sleep 600
docker run -d --name mv2 --network mvnet alpine:3.20 sleep 600
docker exec mv1 ip addr show eth0 | grep -E "ether|inet "
docker exec mv1 ping -c1 mv2
ping -c1 192.0.2.128        # from the host itself</code></pre>
<pre data-out="Real output"><code>    link/ether 42:45:b7:8b:29:43 ...       &lt;- its own MAC on the physical LAN
    inet 192.0.2.128/24 ...                &lt;- an address from the LAN's own subnet
1 packets transmitted, 1 packets received, 0% packet loss       &lt;- container to container: fine
1 packets transmitted, 0 received, 100% packet loss             &lt;- host to its own container: blocked</code></pre>
<ol class="steps-list">
  <li><strong>No bridge, no NAT, no tunnel.</strong> The container's interface is attached to the parent NIC (<code>eth0</code>) and gets an address from the physical LAN's subnet. To the switch and router, the container looks like another machine plugged into the wire — with its own MAC address.</li>
  <li><strong>Container ↔ container works</strong> (<code>0% loss</code>): traffic goes out through the physical network (or hairpins on the switch) and reaches the peer.</li>
  <li><strong>The host cannot ping its own macvlan child.</strong> The kernel deliberately doesn't let macvlan children talk to their parent interface (<code>100% packet loss</code>), because the host's own traffic doesn't go through the physical switch. The usual fix is to add a macvlan interface on the host itself (and route to the container range through it).</li>
  <li><strong>ipvlan</strong> works the same way with <code>-d ipvlan</code>, except all containers share the parent's MAC address. That is handy when a switch or Wi-Fi access point limits how many MAC addresses one port may have, or when you don't want extra MACs on the LAN.</li>
  <li><strong>When to choose macvlan</strong> over an overlay: your containers must be first-class LAN citizens (their own LAN IPs, reachable by other LAN machines, no tunnel overhead), or you run legacy software that expects to be on the physical network. Overlay is for when you need one virtual network <em>across</em> hosts regardless of the underlay's addressing.</li>
</ol>
<p>Clean up: <code>docker rm -f mv1 mv2; docker network rm mvnet</code>.</p>

<h2>Key takeaways</h2>
<ul class="takeaways">
  <li>A bridge spans one host. Multi-host container networking needs a <strong>tunnel</strong> (overlay/VXLAN) or direct LAN attachment (macvlan/ipvlan).</li>
  <li><strong>VXLAN</strong> wraps the inner frame in UDP port <strong>4789</strong> with a <strong>VNI</strong>; the underlay only routes outer host-to-host UDP.</li>
  <li>VXLAN adds <strong>50 bytes</strong> (eth 14 + IP 20 + UDP 8 + VXLAN 8): underlay MTU 1500 → overlay MTU <strong>1450</strong>; misconfigured MTU makes large transfers hang.</li>
  <li>Docker's <code>overlay</code> driver (Swarm) builds the same <code>br0</code> + <code>vxlan0</code> in a hidden netns, plus a <code>docker_gwbridge</code> leg for internet access.</li>
  <li><strong>macvlan</strong> gives each container a LAN IP and its own MAC (no tunnel, no NAT); the host can't reach its own macvlan children without a host-side macvlan interface. <strong>ipvlan</strong> shares the host's MAC.</li>
</ul>

<h2>Check yourself</h2>
<details class="qa"><summary><span class="qn">Q1</span>Your overlay works for <code>ping</code> but large HTTP responses hang. What's the likely cause?</summary><div class="ans"><p>MTU / fragmentation. VXLAN adds 50 bytes, so the overlay's usable MTU is 1450 (on a 1500-byte underlay), but if the overlay interface or containers still use 1500, full-size packets can't fit after encapsulation. Small packets like ping succeed, while big packets (or TCP segments of 1500 bytes) get dropped or need fragmentation — and if ICMP “fragmentation needed” is blocked, TCP stalls. Check <code>ip link show vxlan100</code> for <code>mtu 1450</code>, set container/overlay MTU appropriately, or clamp TCP MSS (PMTU discovery must work).</p></div></details>
<details class="qa"><summary><span class="qn">Q2</span>Which UDP port must be open between hosts for VXLAN?</summary><div class="ans"><p>UDP <strong>4789</strong> (the IANA-assigned VXLAN port; the lab configures <code>dstport 4789</code>, and Docker's <code>vxlan0</code> also uses 4789). Underlay firewalls/security groups must allow UDP 4789 between the nodes that participate in the overlay (and the return traffic).</p></div></details>
<details class="qa"><summary><span class="qn">Q3</span>When would you choose macvlan over an overlay?</summary><div class="ans"><p>When containers should live directly on the physical LAN as if they were real machines: they need their own LAN-routable IPs and MACs, must be reachable by existing LAN devices without extra routing/NAT, and you want no encapsulation overhead or tunnel management. Typical cases: legacy appliances/network functions, DHCP/broadcast-sensitive services, or performance-sensitive workloads on a single L2 network. If you instead need containers on <em>many</em> hosts to share one virtual subnet independent of the physical network's addressing, or you're on Docker Desktop, choose an overlay (or routing-based CNI).</p></div></details>
`,
  });
})();
