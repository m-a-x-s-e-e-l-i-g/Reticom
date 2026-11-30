package com.retium.field;

import android.Manifest;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothServerSocket;
import android.bluetooth.BluetoothSocket;
import android.bluetooth.le.AdvertiseCallback;
import android.bluetooth.le.AdvertiseData;
import android.bluetooth.le.AdvertiseSettings;
import android.bluetooth.le.BluetoothLeAdvertiser;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanFilter;
import android.bluetooth.le.ScanResult;
import android.bluetooth.le.ScanSettings;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelUuid;
import android.util.Log;

import com.chaquo.python.Python;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.Closeable;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;

@SuppressLint("MissingPermission")
public final class BluetoothTransport {
    static final String[] PERMISSIONS = {
            Manifest.permission.BLUETOOTH_CONNECT, Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_ADVERTISE
    };
    private static final ParcelUuid SERVICE = ParcelUuid.fromString("f78c135a-a7c1-4747-92c7-0531963d4182");
    private static final String TAG = "ReticomBluetooth";

    private final Context context;
    private final SharedPreferences preferences;
    private final BluetoothAdapter adapter;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ScheduledExecutorService poller = Executors.newSingleThreadScheduledExecutor();
    private volatile boolean enabled;
    private ScheduledFuture<?> polling;
    private boolean closed;
    private String team = "";
    private BluetoothLeScanner scanner;
    private ScanCallback scan;
    private Session session;

    BluetoothTransport(Context context) {
        this.context = context.getApplicationContext();
        BluetoothManager manager = context.getSystemService(BluetoothManager.class);
        adapter = manager == null ? null : manager.getAdapter();
        preferences = settings(context);
        enabled = isEnabled(context);
        refreshPermissions();
    }

    private static SharedPreferences settings(Context context) {
        return context.getSharedPreferences("retium-bluetooth", Context.MODE_PRIVATE);
    }

    static boolean isEnabled(Context context) {
        return settings(context).getBoolean("fallback", true);
    }

