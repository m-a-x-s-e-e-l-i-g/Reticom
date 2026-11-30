"""Carry Reticulum packets over an Android Bluetooth socket."""

from queue import Full, Queue
from threading import Thread

import RNS
from RNS.Interfaces.Interface import Interface


class BluetoothInterface(Interface):
    FIXED_MTU = True

    def __init__(self, socket):
        super().__init__()
        self.name = "Reticom Bluetooth"
        self.HW_MTU = RNS.Reticulum.MTU
        self.IN = True
        self.OUT = True
        self.online = True
        self._socket = socket
        self._outbound = Queue(maxsize=128)

    def __str__(self):
        return f"BluetoothInterface[{self.name}]"

    def run(self):
        reticulum = RNS.Reticulum.get_instance()
        try:
            reticulum._add_interface(self)
            Thread(target=self._write_packets, name="retium-bluetooth-write", daemon=True).start()
            while self.online:
                packet = self._socket.readPacket(RNS.Reticulum.HEADER_MINSIZE, self.HW_MTU)
                self.rxb += len(packet)
                RNS.Transport.inbound(bytes(packet), self)
        finally:
            self.detach()
            RNS.Transport.remove_interface(self)

    def process_outgoing(self, data):
        if self.online:
            try:
                self._outbound.put_nowait(data)
            except Full:
                # Drop under congestion so a slow radio cannot block Reticulum's other links.
                pass

    def _write_packets(self):
        try:
            while self.online:
                packet = self._outbound.get()
                if packet is None:
                    break
                self._socket.writePacket(packet)
                self.txb += len(packet)
        except Exception as error:
            if self.online:
                RNS.log(f"{self} write failed: {error}", RNS.LOG_DEBUG)
            self.detach()

    def detach(self):
        if self.detached:
            return
        self.online = False
        self.detached = True
        self._socket.closeSocket()
        try:
            self._outbound.put_nowait(None)
        except Full:
            pass


def run_bluetooth_interface(socket):
    BluetoothInterface(socket).run()
