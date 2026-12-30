# Linux networking commands: the useful ones, with the flags you'll actually type

Learn the commands by the question they answer:

| Question | Command | Section |
|---|---|---|
| What IPs, interfaces and routes do I have? | `ip` | 1 |
| What is listening? Who is connected? | `ss`, `lsof` | 2 |
| Can I reach that machine? | `ping` | 3 |
| Where along the path does it break? | `traceroute`, `mtr` | 4 |
| What does this name resolve to? | `dig`, `getent` | 5 |
| Is that port open? | `nc` | 6 |
| Does the HTTP service work, and how fast? | `curl` | 7 |
| Is the TLS certificate right? | `openssl s_client` | 8 |
| What is really on the wire? | `tcpdump` | 9 |
| Is a firewall or NAT rule involved? | `iptables`, `nft`, `conntrack` | 10 |
| Is the link healthy or slow? | `ethtool`, `iperf3` | 11 |
| How do I reach a private port remotely? | `ssh -L` | 12 |

**Short on time?** Learn `ip`, `ss`, `dig`, `curl` and `tcpdump` first.

## Where to run these
macOS has no `ip` or `ss`, and its `ping`, `nc` and `traceroute` take different flags. Use a Linux container:
```bash
docker run --rm -it --name net --cap-add NET_ADMIN --cap-add NET_RAW nicolaka/netshoot
docker exec -it net zsh      # second terminal in the same container
```
Changes made here affect only the container. On a real Linux host, add `sudo` for `tcpdump`, firewall commands and anything that changes settings.

Example outputs marked *(sample)* are illustrative. The others were captured in this repo's lessons.

---

## 1. `ip`: interfaces, addresses, routes, neighbours

Shape: `ip [flags] OBJECT [action]`. Objects can be shortened: `ip a`, `ip r`, `ip n`.

| Flag | Meaning |
|---|---|
| `-br` | brief, one line per interface |
| `-c` | colour |
| `-4` / `-6` | only IPv4 / IPv6 |
| `-s` | statistics (bytes, errors, drops) |
| `-d` | details (veth, bridge, vxlan info) |

**Look:**
```bash
ip -br addr                  # my interfaces and IPs
ip -s link show eth0         # packet, error and drop counters
ip route                     # routing table
ip route get 1.1.1.1         # which route and source IP would be used?
ip neigh                     # ARP table: IP -> MAC
```
**Change** (temporary, gone after a reboot):
```bash
ip addr add 10.0.0.5/24 dev eth0
ip addr del 10.0.0.5/24 dev eth0
ip link set eth0 up                              # or down (this cuts your SSH!)
ip route add 10.20.0.0/16 via 172.17.0.1
```
**Run something inside another network namespace** (Lesson 5):
```bash
ip netns list
ip netns exec red ip -br addr
```
Output of `ip -br addr` and `ip route`:
```
lo               UNKNOWN        127.0.0.1/8
eth0@if6         UP             172.17.0.2/16

default via 172.17.0.1 dev eth0
172.17.0.0/16 dev eth0 proto kernel scope link src 172.17.0.2
```
Read it: `172.17.x.x` is reached directly; everything else goes through the gateway `172.17.0.1`.

> `ip route get` is the most underrated one here. It tells you what the kernel *would do*, so you don't have to work it out from the table.

## 2. `ss`: sockets (listening ports and connections)

