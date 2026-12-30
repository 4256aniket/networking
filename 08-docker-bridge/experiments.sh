#!/usr/bin/env sh
# Runs every Lesson 2 experiment and cleans up afterwards.
set -u
step() { printf '\n### %s\n' "$*"; }
docker rm -f a1 a2 web client pub >/dev/null 2>&1; docker network rm labnet >/dev/null 2>&1

step "1. default bridge: ping by IP, then by name"
docker run -d --name a1 alpine:3.20 sleep 3600 >/dev/null
docker run -d --name a2 alpine:3.20 sleep 3600 >/dev/null
docker exec a1 ping -c1 -W1 "$(docker inspect -f '{{.NetworkSettings.Networks.bridge.IPAddress}}' a2)"
docker exec a1 ping -c1 -W1 a2

step "2. user-defined network: DNS by name"
docker network create labnet >/dev/null
docker run -d --name web --network labnet nginx:alpine >/dev/null
docker run -d --name client --network labnet alpine:3.20 sleep 3600 >/dev/null
sleep 1
docker exec client nslookup web
docker exec client wget -qO- http://web | grep '<title>'

step "3. isolation: a1 (bridge) -> web (labnet)"
docker exec a1 ping -c1 -W1 "$(docker inspect -f '{{.NetworkSettings.Networks.labnet.IPAddress}}' web)"
step "3b. connect a1 to labnet and retry"
docker network connect labnet a1
docker exec a1 wget -qO- http://web | grep '<title>'

step "4. bridges and veth pairs on the host"
docker run --rm --network host nicolaka/netshoot bridge link

step "5. port publishing = DNAT"
docker run -d --name pub -p 8080:80 nginx:alpine >/dev/null
sleep 1
curl -s localhost:8080 | grep '<title>'
docker run --rm --privileged --network host nicolaka/netshoot iptables -t nat -S DOCKER

step "cleanup"
docker rm -f a1 a2 web client pub >/dev/null; docker network rm labnet
