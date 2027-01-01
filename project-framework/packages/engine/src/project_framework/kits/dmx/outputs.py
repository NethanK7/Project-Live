"""Getting DMX out of the computer: one route per universe.

    artnet  UDP 6454 to a node's IP (or broadcast). The node turns it into DMX on its XLR port.
            "address" is the node port's Art-Net port-address (net, sub-net, universe = 0..32767).
    sacn    UDP 5568, multicast to 239.255.<universe> (or unicast to a host), with a priority, so a
            second console can take over cleanly.
    usb     an Enttec DMX USB Pro (or compatible "Pro" widget) on a serial port: DMX straight out.

discover() finds Art-Net nodes on the network (ArtPoll); rdm_discover() asks those nodes which fixtures
are plugged into them (RDM over Art-Net); ports() lists USB serial devices.
"""
import glob
import os
import socket
import termios
import time
import uuid

from .packets import (ARTNET_PORT, DEVICE_INFO, DEVICE_LABEL, DEVICE_MODEL_DESCRIPTION, MANUFACTURER_LABEL, SACN_PORT,
                      artnet_packet, artpoll_packet, artrdm_packet, arttodrequest_packet, enttec_packet, parse_artpoll_reply,
                      parse_artrdm, parse_arttoddata, parse_device_info, parse_rdm_response, rdm_get, sacn_packet)

PROTOCOLS = ("off", "artnet", "sacn", "usb")


def clean_output(o, universe):
    proto = o.get("protocol") if o.get("protocol") in PROTOCOLS else "off"
    num = lambda k, lo, hi, d: int(min(hi, max(lo, int(o.get(k) if o.get(k) not in (None, "") else d))))
    return {"protocol": proto, "host": str(o.get("host") or "").strip()[:64],
            "address": num("address", 0, 32767, universe - 1), "sacn": num("sacn", 1, 63999, universe),
            "priority": num("priority", 0, 200, 100), "device": str(o.get("device") or "")[:128]}


class Outputs:
    def __init__(self):
        self.sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self.sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        self.sock.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_TTL, 4)
        self.cid = uuid.uuid4().bytes
        self.seq = {}
        self.usb = {}                   # device path -> file descriptor
        self.status = {}                # universe -> "" (fine) or the last error
        self.sent = 0

    def send(self, universe, data, o):
        if o["protocol"] == "off":
            self.status.pop(universe, None)
            return
        self.seq[universe] = seq = self.seq.get(universe, 0) % 255 + 1
        try:
            if o["protocol"] == "artnet":
                self.sock.sendto(artnet_packet(o["address"], data, seq), (o["host"] or "255.255.255.255", ARTNET_PORT))
            elif o["protocol"] == "sacn":
                u = o["sacn"]
                host = o["host"] or f"239.255.{u >> 8}.{u & 0xFF}"
                self.sock.sendto(sacn_packet(u, data, seq, self.cid, priority=o["priority"]), (host, SACN_PORT))
            else:
                os.write(self._usb(o["device"]), enttec_packet(data))
            self.status[universe] = ""
            self.sent += 1
        except OSError as e:
            if o["protocol"] == "usb":
                self._close(o["device"])
            self.status[universe] = f"{e.strerror or e}"

    def _usb(self, path):
        if not path:
            raise OSError("Choose the USB DMX interface")
        fd = self.usb.get(path)
        if fd is None:
            fd = os.open(path, os.O_RDWR | os.O_NOCTTY | os.O_NONBLOCK)
            attrs = termios.tcgetattr(fd)                  # raw 8N1; the Pro widget ignores the baud rate
            attrs[0] = attrs[1] = attrs[3] = 0
            attrs[2] = termios.CS8 | termios.CREAD | termios.CLOCAL
            attrs[4] = attrs[5] = termios.B57600
            termios.tcsetattr(fd, termios.TCSANOW, attrs)
            self.usb[path] = fd
        return fd

    def _close(self, path):
        fd = self.usb.pop(path, None)
        if fd is not None:
            try:
                os.close(fd)
            except OSError:
                pass

    def close(self):
        for path in list(self.usb):
            self._close(path)