| Flag | Meaning |
|---|---|
| `-t` / `-u` | TCP / UDP |
| `-l` | only listening sockets |
| `-a` | listening and connected |
| `-n` | numbers, don't translate ports to names |
| `-p` | show the process (root needed for other users' processes) |
| `-s` | summary counts |
| `-i` | TCP internals (RTT, retransmits) |

Memorise **`ss -tulnp`**: "TCP, UDP, listening, numeric, process".
```bash
ss -tulnp                              # everything listening
ss -tnp                                # active TCP connections
ss -tlnp 'sport = :8080'               # who owns port 8080?
ss -tn state established 'dport = :443'
ss -s                                  # totals
```
Output of `ss -tln`:
```
State  Recv-Q Send-Q Local Address:Port Peer Address:Port
LISTEN 0      5            0.0.0.0:8080      0.0.0.0:*
```
The **Local Address** is what matters:
- `0.0.0.0:8080`: reachable on all IPv4 interfaces.
- `127.0.0.1:8080`: reachable only from this machine. The classic reason a published container port doesn't work.

`lsof` answers the same port question and also works on macOS:
```bash
lsof -nP -iTCP:8080 -sTCP:LISTEN       # -n no DNS, -P numeric ports
```

## 3. `ping`: is it reachable, and how far away?

| Flag | Meaning |
|---|---|
| `-c 4` | stop after 4 packets |
| `-W 1` | wait 1 second for each reply |
| `-i 0.2` | interval between packets |
| `-I eth0` | send from this interface or source IP |
| `-s 1472` | payload size |
| `-M do` | don't allow fragmentation (for MTU tests) |

```bash
ping -c 4 1.1.1.1
ping -c 2 -W 1 172.17.0.1              # is my gateway alive?
ping -c 2 -M do -s 1472 1.1.1.1        # does a full 1500-byte packet fit?
```
Why 1472: 1500 (MTU) − 20 (IP header) − 8 (ICMP header). If small pings work but this one fails, suspect an MTU problem, which is common with VPNs and overlay networks (Lesson 11).

> A failed ping doesn't prove the host is down. Many firewalls and clouds drop ICMP. Test the real port with `nc` or `curl`.

## 4. `traceroute` and `mtr`: where does the path break?

| `traceroute` flag | Meaning |
|---|---|
| `-n` | no reverse DNS (much faster) |
| `-T -p 443` | use TCP to port 443, gets through more firewalls (root) |
| `-I` | use ICMP (root) |
| `-w 1` / `-q 1` | wait 1 second / send 1 probe per hop |
| `-m 15` | at most 15 hops |

| `mtr` flag | Meaning |
|---|---|
| `-n` | no reverse DNS |
| `-r -c 50` | send 50 rounds, then print a report |
| `-w` | wide report, don't cut hostnames |
| `-T -P 443` | TCP to port 443 |

```bash
traceroute -n -w 1 -q 1 1.1.1.1
mtr -n -r -c 50 1.1.1.1
```
`* * *` or packet loss at **one middle hop** is usually just a router that ignores probes. Loss matters when it starts at a hop and **continues to the destination**.

## 5. `dig`: DNS lookups

| Option | Meaning |
|---|---|
| `+short` | only the answer |
| `@8.8.8.8` | ask this DNS server |
| `-x IP` | reverse lookup, IP to name |
| `+trace` | follow the chain from the root servers |
| `+search` | apply the search domains in `/etc/resolv.conf` (off by default!) |
| `+noall +answer` | only the answer section, including TTL |
| `+tcp` | use TCP instead of UDP |

```bash
dig +short example.com
dig +short example.com MX              # other types: AAAA, CNAME, TXT, NS
dig @1.1.1.1 example.com               # is my resolver wrong, or the record?
dig +noall +answer example.com         # see the TTL
dig -x 1.1.1.1 +short
cat /etc/resolv.conf                   # which resolver am I using?
getent hosts example.com               # resolve the way applications do
```
`dig` talks straight to DNS and **ignores `/etc/hosts`**. `getent` follows the system's normal lookup order. If they disagree, look at `/etc/hosts` or `/etc/nsswitch.conf`.

Check `status:` in the full output:

| Status | Meaning |
|---|---|
| `NOERROR` with an answer | fine |
| `NOERROR`, no answer | name exists, but not that record type |
| `NXDOMAIN` | name doesn't exist |
| `SERVFAIL` | the resolver failed (upstream or DNSSEC problem) |

On hosts using systemd-resolved, `resolvectl status` shows the DNS servers per interface.

## 6. `nc` (netcat): test a port, or fake a server

| Flag | Meaning |
|---|---|
| `-z` | only check the port, send nothing |
| `-v` | say what happened |
| `-w 2` | time out after 2 seconds |
| `-l` | listen |
| `-k` | keep listening after a client leaves |
| `-u` | UDP |
| `-n` | no DNS |

```bash
nc -zv -w 2 db.internal 5432           # is Postgres reachable?
nc -lkv 9000                           # terminal 1: a tiny server
nc 127.0.0.1 9000                      # terminal 2: type and it appears in 1
```
Output for a closed port:
```
nc: connect to 127.0.0.1 port 9090 (tcp) failed: Connection refused
```
- **Refused**: you reached the machine, but nothing listens there (or a firewall actively rejected you).
- **Timeout**: packets are being dropped, by a firewall, bad route or dead host.

`nc -zu` is unreliable: UDP has no handshake, so "succeeded" may only mean "no error came back". Several `nc` versions exist; if a flag fails, check `nc -h`.

## 7. `curl`: test HTTP

| Flag | Meaning |
|---|---|
| `-v` | show DNS, connection, TLS and headers |
| `-I` | headers only (sends HEAD) |
| `-sS` | no progress bar, but still show errors |
| `-f` | exit with an error on HTTP 4xx/5xx (good in scripts) |
| `-L` | follow redirects |
| `-o FILE` | save the body (`-o /dev/null` discards it) |
| `-w '...'` | print status, timings and more |
| `-m 5` / `--connect-timeout 2` | limit for the total / connecting only |
| `-H 'K: V'` | add a header |
| `-X PUT` | set the method |
| `-d '...'` | send a body (switches to POST) |
| `-k` | skip certificate checks (debugging only) |
| `--resolve H:P:IP` | pretend host H is at this IP |

```bash
curl -v https://example.com
curl -fsSL -m 10 https://example.com -o page.html          # script-friendly
curl -H 'Content-Type: application/json' -d '{"a":1}' http://localhost:8080/api
curl -H 'Host: app.local' http://127.0.0.1                 # test an Ingress rule (Lesson 17)
curl --resolve app.local:443:10.0.0.5 https://app.local    # same for HTTPS; also sets SNI
```
**Where is the time going?**
```bash
curl -s -o /dev/null -w 'code=%{http_code} dns=%{time_namelookup} tcp=%{time_connect} tls=%{time_appconnect} first_byte=%{time_starttransfer} total=%{time_total}\n' https://example.com
```
*(sample)*
```
code=200 dns=0.012 tcp=0.031 tls=0.058 first_byte=0.840 total=0.842
```
Times are **cumulative** seconds. Here the jump from `tls` to `first_byte` means the network is fine and the server is slow.

Useful exit codes: `6` can't resolve, `7` can't connect, `28` timeout, `60` certificate problem.

## 8. `openssl s_client`: inspect TLS certificates

| Flag | Meaning |
|---|---|
| `-connect H:P` | where to connect |
| `-servername H` | hostname to request (SNI), needed when one IP serves many sites |
| `-showcerts` | print every certificate the server sends |

```bash
# Who is it for, who issued it, when does it expire?
openssl s_client -connect example.com:443 -servername example.com </dev/null 2>/dev/null \
  | openssl x509 -noout -subject -issuer -dates
```
`</dev/null` closes the input so the command exits instead of waiting for you to type.

## 9. `tcpdump`: see the actual packets

| Flag | Meaning |
|---|---|
| `-i eth0` / `-i any` | which interface / all of them |
| `-nn` | no name lookups for hosts or ports |
| `-c 10` | stop after 10 packets |
| `-e` | show MAC addresses |
| `-A` | print the payload as text |
| `-v` | more detail (TTL, checksums) |
| `-w f.pcap` / `-r f.pcap` | write / read a file (opens in Wireshark) |

Filters combine with `and`, `or`, `not`:
```bash
tcpdump -nn -i any port 8080
tcpdump -nn -i eth0 host 10.0.0.5 and tcp port 443
tcpdump -nn -i any port 53                                 # watch DNS
tcpdump -nne -i eth0 arp                                   # watch ARP (Lesson 2)
tcpdump -nn -i any 'tcp[tcpflags] & (tcp-syn|tcp-rst) != 0'  # attempts and refusals
tcpdump -nn -i any -w out.pcap not port 22                 # skip your own SSH
```
Output of a healthy connection (trimmed):
```
IP 10.244.2.4.47660 > 10.244.1.8.8080: Flags [S], ...      <- SYN: "can we talk?"
IP 10.244.1.8.8080 > 10.244.2.4.47660: Flags [S.], ...     <- SYN-ACK: "yes"
IP 10.244.2.4.47660 > 10.244.1.8.8080: Flags [.], ack 1    <- ACK: connected
```
| Flags | Meaning | What you're seeing |
|---|---|---|
| `[S]` repeated, no reply | SYN retries | packets dropped somewhere |
| `[S]` then `[R.]` | reset | nothing listening on the port |
| `[P.]` | data | the application is talking |
| `[F.]` | finish | normal close |

Captures can contain passwords and tokens, so be careful where you share `.pcap` files.

## 10. Firewall and NAT: `iptables`, `nft`, `conntrack`

| `iptables` flag | Meaning |
|---|---|
| `-L` | list rules |
| `-n` | numeric, no DNS |
| `-v` | packet counters and interfaces |
| `--line-numbers` | rule numbers, used for deleting |
| `-t nat` | the NAT table (default is `filter`) |
| `-S` | print rules as commands |
| `-A` / `-I` / `-D` | append / insert at the top / delete |

```bash
iptables -L -nv --line-numbers         # filter rules with hit counters
iptables -t nat -L -nv                 # NAT: Docker's published ports live here
iptables -t nat -S | grep 8080
nft list ruleset                       # nftables, the modern replacement
conntrack -L                           # connections being tracked or NATed
sysctl net.ipv4.ip_forward             # 1 = this machine forwards packets
```
Example rule, and how to undo it:
```bash
iptables -I INPUT -p tcp --dport 9000 -j DROP
iptables -D INPUT -p tcp --dport 9000 -j DROP
```
**Debugging trick:** run `iptables -L -nv`, repeat the failing request, then run it again. The rule whose `pkts` counter went up is the one your traffic hits.

On a remote server, never set a default DROP policy before allowing SSH: you'll lock yourself out. Many distros manage rules through `ufw` or `firewalld`, so make permanent changes there.

## 11. Link health and speed: `ethtool`, `iperf3`

```bash
ethtool eth0                           # speed, duplex, "Link detected"
ethtool -S eth0                        # driver counters (errors, drops)
ethtool -i eth0                        # driver name and version
```
`iperf3` measures bandwidth between two machines you control:
```bash
iperf3 -s                              # on the server
iperf3 -c SERVER_IP                    # on the client
```
| `iperf3` client flag | Meaning |
|---|---|
| `-t 10` | run for 10 seconds |
| `-P 4` | 4 parallel streams |
| `-R` | reverse: test download instead of upload |
| `-u -b 100M` | UDP at 100 Mbit/s (shows loss and jitter) |

## 12. `ssh` tunnels: reach a private port

| Flag | Meaning |
|---|---|
| `-L` | local forward: a port here leads to somewhere over there |
| `-R` | remote forward: a port there leads back to here |
| `-D 1080` | SOCKS proxy |
| `-N` | no shell, only the tunnel |
| `-J bastion` | jump through another host |

```bash
# localhost:5433 here -> db.internal:5432, as seen from the bastion
ssh -N -L 5433:db.internal:5432 user@bastion
ssh -J user@bastion user@private-host
```

---

## Putting it together: "I can't reach `app.example.com:443`"
Work upwards and stop at the first step that fails:
```bash
ip -br addr                                        # 1. do I have an IP, is the link UP?
ip route get 1.1.1.1                               # 2. do I have a route out?
ping -c 2 -W 1 "$(ip route | awk '/^default/ {print $3; exit}')"   # 3. does the gateway answer?
getent hosts app.example.com                       # 4. does the name resolve?
nc -zv -w 2 app.example.com 443                    # 5. is the port open?
curl -v -m 5 https://app.example.com               # 6. do TLS and HTTP work?
```
If step 5 fails and you control the server, check there:
```bash
ss -tlnp 'sport = :443'                            # is it listening, and on which address?
iptables -L -nv                                    # is a rule dropping it?
tcpdump -nn -i any tcp port 443                    # do the SYNs even arrive?
```

## Old commands you'll see in tutorials
| Old | Use now |
|---|---|
| `ifconfig` | `ip addr`, `ip link` |
| `route -n` | `ip route` |
| `arp -a` | `ip neigh` |
| `netstat -tulnp` | `ss -tulnp` |
| `brctl show` | `bridge link` |

## Flag patterns worth remembering
- `-n` almost always means **numeric, no DNS lookups**. If a tool seems slow, try it. (In `ssh`, `-n` means something else.)
- `-v` is **verbose** nearly everywhere.
- `-c` is often a **count** (`ping`, `tcpdump`, `mtr`), but it's colour in `ip` and client mode in `iperf3`.
- For anything else: `man ss`, or `ss --help`.

## Check yourself
1. Your app works with `curl localhost:3000` inside a container, but not through the published port. Which command do you run first, and what do you look for?
2. `nc -zv host 5432` hangs and then times out. What does that tell you that "connection refused" wouldn't?
3. `dig +short myapp` returns nothing, but `curl http://myapp` works. Give two possible reasons.
4. `tcpdump` on the server shows repeated `[S]` packets arriving and no `[S.]` going out. Is the network path *to* the server broken?

<details>
<summary>Answers</summary>

1. `ss -tlnp` inside the container. If the local address is `127.0.0.1:3000`, the app only accepts connections from inside; make it listen on `0.0.0.0`.
2. Packets are being dropped (firewall, routing or a dead host). "Refused" would mean something at that address actively answered.
3. The name is in `/etc/hosts`, which `dig` ignores; or it needs a search domain, which `dig` doesn't add without `+search`.
4. No, the SYNs arrive. Look at the server itself: most likely its firewall drops them after `tcpdump` sees them. (With nothing listening and no firewall you'd see `[R.]`.) A full accept queue or reverse-path filtering are rarer causes.

</details>
