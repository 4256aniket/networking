# Lesson 7: Rebuild `-p 8080:80` with iptables, then read Docker's real rules

## Concept
`docker run -p 8080:80` = "packets arriving at the host on TCP 8080: DNAT them to `containerIP:80`" (Lesson 4), plus:
- the same rule in the **OUTPUT** chain, because traffic the host sends to itself never passes PREROUTING,
- a **filter** rule to ACCEPT forwarded traffic to that container port (everything else into the bridge is dropped),
- **docker-proxy**, a small userspace process listening on 8080, which handles cases iptables can't (like `localhost` on some setups).

## Try it: publish a namespace by hand
`publish-lab.sh` makes the lab container play the "host": a bridge, one namespace `web` (172.30.0.2) serving on port 80, then the publish rules.
```bash
cd 07-iptables-port-publishing
docker run -d --name pubtest --privileged -v "$PWD":/lab nicolaka/netshoot sh /lab/publish-lab.sh
sleep 3; docker logs pubtest
docker run --rm nicolaka/netshoot nc -w1 $(docker inspect -f '{{.NetworkSettings.Networks.bridge.IPAddress}}' pubtest) 8080
docker rm -f pubtest
```

Real output:
```
### host IP is 172.17.0.2; the server is only reachable inside: 172.30.0.2:80
### 1. publish: DNAT traffic arriving for port 8080 -> 172.30.0.2:80
-N MYDOCKER
-A MYDOCKER ! -i mydocker0 -p tcp -m tcp --dport 8080 -j DNAT --to-destination 172.30.0.2:80
### 2. the same 'host' calling its own localhost:8080 does NOT go through PREROUTING...
(refused: locally generated packets skip PREROUTING)
### ...so add the rule in OUTPUT too (Docker does this, or runs docker-proxy)
hello from the web namespace
### 3. now waiting: from ANOTHER container run:  nc -w1 172.17.0.2 8080
```
and from the other container:
```
hello from the web namespace
```

## Read Docker's real rules
```bash
docker run -d --name pub -p 8080:80 nginx:alpine
docker run --rm --privileged --network host --pid host nicolaka/netshoot sh -c '
  iptables -t nat -S; iptables -S | grep DOCKER; iptables -t raw -S; ps -eo pid,args | grep [d]ocker-proxy'
docker rm -f pub
```
Real output (Docker 29, trimmed and annotated):
```
# nat: the same shape as our lab
-A PREROUTING -m addrtype --dst-type LOCAL -j DOCKER
-A OUTPUT ! -d 127.0.0.0/8 -m addrtype --dst-type LOCAL -j DOCKER
-A POSTROUTING -s 172.17.0.0/16 ! -o docker0 -j MASQUERADE                  <- Lesson 4/6
-A DOCKER ! -i docker0 -p tcp -m tcp --dport 8080 -j DNAT --to-destination 172.17.0.2:80

# filter: the firewall for traffic forwarded into the bridge
-A FORWARD -j DOCKER-USER                       <- YOUR rules go here; Docker never touches it
-A FORWARD -j DOCKER-FORWARD
-A DOCKER-CT -o docker0 -m conntrack --ctstate RELATED,ESTABLISHED -j ACCEPT   <- replies OK
-A DOCKER -d 172.17.0.2/32 ! -i docker0 -o docker0 -p tcp --dport 80 -j ACCEPT  <- the published port
-A DOCKER ! -i docker0 -o docker0 -j DROP                                       <- everything else
-A DOCKER-FORWARD -i docker0 -j ACCEPT          <- containers may go out

# raw: anti-spoofing. Only packets arriving via docker0 may be addressed to a container IP
-A PREROUTING -d 172.17.0.2/32 ! -i docker0 -j DROP

# userspace proxy, one per published port
/usr/bin/docker-proxy -proto tcp -host-ip 0.0.0.0 -host-port 8080 -container-ip 172.17.0.2 -container-port 80
```
Things to notice:
- Containers without `-p` are protected by the `DROP` in the `DOCKER` chain, not by NAT alone.
- That `raw` rule is real-world knowledge: while preparing Lesson 4, a "router" built from two Docker containers failed. The host dropped packets because they were addressed to a container IP but arrived on another bridge. That's why the NAT lab uses namespaces inside one container.
- Kubernetes kube-proxy does the same DNAT trick for Services (Lesson 15), with chains named `KUBE-SERVICES`, `KUBE-SVC-*` and `KUBE-SEP-*`.
- Newer Docker can use nftables instead (`sudo nft list ruleset`); the logic is the same.

## Check yourself
1. Where would you add a rule so that only `203.0.113.0/24` can reach published ports?
2. Why is `-p 127.0.0.1:8080:80` safer than `-p 8080:80` on a server?
3. Name the four things Docker sets up for one `-p`.
