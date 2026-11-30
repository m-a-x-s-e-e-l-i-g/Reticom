package com.retium.field;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Arrays;

final class BluetoothBeacon {
    // Ten bytes fit alongside a 128-bit service UUID and flags in a legacy BLE advertisement.
    private static final int SIZE = 10;

    static byte[] encode(String team, int psm) {
        if (psm < 128 || psm > 255) throw new IllegalArgumentException("Invalid Bluetooth LE PSM");
        byte[] offer = new byte[SIZE];
        offer[1] = (byte) psm;
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            digest.update((byte) psm);
            byte[] tag = digest.digest(team.getBytes(StandardCharsets.US_ASCII));
            System.arraycopy(tag, 0, offer, 2, SIZE - 2);
            return offer;
        } catch (NoSuchAlgorithmException error) {
            throw new IllegalStateException(error);
        }
    }

    static int psm(byte[] offer) {
        return Byte.toUnsignedInt(offer[1]);
    }

    static boolean matches(byte[] offer, String team) {
        if (offer == null || offer.length != SIZE || offer[0] != 0 || psm(offer) < 128) return false;
        return team.isEmpty() || Arrays.equals(offer, encode(team, psm(offer)));
    }
}
