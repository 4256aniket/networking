# Lesson 4 NAT lab. Run with:
#   docker run --rm --privileged -v "$PWD":/lab nicolaka/netshoot sh /lab/nat-lab.sh
# Builds   laptop (10.0.0.2) --lan-- router --wan-- server (198.51.100.10)
# inside one throwaway container. Lesson 5-6 explain the ip netns/veth plumbing.

for n in laptop router server; do ip netns add $n; done
ip link add lan0 type veth peer name lan1      # cable laptop <-> router
ip link add wan0 type veth peer name wan1      # cable router <-> server
ip link set lan0 netns laptop; ip link set lan1 netns router
ip link set wan0 netns router; ip link set wan1 netns server
ip -n laptop addr add 10.0.0.2/24 dev lan0
ip -n router addr add 10.0.0.1/24 dev lan1
ip -n router addr add 198.51.100.1/24 dev wan0
ip -n server addr add 198.51.100.10/24 dev wan1
for n in laptop router server; do ip -n $n link set lo up; done
ip -n laptop link set lan0 up; ip -n router link set lan1 up
ip -n router link set wan0 up; ip -n server link set wan1 up
ip -n laptop route add default via 10.0.0.1      # laptop's gateway = router
ip netns exec router sysctl -qw net.ipv4.ip_forward=1
# The server only knows its own /24, like a real internet host knows nothing about your 10.x LAN.
ip netns exec server socat TCP-LISTEN:9000,fork,reuseaddr SYSTEM:'echo server sees you as $SOCAT_PEERADDR' </dev/null 2>/dev/null &
sleep 1

echo "### 1. laptop -> server WITHOUT NAT"
ip netns exec laptop nc -w2 198.51.100.10 9000 || echo "(no answer: server has no route back to 10.0.0.2)"

echo "### 2. add SNAT (masquerade) on the router"
ip netns exec router iptables -t nat -A POSTROUTING -s 10.0.0.0/24 -o wan0 -j MASQUERADE
ip netns exec laptop nc -w2 198.51.100.10 9000

echo "### 3. router's connection-tracking table (how replies find their way back)"
ip netns exec router conntrack -L -p tcp 2>/dev/null | grep 9000 | head -2

echo "### 4. DNAT: port-forward router:8080 -> laptop:80 (what 'docker run -p' does)"
ip netns exec laptop socat TCP-LISTEN:80,fork,reuseaddr SYSTEM:'echo hello from the laptop web server' </dev/null 2>/dev/null &
sleep 1
ip netns exec router iptables -t nat -A PREROUTING -i wan0 -p tcp --dport 8080 -j DNAT --to-destination 10.0.0.2:80
ip netns exec server nc -w2 198.51.100.1 8080

echo "### 5. the router's NAT rules"
ip netns exec router iptables -t nat -S | grep -E 'MASQ|DNAT'
