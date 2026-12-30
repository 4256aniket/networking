# Lesson 3: DNS

## Concept
DNS turns names into IPs. A lookup goes: **app → stub resolver (libc, reads `/etc/resolv.conf` and `/etc/hosts`) → DNS server → answer**.

- `/etc/hosts`: static name→IP list, checked first.
- `/etc/resolv.conf`: `nameserver` (who to ask), `search` (suffixes to try), `options ndots:N` (how many dots a name needs before it's tried "as is" first).
- Record types you'll meet: **A** (IPv4), **AAAA** (IPv6), **CNAME** (alias to another name), **SRV** (host+port, used by K8s), **PTR** (reverse).
- Answers carry a **TTL** (seconds they may be cached). `NXDOMAIN` = "this name does not exist".

In Docker: on user-defined networks every container's `nameserver` is **`127.0.0.11`**, Docker's embedded DNS. It answers container names, service names and `--network-alias`es on the networks you're attached to, and forwards everything else to the host's DNS. Kubernetes does the same with CoreDNS (lesson 16), but with `search` domains and `ndots:5`.

## Try it
```bash
docker network create l2
docker run -d --name websrv --network l2 nginx:alpine
docker run -d --name dbsrv  --network l2 --network-alias database alpine:3.20 sleep 600
docker run --rm --network l2 nicolaka/netshoot sh -c '
  grep -v "^#" /etc/resolv.conf
  echo "### dig websrv";    dig +noall +answer websrv
  echo "### alias";         dig +short database
  echo "### unknown name";  dig +noall +comments nosuchthing | grep status'
```
Real output:
```
nameserver 127.0.0.11
options timeout:2 attempts:3 ndots:0
### dig websrv
websrv.			600	IN	A	172.18.0.2        <- name, TTL, class, type, value
### alias
172.18.0.3                                        <- dbsrv, found via its alias
### unknown name
;; ->>HEADER<<- opcode: QUERY, status: NXDOMAIN
```

### Several containers, one name (poor man's load balancing)
```bash
docker network create l3
for i in 1 2 3; do docker run -d --name api$i --network l3 --network-alias api alpine:3.20 sleep 600; done
docker run --rm --network l3 nicolaka/netshoot dig +short api
```
Real output:
```
172.18.0.3
172.18.0.4
172.18.0.2
```
One name, three A records. Clients usually take the first, so this spreads load only roughly. Kubernetes Services solve this properly with one stable virtual IP (lesson 15).

### Control resolv.conf and /etc/hosts yourself
```bash
docker run --rm --network l2 --dns-search corp.example --add-host api.internal:10.9.9.9 \
  nicolaka/netshoot sh -c 'grep -v "^#" /etc/resolv.conf; getent hosts api.internal'
```
Real output:
```
nameserver 127.0.0.11
search corp.example                    <- "db" would now also be tried as "db.corp.example"
options timeout:2 attempts:3 ndots:0
10.9.9.9          api.internal  api.internal     <- came from /etc/hosts, no DNS query at all
```
Also try `docker run --rm --dns 1.1.1.1 nicolaka/netshoot dig example.com` on your machine to see a real internet lookup (internet DNS was blocked where these lessons were recorded).

Clean up: `docker rm -f websrv dbsrv api1 api2 api3; docker network rm l2 l3`

## Check yourself
1. On the default `bridge` network, `resolv.conf` has the host's DNS servers, not `127.0.0.11`. What does that explain about Lesson 8?
2. With `search corp.example` and `ndots:0`, what queries are sent for `db`?
3. Why is DNS round-robin a weak load balancer? (Hint: TTL and caching.)
