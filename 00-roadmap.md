# Networking for Docker & Kubernetes: Roadmap

Each lesson is one short file plus experiments you run in containers.
Tools used everywhere: `alpine` (tiny) and `nicolaka/netshoot` (a container full of network tools: ip, ss, dig, tcpdump, curl, nc, socat).

## Part A: Fundamentals (the "why")
1. **IP, subnets, routes, ports** ✅ `01-fundamentals/`
2. **Layers (OSI vs TCP/IP), packets & frames, ARP**: watch them with `tcpdump` ✅ `02-layers-packets-arp/`
3. **DNS**: resolvers, records, `/etc/resolv.conf`, search domains, `ndots` ✅ `03-dns/`
4. **NAT & firewalls**: SNAT/masquerade, DNAT (port forwarding), iptables/nftables ✅ `04-nat-firewalls/`

## Part B: Linux building blocks (what containers really are)
5. **Network namespaces**: build an isolated "container" network by hand with `ip netns` ✅ `05-network-namespaces/`
6. **veth pairs & Linux bridges**: wire namespaces together, recreate `docker0` manually ✅ `06-veth-bridges/`
7. **iptables for containers**: reproduce `-p 8080:80` by hand, read Docker's real rules ✅ `07-iptables-port-publishing/`

## Part C: Docker networking
8. **Bridge networks** (default vs user-defined, embedded DNS, isolation, port publishing) ✅ `08-docker-bridge/`
9. **host, none, container:<id> modes**: sharing a namespace (the "pod" idea) ✅ `09-docker-network-modes/`
10. **Compose networking**: multiple networks, aliases, internal networks ✅ `10-compose-networking/`
11. **Multi-host: overlay & macvlan/ipvlan**: VXLAN under the hood ✅ `11-overlay-macvlan/`

## Part D: Kubernetes networking (run locally with `kind`)
Set up the cluster first: `k8s-setup/README.md`.
12. **The K8s network model**: every pod gets an IP, pods talk without NAT ✅ `12-k8s-network-model/`
13. **Pods**: the pause container and shared namespaces ✅ `13-pods/`
14. **CNI plugins**: what kindnet/Calico/Cilium actually configure ✅ `14-cni/`
15. **Services**: ClusterIP, NodePort, LoadBalancer; kube-proxy's iptables rules ✅ `15-services/`
16. **CoreDNS**: `svc.cluster.local`, why `ndots:5` matters ✅ `16-coredns/`
17. **Ingress & Gateway API**: L7 routing into the cluster ✅ `17-ingress/`
18. **NetworkPolicy**: firewalling pods ✅ `18-network-policy/`
19. **Debugging toolkit**: `kubectl debug`, ephemeral netshoot containers, tcpdump in pods ✅ `19-debugging/`

Folder numbers match lesson numbers. Labs in lessons 4–7 run inside one `--privileged` throwaway container, so nothing on your machine changes.

## How to use these files
- Read the "Concept" section (2–3 min).
- Run the commands in "Try it". Compare with the "Real output" captured when the lesson was written.
- Answer the "Check yourself" questions before moving on.