def ports():
    """USB serial devices that could be a DMX interface."""
    return sorted(glob.glob("/dev/cu.usbserial*") + glob.glob("/dev/cu.usbmodem*") + glob.glob("/dev/ttyUSB*") + glob.glob("/dev/ttyACM*"))


def _artnet_socket():
    """A broadcast UDP socket bound to 6454, where nodes answer. Raises OSError if the port is taken."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        if hasattr(socket, "SO_REUSEPORT"):
            s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEPORT, 1)
        s.bind(("", ARTNET_PORT))
    except OSError:
        s.close()
        raise
    return s


def _packets(s, end):
    """(data, ip) for each packet that arrives before `end` (a time.monotonic() deadline)."""
    while (left := end - time.monotonic()) > 0:
        s.settimeout(left)
        try:
            data, (ip, _) = s.recvfrom(1024)
        except socket.timeout:
            return
        yield data, ip


def discover(wait=1.5):
    """Art-Net nodes that answer an ArtPoll: [{"ip", "name", "long", "ports", "mac"}]. Raises OSError if port 6454 is taken."""
    s = _artnet_socket()
    try:
        for host in ("255.255.255.255", "2.255.255.255", "10.255.255.255", _lan_broadcast()):
            if host:
                try:
                    s.sendto(artpoll_packet(), (host, ARTNET_PORT))
                except OSError:
                    pass
        found = {}
        for data, ip in _packets(s, time.monotonic() + wait):
            node = parse_artpoll_reply(data)
            if node:
                found[node["ip"] or ip] = {**node, "ip": node["ip"] or ip}
        return sorted(found.values(), key=lambda n: n["ip"])
    finally:
        s.close()


SOURCE_UID = "7FF0:00000001"   # ours: 0x7FF0-0x7FFF is the ESTA prototype manufacturer-ID range
RDM_PIDS = (DEVICE_INFO, MANUFACTURER_LABEL, DEVICE_MODEL_DESCRIPTION, DEVICE_LABEL)


def rdm_discover(nodes, wait=2.0):
    """The RDM fixtures behind the given nodes (from discover()), sorted by universe and address:
    [{"uid", "node", "universe" (1-based), "address", "footprint", "category", "manufacturer", "model", "label", "personality"}].
    Fields a fixture did not answer stay None (or ""). Raises OSError if port 6454 is taken."""
    s = _artnet_socket()
    try:
        for n in nodes:
            for pa in n.get("ports") or []:
                try:
                    s.sendto(arttodrequest_packet([pa]), (n["ip"], ARTNET_PORT))
                except OSError:
                    pass
        ips = {n["ip"] for n in nodes}
        found, asked, answered, tn = {}, {}, set(), 0

        def ask(uid):
            nonlocal tn
            pa, ip = asked[uid]
            for pid in RDM_PIDS:
                if (uid, pid) in answered:
                    continue
                tn = (tn + 1) & 0xFF
                try:
                    s.sendto(artrdm_packet(pa, rdm_get(uid, SOURCE_UID, pid, tn)), (ip, ARTNET_PORT))
                except OSError:
                    pass

        start = time.monotonic()
        # two rounds: whatever a fixture has not answered by half time is asked once more
        # shortcut: no ACK_TIMER / ACK_OVERFLOW handling; a fixture that defers its answer stays blank.
        for end in (start + wait / 2, start + wait):
            for uid in list(asked):
                if end > start + wait / 2:
                    ask(uid)
            for data, ip in _packets(s, end):
                if ip not in ips:
                    continue
                tod = parse_arttoddata(data)
                if tod:
                    for uid in tod["uids"]:
                        if uid in found:
                            continue
                        found[uid] = {"uid": uid, "node": ip, "universe": tod["address"] + 1, "address": None, "footprint": None, "category": None,
                                      "manufacturer": "", "model": "", "label": "", "personality": None}
                        asked[uid] = (tod["address"], ip)
                        ask(uid)
                    continue
                rdm = parse_artrdm(data)
                r = rdm and parse_rdm_response(rdm)
                fx = r and r["ack"] and found.get(r["uid"])
                if not fx:
                    continue
                answered.add((r["uid"], r["pid"]))
                if r["pid"] == DEVICE_INFO and (info := parse_device_info(r["data"])):
                    fx.update(address=info["start"], footprint=info["footprint"], personality=info["personality"], category=info["category"])
                elif r["pid"] in (MANUFACTURER_LABEL, DEVICE_MODEL_DESCRIPTION, DEVICE_LABEL):
                    key = {MANUFACTURER_LABEL: "manufacturer", DEVICE_MODEL_DESCRIPTION: "model", DEVICE_LABEL: "label"}[r["pid"]]
                    fx[key] = r["data"][:32].split(b"\0", 1)[0].decode("latin-1").strip()
        return sorted(found.values(), key=lambda n: n["ip"])
    finally:
        s.close()


SOURCE_UID = "7FF0:00000001"   # ours: 0x7FF0-0x7FFF is the ESTA prototype manufacturer-ID range
RDM_PIDS = (DEVICE_INFO, MANUFACTURER_LABEL, DEVICE_MODEL_DESCRIPTION, DEVICE_LABEL)


def rdm_discover(nodes, wait=2.0):
    """The RDM fixtures behind the given nodes (from discover()), sorted by universe and address:
    [{"uid", "node", "universe" (1-based), "address", "footprint", "category", "manufacturer", "model", "label", "personality"}].
    Fields a fixture did not answer stay None (or ""). Raises OSError if port 6454 is taken."""
    s = _artnet_socket()
    try:
        for n in nodes:
            for pa in n.get("ports") or []:
                try:
                    s.sendto(arttodrequest_packet([pa]), (n["ip"], ARTNET_PORT))
                except OSError:
                    pass
        ips = {n["ip"] for n in nodes}
        found, tn = {}, 0
        # shortcut: one try per GET, no retry or NACK/ACK_TIMER handling; add retries if nodes drop requests.
        for data, ip in _packets(s, time.monotonic() + wait):
            if ip not in ips:
                continue
            tod = parse_arttoddata(data)
            if tod:
                for uid in tod["uids"]:
                    if uid in found:
                        continue
                    found[uid] = {"uid": uid, "node": ip, "universe": tod["address"] + 1, "address": None, "footprint": None, "category": None,
                                  "manufacturer": "", "model": "", "label": "", "personality": None}
                    for pid in RDM_PIDS:
                        tn = (tn + 1) & 0xFF
                        try:
                            s.sendto(artrdm_packet(tod["address"], rdm_get(uid, SOURCE_UID, pid, tn)), (ip, ARTNET_PORT))
                        except OSError:
                            pass
                continue
            rdm = parse_artrdm(data)
            r = rdm and parse_rdm_response(rdm)
            fx = r and r["ack"] and found.get(r["uid"])
            if not fx:
                continue
            if r["pid"] == DEVICE_INFO and (info := parse_device_info(r["data"])):
                fx.update(address=info["start"], footprint=info["footprint"], personality=info["personality"], category=info["category"])
            elif r["pid"] in (MANUFACTURER_LABEL, DEVICE_MODEL_DESCRIPTION, DEVICE_LABEL):
                key = {MANUFACTURER_LABEL: "manufacturer", DEVICE_MODEL_DESCRIPTION: "model", DEVICE_LABEL: "label"}[r["pid"]]
                fx[key] = r["data"][:32].split(b"\0", 1)[0].decode("latin-1").strip()
        return sorted(found.values(), key=lambda f: (f["universe"], f["address"] or 0, f["uid"]))
    finally:
        s.close()


def _lan_broadcast():
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as u:
            u.connect(("10.255.255.255", 1))
            a = u.getsockname()[0].split(".")
            return ".".join(a[:3] + ["255"])
    except OSError:
        return None

