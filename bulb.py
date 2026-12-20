#!/usr/bin/env python3
"""Control a Philips WiZ Wi-Fi bulb over the local network (UDP 38899).

Usage:
  ./bulb.py status
  ./bulb.py on | off | toggle
  ./bulb.py brightness 10-100
  ./bulb.py color R G B          (0-255 each)
  ./bulb.py temp 2200-6500       (white, in Kelvin)
  ./bulb.py discover

Set BULB_IP to override the default IP. If the bulb doesn't answer,
the script rediscovers it with a broadcast (the IP can change via DHCP).
"""
import json
import os
import socket
import sys
import time

PORT = 38899
DEFAULT_IP = os.environ.get("BULB_IP", "")


def _broadcast_addrs():
    """BULB_BROADCAST if set, else the global broadcast plus a /24 guess for the LAN."""
    if os.environ.get("BULB_BROADCAST"):
        return [os.environ["BULB_BROADCAST"]]
    addrs = ["255.255.255.255"]
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))  # no packet is sent; just picks an interface
        addrs.append(s.getsockname()[0].rsplit(".", 1)[0] + ".255")
    except OSError:
        pass
    finally:
        s.close()
    return addrs


def _sock(timeout=1.0):
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    s.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
    s.settimeout(timeout)
    return s


def discover(wait=3.0):
    s = _sock(0.5)
    msg = json.dumps({"method": "getPilot", "params": {}}).encode()
    for _ in range(3):
        for addr in _broadcast_addrs():
            try:
                s.sendto(msg, (addr, PORT))
            except OSError:
                pass
        time.sleep(0.2)
    found, end = {}, time.time() + wait
    while time.time() < end:
        try:
            data, (ip, _) = s.recvfrom(4096)
            found[ip] = json.loads(data)
        except (OSError, ValueError):
            time.sleep(0.1)
    s.close()
    return found


def send(ip, method, params=None, retries=3):
    if not ip:
        return None
    s = _sock()
    msg = json.dumps({"method": method, "params": params or {}}).encode()
    try:
        for _ in range(retries):
            try:
                s.sendto(msg, (ip, PORT))
                data, _ = s.recvfrom(4096)
                return json.loads(data)
            except (OSError, ValueError):  # timeout, "no route to host", bad reply
                time.sleep(0.3)
        return None
    finally:
        s.close()


def call(method, params=None):
    reply = send(DEFAULT_IP, method, params)
    if reply is None:
        bulbs = discover()
        if not bulbs:
            sys.exit("No WiZ bulb found on the network.")
        ip = next(iter(bulbs))
        print(f"(bulb found at {ip}; set BULB_IP={ip} to skip discovery)")
        reply = send(ip, method, params)
    if reply is None:
        sys.exit("Bulb did not respond.")
    if "error" in reply:
        sys.exit(f"Bulb error: {reply['error']}")
    return reply


def main(argv):
    if not argv:
        sys.exit(__doc__)
    cmd, args = argv[0], argv[1:]
    if cmd == "status":
        print(json.dumps(call("getPilot")["result"], indent=2))
    elif cmd == "discover":
        for ip, r in discover().items():
            print(ip, r.get("result", r))
    elif cmd in ("on", "off"):
        call("setPilot", {"state": cmd == "on"})
    elif cmd == "toggle":
        state = call("getPilot")["result"]["state"]
        call("setPilot", {"state": not state})
    elif cmd == "brightness" and len(args) == 1:
        call("setPilot", {"state": True, "dimming": max(10, min(100, int(args[0])))})
    elif cmd == "color" and len(args) == 3:
        r, g, b = (max(0, min(255, int(x))) for x in args)
        call("setPilot", {"state": True, "r": r, "g": g, "b": b})
    elif cmd == "temp" and len(args) == 1:
        call("setPilot", {"state": True, "temp": max(2200, min(6500, int(args[0])))})
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main(sys.argv[1:])
