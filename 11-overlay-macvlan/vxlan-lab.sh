# Lesson 11: build an overlay network (VXLAN) by hand. Run with:
#   docker run --rm --privileged -v "$PWD":/lab nicolaka/netshoot sh /lab/vxlan-lab.sh
#
#  hostA 192.168.50.1 ======== underlay (the "real" network) ======== hostB 192.168.50.2
#    vxlan100 + br0                                                    vxlan100 + br0
#      ctrA 10.200.0.1/24  <------- same overlay subnet, different hosts ------->  ctrB 10.200.0.2/24

for n in hostA hostB ctrA ctrB; do ip netns add $n; ip -n $n link set lo up; done
# underlay cable between the two "hosts"
ip link add ua type veth peer name ub
ip link set ua netns hostA; ip link set ub netns hostB
ip -n hostA addr add 192.168.50.1/24 dev ua; ip -n hostA link set ua up
ip -n hostB addr add 192.168.50.2/24 dev ub; ip -n hostB link set ub up

setup_host() {  # $1=host $2=dev $3=remote-ip $4=container $5=container-ip
  ip -n $1 link add vxlan100 type vxlan id 100 dev $2 remote $3 dstport 4789
  ip -n $1 link add br0 type bridge
  ip -n $1 link set vxlan100 master br0 up
  ip -n $1 link set br0 up
  ip link add veth-$4 type veth peer name eth0 netns $4
  ip link set veth-$4 netns $1
  ip -n $1 link set veth-$4 master br0 up
  ip -n $4 addr add $5/24 dev eth0; ip -n $4 link set eth0 up
}
setup_host hostA ua 192.168.50.2 ctrA 10.200.0.1
setup_host hostB ub 192.168.50.1 ctrB 10.200.0.2

echo "### hostA knows nothing about 10.200.0.0/24 (no route on the underlay):"
ip -n hostA route
sleep 3   # let startup chatter (IGMP/IPv6) die down
echo "### ctrA -> ctrB across 'hosts'"
ip netns exec ctrA ping -c1 -W1 10.200.0.2 | grep transmitted
echo "### what the underlay actually carried (tcpdump on hostA's real NIC):"
ip netns exec hostA tcpdump -ni ua -c4 'udp port 4789' 2>/dev/null > /tmp/cap.txt &
sleep 1
ip netns exec ctrA ping -c1 -W1 10.200.0.2 >/dev/null
sleep 1; kill %1 2>/dev/null
grep -A1 -E 'VXLAN' /tmp/cap.txt | grep -B1 ICMP
echo "### vxlan interface details"
ip -n hostA -d link show vxlan100 | grep -o 'vxlan id [0-9]* remote [0-9.]* dev [a-z]* .*dstport [0-9]*'
echo "### MTU: VXLAN adds 50 bytes of headers"
ip -n hostA link show ua | grep -o 'mtu [0-9]*'
ip -n hostA link show vxlan100 | grep -o 'mtu [0-9]*'
