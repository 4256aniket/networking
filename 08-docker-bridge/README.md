# Lesson 8: Docker bridge networks

## Concept
(Lessons 5–7 built all of this by hand. Here we use Docker's version.)

A **bridge** is a virtual network switch inside the Linux host. Docker:
1. creates a bridge (`docker0` for the default network, `br-<id>` for each network you create),
2. for each container, creates a **veth pair** (a virtual cable): one end becomes the container's `eth0`, the other end plugs into the bridge,
3. gives the bridge an IP (the gateway, e.g. `172.17.0.1`) and NATs outgoing traffic to the internet,
4. for `-p HOST:CONTAINER`, adds a **DNAT** rule so traffic to the host port is forwarded to the container.

```
   container a1          container a2
   eth0 172.17.0.2       eth0 172.17.0.3
       │ (veth)              │ (veth)
  ─────┴────── docker0 (172.17.0.1) ──────┴─────   host
                      │  NAT (masquerade)
                    host eth0 → internet
```

**Default bridge vs user-defined bridge** (the #1 Docker networking gotcha):
| | default `bridge` | user-defined (`docker network create`) |
|---|---|---|
| Reach others by IP | yes | yes |
| Reach others by **name** | **no** | yes (embedded DNS at `127.0.0.11`) |
| Isolated from other networks | – | yes |
Compose always creates a user-defined network, which is why service names "just work" there.

## Try it
Run `sh experiments.sh` or step through the commands below.

### 1. Default bridge: IP works, names don't
```bash
docker run -d --name a1 alpine:3.20 sleep 3600
docker run -d --name a2 alpine:3.20 sleep 3600
docker exec a1 ping -c1 $(docker inspect -f '{{.NetworkSettings.Networks.bridge.IPAddress}}' a2)
docker exec a1 ping -c1 a2
```
Real output:
```
64 bytes from 172.17.0.3: seq=0 ttl=64 time=0.122 ms
1 packets transmitted, 1 packets received, 0% packet loss
ping: bad address 'a2'
```

### 2. User-defined network: DNS by container name
```bash
docker network create labnet
docker run -d --name web    --network labnet nginx:alpine
docker run -d --name client --network labnet alpine:3.20 sleep 3600
docker exec client cat /etc/resolv.conf
docker exec client nslookup web
docker exec client wget -qO- http://web | head -4
```
Real output:
```
nameserver 127.0.0.11          <- Docker's embedded DNS server
...
Name:	web
Address: 172.18.0.2            <- new network = new subnet 172.18.0.0/16
...
<title>Welcome to nginx!</title>
```

### 3. Isolation between networks
```bash
docker exec a1 ping -c1 -W1 $(docker inspect -f '{{.NetworkSettings.Networks.labnet.IPAddress}}' web)
```
Real output:
```
1 packets transmitted, 0 packets received, 100% packet loss
```
`a1` (on `bridge`) cannot reach `web` (on `labnet`): Docker installs firewall rules that drop traffic between different bridges. Fix: attach the container to both networks.
```bash
docker network connect labnet a1
docker exec a1 wget -qO- http://web | grep title      # -> <title>Welcome to nginx!</title>
```

### 4. See the bridges and veth cables on the host
```bash
docker run --rm --network host nicolaka/netshoot bridge link
```
Real output (trimmed):
```
14: veth5c1e54a@ifb0: ... master docker0 state forwarding
15: veth6e10b89@ifb0: ... master docker0 state forwarding
17: vethf88a638@ifb0: ... master br-812d6711e2f5 state forwarding
18: veth9dfd4df@ifb0: ... master br-812d6711e2f5 state forwarding
```
One veth per container, each plugged ("master") into its network's bridge. `br-812d6711e2f5` is `labnet` (its ID starts with `812d6711e2f5`).

### 5. Port publishing is just NAT
```bash
docker run -d --name pub -p 8080:80 nginx:alpine
curl -s localhost:8080 | grep title
sudo iptables -t nat -S DOCKER        # or: sudo nft list ruleset | grep dnat
```
Real output:
```
<title>Welcome to nginx!</title>
-A DOCKER ! -i docker0 -p tcp -m tcp --dport 8080 -j DNAT --to-destination 172.17.0.4:80
```
"Packets arriving on host port 8080 (not from docker0 itself): rewrite the destination to 172.17.0.4:80." That one rule is all `-p` does.
> On Docker Desktop (Mac/Windows) these commands run inside Docker's hidden Linux VM, so run step 5's iptables via `docker run --rm --privileged --network host nicolaka/netshoot iptables -t nat -S DOCKER`.

### Same idea with Compose: two networks
`compose.yaml` here puts `client` on `frontend`, `db` on `backend`, and `web` on both.
```bash
docker compose up -d
docker compose exec client wget -qO- http://web | grep title   # works (shared frontend)
docker compose exec client ping -c1 -W1 db                       # fails: not on backend
docker compose exec web ping -c1 -W1 db                          # works (shared backend)
docker compose down
```
Real output:
```
<title>Welcome to nginx!</title>
ping: bad address 'db'
64 bytes from 172.18.0.3: seq=0 ttl=64 time=0.062 ms
```
Notice `client` doesn't even get a DNS answer for `db`: Docker's DNS only knows names on networks you're attached to. This is the classic way to keep a database off the public-facing tier.

### Clean up
```bash
docker rm -f a1 a2 web client pub; docker network rm labnet
```

## Check yourself
1. Why does `ping a2` fail on the default bridge but `ping web` works on `labnet`?
2. What is the other end of a container's `eth0`?
3. If you publish `-p 8080:80` twice for two containers, what happens and why?
4. Two Compose projects both have a service called `db`. Can they see each other? Why not?
