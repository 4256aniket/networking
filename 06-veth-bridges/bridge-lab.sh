# Lesson 6: veth pairs and a bridge, i.e. docker0 rebuilt by hand. Run with:
#   docker run --rm --privileged -v "$PWD":/lab nicolaka/netshoot sh /lab/bridge-lab.sh

echo "### Part A: two namespaces joined by ONE veth cable"
ip netns add red; ip netns add blue
ip link add veth-red type veth peer name veth-blue     # a cable with two ends
ip link set veth-red netns red; ip link set veth-blue netns blue
ip -n red  addr add 10.1.1.1/24 dev veth-red
ip -n blue addr add 10.1.1.2/24 dev veth-blue
ip -n red link set veth-red up; ip -n blue link set veth-blue up
ip -n red -brief addr show veth-red
ip netns exec red ping -c1 -W1 10.1.1.2 | grep transmitted
echo "(a cable only joins two ends; for 3+ we need a switch = bridge)"
ip netns del red; ip netns del blue

echo
echo "### Part B: a bridge 'mydocker0' with three 'containers'"
ip link add mydocker0 type bridge
ip addr add 172.30.0.1/24 dev mydocker0          # bridge IP = containers' gateway
ip link set mydocker0 up
i=2
for c in c1 c2 c3; do
  ip netns add $c
  ip link add veth-$c type veth peer name eth0 netns $c   # container end is called eth0
  ip link set veth-$c master mydocker0 up                 # host end plugs into the bridge
  ip -n $c addr add 172.30.0.$i/24 dev eth0
  ip -n $c link set eth0 up; ip -n $c link set lo up
  ip -n $c route add default via 172.30.0.1
  i=$((i+1))
done

echo "--- c1's view (compare with Lesson 1's container output)"
ip -n c1 -brief addr; ip -n c1 route
echo "--- the bridge's ports (compare with 'bridge link' in Lesson 8)"
bridge link
echo "--- c1 -> c2, c1 -> c3, c1 -> gateway"
for ip in 172.30.0.3 172.30.0.4 172.30.0.1; do ip netns exec c1 ping -c1 -W1 $ip | grep transmitted; done
echo "--- the bridge learned which MAC lives on which port (like a real switch)"
bridge fdb show br mydocker0 | grep -v permanent
echo "--- and c1 learned its neighbours' MACs via ARP (Lesson 2)"
ip -n c1 neigh

echo
echo "### Part C: let the 'containers' reach the outside world"
sysctl -qw net.ipv4.ip_forward=1
GW=$(ip route | awk '/default/ {print $3}')
echo "--- before NAT: c1 -> $GW (outside the bridge)"
ip netns exec c1 ping -c1 -W1 "$GW" | grep transmitted
echo "--- add masquerade, try again"
iptables -t nat -A POSTROUTING -s 172.30.0.0/24 ! -o mydocker0 -j MASQUERADE
ip netns exec c1 ping -c1 -W1 "$GW" | grep transmitted
echo "--- same rule Docker installs for docker0:"
iptables -t nat -S POSTROUTING | grep MASQ
