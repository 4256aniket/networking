/* content-a.js — Lessons 1–4 (written lessons) */
(function () {
  'use strict';
  const add = window.GUIDE.addContent;

  /* ======================================================================
     Lesson 1
     ====================================================================== */
  add(1, {
    part: 'A',
    title: 'IP addresses, subnets, routes & ports',
    sceneTitle: 'One container, four destinations',
    meta: ['Docker lab', '≈ 7 min read'],
    lede: 'Before bridges, NAT and Kubernetes, four ideas do most of the work: an address, a subnet mask, a route table and a port. Watch one container use all four — then see exactly why two containers can both listen on port 80.',
    body: `
<p>Networking feels complicated because many things happen at once. Strip it back and a Linux machine (or a container) needs to answer only two questions for every packet it sends: <strong>“Can I hand this directly to the destination, or must I give it to a router?”</strong> and <strong>“Which local program should receive this?”</strong> The four concepts below answer those questions.</p>

<div class="cards">
  <div class="card t-teal"><h4>IP address</h4><p>Where a machine lives on a network — e.g. <code>172.17.0.2</code>. Inside a container it belongs to the container's network namespace, not to the physical machine.</p></div>
  <div class="card t-sky"><h4>Subnet (CIDR)</h4><p>Which addresses are “local neighbours”. <code>/16</code> means the first 16 bits are the network part, the rest identify hosts.</p></div>
  <div class="card t-amber"><h4>Route table</h4><p>Rules of the form “to reach X, send via Y”. Local destinations go out directly; everything else goes to the <strong>default gateway</strong>.</p></div>
  <div class="card t-purple"><h4>Port</h4><p>Which program on that machine gets the traffic. The IP picks the machine; the port picks the process (socket).</p></div>
</div>

<h2>IP addresses and subnets</h2>
<p>An IPv4 address is 32 bits, written as four numbers 0–255. A <strong>subnet mask</strong> (or prefix length) says how many of those bits are the <em>network</em> part. Everything after that is the <em>host</em> part.</p>
<ul>
  <li><code>172.17.0.2/16</code> → first 16 bits are the network: <code>172.17.0.0</code>. Host bits: <code>0.2</code>. Any address from <code>172.17.0.1</code> to <code>172.17.255.254</code> is on the same subnet.</li>
  <li><code>172.17.0.2/24</code> → first 24 bits are the network: <code>172.17.0.0</code>. Now only <code>172.17.0.1</code>–<code>172.17.0.254</code> are neighbours, and <code>172.17.5.9</code> is <em>not</em> one of them.</li>
</ul>
<p>The number of usable hosts in a subnet is <code>2<sup>(32 − prefix)</sup> − 2</code>: you subtract the network address (all host bits 0) and the broadcast address (all host bits 1). A <code>/16</code> has 65,536 − 2 = <strong>65,534</strong> usable addresses; a <code>/24</code> has 254; a <code>/30</code> has just 2 (perfect for point-to-point links).</p>

<table>
  <thead><tr><th>CIDR</th><th>Netmask</th><th>Usable hosts</th><th>Where you meet it</th></tr></thead>
  <tbody>
    <tr><td><code>/8</code></td><td><code>255.0.0.0</code></td><td>16,777,214</td><td><code>10.0.0.0/8</code> — private, huge</td></tr>
    <tr><td><code>/16</code></td><td><code>255.255.0.0</code></td><td>65,534</td><td>Docker's default <code>docker0</code> bridge (<code>172.17.0.0/16</code>)</td></tr>
    <tr><td><code>/24</code></td><td><code>255.255.255.0</code></td><td>254</td><td>a user-defined Docker network, a Kubernetes node's podCIDR</td></tr>
    <tr><td><code>/30</code></td><td><code>255.255.255.252</code></td><td>2</td><td>point-to-point links, small labs</td></tr>
  </tbody>
</table>

<p>Three ranges are reserved for private networks and never routed on the public internet: <code>10.0.0.0/8</code>, <code>172.16.0.0/12</code> (which includes <code>172.17.x.x</code>) and <code>192.168.0.0/16</code>. Docker and Kubernetes pick their container and pod subnets from these. That is why your container can reach the internet through the host, but the internet cannot dial your container directly unless you publish a port or route it (Lessons 4 and 7).</p>

<h2>The route table: local or gateway?</h2>
<p>When a process sends a packet, the kernel looks at the destination IP and searches its <strong>route table</strong> using <em>longest prefix match</em> — the most specific matching rule wins. A typical container's table is tiny:</p>

<pre data-out="Typical container routes"><span class="c"># inside a Docker container</span>
default via 172.17.0.1 dev eth0
172.17.0.0/16 dev eth0 proto kernel scope link src 172.17.0.2
</pre>

<p>Read it from the top down for a destination:</p>
<ol>
  <li><strong>Destination inside <code>172.17.0.0/16</code>:</strong> the second rule matches. The packet is sent directly out of <code>eth0</code> to the destination (after ARP finds its MAC address — Lesson 2).</li>
  <li><strong>Anything else</strong> (say <code>8.8.8.8</code>): no specific rule matches, so the <code>default</code> route applies. The packet goes to <code>172.17.0.1</code>, the gateway — on a Docker host that is the <code>docker0</code> bridge interface, which belongs to the host kernel.</li>
</ol>
<p><code>default</code> is just shorthand for <code>0.0.0.0/0</code>, the least specific route possible. A machine with no default route can only talk to its own subnets — a trick Compose uses later with <code>internal: true</code> networks.</p>

<h2>Ports, sockets and loopback</h2>
<p>An IP address delivers a packet to a machine, but several programs run there. A <strong>port</strong> is a 16-bit number (0–65535) that selects the program. The pair <code>IP:port</code> is a socket address:</p>
<ul>
  <li>A server calls <code>listen()</code> and waits. <code>0.0.0.0:8080</code> means “accept connections on every interface”; <code>127.0.0.1:8080</code> means “only from this machine itself”.</li>
  <li>A client picks a random high port (an <strong>ephemeral port</strong>, usually 32768–60999 on Linux) as its source port. The server replies to that port.</li>
  <li>One TCP connection is uniquely identified by the <strong>4-tuple</strong>: <code>srcIP:srcPort → dstIP:dstPort</code>.</li>
</ul>
<p>Two results look similar to a beginner but mean different things:</p>
<ul>
  <li><strong>Connection refused</strong> — the packet reached the destination's IP stack, but no socket was listening on that port (or a firewall sent a REJECT). The kernel answers with a TCP <strong>RST</strong>.</li>
  <li><strong>Timeout</strong> — nothing came back at all. The packet was dropped somewhere: a firewall rule, a missing route, a dead host, or a NetworkPolicy (Lesson 18).</li>
</ul>
<p><strong>Loopback</strong> (<code>127.0.0.1</code>, hostname <code>localhost</code>) is a virtual interface that loops traffic back into the same machine. The important part for containers: loopback lives <em>inside</em> each network namespace. <code>127.0.0.1</code> in container A is container A, never container B and never the host.</p>

<div class="callout">
  <span class="callout-tag">The key Docker fact</span>
  <p>Every container gets its <strong>own network stack</strong>: its own interfaces, IP addresses, route table, firewall rules, loopback and port numbers. That is why ten containers can all listen on port 80 without conflict — they are ten separate stacks. Two containers share a port space only when they deliberately share a namespace (host mode or a Kubernetes Pod, Lessons 9 and 13).</p>
</div>

<h2>Worked example: look at a container's network identity</h2>
<p>Run a throwaway container with the <code>netshoot</code> image (it bundles <code>ip</code>, <code>ss</code>, <code>dig</code>, <code>tcpdump</code>, <code>curl</code>, <code>nc</code> and more):</p>

<pre data-cmd="Try it"><code>docker run --rm nicolaka/netshoot sh -c 'ip -brief addr; echo ---; ip route'</code></pre>

<pre data-out="Real output"><code>lo               UNKNOWN        127.0.0.1/8
eth0@if6         UP             172.17.0.2/16
---
default via 172.17.0.1 dev eth0
172.17.0.0/16 dev eth0 proto kernel scope link src 172.17.0.2</code></pre>

<p>How to read every line:</p>
<ul>
  <li><code>lo</code> with <code>127.0.0.1/8</code> is the container's own loopback.</li>
  <li><code>eth0@if6</code> is the container's ethernet interface. The <code>@if6</code> is a strong hint: <code>eth0</code> is one end of a <strong>veth pair</strong> whose other end is interface number 6 on the host (Lessons 5–6 build this by hand).</li>
  <li>The container owns <code>172.17.0.2</code> in a <code>/16</code>. Every address in <code>172.17.0.0/16</code> is reached directly on <code>eth0</code>; everything else goes to <code>172.17.0.1</code> — the host's <code>docker0</code> bridge.</li>
</ul>

<h2>Worked example: listening, connecting, and “refused”</h2>
<p>Start a tiny server on port 8080, inspect the listening sockets, then try port 8080 and port 9090:</p>

<pre data-cmd="Try it"><code>docker run --rm nicolaka/netshoot sh -c '
  socat TCP-LISTEN:8080,fork,reuseaddr SYSTEM:"echo hello-from-port-8080" &amp;
  sleep 1
  echo "### listening sockets"; ss -tln
  echo "### connect to 8080";  nc -w1 127.0.0.1 8080
  echo "### connect to 9090";  nc -zv -w1 127.0.0.1 9090'</code></pre>

<pre data-out="Real output"><code>### listening sockets
State  Recv-Q Send-Q Local Address:Port Peer Address:Port
LISTEN 0      5            0.0.0.0:8080      0.0.0.0:*
### connect to 8080
hello-from-port-8080
### connect to 9090
nc: connect to 127.0.0.1 port 9090 (tcp) failed: Connection refused</code></pre>

<p><code>ss -tln</code> lists TCP sockets that are in <code>LISTEN</code> state. <code>0.0.0.0:8080</code> is a wildcard: the server accepts connections on any of its interfaces. <code>nc 127.0.0.1 8080</code> connects over loopback and prints the reply. <code>nc 127.0.0.1 9090</code> gets a TCP RST because no socket is listening — “Connection refused”, not a network failure.</p>
<p>One more preview: where does the container send DNS queries? <code>docker run --rm nicolaka/netshoot cat /etc/resolv.conf</code> on the default bridge shows the host's DNS servers (Docker copies them), while on a user-defined network it shows <code>127.0.0.11</code>, Docker's embedded DNS server (Lessons 3 and 8).</p>

<h2>Key takeaways</h2>
<ul class="takeaways">
  <li>An IP address identifies an interface; the subnet mask (prefix) decides which addresses are local neighbours.</li>
  <li>The route table is consulted with longest-prefix match: local subnet → direct, everything else → the default gateway <code>0.0.0.0/0</code>.</li>
  <li>A port selects the program. <code>0.0.0.0:80</code> listens on all interfaces; <code>127.0.0.1</code> is this network stack only.</li>
  <li>“Connection refused” = RST from a reachable host with no listener. “Timeout” = packets silently dropped somewhere.</li>
  <li>Every container gets its own network namespace — own IPs, routes, ports and loopback — so port numbers never collide between containers.</li>
</ul>

<h2>Check yourself</h2>
<details class="qa"><summary><span class="qn">Q1</span>Is <code>172.17.5.9</code> on the same subnet as <code>172.17.0.2/16</code>? What about with <code>/24</code>?</summary><div class="ans"><p>With <code>/16</code>, yes: the network is <code>172.17.0.0</code> and spans <code>172.17.0.0</code>–<code>172.17.255.255</code>, so <code>172.17.5.9</code> is reached directly. With <code>/24</code>, no: <code>172.17.0.2</code> is in <code>172.17.0.0/24</code> while <code>172.17.5.9</code> is in <code>172.17.5.0/24</code>, so the packet would go to the default gateway. The mask is what decides.</p></div></details>
<details class="qa"><summary><span class="qn">Q2</span>A container gets “connection refused” on port 5432. Is the network broken?</summary><div class="ans"><p>No — it is working. The packet reached the target's IP stack and the target's kernel answered with a TCP RST because nothing is listening on port 5432 (or a firewall actively rejects it). The application or port mapping is wrong, not connectivity. A <em>timeout</em> would point at connectivity, routing or a dropping firewall.</p></div></details>
<details class="qa"><summary><span class="qn">Q3</span>Why can 10 containers all listen on port 80 without conflict?</summary><div class="ans"><p>Each container runs in its own network namespace with its own network stack and therefore its own port space. Port 80 in container A and port 80 in container B are different sockets on different IPs. They would conflict only inside one shared namespace — for example two containers started with <code>--network host</code>, or two containers in the same Pod (Lessons 9 and 13).</p></div></details>
`,
  });

  /* ======================================================================
     Lesson 2
     ====================================================================== */
  add(2, {
    part: 'A',
    title: 'Layers, packets & ARP',
    sceneTitle: 'From “who has 172.18.0.2?” to an HTTP response',
    meta: ['Docker lab', '≈ 8 min read'],
    lede: 'One ping is never “just a ping”: it is an ICMP message inside an IP packet inside an Ethernet frame, and before the first of those can leave, ARP has to turn an IP address into a MAC address. Watch the whole stack in motion, then reproduce it with tcpdump.',
    body: `
<p>Networks are built as a <strong>stack of layers</strong>. Each layer solves one problem, adds its own header to whatever the layer above handed down, and passes the result down. The receiving side does the reverse. This is called <strong>encapsulation</strong>, and it is why the same Ethernet cable can carry web pages, DNS queries and pings without knowing what any of them mean.</p>

<div class="table-wrap"><table>
  <thead><tr><th>TCP/IP layer</th><th>OSI #</th><th>Addressed with</th><th>Examples</th><th>Docker / K8s relevance</th></tr></thead>
  <tbody>
    <tr><td>Application</td><td>7</td><td>URLs, names</td><td>HTTP, DNS</td><td>Ingress, Service names</td></tr>
    <tr><td>Transport</td><td>4</td><td><strong>ports</strong></td><td>TCP, UDP</td><td><code>-p 8080:80</code>, Service ports</td></tr>
    <tr><td>Internet</td><td>3</td><td><strong>IP addresses</strong></td><td>IP, ICMP (ping)</td><td>container / pod IPs, routing</td></tr>
    <tr><td>Link</td><td>2</td><td><strong>MAC addresses</strong></td><td>Ethernet, ARP</td><td>bridges, veth pairs</td></tr>
  </tbody>
</table></div>

<p>Picture a single packet travelling down the stack, and the names of the data unit at each stage:</p>
<ul>
  <li><strong>Application:</strong> your bytes — e.g. <code>GET / HTTP/1.1</code>.</li>
  <li><strong>Transport (L4):</strong> TCP adds source and destination <em>ports</em>, a sequence number and flags. The unit is a <strong>segment</strong> (UDP calls it a datagram; it has no handshake).</li>
  <li><strong>Internet (L3):</strong> IP adds source and destination <em>IP addresses</em> plus a TTL. The unit is a <strong>packet</strong>.</li>
  <li><strong>Link (L2):</strong> Ethernet adds source and destination <em>MAC addresses</em>. The unit is a <strong>frame</strong>.</li>
</ul>

<div class="callout">
  <span class="callout-tag">Three addresses, three scopes</span>
  <p>A <strong>MAC address</strong> only matters inside one L2 segment (one subnet, one bridge network) and is rewritten by every router. An <strong>IP address</strong> is end-to-end: it stays the same from the sender to the final receiver. A <strong>port</strong> identifies the socket on each end, and together IP + port on both sides forms the connection's 4-tuple.</p>
</div>

<h2>ARP: teaching layer 3 to speak layer 2</h2>
<p>Ethernet can only deliver a frame to a MAC address, but your program only knows an IP address. <strong>ARP</strong> (Address Resolution Protocol) bridges the gap inside one L2 segment:</p>
<ol class="steps-list">
  <li><strong>Ask everyone.</strong> The sender broadcasts a frame to <code>ff:ff:ff:ff:ff:ff</code> (the broadcast MAC): <em>“Who has 172.18.0.2? Tell 172.18.0.3.”</em> Every interface on the segment receives it; the bridge floods it to all ports.</li>
  <li><strong>Only the owner replies.</strong> <code>172.18.0.2</code> answers unicast to the asker's MAC: <em>“172.18.0.2 is at 2a:22:2d:f8:ab:82.”</em> Others simply drop the request.</li>
  <li><strong>Remember it.</strong> The answer is cached in the <strong>neighbour table</strong> (<code>ip neigh</code>) so later frames go straight to the right MAC. Entries expire after a while, and are re-confirmed with ARP again.</li>
</ol>
<p>You will also see <em>gratuitous ARP</em> — “who-has my-own-IP tell my-own-IP” — when an interface comes up. It announces “this IP is now at this MAC”, which updates switches and other hosts quickly.</p>
<p>Two details worth burning in:</p>
<ul>
  <li><strong>ARP never crosses a router.</strong> If the destination is outside your subnet, you do <em>not</em> ARP for the destination's IP. You ARP for the <em>gateway</em>, and build the frame with the gateway's MAC while the IP packet keeps the far-away destination IP. Each hop repeats this with a new L2 header.</li>
  <li><strong>A Docker bridge network is exactly one L2 segment.</strong> Containers on the same user-defined network ARP for each other, and you can watch them do it. Containers on different bridges cannot — that is the isolation from Lesson 8.</li>
</ul>

<h2>TCP: opening, using and closing a connection</h2>
<p><strong>TCP</strong> turns unreliable IP into an ordered, reliable byte stream. Before any application bytes travel, both sides synchronise sequence numbers in the <strong>three-way handshake</strong>:</p>
<pre data-out="Three-way handshake (tcpdump view)"><span class="c"># client 172.18.0.3:48448  →  server 172.18.0.2:80</span>
.3.48448 &gt; .2.80: Flags [S],  seq 96195911      <span class="c"># SYN: I want to talk, my seq is x</span>
.2.80 &gt; .3.48448: Flags [S.], seq 500001 ack 96195912   <span class="c"># SYN-ACK: ok, my seq is y, I got x</span>
.3.48448 &gt; .2.80: Flags [.],  ack 500002               <span class="c"># ACK: I got y. Connected.</span>
.3.48448 &gt; .2.80: Flags [P.], HTTP: GET / HTTP/1.1   <span class="c"># data starts</span>
.2.80 &gt; .3.48448: Flags [P.], HTTP: HTTP/1.1 200 OK
.3.48448 &gt; .2.80: Flags [F.]                          <span class="c"># FIN: closing</span>
</pre>
<ul>
  <li>The client's source port (here 48448) is an <strong>ephemeral port</strong> chosen at random; the server answers from its listening port 80. Every segment identifies the connection by the <strong>4-tuple</strong> <code>srcIP:srcPort → dstIP:dstPort</code>.</li>
  <li>If the server port is closed, it answers <code>SYN</code> with <code>[R]</code> (RST) — “connection refused”. If <code>SYN</code> packets just repeat with no reply, something is dropping them.</li>
  <li><strong>UDP</strong> has none of this: no handshake, no ordering, no retransmission. DNS, DHCP and VXLAN (Lesson 11) use it because they want speed or handle reliability themselves.</li>
</ul>

<h2>Worked example: watch ARP and ping between two containers</h2>
<p>Create a user-defined network and two containers on it. Inside <code>hosta</code>, look at the neighbour table before and after pinging <code>hostb</code>, while <code>tcpdump -e</code> prints the L2 (MAC) headers:</p>
<pre data-cmd="Try it"><code>docker network create l2
docker run -d --name hostb --network l2 alpine:3.20 sleep 600
docker run --rm --network l2 --name hosta --cap-add NET_ADMIN nicolaka/netshoot sh -c '
  echo "### neighbour table before"; ip neigh
  tcpdump -eni eth0 -c6 "arp or icmp" 2>/dev/null &amp; sleep 1
  ping -c2 hostb >/dev/null; sleep 1
  echo "### neighbour table after"; ip neigh'</code></pre>
<pre data-out="Real output (trimmed)"><code>### neighbour table before
                              &lt;- empty: hosta has never talked to anyone
e6:b0:..:ee:ba &gt; ff:ff:ff:ff:ff:ff, ARP: Request who-has 172.18.0.2 tell 172.18.0.3
2a:22:..:ab:82 &gt; e6:b0:..:ee:ba,     ARP: Reply 172.18.0.2 is-at 2a:22:2d:f8:ab:82
e6:b0:..:ee:ba &gt; 2a:22:..:ab:82, IPv4: 172.18.0.3 &gt; 172.18.0.2: ICMP echo request
2a:22:..:ab:82 &gt; e6:b0:..:ee:ba, IPv4: 172.18.0.2 &gt; 172.18.0.3: ICMP echo reply
### neighbour table after
172.18.0.2 dev eth0 lladdr 2a:22:2d:f8:ab:82 REACHABLE</code></pre>
<p>Read the MAC columns: the ARP request goes to <code>ff:ff:ff:ff:ff:ff</code> (everyone), the reply comes back to one MAC only, and then the ICMP packets flow unicast to hostb's MAC. <code>-e</code> is what makes tcpdump print the Ethernet header. The neighbour table now has the mapping cached as <code>REACHABLE</code>.</p>

<h2>Worked example: watch a TCP handshake and HTTP</h2>
<pre data-cmd="Try it"><code>docker run -d --name websrv --network l2 nginx:alpine
docker run --rm --network l2 --cap-add NET_ADMIN nicolaka/netshoot sh -c '
  tcpdump -nni eth0 -c10 "tcp port 80" 2>/dev/null &amp; sleep 1
  curl -s -o /dev/null -w "HTTP %{http_code}\n" http://websrv; sleep 1'</code></pre>
<pre data-out="Real output (trimmed)"><code>172.18.0.3.48448 &gt; 172.18.0.2.80: Flags [S],  seq 96195911            &lt;- SYN
172.18.0.2.80 &gt; 172.18.0.3.48448: Flags [S.], ack 96195912            &lt;- SYN-ACK
172.18.0.3.48448 &gt; 172.18.0.2.80: Flags [.],  ack 1                   &lt;- ACK: connected
172.18.0.3.48448 &gt; 172.18.0.2.80: Flags [P.], length 70: HTTP: GET / HTTP/1.1
172.18.0.2.80 &gt; 172.18.0.3.48448: Flags [P.], length 239: HTTP: HTTP/1.1 200 OK
...
172.18.0.3.48448 &gt; 172.18.0.2.80: Flags [F.]                          &lt;- FIN: closing</code></pre>
<p>In tcpdump's notation <code>172.18.0.3.48448</code> means IP <code>172.18.0.3</code>, port <code>48448</code>. Flags: <code>S</code> = SYN, <code>.</code> = ACK, <code>P</code> = PSH (data), <code>F</code> = FIN, <code>R</code> = RST. Clean up afterwards with <code>docker rm -f hostb websrv; docker network rm l2</code>.</p>

<h2>Key takeaways</h2>
<ul class="takeaways">
  <li>Encapsulation: Ethernet frame (MAC) ⊃ IP packet (IPs) ⊃ TCP segment (ports) ⊃ application data. Each layer only reads its own header.</li>
  <li>ARP resolves an IP to a MAC inside one L2 segment: request is broadcast to <code>ff:ff:ff:ff:ff:ff</code>, reply is unicast, result is cached in the neighbour table.</li>
  <li>For an off-subnet destination you ARP for the <em>gateway</em>; the IP addresses stay end-to-end, MAC addresses change hop by hop.</li>
  <li>TCP opens with SYN → SYN-ACK → ACK and closes with FIN. A connection is its 4-tuple; a closed port answers with RST.</li>
  <li>A Docker bridge network is one L2 segment — that is why ARP works between its containers, and not between different bridge networks.</li>
</ul>

<h2>Check yourself</h2>
<details class="qa"><summary><span class="qn">Q1</span>Why is the first ARP request sent to <code>ff:ff:ff:ff:ff:ff</code>?</summary><div class="ans"><p>Because the sender does not know which MAC address owns the target IP yet. A broadcast frame is delivered to every interface on the L2 segment, guaranteeing the owner sees the question. The owner answers with a unicast reply, so from then on the sender has the exact MAC and caches it.</p></div></details>
<details class="qa"><summary><span class="qn">Q2</span>A connection to port 80 shows only <code>[S]</code> packets repeating and nothing back. What does that suggest? (Compare: a refused port answers with <code>[R]</code>.)</summary><div class="ans"><p>The SYN packets are being dropped on the way, or the replies are not coming back. A reachable host with nothing listening would answer with RST (<code>[R]</code>, “connection refused”); silence usually means a firewall/policy DROP, a missing route, wrong IP, or an overloaded/backlogged listener. You would see the same repeating SYN pattern if the service is simply not running on the IP you targeted and a firewall drops rather than rejects.</p></div></details>
<details class="qa"><summary><span class="qn">Q3</span>Which layer does a Docker bridge work at? Which layer does <code>-p 8080:80</code> work at?</summary><div class="ans"><p>A bridge is an <strong>L2</strong> switch: it forwards Ethernet frames and keeps a MAC-to-port table. <code>-p 8080:80</code> is a port mapping, so it works at <strong>L4</strong> (TCP/UDP) and is implemented at L3/L4 with DNAT rules that rewrite the destination IP and port.</p></div></details>
`,
  });

  /* ======================================================================
     Lesson 3
     ====================================================================== */
  add(3, {
    part: 'A',
    title: 'DNS: names into addresses',
    sceneTitle: 'How “websrv” becomes 172.18.0.2',
    meta: ['Docker lab', '≈ 7 min read'],
    lede: 'Humans use names, the network uses IP addresses, and DNS is the translator. Inside Docker a tiny DNS server lives at 127.0.0.11 in every container on a user-defined network — watch it answer container names, aliases and unknown names, and forward the rest to the internet.',
    body: `
<p>A lookup is a short relay race: <strong>app → stub resolver (libc, reads <code>/etc/resolv.conf</code> and <code>/etc/hosts</code>) → DNS server → answer</strong>. When an app calls <code>getaddrinfo("websrv")</code> (or <code>curl http://websrv</code>), the C library's <em>stub resolver</em> does not talk to the internet directly. It checks local files first, then sends one UDP query (usually) to whichever nameserver is configured, and returns the IP to the app.</p>

<div class="cards">
  <div class="card t-purple"><h4>/etc/hosts</h4><p>A static list of <code>IP name</code> lines, checked <strong>first</strong>. Added to a container with <code>--add-host name:IP</code>. No network traffic, no TTL — the answer is frozen until the file changes.</p></div>
  <div class="card t-teal"><h4>/etc/resolv.conf</h4><p><code>nameserver</code>: who to ask. <code>search</code>: suffixes to try after a bare name. <code>options ndots:N</code>: how many dots a name needs before it is tried “as is” first.</p></div>
  <div class="card t-sky"><h4>DNS server</h4><p>Answers from its own records, or forwards the question upstream. In Docker on a user-defined network, the configured server is always <code>127.0.0.11</code> — Docker's embedded DNS.</p></div>
</div>

<h2>Reading records: A, AAAA, CNAME, SRV, PTR</h2>
<p>DNS is a database of <em>records</em>. You will meet these types throughout the course:</p>
<div class="table-wrap"><table>
  <thead><tr><th>Type</th><th>Meaning</th><th>Example answer</th><th>Where it shows up</th></tr></thead>
  <tbody>
    <tr><td><code>A</code></td><td>IPv4 address for a name</td><td><code>websrv. 600 IN A 172.18.0.2</code></td><td>every container-to-container call</td></tr>
    <tr><td><code>AAAA</code></td><td>IPv6 address</td><td><code>::1</code> (localhost)</td><td>answered alongside A when IPv6 exists</td></tr>
    <tr><td><code>CNAME</code></td><td>alias to another <em>name</em></td><td><code>www → shop.example.com</code></td><td>Ingress hostnames</td></tr>
    <tr><td><code>SRV</code></td><td>host + port for a service</td><td><code>_http._tcp.… 8080 api</code></td><td>Kubernetes headless Services (Lesson 16)</td></tr>
    <tr><td><code>PTR</code></td><td>reverse: IP → name</td><td><code>2.0.18.172.in-addr.arpa</code></td><td><code>dig -x</code>, logs</td></tr>
  </tbody>
</table></div>
<p>Every answer carries a <strong>TTL</strong> (time to live, in seconds): the number of seconds a resolver or client may cache it before asking again. Look at the real answer for <code>websrv</code> from the lab:</p>
<pre data-out="dig websrv"><code>websrv.   600   IN   A   172.18.0.2
           ^     ^    ^   ^
           TTL   class type value (seconds)</code></pre>
<p>And if a name does not exist at all, the server replies with the status <strong><code>NXDOMAIN</code></strong> (“non-existent domain”). The app surfaces that as <code>bad address</code>, <code>Name or service not known</code>, or <code>Could not resolve host</code>. That is a <em>different</em> failure from “connection refused”: here the name never became an address.</p>

<h2>Docker's embedded DNS: 127.0.0.11</h2>
<p>On a <strong>user-defined network</strong> (created with <code>docker network create</code>, or by Compose), Docker puts a tiny DNS server into every container at the special address <code>127.0.0.11</code>. It is not a real remote server: the host kernel redirects <code>127.0.0.11</code> inside the container's namespace to Docker's resolver, which sits on the container's own loopback. It answers three kinds of names for the networks this container is attached to:</p>
<ul>
  <li><strong>Container names</strong> — <code>websrv</code> resolves to that container's IP on this network.</li>
  <li><strong>Network aliases</strong> — extra names added with <code>--network-alias database</code>. Several containers can share one alias, so one query returns several <code>A</code> records.</li>
  <li><strong>Service names</strong> (Compose) — <code>api</code>, <code>db</code> in Lesson 10.</li>
</ul>
<p>Anything it does not recognise locally — <code>example.com</code>, <code>google.com</code> — is <strong>forwarded to the host's upstream DNS servers</strong> and the answer is relayed back (and cached for its TTL).</p>
<div class="callout warn">
  <span class="callout-tag">Why the default bridge is different</span>
  <p>Containers on the default <code>bridge</code> network are <strong>not</strong> given <code>127.0.0.11</code>; their <code>/etc/resolv.conf</code> simply contains the host's DNS servers. That is one reason the default bridge cannot resolve container names and why user-defined networks are the recommended default (Lesson 8).</p>
</div>

<h2>Worked example: names, aliases and NXDOMAIN</h2>
<pre data-cmd="Try it"><code>docker network create l2
docker run -d --name websrv --network l2 nginx:alpine
docker run -d --name dbsrv  --network l2 --network-alias database alpine:3.20 sleep 600
docker run --rm --network l2 nicolaka/netshoot sh -c '
  grep -v "^#" /etc/resolv.conf
  echo "### dig websrv";    dig +noall +answer websrv
  echo "### alias";         dig +short database
  echo "### unknown name";  dig +noall +comments nosuchthing | grep status'</code></pre>
<pre data-out="Real output"><code>nameserver 127.0.0.11
options timeout:2 attempts:3 ndots:0
### dig websrv
websrv.			600	IN	A	172.18.0.2        &lt;- name, TTL, class, type, value
### alias
172.18.0.3                                        &lt;- dbsrv, found via its alias
### unknown name
;; -&gt;&gt;HEADER&lt;&lt;- opcode: QUERY, status: NXDOMAIN</code></pre>
<p>Read it line by line:</p>
<ul>
  <li><code>nameserver 127.0.0.11</code> is Docker's embedded DNS. <code>ndots:0</code> means even a name with zero dots is tried as an absolute name first.</li>
  <li><code>dig +noall +answer websrv</code> prints only the answer section: <code>websrv.</code>, TTL 600, class IN, type A, address <code>172.18.0.2</code>. That is <code>websrv</code>'s IP on <code>l2</code>.</li>
  <li><code>database</code> is not a container name at all: it is the alias attached to <code>dbsrv</code>, and the embedded DNS still answers <code>172.18.0.3</code>.</li>
  <li><code>nosuchthing</code> exists neither locally nor upstream, so the answer is <code>NXDOMAIN</code>.</li>
</ul>

<h2>Worked example: several containers, one name</h2>
<p>Start three containers with the <em>same</em> alias. One query now returns three <code>A</code> records:</p>
<pre data-cmd="Try it"><code>docker network create l3
for i in 1 2 3; do docker run -d --name api$i --network l3 --network-alias api alpine:3.20 sleep 600; done
docker run --rm --network l3 nicolaka/netshoot dig +short api</code></pre>
<pre data-out="Real output"><code>172.18.0.3
172.18.0.4
172.18.0.2</code></pre>
<p>This is <strong>DNS round-robin</strong> — “poor man's load balancing”. It is weak for three reasons:</p>
<ol>
  <li>The client or resolver <strong>caches</strong> the answer for the TTL, so it keeps using the same first address and never notices the other two.</li>
  <li>Most clients simply take the first address in the list; there is no coordination about who goes where.</li>
  <li>There are no health checks: a dead container's record is still returned until someone removes it.</li>
</ol>
<p>Kubernetes replaces this with <strong>one stable virtual IP</strong> per Service in front of all pods, load-balanced by the kernel (Lesson 15).</p>

<h2>Worked example: controlling /etc/resolv.conf and /etc/hosts</h2>
<pre data-cmd="Try it"><code>docker run --rm --network l2 --dns-search corp.example --add-host api.internal:10.9.9.9 \
  nicolaka/netshoot sh -c 'grep -v "^#" /etc/resolv.conf; getent hosts api.internal'</code></pre>
<pre data-out="Real output"><code>nameserver 127.0.0.11
search corp.example                    &lt;- "db" would now also be tried as "db.corp.example"
options timeout:2 attempts:3 ndots:0
10.9.9.9          api.internal  api.internal     &lt;- came from /etc/hosts, no DNS query at all</code></pre>
<ul>
  <li><code>--dns-search corp.example</code> adds a <code>search</code> line. With <code>ndots:0</code>, looking up <code>db</code> sends <code>db.</code> first (it has ≥ 0 dots), then <code>db.corp.example.</code> when the first fails. With <code>ndots:1</code>, a bare name would get the suffix appended <em>first</em>.</li>
  <li><code>--add-host api.internal:10.9.9.9</code> writes the last line of <code>/etc/hosts</code>; <code>getent hosts</code> answers instantly without any DNS traffic.</li>
  <li><code>--dns 1.1.1.1</code> replaces <code>127.0.0.11</code> entirely. It works for internet names, but <strong>container names and aliases stop resolving</strong>, because the embedded DNS is no longer being asked.</li>
</ul>
<p>Clean up with <code>docker rm -f websrv dbsrv api1 api2 api3; docker network rm l2 l3</code>.</p>

<h2>Key takeaways</h2>
<ul class="takeaways">
  <li>Lookup path: app → libc stub resolver → <code>/etc/hosts</code> → nameserver from <code>/etc/resolv.conf</code> → answer.</li>
  <li><code>A</code>/<code>AAAA</code> give addresses, <code>CNAME</code> an alias name, <code>SRV</code> host+port, <code>PTR</code> reverse. Every answer has a TTL; an unknown name gives <code>NXDOMAIN</code>.</li>
  <li>On user-defined Docker networks <code>127.0.0.11</code> is Docker's embedded DNS: it knows container names, network aliases and Compose service names, and forwards everything else upstream.</li>
  <li>Multiple containers sharing an alias → multiple A records = DNS round-robin, weakened by caching and the lack of health checks.</li>
  <li>Default <code>bridge</code> containers get the host's resolvers, not <code>127.0.0.11</code> — so no name resolution between them.</li>
  <li><code>--dns</code> replaces the embedded DNS; <code>--dns-search</code> and <code>ndots</code> control suffix guessing; <code>--add-host</code> short-circuits everything via <code>/etc/hosts</code>.</li>
</ul>

<h2>Check yourself</h2>
<details class="qa"><summary><span class="qn">Q1</span>On the default <code>bridge</code> network, <code>resolv.conf</code> has the host's DNS servers, not <code>127.0.0.11</code>. What does that explain about Lesson 8?</summary><div class="ans"><p>It explains why containers on the default bridge can reach each other by IP but <strong>cannot resolve each other by container name</strong>: there is no container-aware DNS in the path, only the host's resolver which knows nothing about Docker names. User-defined networks are the ones that attach the embedded DNS at <code>127.0.0.11</code>, giving automatic name/alias resolution — the main reason Docker recommends creating your own network.</p></div></details>
<details class="qa"><summary><span class="qn">Q2</span>With <code>search corp.example</code> and <code>ndots:0</code>, what queries are sent for a lookup of <code>db</code>?</summary><div class="ans"><p><code>ndots:0</code> means any name (even one with zero dots) is tried “as is” first, as an absolute name: <strong><code>db.</code></strong>. If that returns NXDOMAIN, the resolver appends the first search domain and asks <strong><code>db.corp.example.</code></strong> — which is the one that succeeds. (Had <code>ndots</code> been 1 or higher, the suffix would be appended first.)</p></div></details>
<details class="qa"><summary><span class="qn">Q3</span>Why is DNS round-robin a weak load balancer?</summary><div class="ans"><p>Because the answer is cached for its TTL: clients and resolvers keep reusing the same address list and most clients just use the first entry, so traffic is not spread evenly and does not follow actual load. There are no health checks either — a dead container's A record keeps being returned. A real load balancer needs one stable front address, per-connection distribution and health checks, which is what a Kubernetes Service provides.</p></div></details>
`,
  });

  /* ======================================================================
     Lesson 4
     ====================================================================== */
  add(4, {
    part: 'A',
    title: 'NAT & firewalls',
    sceneTitle: 'Build a home router: SNAT, conntrack and DNAT',
    meta: ['Netns lab', '≈ 8 min read'],
    lede: 'How does a private laptop reach the internet, and how does an outside client reach a web server hidden behind the same router? One device rewrites addresses in passing packets — SNAT outbound, DNAT inbound — and a connection-tracking table remembers how to undo each rewrite on the way back.',
    body: `
<p>Three machines, two cables, one problem. <code>laptop 10.0.0.2</code> sits on the LAN behind a <code>router (10.0.0.1 | 198.51.100.1)</code>, and <code>server 198.51.100.10</code> sits on the WAN. <code>10.0.0.2</code> is a private address: no machine on the internet has a route to it. <strong>NAT (Network Address Translation)</strong> is what makes the laptop reachable <em>from</em> the internet despite that.</p>

<div class="cards">
  <div class="card t-teal"><h4>SNAT / masquerade</h4><p>Rewrite the <strong>source</strong> address as the packet leaves. The router replaces <code>10.0.0.2</code> with its own public IP <code>198.51.100.1</code>, so the internet replies to the router. <em>Masquerade</em> means “use whatever address the outgoing interface has”.</p></div>
  <div class="card t-purple"><h4>DNAT</h4><p>Rewrite the <strong>destination</strong> address as the packet arrives. “Traffic to <code>198.51.100.1:8080</code> really goes to <code>10.0.0.2:80</code>.” That is <strong>port forwarding</strong> — exactly what <code>docker run -p 8080:80</code> sets up.</p></div>
  <div class="card t-sky"><h4>conntrack</h4><p><strong>Connection tracking</strong>: the kernel remembers every translated connection (both directions) so replies are translated back automatically. NAT is stateful.</p></div>
</div>

<h2>Where it happens: netfilter tables and chains</h2>
<p>On Linux, NAT and firewalling live in <strong>netfilter</strong>, configured with <code>iptables</code> or its successor <code>nftables</code>. Rules sit in <strong>tables</strong> (by purpose) and <strong>chains</strong> (by the moment a packet passes). Every packet walks a fixed path:</p>
<pre data-out="Packet path through netfilter"><code>packet in ─► PREROUTING ──► routing decision ─┬─► INPUT ─► local process
             (nat: DNAT)                       └─► FORWARD ─► POSTROUTING ─► packet out
                                                  (filter)    (nat: SNAT/MASQUERADE)
local process ─► OUTPUT ─► POSTROUTING ─► packet out</code></pre>
<ul>
  <li><strong><code>nat</code> table</strong> — changes addresses. <code>PREROUTING</code> is where DNAT happens (before the routing decision, so the kernel can route the rewritten destination); <code>POSTROUTING</code> is where SNAT/MASQUERADE happens (after routing, as the packet leaves).</li>
  <li><strong><code>filter</code> table</strong> — the firewall: <code>ACCEPT</code> or <code>DROP</code> in <code>INPUT</code> (for this machine), <code>FORWARD</code> (for packets routed through it) and <code>OUTPUT</code> (from this machine).</li>
  <li>A packet from the laptop to the server crosses the router as: <code>PREROUTING</code> → <code>FORWARD</code> → <code>POSTROUTING</code>. It never reaches <code>INPUT</code>, because it is not addressed to the router itself.</li>
</ul>

<h2>Worked example: build a home router with namespaces</h2>
<p>The script <code>nat-lab.sh</code> builds all three machines inside one throwaway privileged container (it uses network namespaces and veth cables, which Lessons 5–6 explain; for now treat them as machines and cables). It then runs five experiments:</p>
<pre data-cmd="Try it"><code>cd 04-nat-firewalls
docker run --rm --privileged -v "$PWD":/lab nicolaka/netshoot sh /lab/nat-lab.sh</code></pre>
<pre data-out="Real output"><code>### 1. laptop -&gt; server WITHOUT NAT
(no answer: server has no route back to 10.0.0.2)
### 2. add SNAT (masquerade) on the router
server sees you as 198.51.100.1
### 3. router's connection-tracking table (how replies find their way back)
tcp 6 119 TIME_WAIT src=10.0.0.2 dst=198.51.100.10 sport=42046 dport=9000
                    src=198.51.100.10 dst=198.51.100.1 sport=9000 dport=42046 [ASSURED]
### 4. DNAT: port-forward router:8080 -&gt; laptop:80 (what 'docker run -p' does)
hello from the laptop web server
### 5. the router's NAT rules
-A PREROUTING -i wan0 -p tcp -m tcp --dport 8080 -j DNAT --to-destination 10.0.0.2:80
-A POSTROUTING -s 10.0.0.0/24 -o wan0 -j MASQUERADE</code></pre>

<p>Read each experiment:</p>
<ol class="steps-list">
  <li><strong>Without NAT the reply is lost.</strong> The SYN <em>does</em> reach the server (routing into the lab works), but the server answers to destination <code>10.0.0.2</code> — a private address it has no route to. The reply never finds its way back, and <code>curl</code> times out.</li>
  <li><strong>Masquerade fixes the return path.</strong> The router rewrites the source of the outgoing SYN to its WAN address <code>198.51.100.1</code> (and the source port, so many inside hosts can share it). The server replies to the router, and the router translates the reply back to <code>10.0.0.2:42046</code>. The server sees only the router.</li>
  <li><strong>conntrack is the memory of NAT.</strong> The entry has two halves: the <em>original</em> direction (<code>10.0.0.2:42046 → 198.51.100.10:9000</code>) and the <em>reply</em> tuple (<code>198.51.100.10:9000 → 198.51.100.1:42046</code>). Any packet matching either half belongs to this connection and gets translated accordingly. No rule needs to be written for replies.</li>
  <li><strong>DNAT lets the outside in.</strong> A rule in <code>PREROUTING</code> rewrites packets arriving on <code>wan0</code> for port 8080 to destination <code>10.0.0.2:80</code>. The laptop's web server answers, and conntrack does the reverse translation so the outside client sees the reply coming from <code>198.51.100.1:8080</code>. That is port forwarding — and the model for Docker's <code>-p</code>.</li>
  <li><strong>Two rules do all of it.</strong> One DNAT rule in <code>PREROUTING</code> for inbound port forwarding, one MASQUERADE rule in <code>POSTROUTING</code> for outbound access. Everything else is automatic via conntrack.</li>
</ol>

<div class="callout">
  <span class="callout-tag">Why unsolicited inbound connections fail without -p</span>
  <p>NAT only lets an outside packet in if it matches an existing conntrack entry (a reply to something you sent) or a DNAT rule you configured. The internet has no route to <code>10.0.0.2</code>, and the router has no rule saying what to do with an unexpected SYN. Publishing <code>-p 8080:80</code> is adding that DNAT rule (Lesson 7 shows exactly where Docker puts it).</p>
</div>

<h2>Compare with real Docker</h2>
<p>Docker uses the very same machinery on the host. Look at the host's <code>nat</code> table:</p>
<pre data-cmd="Try it"><code>sudo iptables -t nat -S POSTROUTING</code></pre>
<pre data-out="Real output"><code>-A POSTROUTING -s 172.17.0.0/16 ! -o docker0 -j MASQUERADE</code></pre>
<p>This is exactly the router's step 2 rule: anything coming from the container subnet <code>172.17.0.0/16</code> that leaves through any interface other than <code>docker0</code> gets its source rewritten to the host's address. That is how every container on the default bridge reaches the internet. Container-to-container traffic on <code>docker0</code> is excluded — it never leaves the box, so no NAT is needed (Lesson 6). Later you will meet Docker's DNAT rules in <code>PREROUTING</code>, chains like <code>DOCKER</code> and <code>DOCKER-USER</code> in <code>FORWARD</code>, and Kubernetes' requirement that pods reach each other <em>without</em> NAT.</p>

<h2>Key takeaways</h2>
<ul class="takeaways">
  <li><strong>SNAT / masquerade</strong> rewrites the source address so private hosts can share a public IP and get replies back.</li>
  <li><strong>DNAT</strong> rewrites the destination address — port forwarding from a public port to an internal host/port.</li>
  <li><strong>conntrack</strong> remembers both halves of each translated connection, so replies are translated automatically; NAT is stateful.</li>
  <li>netfilter paths: incoming → <code>PREROUTING</code> (DNAT) → route → <code>INPUT</code> (local) or <code>FORWARD</code> → <code>POSTROUTING</code> (SNAT) → out. Local traffic starts at <code>OUTPUT</code> → <code>POSTROUTING</code>.</li>
  <li>Docker's host rule <code>-A POSTROUTING -s 172.17.0.0/16 ! -o docker0 -j MASQUERADE</code> is the same masquerade idea.</li>
</ul>

<h2>Check yourself</h2>
<details class="qa"><summary><span class="qn">Q1</span>Why can't the internet start a connection to a container that has no <code>-p</code>?</summary><div class="ans"><p>The container's IP is private (e.g. <code>172.17.0.2</code>) and the internet has no route to it. The only way in through the host is via a NAT translation, and conntrack only creates an inbound mapping as the <em>reply</em> to a connection the container started. Without a DNAT rule (created by <code>-p</code>) or a route to the container subnet, an unsolicited inbound packet has nowhere to go and is dropped — so the outside just sees a timeout.</p></div></details>
<details class="qa"><summary><span class="qn">Q2</span>Which chain would you add a rule to in order to block containers from reaching <code>10.0.0.0/8</code>?</summary><div class="ans"><p>Packets from a container to <code>10.0.0.0/8</code> are being <em>routed through</em> the host, not delivered to it, so they traverse the <code>FORWARD</code> chain of the <code>filter</code> table. A rule there (for Docker, preferably in the <code>DOCKER-USER</code> chain so Docker's own rules don't override it) dropping <code>-d 10.0.0.0/8</code> blocks it. <code>INPUT</code> would only affect traffic addressed to the host itself; <code>OUTPUT</code> only affects traffic the host originates.</p></div></details>
<details class="qa"><summary><span class="qn">Q3</span>Why does Kubernetes require that pods reach each other <em>without</em> NAT? (Think about what the server sees in step 2.)</summary><div class="ans"><p>Because NAT hides who is really calling. In step 2 the server saw every client as the router; with NAT between pods, the receiving pod would see the node's IP instead of the sender's pod IP, source ports get rewritten, and return traffic depends on per-node conntrack state. Applications that embed or report their own address, protocols with callbacks (FTP, SIP), network policies that match source pod IPs, and logs/auditing all break or become ambiguous. Kubernetes therefore requires a flat pod network: every pod has an IP that every other pod can reach directly, with its real source address preserved. NAT is reserved for external access (Services with NodePort/LoadBalancer).</p></div></details>
`,
  });
})();
