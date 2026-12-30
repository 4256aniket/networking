# Lesson 15: Services and kube-proxy

## Concept
Pods come and go and get new IPs (Lesson 12, Q3). A **Service** gives a set of pods (chosen by a **label selector**) one **stable virtual IP** and port.
- **EndpointSlices** list the current ready pod IPs behind a Service. They're updated automatically.
- **kube-proxy** runs on every node and turns each Service into **DNAT rules** (Lessons 4 and 7): "to ClusterIP:80, pick one pod at random and rewrite the destination to podIP:8080". It uses iptables by default; nftables and IPVS modes exist, and Cilium can replace kube-proxy with eBPF.

| Type | Reachable from | How |
|---|---|---|
| `ClusterIP` (default) | inside the cluster | virtual IP + DNAT on every node |
| `NodePort` | outside, via **any node's IP:30000–32767** | ClusterIP + an extra DNAT on that port |
| `LoadBalancer` | outside, via a cloud load balancer's IP | NodePort + the cloud provider creates the LB (stays `<pending>` on kind unless you add cloud-provider-kind or MetalLB) |
| headless (`clusterIP: None`) | inside | no virtual IP; DNS returns the pod IPs directly (Lesson 16) |

## Try it
`services.yaml`: a Deployment of 3 "echo" pods (each replies with its pod name and the client address it sees), plus 3 Services. The `client` pod from Lesson 12 should still be running (`kubectl apply -f ../12-k8s-network-model/pods.yaml`).
```bash
kubectl apply -f services.yaml
kubectl rollout status deploy/echo
kubectl get pods -l app=echo -o wide
kubectl get svc
kubectl get endpointslices -l kubernetes.io/service-name=echo
```
Real output (trimmed):
```
echo-54c5d4bdb9-f4pdv   1/1  Running   10.244.1.8    netlab-worker
echo-54c5d4bdb9-hxb4j   1/1  Running   10.244.2.11   netlab-worker2
echo-54c5d4bdb9-knkfq   1/1  Running   10.244.2.10   netlab-worker2
NAME            TYPE        CLUSTER-IP      PORT(S)
echo            ClusterIP   10.103.11.96    80/TCP
echo-headless   ClusterIP   None            8080/TCP
echo-nodeport   NodePort    10.100.38.114   80:30080/TCP
NAME         ADDRESSTYPE   PORTS   ENDPOINTS
echo-q4r8z   IPv4          8080    10.244.2.10,10.244.1.8,10.244.2.11
```

### 1. ClusterIP spreads requests
```bash
kubectl exec client -- sh -c 'for i in $(seq 8); do curl -s http://echo; done'
```
Real output:
```
pod=echo-54c5d4bdb9-f4pdv client=10.244.2.4
pod=echo-54c5d4bdb9-knkfq client=10.244.2.4
pod=echo-54c5d4bdb9-hxb4j client=10.244.2.4
pod=echo-54c5d4bdb9-knkfq client=10.244.2.4
...
```
Random pod each time, and the pods see the client's real pod IP.

### 2. The ClusterIP lives on no interface: it's just iptables rules
```bash
CIP=$(kubectl get svc echo -o jsonpath='{.spec.clusterIP}')
docker exec netlab-worker2 sh -c "ip addr | grep -c $CIP"        # 0
kubectl exec client -- ping -c1 -W1 $CIP                          # fails: only TCP port 80 is DNATed
docker exec netlab-worker2 sh -c "iptables-save -t nat | grep 'default/echo' | grep -v 'headless\|nodeport'"
```
Real output (trimmed and ordered):
```
-A KUBE-SERVICES -d 10.103.11.96/32 -p tcp --dport 80 -j KUBE-SVC-HV6DMF63W6MGLRDE        <- "is it for the echo Service?"
-A KUBE-SVC-HV6DMF63W6MGLRDE ... -m statistic --mode random --probability 0.33333333349 -j KUBE-SEP-NQ5M3TP6J7EQPHPA
-A KUBE-SVC-HV6DMF63W6MGLRDE ... -m statistic --mode random --probability 0.50000000000 -j KUBE-SEP-3ESIKTKG2CCDWXXM
-A KUBE-SVC-HV6DMF63W6MGLRDE ... -j KUBE-SEP-P4Z5LPIQGXXSVYTL                               <- 1/3, then 1/2 of the rest, then the rest
-A KUBE-SEP-NQ5M3TP6J7EQPHPA -p tcp -j DNAT --to-destination 10.244.1.8:8080                <- one chain per pod ("service endpoint")
-A KUBE-SEP-3ESIKTKG2CCDWXXM -p tcp -j DNAT --to-destination 10.244.2.10:8080
-A KUBE-SEP-P4Z5LPIQGXXSVYTL -p tcp -j DNAT --to-destination 10.244.2.11:8080
```
The odd probabilities give each pod an equal 1/3 chance. It's the same DNAT you wrote by hand in Lesson 7, one rule per pod.

And conntrack (Lesson 4) records which pod each connection got:
```bash
docker exec netlab-worker2 sh -c "conntrack -L -d $CIP"
```
```
tcp 6 112 TIME_WAIT src=10.244.2.4 dst=10.103.11.96 sport=46290 dport=80 src=10.244.1.8 dst=10.244.2.4 sport=8080 dport=46290 [ASSURED]
```
Asked for `10.103.11.96:80`, answered by `10.244.1.8:8080`.

### 3. NodePort: reach it from outside
`kind-config.yaml` maps host port 30080 to the control-plane node.
```bash
for i in 1 2 3; do curl -s localhost:30080; done
```
Real output:
```
pod=echo-54c5d4bdb9-hxb4j client=172.18.0.2
pod=echo-54c5d4bdb9-hxb4j client=172.18.0.2
pod=echo-54c5d4bdb9-knkfq client=172.18.0.2
```
No echo pod runs on the control-plane, but it still answers: any node forwards NodePort traffic to any pod. **The client address is now a node IP** (`172.18.0.2`), because the node also SNATs the traffic so the reply comes back through it. Set `externalTrafficPolicy: Local` to keep the real client IP. The catch: nodes without a local pod then drop the traffic.

Clean up: `kubectl delete -f services.yaml`

## Check yourself
1. You scale `echo` to 5 replicas. What changes in the iptables rules, and who changes them?
2. Why does `ping <ClusterIP>` fail while `curl` works?
3. A pod isn't Ready yet. Does it get traffic from the Service? (Hint: EndpointSlices.)
