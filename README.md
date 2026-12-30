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

# animated-guide
# Packet Path — Networking for Docker & Kubernetes, animated

A self-contained, offline interactive guide to the 19-lesson networking course in this repository.
Every lesson has a custom animated SVG scene, a detailed explanation, worked examples with real
commands and output, key takeaways, and self-check questions.

## Open it

No server or install step is needed — open the file directly in a browser:

```sh
open animated-guide/index.html        # macOS
xdg-open animated-guide/index.html    # Linux
```

(or double-click `animated-guide/index.html`). Everything is local: no CDNs, no fonts or scripts
fetched from the network, no build step. It also works from `file://` on a phone-sized viewport.

## Using the guide

- **Lessons** — pick any of the 19 lessons in the left sidebar (grouped into Parts A–D). On narrow
  screens the outline hides behind the **☰ Lessons** button.
- **Animation** — each scene is split into short steps that play automatically. Use the on-card
  controls or the keyboard:
  - `Space` — play / pause
  - `←` / `→` — previous / next step
  - `R` — restart the animation
  - Click a step dot to jump straight to that step; the **Speed** menu changes playback speed.
- **Progress** — visited lessons are remembered in `localStorage` in your browser (nothing leaves
  the machine). Clear site data for this page to reset it.
- **Copy buttons** on command blocks copy the exact command lines; output blocks are styled
  separately so real output is never confused with something to run.
- **Check yourself** — click each question to reveal the answer.

## Lesson map

| Part | Lessons | Theme |
|---|---|---|
| A · Fundamentals | 01–04 | IPs, subnets, routes, ports; layers, packets, ARP; DNS; NAT & firewalls |
| B · Linux building blocks | 05–07 | Network namespaces; veth pairs & bridges; publishing a port with iptables |
| C · Docker networking | 08–11 | Bridge networks; network modes; Compose; multi-host overlays, macvlan & ipvlan |
| D · Kubernetes networking | 12–19 | Network model; Pods & pause; CNI; Services & kube-proxy; CoreDNS; Ingress & Gateway API; NetworkPolicy; debugging toolkit |

The explanations, commands and outputs are derived from the lesson READMEs and lab files in the
parent directory (`01-ip-addresses/` … `19-debugging/`). Those original files are untouched.

## Files

```
animated-guide/
├── index.html          page shell (classic scripts, works from file://)
├── css/style.css       design system, SVG tokens, responsive layout
├── js/
│   ├── engine.js       tiny deterministic step-based SVG animation engine
│   ├── content-a.js    Lessons 1–4  prose, examples, Q&A
│   ├── content-b.js    Lessons 5–7
│   ├── content-c.js    Lessons 8–11
│   ├── content-d.js    Lessons 12–19
│   ├── scenes-a.js     Lessons 1–4  animated scenes
│   ├── scenes-b.js     Lessons 5–7
│   ├── scenes-c.js     Lessons 8–11
│   ├── scenes-d.js     Lessons 12–19
│   └── app.js          shell, routing, post-processing, keyboard shortcuts
└── README.md
```

Each scene builds a `Stage` (a 1000×560 SVG) with nodes, zones, links, panels, chips and packets,
then registers steps (`init` sets state for a step, `update(p)` interpolates animation progress).
No external libraries are used.
