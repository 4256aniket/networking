# Lesson 18: NetworkPolicy (firewalling pods)

## Concept
By default **every pod can talk to every pod** (Lesson 12). A **NetworkPolicy** selects pods by label and says which traffic they may receive (`Ingress`) and/or send (`Egress`).
- Once any policy selects a pod for a direction, that direction becomes **deny by default**, except what some policy allows. Policies only add allows, and they combine as a union.
- Peers are chosen by `podSelector`, `namespaceSelector` and/or `ipBlock`, plus ports.
- **Replies are always allowed** (stateful, conntrack: Lesson 4).
- The API server stores policies but **the CNI enforces them**. If your CNI doesn't support policy (e.g. Flannel), they are silently ignored.
- Policies select by **labels**, not by names or IPs. Anyone who can set labels can change who's allowed.

## Try it
`pods.yaml` makes `db` (listens on 5432), `api` (label `role=api`) and `intruder` (no labels).
```bash
kubectl apply -f pods.yaml
kubectl wait --for=condition=Ready pod/db pod/api pod/intruder
DB=$(kubectl get pod db -o jsonpath='{.status.podIP}')
t(){ printf "%-9s -> db:5432  " $1; kubectl exec $1 -- sh -c "nc -w2 $DB 5432 || echo '(timed out)'"; }
t api; t intruder
```
Real output:
```
api       -> db:5432  db says hi
intruder  -> db:5432  db says hi          <- wide open by default
```

### Allow only `role=api` into db
```bash
kubectl apply -f db-policy.yaml; sleep 5
t api; t intruder
```
Real output:
```
api       -> db:5432  db says hi
intruder  -> db:5432  (timed out)         <- dropped silently: a timeout, not "refused" (Lesson 1)
```

### Labels are the identity
```bash
kubectl label pod intruder role=api; sleep 5; t intruder
kubectl label pod intruder role-
```
Real output:
```
intruder  -> db:5432  db says hi          <- it now "is" an api pod
```
This is why RBAC on who can label pods matters.

### Egress: lock a pod down to DNS only
```bash
kubectl apply -f egress-policy.yaml
kubectl label pod intruder locked=true role=api; sleep 5
kubectl exec intruder -- sh -c "nslookup echo.default.svc.cluster.local | grep Address | tail -1; nc -w2 $DB 5432 || echo '(timed out)'; curl -s -m2 http://echo || echo '(timed out)'"
kubectl label pod intruder locked- role-
```
Real output:
```
Address: 10.103.11.96        <- DNS still allowed
(timed out)                  <- db blocked: its egress is denied, even though db's ingress policy would allow role=api
(timed out)                  <- Services too
```
Traffic must be allowed **on both ends**: egress from the sender and ingress at the receiver. Always allow DNS when you restrict egress, or everything breaks in confusing ways.

### Who enforces it?
```bash
kubectl describe networkpolicy db-allow-api-only
```
```
  PodSelector:     app=db
  Allowing ingress traffic:
    To Port: 5432/TCP
    From:
      PodSelector: role=api
  Not affecting egress traffic
```
kindnet enforces policies with nftables (its built-in `kube-network-policies` engine), and that's what you should get on your machine. **Note from recording:** the sandbox used to record these lessons runs a kernel without the nftables queue feature kindnet needs, so policies were silently *not* enforced at first: a perfect example of the "CNI must support it" rule. I added **kube-router in firewall-only mode** (`kube-router-firewall.yaml`, iptables + ipsets) and the outputs above come from that. If `intruder` still connects after applying `db-policy.yaml` on your cluster, run `kubectl apply -f kube-router-firewall.yaml`. Its rules are readable iptables:
```bash
docker exec netlab-worker sh -c "iptables-save | grep KUBE-NWPLCY | head -5"
```
```
-A KUBE-NWPLCY-COMMON ... --ctstate INVALID -j DROP
-A KUBE-NWPLCY-COMMON ... "rule for stateful firewall for pod" ... --ctstate RELATED,ESTABLISHED -j ACCEPT   <- replies always OK
```

Clean up: `kubectl delete -f egress-policy.yaml -f db-policy.yaml -f pods.yaml`

## Check yourself
1. You apply a policy selecting `app=db` with `policyTypes: [Ingress]` and an empty `ingress:` list. What can reach db?
2. Why did the egress-locked pod still resolve DNS?
3. You apply a perfect policy and nothing changes. What's the first thing to check?
