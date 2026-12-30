# Lesson 19: Debugging toolkit

## The method: walk the layers bottom-up
When "service X can't reach Y", check in this order. Each step maps to a lesson.

| # | Question | Command | Lesson |
|---|---|---|---|
| 1 | Is the pod Running **and Ready**? | `kubectl get pod -o wide` | 13 |
| 2 | Does the name resolve? | `kubectl exec c -- nslookup y` | 3, 16 |
| 3 | Does the Service have **endpoints**? | `kubectl get endpointslices -l kubernetes.io/service-name=y` | 15 |
| 4 | Does the **pod IP** answer directly on the **targetPort**? | `kubectl exec c -- curl podIP:port` | 12 |
| 5 | Is the app listening on `0.0.0.0` and the right port? | `ss -tlnp` inside the pod | 1, 9 |
| 6 | Is a NetworkPolicy dropping it? | `kubectl get netpol -A`; a timeout instead of "refused" | 18 |
| 7 | What actually crosses the wire? | `tcpdump` in the pod or on the node | 2 |

Read the error: **refused** = reached the IP, nothing listening (or a REJECT rule). **Timeout** = dropped somewhere (policy, routing, firewall). **NXDOMAIN** = DNS name doesn't exist.

## Tool 1: ephemeral debug containers (`kubectl debug`)
Production images often have no shell tools. Attach netshoot **into the running pod's namespaces** (Lesson 9's `container:` mode, Lesson 13's shared pod netns):
```bash
TP=$(kubectl -n ingress get pod -l app=traefik -o name)
kubectl -n ingress exec $TP -- sh -c 'which ss tcpdump curl'      # nothing there
kubectl -n ingress debug -it $TP --image=nicolaka/netshoot --target=traefik -- sh
#   inside:  ss -tlnp ; ip -brief addr
```
Real output:
```
command terminated with exit code 1                         <- no tools in the traefik image
State  Recv-Q Send-Q Local Address:Port Peer Address:Port Process
LISTEN 0      4096         0.0.0.0:80        0.0.0.0:*    users:(("traefik",pid=1,fd=5))   <- netshoot sees traefik's socket AND process
eth0@if6         UP             10.244.0.5/24
```
`--target` also shares the process namespace, so you even see the app's PID.

### tcpdump inside a pod
```bash
EP=$(kubectl get pod -l app=echo -o name | head -1); EIP=$(kubectl get $EP -o jsonpath='{.status.podIP}')
kubectl debug -it $EP --image=nicolaka/netshoot --target=echo -- tcpdump -nni eth0 -c6 tcp port 8080
# in a second terminal:
kubectl exec client -- curl -s http://$EIP:8080
```
Real output (trimmed):
```
IP 10.244.2.4.47660 > 10.244.1.8.8080: Flags [S], ...          <- SYN from the client pod
IP 10.244.1.8.8080 > 10.244.2.4.47660: Flags [S.], ...         <- SYN-ACK
IP 10.244.2.4.47660 > 10.244.1.8.8080: Flags [.], ack 1, ...   <- connected
IP 10.244.2.4.47660 > 10.244.1.8.8080: Flags [P.], length 79: HTTP: GET / HTTP/1.1
IP 10.244.1.8.8080 > 10.244.2.4.47660: Flags [P.], length 61: HTTP: HTTP/1.0 200 OK
6 packets captured
```

## Tool 2: debug a node
```bash
kubectl debug node/netlab-worker -it --image=nicolaka/netshoot --profile=sysadmin
#   inside: ip route ; iptables-save | grep KUBE ; conntrack -L
```
Real output (`ip route`):
```
default via 172.18.0.1 dev eth0
10.244.0.0/24 via 172.18.0.2 dev eth0       <- kindnet's cross-node routes (Lesson 12)
10.244.1.4 dev vethb4500b26 scope host      <- local pods (Lesson 14)
```
The pod runs in the node's network namespace (`hostNetwork`). On kind you can also just `docker exec -it netlab-worker bash`. Delete these pods afterwards: `kubectl get pods | grep node-debugger`.

## Tool 3: port-forward (skip the network entirely)
```bash
kubectl port-forward svc/echo 18080:80 &
curl -s localhost:18080
```
Real output:
```
pod=echo-54c5d4bdb9-knkfq client=127.0.0.1
```
The tunnel goes through the API server and kubelet straight into the pod's namespace, so the pod sees `127.0.0.1`. If port-forward works but the Service doesn't, the app is fine and the problem is in Services, policy or DNS.

## Exercise: two broken Services
`broken.yaml` has two Services that look fine. Needs the echo Deployment from Lesson 15.
```bash
kubectl apply -f broken.yaml
for s in broken-selector broken-port echo; do kubectl exec client -- sh -c "curl -s -m3 http://$s; echo rc=\$?"; done
kubectl get endpointslices -l 'kubernetes.io/service-name in (broken-selector,broken-port,echo)'
```
Real output:
```
broken-port      rc=7                 <- curl exit 7 = couldn't connect
echo             pod=echo-54c5d4bdb9-hxb4j client=10.244.2.4 rc=0
NAME                    ADDRESSTYPE   PORTS     ENDPOINTS
broken-port-t2rqj       IPv4          80        10.244.2.11,10.244.2.10,10.244.1.8    <- endpoints OK, but port 80
broken-selector-2xdj5   IPv4          <unset>   <unset>                               <- NO endpoints
echo-q4r8z              IPv4          8080      10.244.2.10,10.244.1.8,10.244.2.11
```
- **broken-selector**: no endpoints, so the selector matches no pods (`app: ech0`, with a zero). kube-proxy installs a REJECT rule for it, so on your machine curl fails immediately with exit 7 (connection refused):
  ```
  -A KUBE-SERVICES -d 10.104.208.56/32 -p tcp -m comment --comment "default/broken-selector has no endpoints" -m tcp --dport 80 -j REJECT --reject-with icmp-port-unreachable
  ```
  (In the recording sandbox a network proxy answered this request instead, so the curl output isn't shown.)
- **broken-port**: endpoints exist but use **port 80**, while the pods listen on **8080** → refused. Compare `kubectl get svc broken-port -o jsonpath='{.spec.ports[0].targetPort}'` (80) with the pod's `containerPort` (8080).

Fix both, re-apply, and re-run the loop. Clean up: `kubectl delete -f broken.yaml`.

## Done with the course
Delete everything: `kind delete cluster --name netlab`. Remember that every Kubernetes feature you met is built from the Lesson 1–7 parts: namespaces, veth pairs, routes, bridges, DNAT/SNAT, conntrack and DNS.

## Check yourself
1. Curl to a Service times out, but curl to a pod IP works. Which two things do you suspect?
2. Port-forward works, the Service doesn't, and endpoints are listed. What's next?
3. Why use `kubectl debug` instead of adding tools to your app's image?
