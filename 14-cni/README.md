# Lesson 14: CNI plugins

## Concept
**CNI (Container Network Interface)** is a simple contract: when kubelet (via containerd) creates a pod sandbox, it runs a **plugin binary** with "here's a new network namespace, wire it up". The plugin reads JSON config from `/etc/cni/net.d/` and lives in `/opt/cni/bin/`. Its job:
1. create a veth pair, one end into the pod's namespace as `eth0` (Lesson 6),
2. pick an IP from the node's podCIDR (**IPAM**, IP address management),
3. set up routes so the pod reaches the rest of the cluster (Lesson 12),
4. and on delete, undo it all.

A "CNI" like **kindnet, Flannel, Calico or Cilium** is usually: those plugin binaries + a **DaemonSet** agent on every node that programs cross-node routes/tunnels and often NetworkPolicy (Lesson 18).

| CNI | Cross-node traffic | NetworkPolicy | Notes |
|---|---|---|---|
| kindnet | plain routes (one per node) | yes (recent versions) | kind's default, minimal |
| Flannel | VXLAN overlay | no | simple |
| Calico | BGP routes or VXLAN/IPIP | yes | iptables or eBPF |
| Cilium | VXLAN/Geneve or native routes | yes, also L7 | eBPF instead of iptables, replaces kube-proxy |

## Try it: read kindnet's setup on a node
```bash
docker exec netlab-worker sh -c 'ls /etc/cni/net.d/; cat /etc/cni/net.d/*.conflist; ls /opt/cni/bin/'
```
Real output (trimmed):
```
10-kindnet.conflist
{ "cniVersion": "0.3.1", "name": "kindnet",
  "plugins": [
    { "type": "ptp",                                   <- plugin 1: point-to-point veth into the pod
      "ipMasq": false,
      "ipam": { "type": "host-local",                  <- IPAM: hand out IPs from a local range
                "dataDir": "/run/cni-ipam-state",
                "routes": [ { "dst": "0.0.0.0/0" } ],
                "ranges": [ [ { "subnet": "10.244.1.0/24" } ] ] },   <- this node's podCIDR
      "mtu": 1500 },
    { "type": "portmap", "capabilities": { "portMappings": true } }  <- plugin 2: hostPort support (DNAT, Lesson 7)
  ] }
host-local  loopback  portmap  ptp           <- the binaries
```

### What the plugin built
```bash
kubectl apply -f ../13-pods/pods.yaml   # gives us some pods (duo) on netlab-worker
docker exec netlab-worker sh -c 'ip -brief addr | grep veth; ip route | grep veth; ls /run/cni-ipam-state/kindnet/; cat /run/cni-ipam-state/kindnet/10.244.1.5'
```
Real output:
```
vethb4500b26@if2 UP             10.244.1.1/32     <- node end of each pod's veth, all with the gateway IP
veth49dbb818@if2 UP             10.244.1.1/32
10.244.1.4 dev vethb4500b26 scope host            <- one /32 route per local pod
10.244.1.5 dev veth49dbb818 scope host
10.244.1.4  10.244.1.5  last_reserved_ip.0  lock  <- host-local IPAM: one file per allocated IP
7be626a0567291f3b9a1f27ddfb36106fd4560b6052d2e6d9b539006589c0772   <- ...containing the pod sandbox ID (duo's, see Lesson 13)
```
Notice: **no bridge**. `ptp` gives every pod a routed point-to-point link instead of plugging into a switch like `docker0` (Lesson 6). Both designs are common.

And from inside a pod (the `client` from Lesson 12):
```bash
kubectl exec client -- ip route
```
```
default via 10.244.2.1 dev eth0
10.244.2.0/24 via 10.244.2.1 dev eth0 src 10.244.2.4
10.244.2.1 dev eth0 scope link src 10.244.2.4
```
Everything goes to the node (`10.244.2.1`), and the node routes it (Lesson 12, step 3).

### The DaemonSet half
```bash
kubectl -n kube-system get ds kindnet
docker exec netlab-worker ip -d link show type vxlan | wc -l     # 0: no overlay in kindnet
```
Real output:
```
NAME      DESIRED   CURRENT   READY   UP-TO-DATE   AVAILABLE   NODE SELECTOR
kindnet   3         3         3       3            3           kubernetes.io/os=linux
0
```
One agent per node. It watches nodes and adds the `10.244.X.0/24 via <node IP>` routes you saw in Lesson 12.

Clean up: `kubectl delete -f ../13-pods/pods.yaml`

## Check yourself
1. Who calls the CNI plugin, and when?
2. What would break if two nodes got overlapping podCIDRs?
3. Why might a cloud cluster prefer an overlay CNI over kindnet's plain routes?
