# Kubernetes lab setup (for Lessons 12–19)

We use **kind** ("Kubernetes in Docker"): each Kubernetes node is a Docker container. Everything you learned in Lessons 1–11 still applies: the nodes are containers on a Docker bridge network called `kind`.

## Install (Linux; on Mac use `brew install kind kubectl`)
```bash
# kind: https://kind.sigs.k8s.io/docs/user/quick-start/#installation
curl -Lo ./kind https://github.com/kubernetes-sigs/kind/releases/latest/download/kind-linux-amd64 && chmod +x kind && sudo mv kind /usr/local/bin/
# kubectl
curl -LO "https://dl.k8s.io/release/$(curl -sL https://dl.k8s.io/release/stable.txt)/bin/linux/amd64/kubectl" && chmod +x kubectl && sudo mv kubectl /usr/local/bin/
```

## Create the cluster (1 control plane + 2 workers)
```bash
kind create cluster --name netlab --config kind-config.yaml
kubectl wait --for=condition=Ready nodes --all --timeout=180s
kubectl get nodes -o wide
```
Real output (recorded with kind v0.33, Kubernetes v1.37):
```
NAME                   STATUS   ROLES           VERSION   INTERNAL-IP
netlab-control-plane   Ready    control-plane   v1.37.0   172.18.0.2
netlab-worker          Ready    <none>          v1.37.0   172.18.0.4
netlab-worker2         Ready    <none>          v1.37.0   172.18.0.3
```
The config also maps host ports **30080** (for the NodePort demo) and **8088 → 80** (for Ingress) to the control-plane container.

## Delete when done
```bash
kind delete cluster --name netlab
```

## Notes
- Manifests in these lessons use `imagePullPolicy: IfNotPresent` so pods start fast once an image is pulled.
- All pod names are fixed (`server`, `client`, ...), so re-running `kubectl apply` is safe. Clean up each lesson with the `kubectl delete -f` line at its end.
