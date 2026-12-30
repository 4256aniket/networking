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
