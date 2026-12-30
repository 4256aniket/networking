# Lesson 7: build 'docker run -p 8080:80' by hand. Run with:
#   docker run -d --name pubtest --privileged -v "$PWD":/lab nicolaka/netshoot sh /lab/publish-lab.sh
#   docker logs pubtest
# This container plays the role of the "host". It builds a bridge + one namespace "web"
# (172.30.0.2) running a server on port 80, then publishes it on the host's port 8080.

ip link add mydocker0 type bridge
ip addr add 172.30.0.1/24 dev mydocker0; ip link set mydocker0 up
ip netns add web
ip link add veth-web type veth peer name eth0 netns web
ip link set veth-web master mydocker0 up
ip -n web addr add 172.30.0.2/24 dev eth0
ip -n web link set eth0 up; ip -n web link set lo up
ip -n web route add default via 172.30.0.1
sysctl -qw net.ipv4.ip_forward=1
iptables -t nat -A POSTROUTING -s 172.30.0.0/24 ! -o mydocker0 -j MASQUERADE
ip netns exec web socat TCP-LISTEN:80,fork,reuseaddr SYSTEM:'echo hello from the web namespace' </dev/null 2>/dev/null &
sleep 1

HOSTIP=$(ip -4 -o addr show eth0 | awk '{print $4}' | cut -d/ -f1)
echo "### host IP is $HOSTIP; the server is only reachable inside: 172.30.0.2:80"

echo "### 1. publish: DNAT traffic arriving for port 8080 -> 172.30.0.2:80"
iptables -t nat -N MYDOCKER
iptables -t nat -A PREROUTING -m addrtype --dst-type LOCAL -j MYDOCKER
iptables -t nat -A MYDOCKER ! -i mydocker0 -p tcp --dport 8080 -j DNAT --to-destination 172.30.0.2:80
iptables -t nat -S MYDOCKER

echo "### 2. the same 'host' calling its own localhost:8080 does NOT go through PREROUTING..."
nc -w1 127.0.0.1 8080 || echo "(refused: locally generated packets skip PREROUTING)"
echo "### ...so add the rule in OUTPUT too (Docker does this, or runs docker-proxy)"
iptables -t nat -A OUTPUT -m addrtype --dst-type LOCAL -j MYDOCKER
sysctl -qw net.ipv4.conf.all.route_localnet=1
iptables -t nat -A POSTROUTING -s 127.0.0.0/8 -o mydocker0 -j MASQUERADE
nc -w1 127.0.0.1 8080

echo "### 3. now waiting: from ANOTHER container run:  nc -w1 $HOSTIP 8080"
sleep 600
