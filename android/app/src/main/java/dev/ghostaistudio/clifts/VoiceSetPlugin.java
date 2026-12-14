package dev.ghostaistudio.clifts;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;
import java.util.Locale;

/**
 * First-party Capacitor 9 speech recognition plugin for opt-in voice set logging.
 * Lazily initializes SpeechRecognizer only when tapped (zero boot overhead),
 * prefers Android 12+ on-device recognition when available (with EXTRA_PREFER_OFFLINE fallback),
 * and cleanly resolves stop() every time.
 */
@CapacitorPlugin(
    name = "VoiceSet",
    permissions = {
        @Permission(strings = { Manifest.permission.RECORD_AUDIO }, alias = VoiceSetPlugin.PERM_ALIAS)
    }
)
public class VoiceSetPlugin extends Plugin {
    static final String PERM_ALIAS = "microphone";

    private SpeechRecognizer recognizer;
    private boolean listening = false;
    private String lastPartial = "";

    private boolean isOnDeviceAvailable(Context ctx) {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
            && SpeechRecognizer.isOnDeviceRecognitionAvailable(ctx);
    }

    private String mapPermission(PermissionState state) {
        if (state == PermissionState.GRANTED) return "granted";
        if (state == PermissionState.DENIED) return "denied";
        return "prompt";
    }

    @Override
    protected void handleOnDestroy() {
        destroyRecognizerOnMain(false);
        super.handleOnDestroy();
    }

    @PluginMethod
    public void isAvailable(PluginCall call) {
        Context ctx = getContext();
        boolean onDevice = isOnDeviceAvailable(ctx);
        boolean available = onDevice || SpeechRecognizer.isRecognitionAvailable(ctx);
        JSObject ret = new JSObject();
        ret.put("available", available);
        ret.put("onDeviceSupported", onDevice);
        if (!available) {
            ret.put("reason", "Speech recognition is not available on this device.");
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void checkPermission(PluginCall call) {
        String status = mapPermission(getPermissionState(PERM_ALIAS));
        call.resolve(new JSObject().put("status", status));
    }

    @PluginMethod
    public void requestPermission(PluginCall call) {
        if (getPermissionState(PERM_ALIAS) == PermissionState.GRANTED) {
            call.resolve(new JSObject().put("status", "granted"));
            return;
        }
        requestPermissionForAlias(PERM_ALIAS, call, "handleMicPermission");
    }

    @PermissionCallback
    private void handleMicPermission(PluginCall call) {
        String status = mapPermission(getPermissionState(PERM_ALIAS));
        call.resolve(new JSObject().put("status", status));
    }

    @PluginMethod
    public void start(PluginCall call) {
        Context ctx = getContext();
        boolean onDeviceSupported = isOnDeviceAvailable(ctx);
        boolean available = onDeviceSupported || SpeechRecognizer.isRecognitionAvailable(ctx);
        if (!available) {
            call.resolve(new JSObject().put("started", false));
            notifyListeners("voiceError", new JSObject().put("message", "Speech recognition is not available on this device."));
            return;
        }

        if (getPermissionState(PERM_ALIAS) != PermissionState.GRANTED) {
            call.resolve(new JSObject().put("started", false));
            notifyListeners("voiceError", new JSObject().put("message", "Microphone permission is turned off in Settings."));
            return;
        }

        String language = call.getString("language", Locale.getDefault().toLanguageTag());
        boolean preferOnDevice = Boolean.TRUE.equals(call.getBoolean("preferOnDevice", true));
        boolean useOnDevice = preferOnDevice && onDeviceSupported;

        bridge.getActivity().runOnUiThread(() -> {
            try {
                destroyRecognizerImmediate(false);
                if (useOnDevice && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    recognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(ctx);
                } else {
                    recognizer = SpeechRecognizer.createSpeechRecognizer(ctx);
                }
                lastPartial = "";
                recognizer.setRecognitionListener(new Listener());

                Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, language);
                intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
                intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
                intent.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, ctx.getPackageName());
                if (preferOnDevice) {
                    intent.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true);
                }

                recognizer.startListening(intent);
                listening = true;
                notifyListeners("voiceState", new JSObject().put("state", "listening"));
                call.resolve(new JSObject().put("started", true).put("onDevice", useOnDevice));
            } catch (Exception ex) {
                destroyRecognizerImmediate(true);
                call.resolve(new JSObject().put("started", false));
                notifyListeners("voiceError", new JSObject().put("message", "Could not start speech recognition."));
            }
        });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        bridge.getActivity().runOnUiThread(() -> {
            String pending = lastPartial;
            destroyRecognizerImmediate(true);
            if (!pending.isEmpty()) {
                notifyListeners("voiceFinal", new JSObject().put("transcript", pending));
            }
            call.resolve();
        });
    }

    private void destroyRecognizerOnMain(boolean emitIdle) {
        if (bridge == null || bridge.getActivity() == null) return;
        bridge.getActivity().runOnUiThread(() -> destroyRecognizerImmediate(emitIdle));
    }

    private void destroyRecognizerImmediate(boolean emitIdle) {
        if (recognizer != null) {
            try {
                recognizer.cancel();
                recognizer.destroy();
            } catch (Exception ignored) {
                // Ignore cleanup exceptions on torn-down recognizers.
            }
            recognizer = null;
        }
        lastPartial = "";
        if (listening && emitIdle) {
            listening = false;
            notifyListeners("voiceState", new JSObject().put("state", "idle"));
        } else {
            listening = false;
        }
    }

    private class Listener implements RecognitionListener {
        @Override
        public void onReadyForSpeech(Bundle params) {}

        @Override
        public void onBeginningOfSpeech() {}

        @Override
        public void onRmsChanged(float rmsdB) {}

        @Override
        public void onBufferReceived(byte[] buffer) {}

        @Override
        public void onEndOfSpeech() {}

        @Override
        public void onError(int error) {
            String fallback = lastPartial;
            destroyRecognizerImmediate(true);
            if (!fallback.isEmpty()) {
                notifyListeners("voiceFinal", new JSObject().put("transcript", fallback));
                return;
            }
            if (error == SpeechRecognizer.ERROR_CLIENT) return;
            String msg = (error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT)
                ? "Did not catch that. Try again."
                : "Speech recognition could not complete. Try again.";
            notifyListeners("voiceError", new JSObject().put("message", msg));
        }

        @Override
        public void onResults(Bundle results) {
            ArrayList<String> matches = results != null
                ? results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                : null;
            String best = (matches != null && !matches.isEmpty() && matches.get(0) != null)
                ? matches.get(0).trim()
                : lastPartial;
            destroyRecognizerImmediate(true);
            if (!best.isEmpty()) {
                notifyListeners("voiceFinal", new JSObject().put("transcript", best));
            }
        }

        @Override
        public void onPartialResults(Bundle partialResults) {
            ArrayList<String> matches = partialResults != null
                ? partialResults.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                : null;
            if (matches != null && !matches.isEmpty() && matches.get(0) != null) {
                String text = matches.get(0).trim();
                if (!text.isEmpty()) {
                    lastPartial = text;
                    notifyListeners("voicePartial", new JSObject().put("transcript", text));
                }
            }
        }

        @Override
        public void onEvent(int eventType, Bundle params) {}
    }
}
