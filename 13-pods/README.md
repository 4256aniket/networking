# Lesson 13: Pods and the pause container

## Concept
A **pod** is one network namespace shared by one or more containers: Docker's `--network container:` mode (Lesson 9), made official.
- All containers in a pod share **one IP, one set of ports, one `localhost`**. Sidecars (proxies, log shippers) talk to the app over `localhost`.
- Two containers in one pod **can't listen on the same port**.
- The namespace is held by a tiny **pause** container (the "sandbox"). It's created first, it does nothing but sleep, and app containers join its namespace. If an app container crashes and restarts, the pod keeps its IP because pause still holds the namespace.
- Containers still have separate filesystems and (by default) separate process lists.

## Try it
`pods.yaml` creates `duo` (nginx + a netshoot sidecar) and `clash` (two nginx containers).
```bash
kubectl apply -f pods.yaml
kubectl wait --for=condition=Ready pod/duo --timeout=120s
kubectl exec duo -c sidecar -- sh -c 'ip -brief addr | grep eth0; ss -tln | grep :80; curl -s localhost | grep title'
kubectl exec duo -c web -- ps
```
Real output:
```
eth0@if6         UP             10.244.1.5/24
LISTEN 0      511          0.0.0.0:80        0.0.0.0:*     <- nginx's socket, seen from the sidecar
<title>Welcome to nginx!</title>                             <- sidecar -> localhost -> nginx
PID   USER     TIME  COMMAND
    1 root      0:00 nginx: master process nginx -g daemon off;   <- web can't see the sidecar's processes
   23 nginx     0:00 nginx: worker process
```

### Find the pause container on the node
Nodes are Docker containers, so you can step inside one. `crictl` is the node's container tool.
```bash
docker exec netlab-worker crictl pods --name duo
docker exec netlab-worker sh -c 'crictl ps --pod $(crictl pods --name duo -q)'
docker exec netlab-worker sh -c 'for p in $(pgrep -f "^/pause"); do echo "pause $p $(readlink /proc/$p/ns/net)"; done'
docker exec netlab-worker sh -c 'P=$(pgrep -x nginx | head -1); echo "nginx $P $(readlink /proc/$P/ns/net)"'
```
Real output (trimmed):
```
POD ID              STATE    NAME   NAMESPACE
7be626a056729       Ready    duo    default            <- the sandbox (pause)
CONTAINER       IMAGE           STATE     NAME      POD ID
76bde99148c0e   9d4299bfc1d71   Running   sidecar   7be626a056729
29b5dfb7543c8   1ee6c31b82039   Running   web       7be626a056729
pause 1527 net:[4026532758]
nginx 1552 net:[4026532758]          <- same namespace ID as pause: nginx joined it
```

### Two containers, one port
```bash
kubectl get pod clash
kubectl logs clash -c web2
```
Real output:
```
NAME    READY   STATUS   RESTARTS      AGE
clash   1/2     Error    1 (13s ago)   16s
[emerg] 1#1: bind() to 0.0.0.0:80 failed (98: Address in use)
```
Same failure as host mode in Lesson 9, for the same reason: one shared port space.

Clean up: `kubectl delete -f pods.yaml`

## Check yourself
1. Why does Kubernetes need the pause container at all?
2. Your app listens on `127.0.0.1:8080`. Can a sidecar in the same pod reach it? Can another pod?
3. How would you run two web servers in one pod?
