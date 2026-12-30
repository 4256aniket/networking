# Lesson 17: Ingress (and Gateway API)

## Concept
A Service gives you L4 (IP + port) load balancing. Real websites need **L7 (HTTP) routing**: "`shop.example.com` → shop pods, `www.example.com/blog` → blog pods", TLS certificates, one public IP for many apps.
- An **Ingress** object is just the routing *rules* (host + path → Service).
- An **Ingress controller** is a reverse proxy pod (Traefik, NGINX, HAProxy, Envoy...) that watches those objects and configures itself. Without a controller, Ingress objects do nothing.
- Traffic gets *to* the controller by a LoadBalancer/NodePort Service, or here via a `hostPort` on one node.
- Controllers usually send traffic **straight to pod IPs** (from EndpointSlices), skipping the ClusterIP.

```
curl -H "Host: shop.localtest.me" localhost:8088
   │ kind port map (8088 -> control-plane:80)
   ▼
control-plane node :80 ──hostPort DNAT (CNI portmap, Lesson 14)──► Traefik pod
   │ reads Host header + path, picks a backend from Ingress rules
   ▼
shop pod 10.244.x.y:8080   (directly, not via the shop ClusterIP)
```

**Gateway API** is the successor to Ingress: separate `GatewayClass` / `Gateway` (owned by the platform team) and `HTTPRoute` (owned by app teams), with header matching, traffic splitting and TCP/gRPC routes built in. New projects should prefer it. Also note that the popular **ingress-nginx** controller was retired by the Kubernetes project in 2026 (best-effort maintenance ended in March 2026) ([announcement](https://kubernetes.io/blog/2025/11/11/ingress-nginx-retirement/)), which is one reason these lessons use Traefik.

## Try it
```bash
kubectl apply -f ingress-controller.yaml   # Traefik + RBAC + IngressClass, on the control-plane node
kubectl apply -f apps.yaml                 # "shop" (2 pods) and "blog" (1 pod), their Services, and an Ingress
kubectl -n ingress rollout status deploy/traefik
kubectl get ingress
```
Real output:
```
NAME   CLASS     HOSTS                                PORTS   AGE
web    traefik   shop.localtest.me,www.localtest.me   80      5s
```
`*.localtest.me` is a public DNS name that resolves to `127.0.0.1`, handy for testing. We'll set the `Host` header by hand anyway:
```bash
for h in "shop.localtest.me /" "shop.localtest.me /" "www.localtest.me /blog" "www.localtest.me /shop/cart" "www.localtest.me /other" "unknown.localtest.me /"; do
  set -- $h; printf "%-22s %-12s -> " $1 $2; curl -s -H "Host: $1" -w " [%{http_code}]" localhost:8088$2 | tr -d '\n'; echo
done
```
Real output:
```
shop.localtest.me      /            -> app=shop pod=shop-57d849cd5c-w4xcc [200]
shop.localtest.me      /            -> app=shop pod=shop-57d849cd5c-9x2hk [200]   <- load-balanced over 2 pods
www.localtest.me       /blog        -> app=blog pod=blog-6c8dcb8b49-phpxm [200]   <- path routing
www.localtest.me       /shop/cart   -> app=shop pod=shop-57d849cd5c-w4xcc [200]   <- Prefix match
www.localtest.me       /other       -> 404 page not found [404]                   <- no rule matched
unknown.localtest.me   /            -> 404 page not found [404]                   <- unknown host
```
**Same IP and port, different backends**, chosen only by the HTTP `Host` header and path. That's L7 routing; a Service (L4) can't see those.

### Where did the request go?
```bash
kubectl -n ingress logs deploy/traefik --tail=3
```
Real output (trimmed):
```
172.18.0.1 - - "GET /shop/cart HTTP/1.1" 200 ... "default-web-www-localtest-me-shop@kubernetes" "http://10.244.1.10:8080" 1ms
172.18.0.1 - - "GET /other HTTP/1.1" 404 ...
```
The backend is `10.244.1.10:8080`, **a pod IP**, not the shop Service's ClusterIP. The client shows up as `172.18.0.1` (the Docker gateway on the `kind` network) because of the hostPort DNAT/SNAT:
```bash
docker exec netlab-control-plane sh -c "iptables-save -t nat | grep CNI-HOSTPORT"
```
```
-A PREROUTING -m addrtype --dst-type LOCAL -j CNI-HOSTPORT-DNAT
-A OUTPUT -m addrtype --dst-type LOCAL -j CNI-HOSTPORT-DNAT
```
Same pattern as Docker's `-p` (Lesson 7).

Clean up: `kubectl delete -f apps.yaml -f ingress-controller.yaml`

## Check yourself
1. Why is an Ingress object useless without a controller?
2. How does Traefik know which pod IPs to use, and why might it skip the ClusterIP?
3. What would you add to serve `https://shop.example.com`? (Hint: a `tls:` section and a Secret.)
