# Lesson 11: Multi-host: overlay (VXLAN), macvlan & ipvlan

## Concept
A bridge only spans **one host**. To put containers on different machines into **one subnet** you need either:

1. **Overlay (VXLAN)**: wrap each container frame inside a UDP packet (port **4789**) addressed to the other host. The physical network (the *underlay*) only sees host-to-host UDP. Each overlay has an ID, the **VNI**. Used by Docker Swarm overlays, Flannel, Calico (VXLAN mode), Cilium. Costs **50 bytes** of headers, so the inner MTU drops (1500 → 1450).
2. **macvlan / ipvlan**: no tunnel. Containers get addresses **directly on the physical LAN**, as if they were real machines. macvlan gives each container its own MAC; ipvlan shares the host's MAC. Gotcha: the host itself can't reach its own macvlan containers.

## Try it 1: build VXLAN by hand
`vxlan-lab.sh` makes two "hosts" joined by an underlay cable, each with a bridge + a vxlan interface + one "container":
```
ctrA 10.200.0.1 ─ br0 ─ vxlan100 ─ hostA 192.168.50.1 ════ 192.168.50.2 hostB ─ vxlan100 ─ br0 ─ ctrB 10.200.0.2
```
```bash
cd 11-overlay-macvlan
docker run --rm --privileged -v "$PWD":/lab nicolaka/netshoot sh /lab/vxlan-lab.sh
```
Real output:
```
### hostA knows nothing about 10.200.0.0/24 (no route on the underlay):
192.168.50.0/24 dev ua proto kernel scope link src 192.168.50.1
### ctrA -> ctrB across 'hosts'
1 packets transmitted, 1 received, 0% packet loss, time 0ms
### what the underlay actually carried (tcpdump on hostA's real NIC):
IP 192.168.50.1.53510 > 192.168.50.2.4789: VXLAN, flags [I] (0x08), vni 100   <- outer: host to host, UDP
IP 10.200.0.1 > 10.200.0.2: ICMP echo request, id 46, seq 1, length 64        <- inner: container to container
IP 192.168.50.2.53510 > 192.168.50.1.4789: VXLAN, flags [I] (0x08), vni 100
IP 10.200.0.2 > 10.200.0.1: ICMP echo reply, id 46, seq 1, length 64
### vxlan interface details
vxlan id 100 remote 192.168.50.2 dev ua srcport 0 0 dstport 4789
### MTU: VXLAN adds 50 bytes of headers
mtu 1500     <- underlay
mtu 1450     <- overlay
```
A packet inside a packet. The underlay routes only `192.168.50.x`; the `10.200.0.x` packets ride inside.

## Try it 2: Docker's real overlay is the same thing
Overlays need Swarm mode (one node is enough):
```bash
docker swarm init
docker network create -d overlay --attachable ovnet
docker network inspect ovnet -f '{{.Driver}} {{.Scope}} {{(index .IPAM.Config 0).Subnet}} vni={{index .Options "com.docker.network.driver.overlay.vxlanid_list"}}'
docker run -d --name ov1 --network ovnet alpine:3.20 sleep 600
docker run -d --name ov2 --network ovnet alpine:3.20 sleep 600
docker exec ov1 sh -c 'ip addr | grep -E "^[0-9]+:|inet "; ip route; ping -c1 ov2'
# peek into the hidden namespace Docker created for the overlay:
docker run --rm --privileged --pid host --network host -v /var/run/docker/netns:/netns nicolaka/netshoot \
  sh -c 'for f in /netns/1-*; do nsenter --net=$f ip -d link show type vxlan; nsenter --net=$f bridge link; done'
```
Real output (trimmed):
```
overlay swarm 10.0.1.0/24 vni=4097
149: eth0@if150: ... mtu 1450 ...        <- overlay leg (MTU 1450, like our lab)
    inet 10.0.1.2/24
151: eth1@if152: ... mtu 1500 ...        <- docker_gwbridge leg, for internet access
    inet 172.18.0.3/16
default via 172.18.0.1 dev eth1
1 packets transmitted, 1 packets received, 0% packet loss
146: vxlan0 ... vxlan id 4097 ... dstport 4789          <- same as vxlan100 in our lab
146: vxlan0: ... master br0 state forwarding
150: veth1@if149: ... mtu 1450 master br0 state forwarding    <- ov1's cable
```
Docker built **br0 + vxlan0 inside a hidden namespace**, exactly the lab's design. Clean up: `docker rm -f ov1 ov2; docker network rm ovnet; docker swarm leave --force`.

## Try it 3: macvlan (containers as real LAN machines)
Use your LAN's subnet and NIC (`ip route` shows them; e.g. `192.168.1.0/24` on `eth0`/`enp3s0`). Pick an `--ip-range` your router's DHCP doesn't hand out. (Works on Linux; not on Docker Desktop.)
```bash
docker network create -d macvlan --subnet 192.0.2.0/24 --gateway 192.0.2.1 --ip-range 192.0.2.128/25 -o parent=eth0 mvnet
docker run -d --name mv1 --network mvnet alpine:3.20 sleep 600
docker run -d --name mv2 --network mvnet alpine:3.20 sleep 600
docker exec mv1 ip addr show eth0 | grep -E "ether|inet "
docker exec mv1 ping -c1 mv2
ping -c1 192.0.2.128        # from the host itself
```
Real output:
```
    link/ether 42:45:b7:8b:29:43 ...       <- its own MAC on the physical LAN
    inet 192.0.2.128/24 ...                <- an address from the LAN's own subnet
1 packets transmitted, 1 packets received, 0% packet loss       <- container to container: fine
1 packets transmitted, 0 received, 100% packet loss             <- host to its own container: blocked
```
The kernel deliberately doesn't let macvlan children talk to their parent interface. The usual fix is a macvlan interface on the host too. `-d ipvlan` works the same way but all containers share the parent's MAC (handy when switches or Wi-Fi limit MACs per port).
Clean up: `docker rm -f mv1 mv2; docker network rm mvnet`

## Check yourself
1. Your overlay works for `ping` but large HTTP responses hang. What's the likely cause?
2. Which UDP port must be open between hosts for VXLAN?
3. When would you choose macvlan over an overlay?
