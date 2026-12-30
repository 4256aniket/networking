# Lesson 10: Compose networking

## Concept
Docker Compose = Lesson 8 automated:
- Each project gets a **user-defined network** `<project>_default` (or the ones you declare as `<project>_<name>`), so **service names resolve via DNS** (Lesson 3).
- A service with `replicas: N` gets N containers; the service name returns **all** their IPs.
- `aliases` adds extra DNS names on one network. `ipv4_address` pins an IP (needs an `ipam` subnet).
- `internal: true` = a network with **no gateway/NAT**: containers on it can talk to each other but not to the outside.
- `network_mode: "service:x"` = Lesson 9's `container:` mode.
- Two Compose projects are isolated from each other unless you share an `external: true` network.

## Try it
`compose.yaml` here is a small "shop":
```
                 :8081
                   │
  [proxy] ──frontend── [api x2] ──backend (internal)── [db 10.50.0.50]
                          └── [debug] shares api's namespace
```
```bash
docker compose -p shop up -d
docker network ls | grep shop
docker compose -p shop ps
```
Real output:
```
shop_backend
shop_frontend
shop-api-1	80/tcp
shop-api-2	80/tcp
shop-db-1
shop-debug-1
shop-proxy-1	0.0.0.0:8081->80/tcp
```

### Who can see whom
```bash
docker compose -p shop exec proxy sh -c 'nslookup api; nslookup db'
docker compose -p shop exec proxy wget -qO- http://api | grep title
```
Real output (trimmed):
```
Address: 172.18.0.4        <- "api" = both replicas
Address: 172.18.0.3
** server can't find db: NXDOMAIN       <- proxy isn't on backend, so db doesn't exist for it
<title>Welcome to nginx!</title>
```

### The internal network has no way out
```bash
docker compose -p shop exec db sh -c 'nslookup api-internal; ip addr show eth0 | grep inet; ip route; wget -T2 -qO- http://example.com; ping -c1 -W1 172.17.0.1'
```
Real output:
```
Address: 10.50.0.2          <- the alias, only valid on backend
Address: 10.50.0.3
    inet 10.50.0.50/24 ...  <- the pinned address
10.50.0.0/24 dev eth0 scope link  src 10.50.0.50     <- NO default route
wget: bad address 'example.com'
ping: sendto: Network unreachable
```
Compare with any normal container's `default via ...` route (Lesson 1). `internal: true` simply doesn't give one.

### A debug sidecar
```bash
docker compose -p shop exec debug sh -c 'ip -brief addr | grep eth; ss -tln | grep :80'
```
Real output:
```
eth0@if125       UP             10.50.0.3/24     <- api's backend leg
eth1@if126       UP             172.18.0.4/16    <- api's frontend leg
LISTEN 0      511          0.0.0.0:80         0.0.0.0:*    <- api's nginx
```
One container, two networks = two veth legs (Lesson 6), one per bridge.

Clean up: `docker compose -p shop down`

## Check yourself
1. Why does `nslookup db` fail from proxy but work from api?
2. How would you let a second Compose project reach this `db`?
3. What exactly does `internal: true` remove, in terms of Lessons 4 and 6?
