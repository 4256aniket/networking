# Lesson 16: CoreDNS and service discovery

## Concept
**CoreDNS** runs as pods behind the Service `kube-dns` (`10.96.0.10`), and every pod's `/etc/resolv.conf` points at it. It answers:

| Name | Answer |
|---|---|
| `<svc>.<namespace>.svc.cluster.local` | the Service's ClusterIP |
| same, for a **headless** Service | every ready pod IP |
| `_<port>._<proto>.<svc>.<ns>.svc.cluster.local` (SRV) | port + target names, for named ports |
| `<a-b-c-d>.<ns>.pod.cluster.local` | that pod IP |
| anything else | forwarded to the node's upstream DNS |

The `search` list lets you write just `echo` (same namespace) or `cart.shop` (another namespace).
**`ndots:5`**: a name with **fewer than 5 dots** is tried with every search suffix *first*. Good for short service names; wasteful for external names like `www.example.com` (2 dots), which costs 3 failed lookups before the real one. Fix it with a trailing dot (`www.example.com.`) or lower `ndots` with `dnsConfig` in the pod spec.

## Try it
Needs `client` (Lesson 12) and the echo Services (Lesson 15) running.
```bash
kubectl create namespace shop
kubectl -n shop create service clusterip cart --tcp=80:8080
kubectl exec client -- cat /etc/resolv.conf
```
Real output:
```
search default.svc.cluster.local svc.cluster.local cluster.local
nameserver 10.96.0.10
options ndots:5
```

### Short names, namespaces, FQDNs
```bash
kubectl exec client -- sh -c 'dig +short echo.default.svc.cluster.local; nslookup echo; nslookup cart; nslookup cart.shop'
```
Real output (trimmed):
```
10.103.11.96                               <- full name
Name:	echo.default.svc.cluster.local     <- "echo" + first search suffix
Address: 10.103.11.96
** server can't find cart: NXDOMAIN        <- cart is in another namespace
Name:	cart.shop.svc.cluster.local        <- "cart.shop" + "svc.cluster.local"
Address: 10.100.198.4
```

### Headless Service = pod IPs, plus SRV records
```bash
kubectl exec client -- dig +short echo-headless.default.svc.cluster.local
kubectl exec client -- dig +noall +answer SRV echo-headless.default.svc.cluster.local
kubectl exec client -- dig +short 10-244-1-8.default.pod.cluster.local
```
Real output:
```
10.244.1.8
10.244.2.10
10.244.2.11
echo-headless.default.svc.cluster.local. 30 IN SRV 0 33 8080 10-244-2-10.echo-headless.default.svc.cluster.local.
echo-headless.default.svc.cluster.local. 30 IN SRV 0 33 8080 10-244-1-8.echo-headless.default.svc.cluster.local.
echo-headless.default.svc.cluster.local. 30 IN SRV 0 33 8080 10-244-2-11.echo-headless.default.svc.cluster.local.
10.244.1.8
```
Headless Services are what StatefulSets (databases) use, so clients can address one exact pod.

### Watch ndots:5 in action
`dig +search +showsearch` prints every query the resolver tries:
```bash
kubectl apply -f dnsdebug.yaml
kubectl exec dnsdebug -- dig +search +showsearch +noall +question +comments www.example.com | grep -E "^;www|status"
```
Real output:
```
status: NXDOMAIN   ;www.example.com.default.svc.cluster.local. IN A
status: NXDOMAIN   ;www.example.com.svc.cluster.local.         IN A
status: NXDOMAIN   ;www.example.com.cluster.local.             IN A
                   ;www.example.com.                           IN A      <- finally the real name
```
4 queries for 1 name (the last also says NXDOMAIN here only because internet DNS was blocked where this was recorded; on your machine it will be NOERROR). With `www.example.com.` (trailing dot) there's just 1 query.

### CoreDNS's config
```bash
kubectl -n kube-system get svc kube-dns
kubectl -n kube-system get cm coredns -o jsonpath='{.data.Corefile}'
```
Real output (trimmed):
```
kube-dns   ClusterIP   10.96.0.10   53/UDP,53/TCP,9153/TCP
.:53 {
    kubernetes cluster.local in-addr.arpa ip6.arpa {   <- answer cluster names from the API
       pods insecure
       ttl 30
    }
    forward . /etc/resolv.conf                          <- everything else goes upstream
    cache 30
    loadbalance                                         <- shuffle multi-record answers
}
```

Clean up: `kubectl delete -f dnsdebug.yaml; kubectl delete namespace shop`

## Check yourself
1. From namespace `shop`, what's the shortest name that reaches the `echo` Service?
2. An app makes thousands of calls to `api.stripe.com`. Why might it put extra load on CoreDNS, and what are two fixes?
3. When would you use a headless Service instead of a normal one?
