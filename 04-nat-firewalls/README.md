# Lesson 4: NAT & firewalls

## Concept
**NAT (Network Address Translation)** rewrites addresses in packets as they pass through a router.
- **SNAT / masquerade** rewrites the **source**: private `10.0.0.2` leaves as the router's public IP. This is how your laptop (and every Docker container) reaches the internet.
- **DNAT** rewrites the **destination**: "traffic to router:8080 really goes to 10.0.0.2:80". This is **port forwarding**, and it is exactly what `docker run -p` does.
- **conntrack** (connection tracking) remembers each translated connection so replies are translated back automatically.

On Linux this all lives in **netfilter**, configured with `iptables` (or its successor `nftables`). Rules sit in **tables** and **chains**:

```
packet in ─► PREROUTING ──► routing decision ─┬─► INPUT ─► local process
             (nat: DNAT)                       └─► FORWARD ─► POSTROUTING ─► packet out
                                                  (filter)    (nat: SNAT/MASQUERADE)
local process ─► OUTPUT ─► POSTROUTING ─► out
```
- `nat` table: change addresses (PREROUTING = DNAT, POSTROUTING = SNAT).
- `filter` table: ACCEPT or DROP (INPUT, FORWARD, OUTPUT). This is the firewall.

## Try it: build a home router
`nat-lab.sh` builds three tiny machines inside one throwaway container:
```
laptop 10.0.0.2 ── lan ── router (10.0.0.1 | 198.51.100.1) ── wan ── server 198.51.100.10
```
(It uses network namespaces and veth cables; Lessons 5 and 6 explain those. Treat them as machines and cables for now.)
```bash
cd 04-nat-firewalls
docker run --rm --privileged -v "$PWD":/lab nicolaka/netshoot sh /lab/nat-lab.sh
```
Real output:
```
### 1. laptop -> server WITHOUT NAT
(no answer: server has no route back to 10.0.0.2)
### 2. add SNAT (masquerade) on the router
server sees you as 198.51.100.1
### 3. router's connection-tracking table (how replies find their way back)
tcp 6 119 TIME_WAIT src=10.0.0.2 dst=198.51.100.10 sport=42046 dport=9000
                    src=198.51.100.10 dst=198.51.100.1 sport=9000 dport=42046 [ASSURED]
### 4. DNAT: port-forward router:8080 -> laptop:80 (what 'docker run -p' does)
hello from the laptop web server
### 5. the router's NAT rules
-A PREROUTING -i wan0 -p tcp -m tcp --dport 8080 -j DNAT --to-destination 10.0.0.2:80
-A POSTROUTING -s 10.0.0.0/24 -o wan0 -j MASQUERADE
```
Read it:
1. Without NAT the SYN reaches the server, but the server answers to `10.0.0.2`, a private address it has no route to. The reply is lost.
2. With masquerade the server sees the router's address and replies there.
3. The conntrack entry has two halves: the original direction and the expected reply. That's how the router knows reply packets to port 42046 belong to the laptop.
4. DNAT lets the outside reach an inside server on a port of your choosing.

## Compare with real Docker
On any Docker host: `sudo iptables -t nat -S POSTROUTING`. You'll find:
```
-A POSTROUTING -s 172.17.0.0/16 ! -o docker0 -j MASQUERADE
```
The same rule as step 2: anything from the container subnet leaving through a non-docker interface gets the host's IP.

## Check yourself
1. Why can't the internet start a connection to a container that has no `-p`?
2. Which chain would you add a rule to, to block containers from reaching `10.0.0.0/8`?
3. Why does Kubernetes require that pods reach each other *without* NAT? (Think about what the server sees in step 2.)
