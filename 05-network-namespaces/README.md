# Lesson 5: Network namespaces

## Concept
A **network namespace** is a complete, separate copy of the Linux network stack: its own interfaces, IPs, routing table, iptables rules, and port numbers. A new one contains only a loopback interface, and it's down.

**A container's network is just a network namespace.** Docker creates one per container (a Kubernetes pod gets one shared by all its containers). Everything in Lessons 1–4 happened inside namespaces.

Tools:
- `ip netns add NAME` / `ip netns exec NAME cmd` / `ip -n NAME ...` for named namespaces.
- `nsenter -t <PID> -n cmd` runs a command inside the network namespace of any process, e.g. a container.

## Try it
```bash
cd 05-network-namespaces
docker run --rm --privileged -v "$PWD":/lab nicolaka/netshoot sh /lab/netns-lab.sh
```
(`--privileged` lets the lab container create namespaces. Everything disappears when it exits.)

Real output:
```
### 1. create a brand-new network namespace
box
### 2. what's inside? only a loopback, and it's DOWN
lo               DOWN           00:00:00:00:00:00 <LOOPBACK>
### 3. so even 127.0.0.1 doesn't work yet
ping: connect: Network unreachable
### 4. bring lo up and try again
1 packets transmitted, 1 received, 0% packet loss, time 0ms
### 5. a server listening INSIDE the namespace...
LISTEN 0      5            0.0.0.0:8080      0.0.0.0:*
### ...is invisible from outside (same port, different stack)
(nothing listening on 8080 out here)
(connection refused outside)
hi from inside box
### 6. each namespace has its own routes and firewall too
(box has an empty routing table)
-P INPUT ACCEPT
-P FORWARD ACCEPT
-P OUTPUT ACCEPT
### 7. a namespace is a file; processes point at it
-r--r--r--    1 root     root             0 Dec 17 13:29 box
lrwxrwxrwx    1 root     root             0 Dec 17 13:29 /proc/self/ns/net -> net:[4026532267]
```
The namespace `box` has no cable to anything, so it's a perfectly isolated "container" that can only talk to itself. Lesson 6 plugs it in.

### Step inside a real Docker container's namespace from the host
```bash
docker run -d --name demo nginx:alpine
PID=$(docker inspect -f '{{.State.Pid}}' demo)
docker run --rm --privileged --pid host nicolaka/netshoot sh -c "nsenter -t $PID -n ip -brief addr; nsenter -t $PID -n ss -tln"
docker rm -f demo
```
Real output:
```
lo               UNKNOWN        127.0.0.1/8
eth0@if94        UP             172.17.0.2/16
State  Recv-Q Send-Q Local Address:Port Peer Address:Port
LISTEN 0      511          0.0.0.0:80        0.0.0.0:*
```
We used tools from the netshoot image *inside nginx's network*, even though the nginx image has no `ss`. This is the trick behind `docker run --network container:demo nicolaka/netshoot` and `kubectl debug`: borrow a namespace to debug it.

## Check yourself
1. Two containers both listen on port 80. Using this lesson, explain why there's no conflict.
2. What does a new namespace need before it can talk to any other machine?
3. What do you think `docker run --network none` gives you?