    static boolean isSupported(Context context) {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                && context.getPackageManager().hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE);
    }

    static boolean hasPermissions(Context context) {
        for (String permission : PERMISSIONS) {
            if (context.checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED) return false;
        }
        return true;
    }

    boolean isEnabled() {
        return enabled;
    }

    void setEnabled(boolean value) {
        if (closed) return;
        enabled = value;
        preferences.edit().putBoolean("fallback", value).apply();
        refreshPermissions();
    }

    void refreshPermissions() {
        if (closed) return;
        if (enabled && isSupported(context) && hasPermissions(context)) {
            if (polling == null) {
                polling = poller.scheduleWithFixedDelay(this::poll, 0, 6, TimeUnit.SECONDS);
            }
        } else {
            if (polling != null) polling.cancel(false);
            polling = null;
            stopRadio();
        }
    }

    private void poll() {
        if (!enabled) return;
        try {
            if (!radioAvailable()) {
                main.post(this::stopRadio);
                return;
            }
            HttpURLConnection connection = (HttpURLConnection) new URL("http://127.0.0.1:8781/api/network/bluetooth").openConnection();
            connection.setConnectTimeout(1500);
            connection.setReadTimeout(1500);
            JSONObject state;
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(connection.getInputStream(), StandardCharsets.UTF_8))) {
                state = new JSONObject(reader.readLine());
            } finally {
                connection.disconnect();
            }
            String destination = state.isNull("team") ? "" : state.getString("team");
            boolean hosting = state.getBoolean("hosting");
            boolean reachable = state.getBoolean("reachable");
            main.post(() -> update(destination, hosting, reachable));
        } catch (Exception error) {
            main.post(this::stopRadio);
            Log.d(TAG, "Bluetooth state unavailable", error);
        }
    }

    private boolean radioAvailable() {
        return adapter != null && hasPermissions(context) && adapter.isEnabled();
    }

    private void update(String destination, boolean hosting, boolean reachable) {
        if (closed || !enabled) return;
        try {
            if (!radioAvailable()) {
                stopRadio();
                return;
            }
            team = destination;
            if (session != null && !session.matches(destination, hosting)) session.cancel();
            if (hosting || reachable) stopScan();
            if (session != null) return;
            if (hosting && !destination.isEmpty()) {
                start(new Session(destination, null), null);
            } else if (!reachable && scan == null) {
                startScan();
            }
        } catch (RuntimeException error) {
            stopRadio();
            Log.w(TAG, "Could not update Bluetooth fallback", error);
        }
    }

    private void startScan() {
        scanner = adapter.getBluetoothLeScanner();
        if (scanner == null) return;
        scan = new ScanCallback() {
            @Override
            public void onScanResult(int callbackType, ScanResult result) {
                if (result.getScanRecord() == null) return;
                byte[] offer = result.getScanRecord().getServiceData(SERVICE);
                main.post(() -> {
                    if (scan != this || session != null || !BluetoothBeacon.matches(offer, team)) return;
                    stopScan();
                    start(new Session(null, offer), result.getDevice());
                });
            }

            @Override
            public void onScanFailed(int errorCode) {
                main.post(() -> {
                    if (scan == this) stopScan();
                    Log.d(TAG, "Bluetooth scan failed: " + errorCode);
                });
            }
        };
        ScanFilter filter = new ScanFilter.Builder().setServiceData(SERVICE, new byte[]{0}).build();
        ScanSettings settings = new ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_POWER).build();
        scanner.startScan(Collections.singletonList(filter), settings, scan);
    }

    private void stopScan() {
        if (scan == null) return;
        try {
            scanner.stopScan(scan);
        } catch (RuntimeException error) {
            Log.d(TAG, "Bluetooth scan already stopped", error);
        } finally {
            scanner = null;
            scan = null;
        }
    }

    private void start(Session next, BluetoothDevice device) {
        session = next;
        new Thread(() -> {
            try {
                next.run(device);
            } catch (IOException | RuntimeException error) {
                if (!next.cancelled) Log.d(TAG, "Bluetooth link ended", error);
            } finally {
                next.closeSocket();
                main.post(() -> {
                    next.stopAdvertising();
                    if (session == next) session = null;
                });
            }
        }, "retium-bluetooth").start();
    }

    private void stopRadio() {
        stopScan();
        if (session != null) session.cancel();
    }

    void close() {
        closed = true;
        poller.shutdownNow();
        stopRadio();
    }

    public final class Session {
        private final String hostedTeam;
        private final byte[] offer;
        private BluetoothServerSocket listener;
        private BluetoothSocket socket;
        private BluetoothLeAdvertiser advertiser;
        private AdvertiseCallback advertisement;
        private DataInputStream input;
        private DataOutputStream output;
        private volatile boolean cancelled;

        private Session(String hostedTeam, byte[] offer) {
            this.hostedTeam = hostedTeam;
            this.offer = offer;
        }

        private boolean matches(String destination, boolean hosting) {
            return hosting ? destination.equals(hostedTeam) : hostedTeam == null && BluetoothBeacon.matches(offer, destination);
        }

        private void run(BluetoothDevice device) throws IOException {
            BluetoothSocket peer;
            if (hostedTeam != null) {
                try (BluetoothServerSocket server = adapter.listenUsingInsecureL2capChannel()) {
                    synchronized (this) {
                        if (cancelled) return;
                        listener = server;
                    }
                    int psm = server.getPsm();
                    main.post(() -> advertise(psm));
                    peer = server.accept();
                    if (!useSocket(peer)) return;
                } finally {
                    main.post(this::stopAdvertising);
                }
            } else {
                peer = device.createInsecureL2capChannel(BluetoothBeacon.psm(offer));
                if (!useSocket(peer)) return;
                peer.connect();
            }
            if (cancelled) return;
            input = new DataInputStream(peer.getInputStream());
            output = new DataOutputStream(peer.getOutputStream());
            Python.getInstance().getModule("bluetooth_interface").callAttr("run_bluetooth_interface", this);
        }

        private void advertise(int psm) {
            if (cancelled || session != this) return;
            try {
                advertiser = adapter.getBluetoothLeAdvertiser();
                if (advertiser == null) {
                    cancel();
                    return;
                }
                advertisement = new AdvertiseCallback() {
                    @Override
                    public void onStartFailure(int errorCode) {
                        main.post(() -> {
                            Log.d(TAG, "Bluetooth advertisement failed: " + errorCode);
                            if (advertisement == this) cancel();
                        });
                    }
                };
                AdvertiseSettings settings = new AdvertiseSettings.Builder()
                        .setAdvertiseMode(AdvertiseSettings.ADVERTISE_MODE_LOW_POWER).setConnectable(true).build();
                AdvertiseData data = new AdvertiseData.Builder().addServiceData(SERVICE, BluetoothBeacon.encode(hostedTeam, psm)).build();
                advertiser.startAdvertising(settings, data, advertisement);
            } catch (RuntimeException error) {
                cancel();
                Log.w(TAG, "Could not advertise Bluetooth fallback", error);
            }
        }

        private void stopAdvertising() {
            if (advertisement == null) return;
            try {
                advertiser.stopAdvertising(advertisement);
            } catch (RuntimeException error) {
                Log.d(TAG, "Bluetooth advertisement already stopped", error);
            } finally {
                advertiser = null;
                advertisement = null;
            }
        }

        private synchronized boolean useSocket(BluetoothSocket peer) {
            if (cancelled) {
                closeQuietly(peer);
                return false;
            }
            socket = peer;
            return true;
        }

        private void cancel() {
            stopAdvertising();
            synchronized (this) {
                cancelled = true;
                closeQuietly(listener);
                closeSocket();
            }
        }

        public synchronized void closeSocket() {
            closeQuietly(socket);
            socket = null;
        }

        public byte[] readPacket(int minimum, int maximum) throws IOException {
            int size = input.readUnsignedShort();
            if (size < minimum || size > maximum) throw new IOException("Invalid Reticulum packet size: " + size);
            byte[] packet = new byte[size];
            input.readFully(packet);
            return packet;
        }

        public void writePacket(byte[] packet) throws IOException {
            output.writeShort(packet.length);
            output.write(packet);
        }
    }

    private static void closeQuietly(Closeable socket) {
        if (socket == null) return;
        try {
            socket.close();
        } catch (IOException ignored) {
        }
    }
}
