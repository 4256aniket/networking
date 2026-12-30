# Lesson 1: IP addresses, subnets, routes & ports

## Concept
- **IP address** = where a machine (or container) lives on a network. `172.17.0.2`
- **Subnet (CIDR)** = which addresses are "local neighbours". `/16` means the first 16 bits are the network part:
  `172.17.0.2/16` → network `172.17.0.0`, neighbours `172.17.0.1 – 172.17.255.254` (65,534 hosts).
  `/24` would give 254 hosts (`172.17.0.1 – 172.17.0.254`).
- **Route table** = "to reach X, send via Y". Local subnet → send directly. Everything else → the **default gateway**.
- **Port** = which program on that IP gets the traffic. IP picks the machine, port picks the process.
  A program **listens** on `IP:port`; `0.0.0.0:8080` means "all my interfaces".
- **Loopback** `127.0.0.1` = the machine talking to itself. Inside a container, it is *that container only*.

Key Docker fact: every container gets its **own** network stack (own interfaces, IPs, routes, ports). That's why two containers can both listen on port 80.

## Try it

### 1. Look at a container's network identity
```bash
docker run --rm nicolaka/netshoot sh -c 'ip -brief addr; echo ---; ip route'
```
Real output:
```
lo               UNKNOWN        127.0.0.1/8
eth0@if6         UP             172.17.0.2/16
---
default via 172.17.0.1 dev eth0
172.17.0.0/16 dev eth0 proto kernel scope link src 172.17.0.2
```
Read it: the container has `lo` + `eth0`. It owns `172.17.0.2` in a `/16`. Anything in `172.17.0.0/16` is reached directly on `eth0`; everything else goes to gateway `172.17.0.1` (that's the host's `docker0` bridge, see Lessons 6 and 8).
`eth0@if6` hints that eth0 is one end of a **veth pair** whose other end is interface #6 on the host.

### 2. Ports: listen and connect
```bash
docker run --rm nicolaka/netshoot sh -c '
  socat TCP-LISTEN:8080,fork,reuseaddr SYSTEM:"echo hello-from-port-8080" &
  sleep 1
  echo "### listening sockets"; ss -tln
  echo "### connect to 8080";  nc -w1 127.0.0.1 8080
  echo "### connect to 9090";  nc -zv -w1 127.0.0.1 9090'
```
Real output:
```
### listening sockets
State  Recv-Q Send-Q Local Address:Port Peer Address:Port
LISTEN 0      5            0.0.0.0:8080      0.0.0.0:*
### connect to 8080
hello-from-port-8080
### connect to 9090
nc: connect to 127.0.0.1 port 9090 (tcp) failed: Connection refused
```
"Connection refused" = the IP was reachable but **nothing listens on that port** (the kernel replied with a TCP RST). Compare with a *timeout*, which usually means the packet never arrived or a firewall dropped it. Learning to tell these two apart is half of network debugging.

### 3. Who resolves names? (preview of DNS)
```bash
docker run --rm nicolaka/netshoot cat /etc/resolv.conf
```
On the default network the container simply copies the host's DNS servers. In Lessons 3 and 8 you'll see this change to `127.0.0.11` (Docker's built-in DNS).

## Subnet math cheat sheet
| CIDR | Mask | Hosts |
|------|------|-------|
| /8   | 255.0.0.0 | 16,777,214 |
| /16  | 255.255.0.0 | 65,534 |
| /24  | 255.255.255.0 | 254 |
| /30  | 255.255.255.252 | 2 |
Private ranges (never on the public internet): `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`. Docker and Kubernetes pick from these.

## Check yourself
1. Is `172.17.5.9` on the same subnet as `172.17.0.2/16`? What about `/24`?
2. A container gets "connection refused" on port 5432. Is the network broken?
3. Why can 10 containers all listen on port 80 without conflict?
