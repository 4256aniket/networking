# Lesson 9: Network modes: bridge, host, none, container:<name>

## Concept
`docker run --network <mode>` decides **which network namespace** (Lesson 5) the container gets:

| Mode | Namespace | Use it for |
|---|---|---|
| `bridge` (default) / user network | its own, wired to a bridge (Lessons 6–8) | almost everything |
| `host` | **the host's own** namespace: no isolation, no NAT, `-p` ignored | max performance, tools that must see host interfaces |
| `none` | its own, with only `lo` | fully offline jobs, security |
| `container:<name>` | **another container's** namespace, shared | sidecars and debugging. **This is exactly what a Kubernetes pod is.** |

## Try it

### none: an island
```bash
docker run --rm --network none nicolaka/netshoot sh -c 'ip -brief addr; ip route; ping -c1 -W1 172.17.0.1'
```
Real output:
```
lo               UNKNOWN        127.0.0.1/8
ping: connect: Network unreachable          <- no eth0, no routes at all
```

### host: no namespace of its own
```bash
docker run --rm --network host nicolaka/netshoot ip -brief addr
docker run -d --name hweb --network host nginx:alpine       # listens on the HOST's port 80
curl -s localhost:80 | grep title
docker run --rm --network host nginx:alpine                 # a second one on port 80?
docker run --rm --network host -p 9999:80 alpine:3.20 true
docker rm -f hweb
```
Real output:
```
lo               UNKNOWN        127.0.0.1/8
eth0             UP             192.0.2.2/24          <- the host's real NIC
docker0          DOWN           172.17.0.1/16         <- the host's bridge
<title>Welcome to nginx!</title>
[emerg] bind() to 0.0.0.0:80 failed (98: Address in use)     <- shared port space = conflicts
WARNING: Published ports are discarded when using host network mode
```
Compare with Lesson 1, Q3: in host mode two containers *can't* both use port 80.
> Docker Desktop (Mac/Windows): "host" is the hidden Linux VM, not your laptop.

### container:<name>: share another container's namespace
```bash
docker run -d --name app nginx:alpine
docker run --rm --network container:app nicolaka/netshoot sh -c 'ip -brief addr; ss -tln; curl -s localhost | grep title'
docker rm -f app
```
Real output:
```
lo               UNKNOWN        127.0.0.1/8
eth0@if118       UP             172.17.0.2/16           <- app's IP, app's interface
LISTEN 0      511          0.0.0.0:80        0.0.0.0:*  <- app's nginx socket
<title>Welcome to nginx!</title>                         <- reached via localhost!
```
The netshoot container has its own filesystem and processes but **the same IP, ports and localhost** as `app`. That is the Kubernetes pod model (Lesson 13): containers in one pod talk over `localhost` and must not use the same port.

## Check yourself
1. Why are published ports ignored in host mode?
2. Your app container has no `curl` or `tcpdump`. How do you debug its network without rebuilding it?
3. Two containers share a namespace via `container:`. One listens on 8080. Can the other also listen on 8080?
