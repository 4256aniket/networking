# Lesson 2: Layers, packets & ARP

## Concept
Networking is a stack of layers. Each layer wraps the one above it in its own header ("encapsulation").

| TCP/IP layer | OSI # | Addresses with | Example | Docker/K8s relevance |
|---|---|---|---|---|
| Application | 7 | URLs, hostnames | HTTP, DNS | Ingress, service names |
| Transport | 4 | **ports** | TCP, UDP | `-p 8080:80`, Service ports |
| Internet | 3 | **IP addresses** | IP, ICMP (ping) | container/pod IPs, routing |
| Link | 2 | **MAC addresses** | Ethernet, ARP | bridges, veth pairs |

- On the wire, a **frame** (L2: src/dst MAC) carries a **packet** (L3: src/dst IP) carries a **segment** (L4: src/dst port) carries your data.
- **ARP** glues L3 to L2: "who has 172.18.0.2? tell 172.18.0.3" is broadcast to everyone on the segment; the owner replies with its MAC. The answer is cached in the **neighbour table** (`ip neigh`).
- **TCP** opens a connection with the **3-way handshake**: `SYN` → `SYN-ACK` → `ACK`. UDP has no handshake.
- "L2 network" = machines that can reach each other with ARP, no router in between. A Docker bridge network is exactly one L2 segment.

## Try it

### 1. Watch ARP + ping between two containers
```bash
docker network create l2
docker run -d --name hostb --network l2 alpine:3.20 sleep 600
docker run --rm --network l2 --name hosta --cap-add NET_ADMIN nicolaka/netshoot sh -c '
  echo "### neighbour table before"; ip neigh
  tcpdump -eni eth0 -c6 "arp or icmp" 2>/dev/null & sleep 1
  ping -c2 hostb >/dev/null; sleep 1
  echo "### neighbour table after"; ip neigh'
```
Real output (trimmed to the interesting lines):
```
### neighbour table before
                              <- empty: hosta has never talked to anyone
e6:b0:..:ee:ba > ff:ff:ff:ff:ff:ff, ARP: Request who-has 172.18.0.2 tell 172.18.0.3
2a:22:..:ab:82 > e6:b0:..:ee:ba,     ARP: Reply 172.18.0.2 is-at 2a:22:2d:f8:ab:82
e6:b0:..:ee:ba > 2a:22:..:ab:82, IPv4: 172.18.0.3 > 172.18.0.2: ICMP echo request
2a:22:..:ab:82 > e6:b0:..:ee:ba, IPv4: 172.18.0.2 > 172.18.0.3: ICMP echo reply
### neighbour table after
172.18.0.2 dev eth0 lladdr 2a:22:2d:f8:ab:82 REACHABLE
```
Read it: the request goes to `ff:ff:ff:ff:ff:ff` (broadcast), the reply comes back to one MAC only. Then the real IP packets flow. `-e` made tcpdump print the L2 (MAC) header.
(You'll also see "who-has X tell X" lines: that's *gratuitous ARP*, a container announcing its own IP when it starts.)

### 2. Watch a TCP handshake + HTTP
```bash
docker run -d --name websrv --network l2 nginx:alpine
docker run --rm --network l2 --cap-add NET_ADMIN nicolaka/netshoot sh -c '
  tcpdump -nni eth0 -c10 "tcp port 80" 2>/dev/null & sleep 1
  curl -s -o /dev/null -w "HTTP %{http_code}\n" http://websrv; sleep 1'
```
Real output (trimmed):
```
172.18.0.3.48448 > 172.18.0.2.80: Flags [S],  seq 96195911            <- SYN
172.18.0.2.80 > 172.18.0.3.48448: Flags [S.], ack 96195912            <- SYN-ACK
172.18.0.3.48448 > 172.18.0.2.80: Flags [.],  ack 1                   <- ACK: connected
172.18.0.3.48448 > 172.18.0.2.80: Flags [P.], length 70: HTTP: GET / HTTP/1.1
172.18.0.2.80 > 172.18.0.3.48448: Flags [P.], length 239: HTTP: HTTP/1.1 200 OK
...
172.18.0.3.48448 > 172.18.0.2.80: Flags [F.]                          <- FIN: closing
```
The client picked a random **ephemeral port** (48448) as its source; the server answers from port 80. Every TCP connection is identified by the 4-tuple `srcIP:srcPort -> dstIP:dstPort`.

Clean up: `docker rm -f hostb websrv; docker network rm l2`

## Check yourself
1. Why is the first ARP request sent to `ff:ff:ff:ff:ff:ff`?
2. A connection to port 80 shows only `[S]` packets repeating and nothing back. What does that suggest? (Compare: a refused port answers with `[R]`.)
3. Which layer does a Docker bridge work at? Which layer does `-p 8080:80` work at?
