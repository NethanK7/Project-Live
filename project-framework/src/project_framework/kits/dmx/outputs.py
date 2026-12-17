"""Getting DMX out of the computer: one route per universe.

    artnet  UDP 6454 to a node's IP (or broadcast). The node turns it into DMX on its XLR port.
            "address" is the node port's Art-Net port-address (net, sub-net, universe = 0..32767).
    sacn    UDP 5568, multicast to 239.255.<universe> (or unicast to a host), with a priority, so a
            second console can take over cleanly.
    usb     an Enttec DMX USB Pro (or compatible "Pro" widget) on a serial port: DMX straight out.

discover() finds Art-Net nodes on the network (ArtPoll); ports() lists USB serial devices.
"""
import glob
import os
import socket
import termios
import time
import uuid

from .packets import ARTNET_PORT, SACN_PORT, artnet_packet, artpoll_packet, enttec_packet, parse_artpoll_reply, sacn_packet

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


def discover(wait=1.5):
    """Art-Net nodes that answer an ArtPoll: [{"ip", "name", "long"}]. Raises OSError if port 6454 is taken."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    s.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
    s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    if hasattr(socket, "SO_REUSEPORT"):
        s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEPORT, 1)
    try:
        s.bind(("", ARTNET_PORT))                         # nodes answer to port 6454
        for host in ("255.255.255.255", "2.255.255.255", "10.255.255.255", _lan_broadcast()):
            if host:
                try:
                    s.sendto(artpoll_packet(), (host, ARTNET_PORT))
                except OSError:
                    pass
        found, end = {}, time.monotonic() + wait
        while (left := end - time.monotonic()) > 0:
            s.settimeout(left)
            try:
                data, (ip, _) = s.recvfrom(1024)
            except socket.timeout:
                break
            node = parse_artpoll_reply(data)
            if node:
                found[node["ip"] or ip] = {**node, "ip": node["ip"] or ip}
        return sorted(found.values(), key=lambda n: n["ip"])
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

