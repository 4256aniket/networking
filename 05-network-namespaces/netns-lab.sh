# Lesson 5: network namespaces. Run with:
#   docker run --rm --privileged -v "$PWD":/lab nicolaka/netshoot sh /lab/netns-lab.sh

echo "### 1. create a brand-new network namespace"
ip netns add box
ip netns list

echo "### 2. what's inside? only a loopback, and it's DOWN"
ip netns exec box ip -brief link

echo "### 3. so even 127.0.0.1 doesn't work yet"
ip netns exec box ping -c1 -W1 127.0.0.1 2>&1 | tail -1

echo "### 4. bring lo up and try again"
ip netns exec box ip link set lo up
ip netns exec box ping -c1 -W1 127.0.0.1 | grep transmitted

echo "### 5. a server listening INSIDE the namespace..."
ip netns exec box socat TCP-LISTEN:8080,fork,reuseaddr SYSTEM:'echo hi from inside box' </dev/null 2>/dev/null &
sleep 1
ip netns exec box ss -tln | grep 8080
echo "### ...is invisible from outside (same port, different stack)"
ss -tln | grep 8080 || echo "(nothing listening on 8080 out here)"
nc -w1 127.0.0.1 8080 || echo "(connection refused outside)"
ip netns exec box nc -w1 127.0.0.1 8080

echo "### 6. each namespace has its own routes and firewall too"
ip netns exec box ip route | grep . || echo "(box has an empty routing table)"
ip netns exec box iptables -S

echo "### 7. a namespace is a file; processes point at it"
ls -l /run/netns/
ls -l /proc/self/ns/net
