package com.retium.field;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.KeyguardManager;
import android.content.Intent;
import android.content.BroadcastReceiver;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Insets;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.hardware.GeomagneticField;
import android.location.Location;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.util.Log;
import android.view.KeyEvent;
import android.view.Surface;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewTreeObserver;
import android.view.WindowInsets;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.ValueCallback;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.widget.Toast;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

import com.google.mlkit.vision.barcode.common.Barcode;
import com.google.mlkit.vision.codescanner.GmsBarcodeScanner;
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions;
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning;

import org.json.JSONArray;
import org.json.JSONObject;

import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.function.Consumer;

public final class MainActivity extends Activity {
    private static final String LOCAL_URL = "http://127.0.0.1:8781/";
    private static final String TTS_TAG = "ReticomTTS";
    private static final String TTS_PREFERENCES = "retium-tts";
    private static final String TTS_VOICE_KEY = "voice-name";
    private static final int PERMISSIONS_REQUEST = 8143;
    private static final int MICROPHONE_PERMISSION_REQUEST = 8144;
    private static final int ROUTING_FILE_REQUEST = 8145;
    private static final int BLUETOOTH_PERMISSION_REQUEST = 8146;
    private static final String BLUETOOTH_PERMISSION_PROMPTED = "bluetooth-permission-prompted";
    private static final long NODE_STARTUP_TIMEOUT_MS = 60_000;
    private static final long WORKSPACE_STARTUP_TIMEOUT_MS = 20_000;
    private ValueCallback<Uri[]> pendingFileChooser;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private WebView webView;
    private OnBackInvokedCallback backCallback;
    private boolean backPending;
    private View startupScreen;
    private TextView startupStatus;
    private boolean startupStarted;
    private boolean openingWorkspace;
    private long workspaceLoadId;
    private final Runnable workspaceTimeout = () -> showStartupError(R.string.startup_workspace_failed);
    private boolean locationForeground;
    private String locationMode = "idle";
    private GmsBarcodeScanner qrScanner;
    private TextToSpeech textToSpeech;
    private volatile boolean textToSpeechReady;
    private PermissionRequest pendingAudioPermissionRequest;
    private SensorManager sensorManager;
    private Sensor rotationSensor;
    private SensorEventListener compassListener;
    private float lastCompassHeading = Float.NaN;
    private volatile boolean compassForeground = false;
    private volatile float compassDeclination = Float.NaN;
    private final CompassBearing compassBearing = new CompassBearing();
    private long lastCompassEmit = 0;
    private boolean hardwarePttReceiverRegistered;
    private final BroadcastReceiver hardwarePttReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(android.content.Context context, Intent intent) {
            if (!RetiumNodeService.ACTION_HARDWARE_PTT.equals(intent.getAction())) return;
            emitHardwarePtt(intent.getStringExtra(RetiumNodeService.EXTRA_HARDWARE_PTT_ACTION));
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            backCallback = this::handleBack;
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, backCallback);
        }
        if (RetiumNodeService.isShuttingDown()) {
            finishAndRemoveTask();
            return;
        }
        FrameLayout container = createStartupScreen();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            getSplashScreen().setOnExitAnimationListener(splash ->
                    splash.animate().alpha(0f).setDuration(120).withEndAction(splash::remove).start());
        }
        container.getViewTreeObserver().addOnDrawListener(new ViewTreeObserver.OnDrawListener() {
            private boolean posted;

            @Override
            public void onDraw() {
                if (posted) return;
                posted = true;
                container.post(() -> {
                    container.getViewTreeObserver().removeOnDrawListener(this);
                    if (isFinishing() || isDestroyed() || RetiumNodeService.isShuttingDown()) return;
                    startupStarted = true;
                    startNodeService(false);
                    configureWebView(container);
                    requestFieldPermissions();
                    configureQrScanner();
                    registerHardwarePttReceiver();
                    configureCompass();
                    if (compassForeground) startCompass();
                    configureTextToSpeech();
                    updateLocationUi();
                    waitForNode(SystemClock.uptimeMillis() + NODE_STARTUP_TIMEOUT_MS);
                });
            }
        });
        setContentView(container);
    }

    @Override
    protected void onStart() {
        super.onStart();
        if (RetiumNodeService.isShuttingDown()) return;
        locationForeground = true;
        updateLocationUi();
        startCompass();
        if (startupStarted) updateNodeServiceVisibility(true);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (RetiumNodeService.isShuttingDown()) return;
        BluetoothTransport bluetooth = RetiumNodeService.bluetoothTransport();
        if (bluetooth != null) bluetooth.refreshPermissions();
        compassForeground = true;
        startCompass();
    }

    @Override
    protected void onPause() {
        compassForeground = false;
        stopCompass();
        emitHardwarePtt("up");
        if (webView != null) webView.evaluateJavascript("window.retiumAndroidHeadingPaused&&window.retiumAndroidHeadingPaused()", null);
        super.onPause();
    }

    private boolean headingForeground() {
        KeyguardManager keyguard = (KeyguardManager) getSystemService(KEYGUARD_SERVICE);
        PowerManager power = (PowerManager) getSystemService(POWER_SERVICE);
        return compassForeground && !LocationUpdateController.isCommsOnly(this) && power != null && power.isInteractive()
                && keyguard != null && !keyguard.isKeyguardLocked();
    }

    @Override
    protected void onStop() {
        locationForeground = false;
        updateLocationUi();
        stopCompass();
        if (startupStarted) updateNodeServiceVisibility(false);
        super.onStop();
    }

    @Override
    protected void onDestroy() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && backCallback != null) {
            getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(backCallback);
        }
        if (hardwarePttReceiverRegistered) {
            unregisterReceiver(hardwarePttReceiver);
            hardwarePttReceiverRegistered = false;
        }
        if (pendingFileChooser != null) {
            pendingFileChooser.onReceiveValue(null);
            pendingFileChooser = null;
        }
        handler.removeCallbacksAndMessages(null);
        if (startupScreen != null) startupScreen.animate().cancel();
        if (pendingAudioPermissionRequest != null) {
            pendingAudioPermissionRequest.deny();
            pendingAudioPermissionRequest = null;
        }
        textToSpeechReady = false;
        if (textToSpeech != null) {
            textToSpeech.stop();
            textToSpeech.shutdown();
            textToSpeech = null;
        }
        if (webView != null) {
            webView.removeJavascriptInterface("RetiumAndroid");
            webView.destroy();
        }
        super.onDestroy();
    }

    private void startNodeService(boolean retry) {
        if (RetiumNodeService.isShuttingDown()) return;
        if (retry) RetiumNodeService.startupMessage = R.string.startup_runtime;
        Intent service = new Intent(this, RetiumNodeService.class)
                .setAction(BackgroundAlertController.ACTION_APP_VISIBILITY)
                .putExtra(BackgroundAlertController.EXTRA_APP_FOREGROUND, locationForeground)
                .putExtra(RetiumNodeService.EXTRA_RETRY_STARTUP, retry);
        startForegroundService(service);
    }

    private void configureCompass() {
        sensorManager = (SensorManager) getSystemService(SENSOR_SERVICE);
        rotationSensor = sensorManager.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR);
        compassListener = new SensorEventListener() {
            @Override
            public void onSensorChanged(SensorEvent event) {
                if (!headingForeground()) return;
                float[] rotation = new float[9];
                float[] adjusted = new float[9];
                SensorManager.getRotationMatrixFromVector(rotation, event.values);
                int displayRotation = getWindowManager().getDefaultDisplay().getRotation();
                switch (displayRotation) {
                    case Surface.ROTATION_90:
                        SensorManager.remapCoordinateSystem(rotation, SensorManager.AXIS_Y, SensorManager.AXIS_MINUS_X, adjusted);
                        break;
                    case Surface.ROTATION_180:
                        SensorManager.remapCoordinateSystem(rotation, SensorManager.AXIS_MINUS_X, SensorManager.AXIS_MINUS_Y, adjusted);
                        break;
                    case Surface.ROTATION_270:
                        SensorManager.remapCoordinateSystem(rotation, SensorManager.AXIS_MINUS_Y, SensorManager.AXIS_X, adjusted);
                        break;
                    default:
                        System.arraycopy(rotation, 0, adjusted, 0, rotation.length);
                }
                float heading = compassBearing.heading(adjusted);
                if (Float.isNaN(heading)) return;
                if (!Float.isNaN(compassDeclination)) heading = (heading + compassDeclination + 360f) % 360f;
                float change = Float.isNaN(lastCompassHeading)
                        ? 360f
                        : Math.abs(((heading - lastCompassHeading + 540f) % 360f) - 180f);
                long now = SystemClock.elapsedRealtime();
                if (now - lastCompassEmit < 50 || (change < 0.35f && now - lastCompassEmit < 500)) return;
                lastCompassEmit = now;
                lastCompassHeading = heading;
                emitCompassHeading();
            }

            @Override
            public void onAccuracyChanged(Sensor sensor, int accuracy) {
                // Keep the tape available while Android recalibrates magnetic accuracy.
            }
        };
    }

    private void registerHardwarePttReceiver() {
        IntentFilter filter = new IntentFilter(RetiumNodeService.ACTION_HARDWARE_PTT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(hardwarePttReceiver, filter, RECEIVER_NOT_EXPORTED);
        } else {
            registerReceiver(hardwarePttReceiver, filter);
        }
        hardwarePttReceiverRegistered = true;
    }

    private void startCompass() {
        if (!LocationUpdateController.isCommsOnly(this) && sensorManager != null && rotationSensor != null && compassListener != null) {
            sensorManager.registerListener(compassListener, rotationSensor, SensorManager.SENSOR_DELAY_UI);
        }
    }

    private void emitCompassHeading() {
        if (webView == null || Float.isNaN(lastCompassHeading) || !headingForeground()) return;
        webView.evaluateJavascript(
                "window.retiumAndroidHeading&&window.retiumAndroidHeading(" + lastCompassHeading + ")",
                null
        );
    }

    private void stopCompass() {
        if (sensorManager != null && compassListener != null) {
            sensorManager.unregisterListener(compassListener);
        }
        lastCompassHeading = Float.NaN;
    }

    private void updateNodeServiceVisibility(boolean foreground) {
        if (RetiumNodeService.isShuttingDown()) return;
        Intent service = new Intent(this, RetiumNodeService.class)
                .setAction(BackgroundAlertController.ACTION_APP_VISIBILITY)
                .putExtra(BackgroundAlertController.EXTRA_APP_FOREGROUND, foreground);
        startService(service);
    }

    private void updateBackgroundAlertPreference(boolean enabled) {
        if (RetiumNodeService.isShuttingDown()) return;
        BackgroundAlertController.setAlertsEnabled(this, enabled);
        Intent service = new Intent(this, RetiumNodeService.class)
                .setAction(BackgroundAlertController.ACTION_ALERTS_ENABLED)
                .putExtra(BackgroundAlertController.EXTRA_ALERTS_ENABLED, enabled);
        startService(service);
    }

    private void notifyBackgroundTtsVoiceChanged() {
        if (RetiumNodeService.isShuttingDown()) return;
        Intent service = new Intent(this, RetiumNodeService.class)
                .setAction(BackgroundAlertController.ACTION_TTS_VOICE_CHANGED);
        startService(service);
    }

    private void updateAutomaticLocationPreference(boolean enabled) {
        if (RetiumNodeService.isShuttingDown()) return;
        LocationUpdateController.setEnabled(this, enabled);
        Intent service = new Intent(this, RetiumNodeService.class)
                .setAction(RetiumNodeService.ACTION_AUTOMATIC_LOCATION)
                .putExtra(RetiumNodeService.EXTRA_AUTOMATIC_LOCATION, enabled);
        startService(service);
    }

    private void updateLocationUi() {
        LocationUpdateController controller = RetiumNodeService.locationUpdates();
        if (controller == null) return;
        controller.setUi(locationForeground ? locationMode : "idle", locationForeground ? location -> {
            if (webView != null) webView.evaluateJavascript("window.retiumAndroidLocation?.(" + locationJson(location) + ")", null);
        } : null);
    }

    private String locationJson(Location location) {
        if (location == null || !LocationUpdateController.hasPermission(this)) return "null";
        try {
            JSONObject result = new JSONObject();
            result.put("latitude", location.getLatitude());
            result.put("longitude", location.getLongitude());
            if (location.hasAccuracy()) result.put("accuracy", location.getAccuracy());
            if (location.hasAltitude()) result.put("altitude", location.getAltitude());
            result.put("timestamp", location.getTime());
            result.put("approximate", !LocationUpdateController.hasPrecisePermission(this));
            return result.toString();
        } catch (Exception error) {
            return "null";
        }
    }

    private void requestFieldPermissions() {
        List<String> needed = new ArrayList<>();
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            needed.add(Manifest.permission.RECORD_AUDIO);
        }
        if (!LocationUpdateController.hasPermission(this)) {
            needed.add(Manifest.permission.ACCESS_COARSE_LOCATION);
            needed.add(Manifest.permission.ACCESS_FINE_LOCATION);
        }
        if (android.os.Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            needed.add(Manifest.permission.POST_NOTIFICATIONS);
        }
        SharedPreferences activitySettings = getPreferences(MODE_PRIVATE);
        if (BluetoothTransport.isSupported(this) && BluetoothTransport.isEnabled(this)
                && !BluetoothTransport.hasPermissions(this)
                && !activitySettings.getBoolean(BLUETOOTH_PERMISSION_PROMPTED, false)) {
            needed.addAll(Arrays.asList(BluetoothTransport.PERMISSIONS));
            activitySettings.edit().putBoolean(BLUETOOTH_PERMISSION_PROMPTED, true).apply();
        }
        if (!needed.isEmpty()) {
            requestPermissions(needed.toArray(new String[0]), PERMISSIONS_REQUEST);
        }
    }

    @Override
    public void onRequestPermissionsResult(
            int requestCode,
            String[] permissions,
            int[] grantResults
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == PERMISSIONS_REQUEST) {
            updateNodeServiceVisibility(locationForeground);
            BluetoothTransport bluetooth = RetiumNodeService.bluetoothTransport();
            if (bluetooth != null) bluetooth.refreshPermissions();
        }
        if (requestCode == PERMISSIONS_REQUEST || requestCode == MICROPHONE_PERMISSION_REQUEST) {
            resolvePendingAudioPermissionRequest();
        }
        if (requestCode == BLUETOOTH_PERMISSION_REQUEST) {
            BluetoothTransport bluetooth = RetiumNodeService.bluetoothTransport();
            if (bluetooth != null && BluetoothTransport.hasPermissions(this)) {
                bluetooth.setEnabled(true);
                Toast.makeText(this, "Bluetooth fallback enabled.", Toast.LENGTH_SHORT).show();
            } else {
                Toast.makeText(this, "Allow Nearby devices in Android app settings to use Bluetooth fallback.", Toast.LENGTH_LONG).show();
            }
        }
    }

    private void showBluetoothFallback() {
        String url = webView == null ? null : webView.getUrl();
        if (url == null || !isLocalOrigin(Uri.parse(url)) || isFinishing()) return;
        BluetoothTransport bluetooth = RetiumNodeService.bluetoothTransport();
        if (bluetooth == null) return;
        AlertDialog.Builder dialog = new AlertDialog.Builder(this).setTitle("Bluetooth fallback");
        if (!BluetoothTransport.isSupported(this)) {
            dialog.setMessage("Bluetooth fallback requires Android 12 or later and Bluetooth Low Energy.")
                    .setPositiveButton("Close", null);
        } else if (bluetooth.isEnabled() && BluetoothTransport.hasPermissions(this)) {
            dialog.setMessage("Field can connect automatically to a nearby team host. Keep Bluetooth on.")
                    .setPositiveButton("Close", null)
                    .setNegativeButton("Turn off", (d, which) -> bluetooth.setEnabled(false));
        } else {
            dialog.setMessage("Find a nearby Field team host over Bluetooth when your usual connection is unavailable.")
                    .setPositiveButton(bluetooth.isEnabled() ? "Allow Nearby devices" : "Turn on", (d, which) -> {
                        if (BluetoothTransport.hasPermissions(this)) {
                            bluetooth.setEnabled(true);
                            Toast.makeText(this, "Bluetooth fallback enabled.", Toast.LENGTH_SHORT).show();
                        } else {
                            requestPermissions(BluetoothTransport.PERMISSIONS, BLUETOOTH_PERMISSION_REQUEST);
                        }
                    })
                    .setNegativeButton("Cancel", null);
        }
        dialog.show();
    }

    private void configureQrScanner() {
        GmsBarcodeScannerOptions options = new GmsBarcodeScannerOptions.Builder()
                .setBarcodeFormats(Barcode.FORMAT_QR_CODE)
                .enableAutoZoom()
                .build();
        qrScanner = GmsBarcodeScanning.getClient(this, options);
    }

    private FrameLayout createStartupScreen() {
        FrameLayout container = new FrameLayout(this);
        container.setBackgroundColor(getColor(R.color.retium_black));
        container.setOnApplyWindowInsetsListener((view, windowInsets) -> {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                int handled = WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout();
                Insets padding = windowInsets.getInsets(handled);
                view.setPadding(padding.left, padding.top, padding.right, padding.bottom);
                // The container already applied these insets. Keep IME updates flowing to WebView.
                return new WindowInsets.Builder(windowInsets).setInsets(handled, Insets.NONE).build();
            }
            view.setPadding(
                    windowInsets.getSystemWindowInsetLeft(),
                    windowInsets.getSystemWindowInsetTop(),
                    windowInsets.getSystemWindowInsetRight(),
                    windowInsets.getSystemWindowInsetBottom()
            );
            return windowInsets;
        });
        startupScreen = getLayoutInflater().inflate(R.layout.field_startup, container, false);
        startupStatus = startupScreen.findViewById(R.id.startup_status);
        startupScreen.findViewById(R.id.startup_retry).setOnClickListener(button -> {
            button.setVisibility(View.GONE);
            startupScreen.findViewById(R.id.startup_progress).setVisibility(View.VISIBLE);
            startupStatus.setText(R.string.startup_runtime);
            startNodeService(true);
            waitForNode(SystemClock.uptimeMillis() + NODE_STARTUP_TIMEOUT_MS);
        });
        container.addView(startupScreen);
        return container;
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void configureWebView(FrameLayout container) {
        webView = new WebView(this);
        webView.setBackgroundColor(getColor(R.color.retium_black));
        webView.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        clearWebCacheAfterUpgrade();
        container.addView(webView, 0, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        webView.addJavascriptInterface(new AndroidBridge(), "RetiumAndroid");
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                if (url.startsWith(LOCAL_URL)) {
                    emitCompassHeading();
                }
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if ("127.0.0.1".equals(uri.getHost()) || "localhost".equals(uri.getHost())) {
                    return false;
                }
                startActivity(new Intent(Intent.ACTION_VIEW, uri));
                return true;
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (!isLocalOrigin(Uri.parse(view.getUrl()))) return false;
                if (pendingFileChooser != null) pendingFileChooser.onReceiveValue(null);
                pendingFileChooser = callback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                try { startActivityForResult(intent, ROUTING_FILE_REQUEST); }
                catch (android.content.ActivityNotFoundException error) {
                    pendingFileChooser.onReceiveValue(null);
                    pendingFileChooser = null;
                }
                return true;
            }

            @Override
            public void onPermissionRequest(PermissionRequest request) {
                runOnUiThread(() -> {
                    if (!isLocalOrigin(request.getOrigin()) || !requestsAudioCapture(request)) {
                        request.deny();
                        return;
                    }
                    if (checkSelfPermission(Manifest.permission.RECORD_AUDIO)
                            == PackageManager.PERMISSION_GRANTED) {
                        request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
                        return;
                    }
                    if (pendingAudioPermissionRequest != null) pendingAudioPermissionRequest.deny();
                    pendingAudioPermissionRequest = request;
                    requestPermissions(
                            new String[]{Manifest.permission.RECORD_AUDIO},
                            MICROPHONE_PERMISSION_REQUEST
                    );
                });
            }

            @Override
            public void onPermissionRequestCanceled(PermissionRequest request) {
                if (pendingAudioPermissionRequest == request) {
                    pendingAudioPermissionRequest = null;
                }
            }

            @Override
            public void onGeolocationPermissionsShowPrompt(
                    String origin,
                    GeolocationPermissions.Callback callback
            ) {
                callback.invoke(
                        origin,
                        LocationUpdateController.hasPermission(MainActivity.this),
                        false
                );
            }
        });
    }

    private boolean isLocalOrigin(Uri origin) {
        return origin != null
                && "http".equals(origin.getScheme())
                && "127.0.0.1".equals(origin.getHost())
                && origin.getPort() == 8781;
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == ROUTING_FILE_REQUEST && pendingFileChooser != null) {
            Uri[] files = null;
            if (resultCode == RESULT_OK && data != null) {
                android.content.ClipData items = data.getClipData();
                if (items != null) {
                    files = new Uri[items.getItemCount()];
                    for (int i = 0; i < files.length; i++) files[i] = items.getItemAt(i).getUri();
                } else if (data.getData() != null) {
                    files = new Uri[]{data.getData()};
                }
            }
            pendingFileChooser.onReceiveValue(files);
            pendingFileChooser = null;
        }
    }

    private boolean requestsAudioCapture(PermissionRequest request) {
        for (String resource : request.getResources()) {
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) return true;
        }
        return false;
    }

    private void resolvePendingAudioPermissionRequest() {
        if (pendingAudioPermissionRequest == null) return;
        PermissionRequest request = pendingAudioPermissionRequest;
        pendingAudioPermissionRequest = null;
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO)
                == PackageManager.PERMISSION_GRANTED) {
            request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
        } else {
            request.deny();
        }
    }

    private void clearWebCacheAfterUpgrade() {
        try {
            long updateTime = getPackageManager()
                    .getPackageInfo(getPackageName(), 0)
                    .lastUpdateTime;
            SharedPreferences preferences = getSharedPreferences(
                    "retium-shell",
                    MODE_PRIVATE
            );
            if (preferences.getLong("cached-update-time", -1) != updateTime) {
                webView.clearCache(true);
                preferences.edit().putLong("cached-update-time", updateTime).apply();
            }
        } catch (PackageManager.NameNotFoundException error) {
            webView.clearCache(true);
        }
    }

    private void configureTextToSpeech() {
        textToSpeech = new TextToSpeech(getApplicationContext(), status -> {
            if (status != TextToSpeech.SUCCESS || textToSpeech == null) {
                Log.e(TTS_TAG, "Android TTS initialisation failed: " + status);
                textToSpeechReady = false;
                return;
            }
            int languageResult = textToSpeech.setLanguage(Locale.US);
            if (languageResult == TextToSpeech.LANG_MISSING_DATA
                    || languageResult == TextToSpeech.LANG_NOT_SUPPORTED) {
                languageResult = textToSpeech.setLanguage(Locale.getDefault());
            }
            if (languageResult == TextToSpeech.LANG_MISSING_DATA
                    || languageResult == TextToSpeech.LANG_NOT_SUPPORTED) {
                Log.e(TTS_TAG, "No usable Android TTS language is installed");
                textToSpeechReady = false;
                return;
            }
            textToSpeech.setSpeechRate(0.96f);
            textToSpeech.setPitch(0.92f);
            restoreTtsVoice();
            textToSpeech.setAudioAttributes(
                    new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                            .build()
            );
            textToSpeech.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override
                public void onStart(String utteranceId) {
                    Log.i(TTS_TAG, "started " + utteranceId);
                    emitTtsEvent(utteranceId, "started");
                }

                @Override
                public void onDone(String utteranceId) {
                    Log.i(TTS_TAG, "done " + utteranceId);
                    emitTtsEvent(utteranceId, "done");
                }

                @Override
                public void onError(String utteranceId) {
                    Log.e(TTS_TAG, "failed " + utteranceId);
                    emitTtsEvent(utteranceId, "error");
                }

                @Override
                public void onError(String utteranceId, int errorCode) {
                    Log.e(TTS_TAG, "failed " + utteranceId + ": " + errorCode);
                    emitTtsEvent(utteranceId, "error");
                }

                @Override
                public void onStop(String utteranceId, boolean interrupted) {
                    emitTtsEvent(utteranceId, "stopped");
                }
            });
            textToSpeechReady = true;
            Log.i(TTS_TAG, "Android TTS ready");
        });
    }

    private Voice findTtsVoice(String voiceName) {
        if (textToSpeech == null || voiceName == null || voiceName.isEmpty()) return null;
        Set<Voice> voices = textToSpeech.getVoices();
        if (voices == null) return null;
        for (Voice voice : voices) {
            if (voiceName.equals(voice.getName())) return voice;
        }
        return null;
    }

    private void restoreTtsVoice() {
        String voiceName = getSharedPreferences(TTS_PREFERENCES, MODE_PRIVATE)
                .getString(TTS_VOICE_KEY, "");
        Voice voice = TtsVoicePolicy.apply(textToSpeech, voiceName);
        if (voice != null) {
            Log.i(TTS_TAG, (voiceName == null || voiceName.isEmpty()
                    ? "Applied default voice "
                    : "Restored voice ") + voice.getName());
        }
    }

    private boolean selectTtsVoice(String voiceName, boolean persist) {
        if (!textToSpeechReady || textToSpeech == null) return false;
        Voice voice = findTtsVoice(voiceName);
        if (voice == null || textToSpeech.setVoice(voice) != TextToSpeech.SUCCESS) return false;
        if (persist) {
            getSharedPreferences(TTS_PREFERENCES, MODE_PRIVATE)
                    .edit()
                    .putString(TTS_VOICE_KEY, voiceName)
                    .apply();
        }
        return true;
    }

    private void emitTtsEvent(String utteranceId, String state) {
        runOnUiThread(() -> {
            if (webView == null) return;
            webView.evaluateJavascript(
                    "window.retiumAndroidTtsEvent?.("
                            + JSONObject.quote(utteranceId) + ","
                            + JSONObject.quote(state) + ")",
                    null
            );
        });
    }

    private void waitForNode(long deadline) {
        if (RetiumNodeService.isShuttingDown() || isFinishing() || isDestroyed()) return;
        int message = RetiumNodeService.startupMessage;
        if (message != R.string.startup_node_failed && !startupStatus.getText().equals(getText(message))) {
            startupStatus.setText(message);
        }
        new Thread(() -> {
            boolean ready = false;
            try {
                HttpURLConnection connection = (HttpURLConnection)
                        new URL(LOCAL_URL + "api/health").openConnection();
                connection.setConnectTimeout(500);
                connection.setReadTimeout(500);
                ready = connection.getResponseCode() == 200;
                connection.disconnect();
            } catch (Exception ignored) {
                // The Python runtime and Reticulum need a moment on first launch.
            }
            boolean nodeReady = ready;
            handler.post(() -> {
                if (RetiumNodeService.isShuttingDown() || isFinishing() || isDestroyed()) return;
                if (nodeReady) {
                    startupStatus.setText(R.string.startup_workspace);
                    openingWorkspace = true;
                    workspaceLoadId++;
                    handler.postDelayed(workspaceTimeout, WORKSPACE_STARTUP_TIMEOUT_MS);
                    webView.loadUrl(LOCAL_URL);
                } else if (RetiumNodeService.startupMessage != R.string.startup_node_failed
                        && SystemClock.uptimeMillis() < deadline) {
                    handler.postDelayed(() -> waitForNode(deadline), 500);
                } else {
                    showStartupError(R.string.startup_node_failed);
                }
            });
        }, "retium-health").start();
    }

    private void showStartupError(int message) {
        openingWorkspace = false;
        handler.removeCallbacks(workspaceTimeout);
        webView.stopLoading();
        startupStatus.setText(message);
        startupScreen.findViewById(R.id.startup_progress).setVisibility(View.GONE);
        startupScreen.findViewById(R.id.startup_retry).setVisibility(View.VISIBLE);
    }

    private void finishWorkspaceStartup(boolean ready) {
        if (!openingWorkspace || isFinishing() || isDestroyed()) return;
        String url = webView.getUrl();
        if (url == null || !isLocalOrigin(Uri.parse(url))) return;
        if (!ready) {
            showStartupError(R.string.startup_workspace_failed);
            return;
        }
        webView.postVisualStateCallback(workspaceLoadId, new WebView.VisualStateCallback() {
            @Override
            public void onComplete(long loadId) {
                if (!openingWorkspace || loadId != workspaceLoadId || isFinishing() || isDestroyed()) return;
                openingWorkspace = false;
                handler.removeCallbacks(workspaceTimeout);
                startupScreen.animate().alpha(0f).setDuration(180).withEndAction(() -> {
                    ((ViewGroup) startupScreen.getParent()).removeView(startupScreen);
                    startupScreen = null;
                    startupStatus = null;
                    webView.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_AUTO);
                }).start();
            }
        });
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (isHardwarePttKey(event)) {
            if (event.getAction() == KeyEvent.ACTION_DOWN) {
                if (event.getRepeatCount() == 0) emitHardwarePtt("down");
            } else if (event.getAction() == KeyEvent.ACTION_UP) {
                emitHardwarePtt("up");
            }
            return true;
        }
        return super.dispatchKeyEvent(event);
    }

    private boolean isHardwarePttKey(KeyEvent event) {
        int keyCode = event.getKeyCode();
        // Android 36 introduced the F13–F24 constants; the app compiles against 35.
        return keyCode == KeyEvent.KEYCODE_HEADSETHOOK || keyCode == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE
                || keyCode == KeyEvent.KEYCODE_F9 || (keyCode >= 326 && keyCode <= 337);
    }

    private void emitHardwarePtt(String action) {
        runOnUiThread(() -> {
            if (webView == null) return;
            String function = "down".equals(action)
                    ? "retiumHardwarePttDown"
                    : "retiumHardwarePttUp";
            webView.evaluateJavascript("window." + function + "?.()", null);
        });
    }

    @Override
    public void onBackPressed() {
        handleBack();
    }

    private void handleBack() {
        if (backPending || isFinishing() || isDestroyed()) return;
        if (webView == null || webView.getUrl() == null || !isLocalOrigin(Uri.parse(webView.getUrl()))) {
            finishBack();
            return;
        }
        backPending = true;
        webView.evaluateJavascript("window.reticomAndroidBack?.() === true", result -> {
            backPending = false;
            if (!"true".equals(result) && !isFinishing() && !isDestroyed() && locationForeground) finishBack();
        });
    }

    private void finishBack() {
        if (webView != null && webView.canGoBack()) webView.goBack();
        else moveTaskToBack(true);
    }

    private final class AndroidBridge {
        @JavascriptInterface
        public void workspaceStartupStage(String stage) {
            runOnUiThread(() -> {
                if (!openingWorkspace || isFinishing() || isDestroyed()) return;
                String url = webView.getUrl();
                if (url == null || !isLocalOrigin(Uri.parse(url))) return;
                if ("team".equals(stage)) startupStatus.setText(R.string.startup_team);
                if ("map".equals(stage)) startupStatus.setText(R.string.startup_map);
            });
        }

        @JavascriptInterface
        public void finishWorkspaceStartup(boolean ready) {
            runOnUiThread(() -> MainActivity.this.finishWorkspaceStartup(ready));
        }

        @JavascriptInterface
        public void openBluetoothFallback() {
            runOnUiThread(MainActivity.this::showBluetoothFallback);
        }

        @JavascriptInterface
        public boolean isHeadingScreenActive() {
            return headingForeground();
        }

        @JavascriptInterface
        public boolean isHeadingSharingActive() {
            return headingForeground() && !Float.isNaN(compassDeclination);
        }

        @JavascriptInterface
        public void setCompassLocation(double latitude, double longitude, double altitude) {
            if (!Double.isFinite(latitude) || !Double.isFinite(longitude)
                    || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return;
            compassDeclination = new GeomagneticField((float) latitude, (float) longitude,
                    Double.isFinite(altitude) ? (float) altitude : 0f, System.currentTimeMillis()).getDeclination();
        }

        @JavascriptInterface
        public String getLastKnownLocation() {
            LocationUpdateController controller = RetiumNodeService.locationUpdates();
            return locationJson(controller == null ? null : controller.getBestRecentLocation());
        }

        @JavascriptInterface
        public String getCommsLocation() {
            LocationUpdateController controller = RetiumNodeService.locationUpdates();
            return locationJson(controller == null || !LocationUpdateController.isCommsOnly(MainActivity.this)
                    ? null : controller.getLatestCachedLocation());
        }

        @JavascriptInterface
        public boolean isCommsOnly() {
            return LocationUpdateController.isCommsOnly(MainActivity.this);
        }

        @JavascriptInterface
        public void setCommsOnly(boolean enabled) {
            LocationUpdateController.setCommsOnly(MainActivity.this, enabled);
            runOnUiThread(() -> {
                updateLocationUi();
                if (enabled) stopCompass();
                else if (compassForeground) startCompass();
                updateNodeServiceVisibility(locationForeground);
            });
        }

        @JavascriptInterface
        public boolean hasPreciseLocation() {
            return LocationUpdateController.hasPrecisePermission(MainActivity.this);
        }

        @JavascriptInterface
        public boolean hasLocationPermission() {
            return LocationUpdateController.hasPermission(MainActivity.this);
        }

        @JavascriptInterface
        public void setLocationDemand(boolean joined, String mode) {
            runOnUiThread(() -> {
                locationMode = "navigation".equals(mode) ? "navigation" : "map".equals(mode) ? "map" : "idle";
                LocationUpdateController controller = RetiumNodeService.locationUpdates();
                if (controller != null) controller.setTeamJoined(joined);
                updateLocationUi();
            });
        }

        @JavascriptInterface
        public void requestFreshLocation(long requestId) {
            runOnUiThread(() -> {
                Consumer<Location> reply = location -> {
                    if (webView != null) webView.evaluateJavascript(
                            "window.retiumAndroidFreshLocation?.(" + requestId + "," + locationJson(location) + ")", null);
                };
                LocationUpdateController controller = RetiumNodeService.locationUpdates();
                if (controller != null && locationForeground) controller.requestFresh(reply);
                else reply.accept(null);
            });
        }

        @JavascriptInterface
        public boolean isTtsReady() {
            return textToSpeechReady && textToSpeech != null;
        }

        @JavascriptInterface
        public boolean speakText(String utteranceId, String text) {
            if (!isTtsReady() || text == null || text.trim().isEmpty()) return false;
            Bundle parameters = new Bundle();
            parameters.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, 0.9f);
            return textToSpeech.speak(
                    text,
                    TextToSpeech.QUEUE_FLUSH,
                    parameters,
                    utteranceId
            ) == TextToSpeech.SUCCESS;
        }

        @JavascriptInterface
        public String getTtsVoices() {
            JSONObject payload = new JSONObject();
            JSONArray available = new JSONArray();
            try {
                if (isTtsReady()) {
                    Set<Voice> voiceSet = textToSpeech.getVoices();
                    List<Voice> voices = voiceSet == null
                            ? new ArrayList<>()
                            : new ArrayList<>(voiceSet);
                    voices.sort(Comparator
                            .comparing((Voice voice) -> voice.getLocale().getDisplayName(Locale.ENGLISH))
                            .thenComparing(Voice::getName));
                    for (Voice voice : voices) {
                        JSONObject item = new JSONObject();
                        item.put("id", voice.getName());
                        item.put("locale", voice.getLocale().toLanguageTag());
                        item.put("language", voice.getLocale().getDisplayName(Locale.ENGLISH));
                        item.put("network", voice.isNetworkConnectionRequired());
                        available.put(item);
                    }
                    Voice selected = textToSpeech.getVoice();
                    payload.put("selected", selected == null ? "" : selected.getName());
                } else {
                    payload.put("selected", "");
                }
                payload.put("voices", available);
                return payload.toString();
            } catch (Exception error) {
                Log.e(TTS_TAG, "Could not list Android TTS voices", error);
                return "{\"selected\":\"\",\"voices\":[]}";
            }
        }

        @JavascriptInterface
        public boolean setTtsVoice(String voiceName) {
            boolean selected = selectTtsVoice(voiceName, true);
            if (selected) notifyBackgroundTtsVoiceChanged();
            return selected;
        }

        @JavascriptInterface
        public boolean previewTtsVoice(String voiceName) {
            if (!selectTtsVoice(voiceName, true)) return false;
            notifyBackgroundTtsVoiceChanged();
            Bundle parameters = new Bundle();
            parameters.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, 0.9f);
            textToSpeech.stop();
            return textToSpeech.speak(
                    "Reticom voice check. Incoming message ready.",
                    TextToSpeech.QUEUE_FLUSH,
                    parameters,
                    "retium-voice-preview-" + System.currentTimeMillis()
            ) == TextToSpeech.SUCCESS;
        }

        @JavascriptInterface
        public void stopTts() {
            if (textToSpeech != null) textToSpeech.stop();
        }

        @JavascriptInterface
        public void setIncomingAlertsEnabled(boolean enabled) {
            updateBackgroundAlertPreference(enabled);
        }

        @JavascriptInterface
        public boolean isAutomaticLocationEnabled() {
            return LocationUpdateController.isEnabled(MainActivity.this);
        }

        @JavascriptInterface
        public void setAutomaticLocationEnabled(boolean enabled) {
            updateAutomaticLocationPreference(enabled);
        }

        @JavascriptInterface
        public void syncSeenIncomingEventIds(String encodedIds) {
            BackgroundAlertController.mergeSeenEventIds(MainActivity.this, encodedIds);
        }

        @JavascriptInterface
        public String getSeenIncomingEventIds() {
            return BackgroundAlertController.seenEventIdsJson(MainActivity.this);
        }

        @JavascriptInterface
        public void scanQr() {
            runOnUiThread(() -> qrScanner.startScan()
                    .addOnSuccessListener(barcode -> {
                        String value = barcode.getRawValue();
                        if (value == null) value = "";
                        webView.evaluateJavascript(
                                "window.retiumAndroidQrResult(" + JSONObject.quote(value) + ")",
                                null
                        );
                    })
                    .addOnCanceledListener(() -> webView.evaluateJavascript(
                            "window.retiumAndroidQrError('')",
                            null
                    ))
                    .addOnFailureListener(error -> webView.evaluateJavascript(
                            "window.retiumAndroidQrError(" + JSONObject.quote(
                                    "QR scanner unavailable: " + error.getMessage()
                            ) + ")",
                            null
                    )));
        }
    }
}
