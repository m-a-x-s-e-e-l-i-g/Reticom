"""Run two isolated Field nodes over the Android Bluetooth interface's packet stream."""

import multiprocessing
import os
from pathlib import Path
import socket
import struct
import sys
from threading import Thread

import httpx
import pytest

from test_continuity_network import eventually, port


class PacketStream:
    def __init__(self, connection):
        self.connection = connection
        self.reader = connection.makefile("rb")

    def readPacket(self, minimum, maximum):
        header = self.reader.read(2)
        if not header:
            raise EOFError
        size, = struct.unpack("!H", header)
        assert minimum <= size <= maximum
        packet = self.reader.read(size)
        assert len(packet) == size
        return packet

    def writePacket(self, packet):
        self.connection.sendall(struct.pack("!H", len(packet)) + packet)

    def closeSocket(self):
        self.connection.shutdown(socket.SHUT_RDWR)
        self.connection.close()


def run_field(root, web_port, connection):
    import RNS
    import uvicorn
    from retium.server import create_app

    android_python = Path(__file__).resolve().parents[1] / "android/app/src/main/python"
    sys.path.insert(0, str(android_python))
    from bluetooth_interface import run_bluetooth_interface

    config = root / "config"
    config.mkdir(parents=True)
    (config / "config").write_text(
        "[reticulum]\nshare_instance = No\nenable_transport = No\n[interfaces]\n", encoding="utf-8"
    )
    RNS.Reticulum(str(config))

    def bluetooth():
        try:
            run_bluetooth_interface(PacketStream(connection))
        except EOFError:
            pass

    Thread(target=bluetooth, daemon=True).start()
    uvicorn.run(create_app("field", config, root / "data"), port=web_port, log_level="warning")


@pytest.mark.skipif(os.getenv("RETICOM_NETWORK_TESTS") != "1", reason="explicit real-network integration test")
def test_two_field_phones_discover_join_and_message_over_bluetooth(tmp_path):
    context = multiprocessing.get_context("spawn")
    processes = []
    host, field = port(), port()

    def api(web, path, body=None):
        url = f"http://127.0.0.1:{web}{path}"
        response = client.get(url) if body is None else client.post(url, json=body)
        response.raise_for_status()
        return response.json()

    def sees_message(web, event):
        return any(item["id"] == event["id"] for item in api(web, "/api/feed")["events"])

    try:
        first, second = socket.socketpair()
        with first, second:
            for name, web, connection in (("host", host, first), ("field", field, second)):
                process = context.Process(target=run_field, args=(tmp_path / name, web, connection))
                process.start()
                processes.append(process)
        with httpx.Client(timeout=10, trust_env=False) as client:
            for web in (host, field):
                eventually(lambda: api(web, "/api/health"), timeout=20)
            assert api(field, "/api/network/bluetooth") == {"team": None, "hosting": False, "reachable": False}
            team = api(host, "/api/team/create", {"name": "Bluetooth test"})
            assert api(host, "/api/network/bluetooth") == {"team": team["destination"], "hosting": True, "reachable": False}
            eventually(lambda: any(t["join_code"] == team["join_code"]
                                   for t in api(field, "/api/team/nearby")["teams"]), timeout=25)
            api(field, "/api/team/join", {"join_code": team["join_code"], "callsign": "Field"})
            identity = api(field, "/api/state")["network"]["identity"]
            eventually(lambda: any(r["identity"] == identity
                                   for r in api(host, "/api/team/members")["requests"]), timeout=25)
            pending = api(field, "/api/send", {"type": "chat.message", "message": "From Field"})["event"]
            assert not sees_message(host, pending)
            api(host, "/api/team/members", {"identity": identity, "status": "approved"})
            eventually(lambda: sees_message(host, pending), timeout=25)
            reply = api(host, "/api/send", {"type": "chat.message", "message": "From host"})["event"]
            eventually(lambda: sees_message(field, reply), timeout=25)
            assert api(field, "/api/network/bluetooth") == {"team": team["destination"], "hosting": False, "reachable": True}
            assert api(field, "/api/state")["network"]["interfaces"]["interfaces"][0]["type"] == "BluetoothInterface"
            processes[0].terminate()
            eventually(lambda: not api(field, "/api/state")["network"]["interfaces"]["interfaces"], timeout=15)
            assert api(field, "/api/network/bluetooth") == {"team": team["destination"], "hosting": False, "reachable": False}
    finally:
        for process in processes:
            if process.is_alive():
                process.terminate()
        for process in processes:
            process.join(10)
            if process.is_alive():
                process.kill()
                process.join()
