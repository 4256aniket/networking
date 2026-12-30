/* content-b.js — Lessons 5–7 (Part B: Namespaces, veth & bridges, publishing) */
(function () {
  'use strict';
  const add = window.GUIDE.addContent;

  /* ======================================================================
     Lesson 5
     ====================================================================== */
  add(5, {
    part: 'B',
    title: 'Network namespaces',
    sceneTitle: 'A network stack in a box of its own',
    meta: ['Netns lab', '≈ 7 min read'],
    lede: 'Why can ten containers all bind port 80? Because each one lives in its own network namespace — a complete private copy of the Linux network stack. Watch one being created from nothing, brought to life with a single command, and then debugged from the outside with nsenter.',
    body: `
<p>A <strong>network namespace</strong> is a complete, separate copy of the Linux network stack. Inside it you get your own:</p>
<ul>
  <li><strong>interfaces</strong> (a new namespace starts with only <code>lo</code>, and it is <em>down</em>),</li>
  <li><strong>IP addresses</strong> and <strong>routing table</strong>,</li>
  <li><strong>iptables / nftables rules</strong>,</li>
  <li><strong>port numbers</strong> (its own sockets), and its own <code>127.0.0.1</code>.</li>
</ul>
<div class="callout">
  <span class="callout-tag">The key idea</span>
  <p><strong>A container's network is just a network namespace.</strong> Docker creates one per container (a Kubernetes Pod gets one shared by all of its containers). Everything in Lessons 1–4 — the IP, the routes, the ports, the firewall — happened <em>inside</em> a namespace. Here you build one without Docker and look inside.</p>
</div>

<h2>The tools</h2>
<div class="table-wrap"><table>
  <thead><tr><th>Command</th><th>What it does</th></tr></thead>
  <tbody>
    <tr><td><code>ip netns add NAME</code></td><td>Create a named namespace. It appears as a file in <code>/run/netns/NAME</code>.</td></tr>
    <tr><td><code>ip netns exec NAME cmd</code></td><td>Run a command inside that namespace. Shortcut: <code>ip -n NAME …</code> for <code>ip</code> itself.</td></tr>
    <tr><td><code>ip netns list</code></td><td>List the named namespaces.</td></tr>
    <tr><td><code>nsenter -t &lt;PID&gt; -n cmd</code></td><td>Run a command inside the network namespace of <em>any process</em> — for example PID 1 of a container.</td></tr>
  </tbody>
</table></div>

<h2>Worked example: create a namespace from nothing</h2>
<p>The lab container is started with <code>--privileged</code> so it may create namespaces. Everything disappears when the container exits:</p>
<pre data-cmd="Try it"><code>cd 05-network-namespaces
docker run --rm --privileged -v "$PWD":/lab nicolaka/netshoot sh /lab/netns-lab.sh</code></pre>
<pre data-out="Real output"><code>### 1. create a brand-new network namespace
box
### 2. what's inside? only a loopback, and it's DOWN
lo               DOWN           00:00:00:00:00:00 &lt;LOOPBACK&gt;
### 3. so even 127.0.0.1 doesn't work yet
ping: connect: Network unreachable
### 4. bring lo up and try again
1 packets transmitted, 1 received, 0% packet loss, time 0ms
### 5. a server listening INSIDE the namespace...
LISTEN 0      5            0.0.0.0:8080      0.0.0.0:*
### ...is invisible from outside (same port, different stack)
(nothing listening on 8080 out here)
(connection refused outside)
hi from inside box
### 6. each namespace has its own routes and firewall too
(box has an empty routing table)
-P INPUT ACCEPT
-P FORWARD ACCEPT
-P OUTPUT ACCEPT
### 7. a namespace is a file; processes point at it
-r--r--r--    1 root     root             0 Dec 17 13:29 box
lrwxrwxrwx    1 root     root             0 Dec 17 13:29 /proc/self/ns/net -&gt; net:[4026532267]</code></pre>

<p>Read it step by step:</p>
<ol class="steps-list">
  <li><strong>Created.</strong> <code>ip netns add box</code> made the namespace; <code>ip netns list</code> shows <code>box</code>.</li>
  <li><strong>Nothing inside.</strong> <code>ip netns exec box ip -brief link</code> shows only <code>lo</code>, and its state is <code>DOWN</code>.</li>
  <li><strong>Even localhost fails.</strong> Because <code>lo</code> is down, pinging <code>127.0.0.1</code> returns <code>Network unreachable</code> — the kernel refuses before any packet could be sent. A process in <code>box</code> cannot even reach itself yet.</li>
  <li><strong>Bring it up.</strong> <code>ip netns exec box ip link set lo up</code> activates loopback (<code>127.0.0.1/8</code>). Now ping succeeds — still entirely inside <code>box</code>.</li>
  <li><strong>Same port, different stack.</strong> A server started inside <code>box</code> listens on <code>0.0.0.0:8080</code>. On the <em>host</em>, <code>ss -tln</code> shows nothing on 8080 and <code>nc 127.0.0.1 8080</code> says <code>Connection refused</code>. Inside <code>box</code>, <code>nc 127.0.0.1 8080</code> prints <code>hi from inside box</code>. Two port spaces, two loopbacks.</li>
  <li><strong>Own routes and firewall.</strong> <code>ip route</code> inside <code>box</code> is empty and <code>iptables -S</code> shows its own (default ACCEPT) policies. With no cable to anything, <code>box</code> is a perfectly isolated “container” that can only talk to itself.</li>
  <li><strong>A namespace is a file.</strong> <code>ip netns add</code> creates <code>/run/netns/box</code> (a bind-mounted handle to the namespace); every process exposes its own under <code>/proc/&lt;pid&gt;/ns/net</code> as a link like <code>net:[4026532267]</code> (the inode number of the namespace). Processes <em>point at</em> a namespace; two processes sharing it see the same network stack. A namespace lives as long as a process or file still references it.</li>
</ol>

<h2>Worked example: step inside a real container's namespace</h2>
<p>You can borrow a container's network namespace from the host. This is how you run <code>ss</code> inside an <code>nginx</code> container even though the nginx image doesn't ship <code>ss</code>:</p>
<pre data-cmd="Try it"><code>docker run -d --name demo nginx:alpine
PID=$(docker inspect -f '{{.State.Pid}}' demo)
docker run --rm --privileged --pid host nicolaka/netshoot sh -c "nsenter -t $PID -n ip -brief addr; nsenter -t $PID -n ss -tln"
docker rm -f demo</code></pre>
<pre data-out="Real output"><code>lo               UNKNOWN        127.0.0.1/8
eth0@if94        UP             172.17.0.2/16
State  Recv-Q Send-Q Local Address:Port Peer Address:Port
LISTEN 0      511          0.0.0.0:80        0.0.0.0:*</code></pre>
<ul>
  <li><code>docker inspect -f '{{.State.Pid}}' demo</code> gives the PID of the container's init process <em>on the host</em>.</li>
  <li><code>nsenter -t $PID -n</code> enters that process's network namespace. What you see is nginx's network: its loopback, its <code>eth0@if94</code> veth, its IP <code>172.17.0.2/16</code>, and its listening socket on port 80.</li>
  <li>We used tools from <em>netshoot</em> inside <em>nginx's</em> network. That's the trick behind <code>docker run --network container:demo nicolaka/netshoot</code> and <code>kubectl debug</code> (Lesson 19): borrow a namespace to debug it. A Kubernetes Pod works the same way — all containers of a Pod share one network namespace (Lesson 13).</li>
</ul>

<h2>Key takeaways</h2>
<ul class="takeaways">
  <li>A network namespace is a full private copy of the network stack: interfaces, IPs, routes, firewall rules, ports and loopback.</li>
  <li>A new namespace has only a <code>lo</code> interface and it is <code>DOWN</code>; even <code>ping 127.0.0.1</code> fails with <code>Network unreachable</code> until it's brought up.</li>
  <li>A container's network is a network namespace; separate namespaces have separate port spaces, so port numbers never collide between containers.</li>
  <li><code>ip netns add / exec</code> manage named namespaces; <code>nsenter -t &lt;PID&gt; -n</code> enters the namespace of any process.</li>
  <li>Namespaces are files/handles (<code>/run/netns/NAME</code>, <code>/proc/&lt;pid&gt;/ns/net</code>): sharing the handle = sharing the stack (Pods, sidecars, <code>kubectl debug</code>).</li>
</ul>

<h2>Check yourself</h2>
<details class="qa"><summary><span class="qn">Q1</span>Two containers both listen on port 80. Using this lesson, explain why there's no conflict.</summary><div class="ans"><p>Each container runs in its own network namespace with its own network stack and its own port space. <code>0.0.0.0:80</code> in container A and <code>0.0.0.0:80</code> in container B are sockets in different namespaces on different IPs. They could conflict only inside one shared namespace — for example two containers started with <code>--network host</code>, or two containers in the same Pod (Lessons 9 and 13).</p></div></details>
<details class="qa"><summary><span class="qn">Q2</span>What does a new namespace need before it can talk to any other machine?</summary><div class="ans"><p>It needs an actual network interface connected to something — a <em>veth pair</em> with one end in the namespace and the other plugged into a bridge or another namespace (Lesson 6) — plus an IP address on that interface, the interface brought <code>UP</code>, and a route (at minimum a default gateway) for destinations off its subnet. Loopback must also be up for <code>127.0.0.1</code> to work. A bare namespace with only a down <code>lo</code> can reach nobody.</p></div></details>
<details class="qa"><summary><span class="qn">Q3</span>What do you think <code>docker run --network none</code> gives you?</summary><div class="ans"><p>Exactly the namespace from this lesson: only a loopback interface (Docker brings <code>lo</code> up), no <code>eth0</code>, no routes, no DNS, no connectivity to other containers or the internet. The container can talk only to itself — handy for fully offline batch jobs or for testing. (In a Pod, the equivalent is <code>shareProcessNamespace</code>-free batch pods or CNI-less setups; in Docker it's the purest “container = namespace” demonstration.)</p></div></details>
`,
  });

  /* ======================================================================
     Lesson 6
     ====================================================================== */
  add(6, {
    part: 'B',
    title: 'veth pairs & bridges',
    sceneTitle: 'Rebuild docker0 by hand',
    meta: ['Netns lab', '≈ 9 min read'],
    lede: 'A virtual Ethernet cable, a virtual switch, and one masquerade rule — that is the whole of docker0. Watch three namespaces get cabled into a bridge called mydocker0, ARP for each other, learn MAC addresses in a forwarding database, and finally reach the outside world.',
    body: `
<p>Lesson 5 left us with <code>box</code>: a namespace with a working loopback and no way out. To connect namespaces — or any container — you need two more building blocks:</p>

<div class="cards">
  <div class="card t-sky"><h4>veth pair</h4><p>A virtual Ethernet <strong>cable</strong>. It is created as two interfaces; whatever goes in one end comes out the other. Put one end in a namespace (<code>eth0</code>) and the other in the host (<code>veth-c1</code>) and they are connected.</p></div>
  <div class="card t-teal"><h4>Linux bridge</h4><p>A virtual <strong>L2 switch</strong>. Plug many veth ends into it and all those namespaces share one Ethernet segment (one subnet, one broadcast domain). It learns which MAC address sits on which port in its <strong>FDB</strong> (forwarding database).</p></div>
  <div class="card t-amber"><h4>Gateway + masquerade</h4><p>Give the bridge an IP and it becomes the <strong>default gateway</strong> for the namespaces. Add a masquerade rule (Lesson 4) and they can reach the outside through the host.</p></div>
</div>

<p>That is <em>all</em> <code>docker0</code> is:</p>
<pre data-out="The whole Docker bridge network"><code>   ns c1 (eth0 172.30.0.2)  ns c2 (.3)  ns c3 (.4)
        │veth                │veth        │veth
   ─────┴──── mydocker0 bridge 172.30.0.1 ┴─────
                    │ MASQUERADE
                  eth0 → outside</code></pre>
<p>Each line of that picture maps to one <code>ip</code> command: <code>ip link add … type bridge</code>, <code>ip link add veth-c1 type veth peer name eth0 netns c1</code>, <code>ip link set veth-c1 master mydocker0 up</code>, <code>ip -n c1 addr add 172.30.0.2/24 dev eth0</code>, <code>ip -n c1 route add default via 172.30.0.1</code>, and the iptables MASQUERADE rule.</p>

<h2>Worked example: build it with bridge-lab.sh</h2>
<pre data-cmd="Try it"><code>cd 06-veth-bridges
docker run --rm --privileged -v "$PWD":/lab nicolaka/netshoot sh /lab/bridge-lab.sh</code></pre>
<pre data-out="Real output"><code>### Part A: two namespaces joined by ONE veth cable
veth-red@if3     UP             10.1.1.1/24
1 packets transmitted, 1 received, 0% packet loss, time 0ms
(a cable only joins two ends; for 3+ we need a switch = bridge)

### Part B: a bridge 'mydocker0' with three 'containers'
--- c1's view (compare with Lesson 1's container output)
lo               UNKNOWN        127.0.0.1/8
eth0@if6         UP             172.30.0.2/24
default via 172.30.0.1 dev eth0
172.30.0.0/24 dev eth0 proto kernel scope link src 172.30.0.2
--- the bridge's ports (compare with 'bridge link' in Lesson 8)
6: veth-c1@eth0: ... master mydocker0 state forwarding
7: veth-c2@eth0: ... master mydocker0 state forwarding
8: veth-c3@eth0: ... master mydocker0 state forwarding
--- c1 -&gt; c2, c1 -&gt; c3, c1 -&gt; gateway
1 packets transmitted, 1 received, 0% packet loss, time 0ms   (x3)
--- the bridge learned which MAC lives on which port (like a real switch)
76:2c:5a:42:92:b2 dev veth-c1 master mydocker0
d2:b0:9d:2e:3a:f5 dev veth-c2 master mydocker0
ba:23:54:07:34:5c dev veth-c3 master mydocker0
--- and c1 learned its neighbours' MACs via ARP (Lesson 2)
172.30.0.4 dev eth0 lladdr ba:23:54:07:34:5c REACHABLE
172.30.0.1 dev eth0 lladdr 2a:cc:35:01:bf:d6 REACHABLE
172.30.0.3 dev eth0 lladdr d2:b0:9d:2e:3a:f5 REACHABLE

### Part C: let the 'containers' reach the outside world
--- before NAT: c1 -&gt; 172.17.0.1 (outside the bridge)
1 packets transmitted, 0 received, 100% packet loss, time 0ms
--- add masquerade, try again
1 packets transmitted, 1 received, 0% packet loss, time 0ms
--- same rule Docker installs for docker0:
-A POSTROUTING -s 172.30.0.0/24 ! -o mydocker0 -j MASQUERADE</code></pre>

<p>What each part proves:</p>
<ol class="steps-list">
  <li><strong>Part A — a veth pair is one cable.</strong> Two namespaces, one veth pair, <code>10.1.1.1/24</code> and <code>10.1.1.2/24</code>: ping works immediately. But you can't plug a third namespace into a cable — you need a switch.</li>
  <li><strong>Part B — the bridge is the switch.</strong> Each namespace has an <code>eth0</code> (its end of a veth). The host end is named <code>veth-c1</code>, <code>veth-c2</code>, <code>veth-c3</code> and enslaved to <code>mydocker0</code> (<code>master mydocker0</code>). c1's view is the mirror image of <code>docker0</code> from Lesson 1: <code>eth0@if6</code> (its peer is host interface 6), an IP in the bridge subnet, and <code>default via 172.30.0.1</code>.
    <ul>
      <li>Pings to c2, c3 and the gateway all succeed. The gateway ping works because the bridge itself owns <code>172.30.0.1</code>.</li>
      <li><code>bridge fdb show</code> lists one MAC per veth port: the bridge learns a MAC from the <em>source</em> address of frames arriving on a port, then forwards future frames for that MAC out of that port only (flooding only unknown/broadcast destinations, like the ARP request in Lesson 2).</li>
      <li>c1's <code>ip neigh</code> shows the three MACs it learned via ARP. This is one big L2 segment: every broadcast reaches every namespace, exactly like a physical switch.</li>
    </ul>
  </li>
  <li><strong>Part C — masquerade lets them out.</strong> <code>172.17.0.1</code> is outside the bridge. Before NAT, c1's ping leaves with source <code>172.30.0.2</code>, which the outside has no route back to — 100% loss. After adding
    <pre data-out="The masquerade rule"><code>iptables -t nat -A POSTROUTING -s 172.30.0.0/24 ! -o mydocker0 -j MASQUERADE</code></pre>
    the host rewrites the source to its own address on the way out (and conntrack reverses it on replies), and ping succeeds. <strong>That is the very rule Docker installs for <code>docker0</code></strong> (just with <code>172.17.0.0/16</code> and <code>docker0</code>).</li>
</ol>

<div class="callout">
  <span class="callout-tag">You just built docker0</span>
  <p>Put c1's view next to a real container from Lesson 1 (<code>eth0@if6 172.17.0.2/16</code>, <code>default via 172.17.0.1</code>): identical shape. <code>docker run</code> creates a network namespace, a veth pair, plugs the host end into <code>docker0</code>, assigns an IP, sets the default route and relies on the MASQUERADE rule. Ten commands is the whole magic.</p>
</div>

<h2>Key takeaways</h2>
<ul class="takeaways">
  <li>A <strong>veth pair</strong> is a virtual cable with exactly two ends; one end inside a namespace, the other in the host or another namespace.</li>
  <li>A <strong>Linux bridge</strong> is a virtual L2 switch. It learns MAC → port mappings in its <strong>FDB</strong> from source addresses, floods unknown/broadcast frames, and unicasts known ones.</li>
  <li>Give the bridge an IP and it becomes the namespaces' <strong>default gateway</strong>; the namespaces' <code>eth0</code> shows <code>@ifN</code>, the peer end's interface index.</li>
  <li>Without NAT the outside can't reply to <code>172.30.0.0/24</code>; a <code>POSTROUTING … MASQUERADE</code> rule fixes return traffic.</li>
  <li>Bridge + gateway IP + veth cables + MASQUERADE = <code>docker0</code>.</li>
</ul>

<h2>Check yourself</h2>
<details class="qa"><summary><span class="qn">Q1</span>In <code>eth0@if6</code>, what is interface 6?</summary><div class="ans"><p>It is the <em>peer end</em> of the veth pair — the host-side interface (<code>veth-c1</code>) whose ifindex is 6 in the host namespace. <code>eth0</code> inside the namespace and host interface 6 are the two ends of one virtual cable: a packet sent into <code>eth0</code> comes out of <code>veth-c1</code>. The <code>@ifN</code> suffix is the kernel showing the peer's interface index.</p></div></details>
<details class="qa"><summary><span class="qn">Q2</span>Why did the ping to <code>172.17.0.1</code> fail before masquerade?</summary><div class="ans"><p>Same reason as Lesson 4 step 1: <code>172.17.0.1</code> is outside the bridge. The request left c1 with source <code>172.30.0.2</code>; the outside destination has no route back to the <code>172.30.0.0/24</code> bridge subnet (it's a private address only known inside this host), so its reply went nowhere and ping reported 100% loss. MASQUERADE rewrites the source to the host's own address on the outside-facing interface, so the reply comes back to the host, and conntrack translates it back to c1.</p></div></details>
<details class="qa"><summary><span class="qn">Q3</span><code>docker network create</code> makes a new <code>br-xxxx</code> bridge. Using this lesson, why can't containers on two different bridges talk by default?</summary><div class="ans"><p>Each bridge is its own separate L2 switch (separate broadcast domain, separate subnet, separate gateway IP). A container on bridge A has no veth cable into bridge B, so ARP for a container on B never reaches it and there is no route between the subnets. On top of that, Docker installs <code>FORWARD</code> rules (the <code>DOCKER-ISOLATION</code> chains) that drop traffic between different bridges, and the host doesn't masquerade or route between them. You have to connect them explicitly — e.g. attach a container to both networks with <code>docker network connect</code> (Lesson 8) — or publish a port.</p></div></details>
`,
  });

  /* ======================================================================
     Lesson 7
     ====================================================================== */
  add(7, {
    part: 'B',
    title: 'Publishing a port with iptables',
    sceneTitle: 'What docker run -p 8080:80 really sets up',
    meta: ['Iptables lab', '≈ 9 min read'],
    lede: 'Lesson 4 said port forwarding is DNAT. Now build it for real: on a host with a hidden web namespace, add the DNAT rule, discover why localhost still fails, add an OUTPUT rule, and then read the four things Docker actually installs for every -p.',
    body: `
<p><code>docker run -p 8080:80</code> means: <em>“packets arriving at the host on TCP 8080 are DNAT'ed to <code>containerIP:80</code>”</em> (Lesson 4). But that one sentence hides several moving parts:</p>
<ul>
  <li><strong>DNAT in <code>PREROUTING</code></strong> — for traffic arriving from outside.</li>
  <li><strong>the same rule in <code>OUTPUT</code></strong> — traffic the host sends to its own address never passes <code>PREROUTING</code>; it starts at <code>OUTPUT</code>.</li>
  <li><strong>filter rules</strong> — <code>FORWARD</code> must ACCEPT the connection to the published container port; everything else entering the bridge is DROPped.</li>
  <li><strong>docker-proxy</strong> — a small userspace process listening on port 8080, handling cases iptables can't (like <code>localhost</code> on some setups).</li>
</ul>

<h2>Worked example: publish a namespace by hand</h2>
<p><code>publish-lab.sh</code> makes the lab container play “the host” (IP <code>172.17.0.2</code>). It creates the bridge <code>mydocker0</code> (<code>172.30.0.1</code>) and one namespace <code>web</code> (<code>172.30.0.2</code>) running a server on port 80, then installs the publish rules. Another container is the outside client.</p>
<pre data-cmd="Try it"><code>cd 07-iptables-port-publishing
docker run -d --name pubtest --privileged -v "$PWD":/lab nicolaka/netshoot sh /lab/publish-lab.sh
sleep 3; docker logs pubtest
docker run --rm nicolaka/netshoot nc -w1 $(docker inspect -f '{{.NetworkSettings.Networks.bridge.IPAddress}}' pubtest) 8080
docker rm -f pubtest</code></pre>
<pre data-out="Real output"><code>### host IP is 172.17.0.2; the server is only reachable inside: 172.30.0.2:80
### 1. publish: DNAT traffic arriving for port 8080 -&gt; 172.30.0.2:80
-N MYDOCKER
-A MYDOCKER ! -i mydocker0 -p tcp -m tcp --dport 8080 -j DNAT --to-destination 172.30.0.2:80
### 2. the same 'host' calling its own localhost:8080 does NOT go through PREROUTING...
(refused: locally generated packets skip PREROUTING)
### ...so add the rule in OUTPUT too (Docker does this, or runs docker-proxy)
hello from the web namespace
### 3. now waiting: from ANOTHER container run:  nc -w1 172.17.0.2 8080</code></pre>
<p>and in the other container:</p>
<pre data-out="From the other container"><code>hello from the web namespace</code></pre>

<p>What the lab actually did, in order:</p>
<ol class="steps-list">
  <li><strong>Create a custom chain and jump to it from PREROUTING.</strong>
    <pre data-out="nat table rules"><code>iptables -t nat -N MYDOCKER
iptables -t nat -A PREROUTING -m addrtype --dst-type LOCAL -j MYDOCKER
iptables -t nat -A MYDOCKER ! -i mydocker0 -p tcp --dport 8080 -j DNAT --to-destination 172.30.0.2:80</code></pre>
    <code>--dst-type LOCAL</code> means “only packets addressed to an address of this host” (not ones being routed through). <code>! -i mydocker0</code> means “arriving from outside the bridge”. The match rewrites the destination to <code>172.30.0.2:80</code>; the kernel routes it out of <code>mydocker0</code> to the <code>web</code> namespace. Notice the shape: a custom chain jumped to from <code>PREROUTING</code> — exactly Docker's <code>DOCKER</code> chain.</li>
  <li><strong>Locally generated packets skip PREROUTING.</strong> <code>nc -w1 127.0.0.1 8080</code> inside the host fails: the packet is addressed to the host itself, so it goes from <code>OUTPUT</code> straight to the local stack — <code>PREROUTING</code> and <code>MYDOCKER</code> are never visited. Adding the same jump in <code>OUTPUT</code> fixes it, but two details are needed:
    <pre data-out="Making localhost:8080 work"><code>iptables -t nat -A OUTPUT -m addrtype --dst-type LOCAL -j MYDOCKER
sysctl -qw net.ipv4.conf.all.route_localnet=1
iptables -t nat -A POSTROUTING -s 127.0.0.0/8 -o mydocker0 -j MASQUERADE</code></pre>
    <code>route_localnet=1</code> lets the kernel route a packet whose destination is <code>127.0.0.1</code> out of a non-loopback interface (<code>mydocker0</code>); the extra MASQUERADE rewrites the <code>127.0.0.1</code> source so the reply can come back. Now <code>nc 127.0.0.1 8080</code> prints <code>hello from the web namespace</code>.</li>
  <li><strong>From another container it works via PREROUTING.</strong> <code>nc 172.17.0.2 8080</code> arrives on the host's <code>eth0</code>, hits <code>PREROUTING</code>, gets DNAT'ed to <code>172.30.0.2:80</code>, and the reply is translated back by conntrack. The client sees only <code>172.17.0.2:8080</code>.</li>
</ol>

<h2>Read Docker's real rules</h2>
<p>Start a real published container and dump Docker's tables:</p>
<pre data-cmd="Try it"><code>docker run -d --name pub -p 8080:80 nginx:alpine
docker run --rm --privileged --network host --pid host nicolaka/netshoot sh -c '
  iptables -t nat -S; iptables -S | grep DOCKER; iptables -t raw -S; ps -eo pid,args | grep [d]ocker-proxy'
docker rm -f pub</code></pre>
<pre data-out="Real output (Docker 29, trimmed and annotated)"><code># nat: the same shape as our lab
-A PREROUTING -m addrtype --dst-type LOCAL -j DOCKER
-A OUTPUT ! -d 127.0.0.0/8 -m addrtype --dst-type LOCAL -j DOCKER
-A POSTROUTING -s 172.17.0.0/16 ! -o docker0 -j MASQUERADE                  &lt;- Lesson 4/6
-A DOCKER ! -i docker0 -p tcp -m tcp --dport 8080 -j DNAT --to-destination 172.17.0.2:80

# filter: the firewall for traffic forwarded into the bridge
-A FORWARD -j DOCKER-USER                       &lt;- YOUR rules go here; Docker never touches it
-A FORWARD -j DOCKER-FORWARD
-A DOCKER-CT -o docker0 -m conntrack --ctstate RELATED,ESTABLISHED -j ACCEPT   &lt;- replies OK
-A DOCKER -d 172.17.0.2/32 ! -i docker0 -o docker0 -p tcp --dport 80 -j ACCEPT  &lt;- the published port
-A DOCKER ! -i docker0 -o docker0 -j DROP                                       &lt;- everything else
-A DOCKER-FORWARD -i docker0 -j ACCEPT          &lt;- containers may go out

# raw: anti-spoofing. Only packets arriving via docker0 may be addressed to a container IP
-A PREROUTING -d 172.17.0.2/32 ! -i docker0 -j DROP

# userspace proxy, one per published port
/usr/bin/docker-proxy -proto tcp -host-ip 0.0.0.0 -host-port 8080 -container-ip 172.17.0.2 -container-port 80</code></pre>

<p>Things to notice:</p>
<ul>
  <li><strong>Containers without <code>-p</code> are protected by the <code>DROP</code> in the <code>DOCKER</code> chain</strong>, not by NAT alone. Forwarding into <code>docker0</code> is default-deny: only the published <code>destination IP:port</code> is ACCEPTed, plus replies to connections the containers opened themselves (<code>DOCKER-CT</code>).</li>
  <li><strong>The <code>raw</code> rule is real-world defence.</strong> While preparing Lesson 4, a “router” built from two Docker containers failed: packets addressed to a container IP but arriving on another bridge were dropped by the host (a container IP may only be reached through its own bridge). That is why the NAT lab uses namespaces inside one container. This anti-spoofing rule stops one bridge from injecting traffic for another bridge's containers.</li>
  <li><strong>Your rules belong in <code>DOCKER-USER</code>.</strong> It is jumped to first from <code>FORWARD</code>, and Docker never rewrites it — ideal for allow-listing source ranges or blocking egress (Lesson 4 Q2).</li>
  <li><strong>Kubernetes' kube-proxy does the same DNAT trick for Services</strong> (Lesson 15), with chains named <code>KUBE-SERVICES</code>, <code>KUBE-SVC-*</code> and <code>KUBE-SEP-*</code>.</li>
  <li>Newer Docker versions can use <code>nftables</code> instead of iptables (<code>sudo nft list ruleset</code>); the logic and chains are the same.</li>
</ul>

<h2>Key takeaways</h2>
<ul class="takeaways">
  <li><code>-p 8080:80</code> = DNAT <code>host:8080 → containerIP:80</code>: a jump from <code>PREROUTING</code> into a custom chain, matching <code>! -i docker0</code> and <code>--dport 8080</code>.</li>
  <li>The same jump must exist in <code>OUTPUT</code>, because locally generated packets never pass <code>PREROUTING</code>. For <code>127.0.0.1</code> destinations you also need <code>route_localnet=1</code> and a <code>127.0.0.0/8</code> MASQUERADE on the bridge.</li>
  <li>Docker's <code>filter</code> table ACCEPTs only the published container port into the bridge and DROPs everything else; <code>DOCKER-USER</code> is the hook for your own rules.</li>
  <li>A <code>raw</code>/<code>PREROUTING</code> anti-spoofing rule drops packets for a container IP that didn't arrive via its bridge.</li>
  <li><code>docker-proxy</code> is a userspace listener on the host port for cases iptables can't cover; conntrack makes the reverse translation automatic.</li>
</ul>

<h2>Check yourself</h2>
<details class="qa"><summary><span class="qn">Q1</span>Where would you add a rule so that only <code>203.0.113.0/24</code> can reach published ports?</summary><div class="ans"><p>In the <code>filter</code> table's <code>FORWARD</code> chain, before Docker's own accept rules — the dedicated place is the <strong><code>DOCKER-USER</code></strong> chain, which Docker jumps to first and never modifies. A rule there can drop anything not from the allowed range. Because packets in <code>FORWARD</code> have already been DNAT'ed, match the container destination (<code>-d 172.17.0.2 -p tcp --dport 80</code>) or use conntrack to match the original port (<code>-m conntrack --ctorigdstport 8080</code>). For example: <code>iptables -I DOCKER-USER -p tcp --dport 80 ! -s 203.0.113.0/24 -j DROP</code> (plus a <code>RELATED,ESTABLISHED</code> accept if needed).</p></div></details>
<details class="qa"><summary><span class="qn">Q2</span>Why is <code>-p 127.0.0.1:8080:80</code> safer than <code>-p 8080:80</code> on a server?</summary><div class="ans"><p><code>-p 8080:80</code> publishes on all host interfaces (<code>0.0.0.0:8080</code>): Docker's DNAT rule accepts traffic to port 8080 arriving on any interface, so anyone who can reach the server — including the public internet if the firewall allows it — reaches the service. <code>-p 127.0.0.1:8080:80</code> binds only to the loopback address, so the service is reachable only from the host itself (local processes, or an SSH tunnel / reverse proxy running on the host), never directly from outside.</p></div></details>
<details class="qa"><summary><span class="qn">Q3</span>Name the four things Docker sets up for one <code>-p</code>.</summary><div class="ans"><p>(1) A nat <strong>DNAT rule in <code>PREROUTING</code></strong> (jumping via <code>DOCKER</code>) that rewrites arriving traffic for host:8080 to containerIP:80. (2) The <strong>same DNAT jump in <code>OUTPUT</code></strong> for locally generated traffic. (3) <strong>filter rules</strong> in the <code>DOCKER</code> chain that ACCEPT forwarded traffic to that specific container IP:port (and replies via <code>DOCKER-CT</code>) while DROPping everything else entering the bridge — plus the <code>DOCKER-USER</code> hook. (4) A userspace <strong><code>docker-proxy</code></strong> process listening on the host port and forwarding to the container. (Alongside these, <code>raw</code> anti-spoofing rules protect container IPs, and conntrack handles the return traffic.)</p></div></details>
`,
  });
})();
