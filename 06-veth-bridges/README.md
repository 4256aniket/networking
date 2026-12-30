# Lesson 6: veth pairs & bridges (rebuild docker0 by hand)

## Concept
- A **veth pair** is a virtual Ethernet cable: two interfaces, and whatever goes in one end comes out the other. Put one end in a namespace and the other in the host and you've connected them.
- A **Linux bridge** is a virtual **switch**. Plug many veth ends into it and all of those namespaces share one L2 network. It learns which MAC is on which port (the **FDB**, forwarding database).
- Give the bridge an IP and it becomes the **default gateway** for the namespaces. Add masquerade (Lesson 4) and they reach the outside.

That is *all* `docker0` is:
```
   ns c1 (eth0 172.30.0.2)  ns c2 (.3)  ns c3 (.4)
        │veth                │veth        │veth
   ─────┴──── mydocker0 bridge 172.30.0.1 ┴─────
                    │ MASQUERADE
                  eth0 → outside
```

## Try it
```bash
cd 06-veth-bridges
docker run --rm --privileged -v "$PWD":/lab nicolaka/netshoot sh /lab/bridge-lab.sh
```
Real output:
```
### Part A: two namespaces joined by ONE veth cable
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
--- c1 -> c2, c1 -> c3, c1 -> gateway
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
--- before NAT: c1 -> 172.17.0.1 (outside the bridge)
1 packets transmitted, 0 received, 100% packet loss, time 0ms
--- add masquerade, try again
1 packets transmitted, 1 received, 0% packet loss, time 0ms
--- same rule Docker installs for docker0:
-A POSTROUTING -s 172.30.0.0/24 ! -o mydocker0 -j MASQUERADE
```
Put c1's view next to Lesson 1's real container (`eth0@if6 172.17.0.2/16`, `default via 172.17.0.1`): identical shape. You just built what `docker run` does for networking, in about 10 commands. Read `bridge-lab.sh`: each step is one line with a comment.

## Check yourself
1. In `eth0@if6`, what is interface 6?
2. Why did the ping to `172.17.0.1` fail before masquerade? (Lesson 4, step 1.)
3. `docker network create` makes a new `br-xxxx` bridge. Using this lesson, why can't containers on two different bridges talk by default? (Hint: Lesson 8 step 3 and Lesson 7.)
