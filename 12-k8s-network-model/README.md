# Lesson 12: The Kubernetes network model

## Concept
Kubernetes doesn't implement networking itself. It sets **rules** and lets a plugin (CNI, Lesson 14) satisfy them:
1. **Every pod gets its own IP address** (its own network namespace, Lesson 5).
2. **Every pod can reach every other pod, on any node, without NAT.** The receiver sees the sender's real pod IP.
3. Agents on a node (kubelet, system daemons) can reach all pods on that node.

Compare with Docker (Lessons 4, 7, 8): containers hide behind the host's IP and you publish ports. Kubernetes instead gives pods a flat, routable address space. Each node gets a slice of it (the node's **podCIDR**).

```
node netlab-worker  172.18.0.4   podCIDR 10.244.1.0/24    pods 10.244.1.x
node netlab-worker2 172.18.0.3   podCIDR 10.244.2.0/24    pods 10.244.2.x
        "to reach 10.244.1.0/24, send to 172.18.0.4"   <- a route on every node
```

## Try it
Set up the cluster first: [../k8s-setup/README.md](../k8s-setup/README.md).

### 1. Nodes are containers, and each owns a pod subnet
```bash
docker ps --format '{{.Names}}\t{{.Image}}' | grep netlab
kubectl get nodes -o custom-columns=NODE:.metadata.name,NODE_IP:.status.addresses[0].address,POD_CIDR:.spec.podCIDR
```
Real output:
```
netlab-worker2        kindest/node:v1.37.0
netlab-worker         kindest/node:v1.37.0
netlab-control-plane  kindest/node:v1.37.0
NODE                   NODE_IP      POD_CIDR
netlab-control-plane   172.18.0.2   10.244.0.0/24
netlab-worker          172.18.0.4   10.244.1.0/24
netlab-worker2         172.18.0.3   10.244.2.0/24
```

### 2. Pod to pod across nodes: no NAT
`pods.yaml` puts `server` on `netlab-worker` and `client` on `netlab-worker2`. The server replies with the address it sees.
```bash
kubectl apply -f pods.yaml
kubectl wait --for=condition=Ready pod/server pod/client --timeout=120s
kubectl get pods -o wide
SIP=$(kubectl get pod server -o jsonpath='{.status.podIP}')
kubectl exec client -- sh -c "ip -brief addr | grep eth0; nc -w2 $SIP 9000"
```
Real output:
```
NAME     READY   STATUS    IP           NODE
client   1/1     Running   10.244.2.4   netlab-worker2
server   1/1     Running   10.244.1.4   netlab-worker
eth0@if5         UP             10.244.2.4/24
server pod sees you as 10.244.2.4         <- the client's real pod IP. No NAT.
```
Compare with Lesson 4, step 2, where the server saw the *router's* address.

### 3. How does the packet get there?
```bash
kubectl exec client -- traceroute -n -w1 -q1 $SIP
docker exec netlab-worker2 ip route
```
Real output:
```
 1  10.244.2.1  0.006 ms      <- client's own node (worker2) acting as router
 2  172.18.0.4  0.001 ms      <- the server's node (worker)
 3  10.244.1.4  0.001 ms      <- the server pod

default via 172.18.0.1 dev eth0
10.244.0.0/24 via 172.18.0.2 dev eth0     <- control-plane's pods: send to control-plane
10.244.1.0/24 via 172.18.0.4 dev eth0     <- worker's pods: send to worker
10.244.2.4 dev veth2cbd8c62 scope host    <- my local pod: straight down its veth
172.18.0.0/16 dev eth0 proto kernel scope link src 172.18.0.3
```
That's all it takes when nodes share one L2 network: **plain routes, one per node**. When they don't (different subnets, clouds), CNIs use an overlay like VXLAN (Lesson 11) or BGP instead.

Keep these pods running: Lessons 14–19 use `client` again. (To clean up later: `kubectl delete -f pods.yaml`.)

## Check yourself
1. In step 2, why is it important for things like logs and NetworkPolicy that the server sees `10.244.2.4`?
2. A new node joins with podCIDR `10.244.3.0/24`. What must change on the other nodes?
3. Pods are replaced all the time and get new IPs. What problem does that create? (Lesson 15 answers it.)
