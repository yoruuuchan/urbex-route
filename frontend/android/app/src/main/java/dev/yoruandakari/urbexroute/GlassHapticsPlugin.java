package dev.yoruandakari.urbexroute;

import android.app.Activity;
import android.content.Context;
import android.media.AudioAttributes;
import android.os.Build;
import android.os.VibrationAttributes;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.provider.Settings;
import android.view.HapticFeedbackConstants;
import android.view.View;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Semantic Apple-crisp haptics bridge for Android:
 * - Standard UI semantics always route through View.performHapticFeedback(HapticFeedbackConstants.*)
 *   without FLAG_IGNORE_GLOBAL_SETTING so the OS/OEM HAL honors motor tuning and system settings.
 * - FPV Easter-egg cues use a dedicated capability-based VibrationEffect.Composition channel with
 *   USAGE_TOUCH on API 33+ and AudioAttributes + HAPTIC_FEEDBACK_ENABLED guard on API 30-32.
 */
@CapacitorPlugin(name = "GlassHaptics")
public class GlassHapticsPlugin extends Plugin {

    private static final int NO_HAPTIC = -1;

    @PluginMethod
    public void trigger(PluginCall call) {
        String semantic = call.getString("semantic", "");
        boolean frequent = Boolean.TRUE.equals(call.getBoolean("frequent", false));
        int constant = resolveStandardConstant(semantic, frequent);
        if (constant != NO_HAPTIC) {
            performViewHaptic(constant);
        }
        call.resolve();
    }

    @PluginMethod
    public void playFpvCue(PluginCall call) {
        String cue = call.getString("cue", "");
        if (cue == null || cue.isEmpty()) {
            call.resolve();
            return;
        }

        Vibrator vibrator = getVibrator();
        if (vibrator == null || !vibrator.hasVibrator()) {
            call.resolve();
            return;
        }

        // Tier A: API 31+ hardware primitives checked via areAllPrimitivesSupported()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            VibrationEffect composed = buildFpvComposition(cue, vibrator);
            if (composed != null) {
                vibrateTouch(vibrator, composed);
                call.resolve();
                return;
            }
        }

        // Tier B: API 30+ predefined effects checked via areAllEffectsSupported() (key beats only)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            int predefinedId = resolveFpvPredefinedEffectId(cue);
            if (predefinedId == NO_HAPTIC) {
                call.resolve();
                return;
            }
            if (vibrator.areAllEffectsSupported(predefinedId) == Vibrator.VIBRATION_EFFECT_SUPPORT_YES) {
                vibrateTouch(vibrator, VibrationEffect.createPredefined(predefinedId));
                call.resolve();
                return;
            }
        }

        // Tier C: Fallback to View.performHapticFeedback for key beats only
        int fallbackConstant = resolveFpvFallbackConstant(cue);
        if (fallbackConstant != NO_HAPTIC) {
            performViewHaptic(fallbackConstant);
        }
        call.resolve();
    }

    @PluginMethod
    public void cancelFpv(PluginCall call) {
        try {
            Vibrator vibrator = getVibrator();
            if (vibrator != null && vibrator.hasVibrator()) {
                vibrator.cancel();
            }
        } catch (Throwable ignored) {
            // Best-effort cancellation on unmount or abort
        }
        call.resolve();
    }

    private void performViewHaptic(int constant) {
        Activity activity = getActivity();
        if (activity == null) {
            return;
        }
        activity.runOnUiThread(() -> {
            View target = getHapticView();
            if (target != null) {
                target.performHapticFeedback(constant);
            }
        });
    }

    private View getHapticView() {
        if (getBridge() != null && getBridge().getWebView() != null) {
            return getBridge().getWebView();
        }
        Activity activity = getActivity();
        if (activity != null && activity.getWindow() != null) {
            return activity.getWindow().getDecorView();
        }
        return null;
    }

    private int resolveStandardConstant(String semantic, boolean frequent) {
        if (semantic == null) {
            return NO_HAPTIC;
        }
        int sdk = Build.VERSION.SDK_INT;
        switch (semantic) {
            case "selection":
                if (sdk >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                    return frequent
                        ? HapticFeedbackConstants.SEGMENT_FREQUENT_TICK
                        : HapticFeedbackConstants.SEGMENT_TICK;
                }
                return HapticFeedbackConstants.CLOCK_TICK;

            case "toggleOn":
                if (sdk >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                    return HapticFeedbackConstants.TOGGLE_ON;
                }
                return HapticFeedbackConstants.CONTEXT_CLICK;

            case "toggleOff":
                if (sdk >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                    return HapticFeedbackConstants.TOGGLE_OFF;
                }
                return HapticFeedbackConstants.CLOCK_TICK;

            case "snap":
                if (sdk >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                    return HapticFeedbackConstants.GESTURE_THRESHOLD_ACTIVATE;
                }
                return HapticFeedbackConstants.CONTEXT_CLICK;

            case "pickup":
                if (sdk >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                    return HapticFeedbackConstants.DRAG_START;
                }
                if (sdk >= Build.VERSION_CODES.R) {
                    return HapticFeedbackConstants.GESTURE_START;
                }
                return HapticFeedbackConstants.LONG_PRESS;

            case "drop":
                if (sdk >= Build.VERSION_CODES.R) {
                    return HapticFeedbackConstants.GESTURE_END;
                }
                return HapticFeedbackConstants.VIRTUAL_KEY;

            case "confirm":
                if (sdk >= Build.VERSION_CODES.R) {
                    return HapticFeedbackConstants.CONFIRM;
                }
                return HapticFeedbackConstants.CONTEXT_CLICK;

            case "reject":
                if (sdk >= Build.VERSION_CODES.R) {
                    return HapticFeedbackConstants.REJECT;
                }
                return NO_HAPTIC;

            default:
                return NO_HAPTIC;
        }
    }

    private VibrationEffect buildFpvComposition(String cue, Vibrator vibrator) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            return null;
        }
        switch (cue) {
            case "ignition":
                if (vibrator.areAllPrimitivesSupported(
                    VibrationEffect.Composition.PRIMITIVE_QUICK_RISE,
                    VibrationEffect.Composition.PRIMITIVE_CLICK
                )) {
                    return VibrationEffect.startComposition()
                        .addPrimitive(VibrationEffect.Composition.PRIMITIVE_QUICK_RISE, 0.55f)
                        .addPrimitive(VibrationEffect.Composition.PRIMITIVE_CLICK, 0.85f, 35)
                        .compose();
                }
                return null;

            case "orbitLock":
                if (vibrator.areAllPrimitivesSupported(
                    VibrationEffect.Composition.PRIMITIVE_LOW_TICK
                )) {
                    return VibrationEffect.startComposition()
                        .addPrimitive(VibrationEffect.Composition.PRIMITIVE_LOW_TICK, 0.45f)
                        .addPrimitive(VibrationEffect.Composition.PRIMITIVE_LOW_TICK, 0.60f, 140)
                        .compose();
                }
                return null;

            case "diveSurge":
                if (vibrator.areAllPrimitivesSupported(
                    VibrationEffect.Composition.PRIMITIVE_QUICK_RISE
                )) {
                    return VibrationEffect.startComposition()
                        .addPrimitive(VibrationEffect.Composition.PRIMITIVE_QUICK_RISE, 0.40f)
                        .addPrimitive(VibrationEffect.Composition.PRIMITIVE_QUICK_RISE, 0.65f, 180)
                        .compose();
                }
                return null;

            case "cloudGlitch":
                if (vibrator.areAllPrimitivesSupported(
                    VibrationEffect.Composition.PRIMITIVE_TICK,
                    VibrationEffect.Composition.PRIMITIVE_LOW_TICK
                )) {
                    return VibrationEffect.startComposition()
                        .addPrimitive(VibrationEffect.Composition.PRIMITIVE_TICK, 0.50f)
                        .addPrimitive(VibrationEffect.Composition.PRIMITIVE_LOW_TICK, 0.80f, 70)
                        .addPrimitive(VibrationEffect.Composition.PRIMITIVE_TICK, 0.45f, 110)
                        .compose();
                }
                return null;

            case "handoffLevel":
                if (vibrator.areAllPrimitivesSupported(
                    VibrationEffect.Composition.PRIMITIVE_THUD,
                    VibrationEffect.Composition.PRIMITIVE_CLICK
                )) {
                    return VibrationEffect.startComposition()
                        .addPrimitive(VibrationEffect.Composition.PRIMITIVE_THUD, 0.90f)
                        .addPrimitive(VibrationEffect.Composition.PRIMITIVE_CLICK, 0.75f, 65)
                        .compose();
                }
                return null;

            default:
                return null;
        }
    }

    private int resolveFpvPredefinedEffectId(String cue) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            return NO_HAPTIC;
        }
        switch (cue) {
            case "ignition":
                return VibrationEffect.EFFECT_CLICK;
            case "cloudGlitch":
                return VibrationEffect.EFFECT_TICK;
            case "handoffLevel":
                return VibrationEffect.EFFECT_HEAVY_CLICK;
            default:
                return NO_HAPTIC;
        }
    }

    private int resolveFpvFallbackConstant(String cue) {
        switch (cue) {
            case "ignition":
                return resolveStandardConstant("confirm", false);
            case "handoffLevel":
                return resolveStandardConstant("drop", false);
            default:
                return NO_HAPTIC;
        }
    }

    private void vibrateTouch(Vibrator vibrator, VibrationEffect effect) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                VibrationAttributes attributes = VibrationAttributes.createForUsage(
                    VibrationAttributes.USAGE_TOUCH
                );
                vibrator.vibrate(effect, attributes);
            } else {
                vibrateLegacyTouch(vibrator, effect);
            }
        } catch (Throwable ignored) {
            // Never crash UI flows if OEM vibrator service throws
        }
    }

    @SuppressWarnings("deprecation")
    private void vibrateLegacyTouch(Vibrator vibrator, VibrationEffect effect) {
        Context context = getContext();
        if (context == null || !isLegacyTouchFeedbackEnabled(context)) {
            return;
        }
        AudioAttributes attributes = new AudioAttributes.Builder()
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
            .build();
        vibrator.vibrate(effect, attributes);
    }

    @SuppressWarnings("deprecation")
    private boolean isLegacyTouchFeedbackEnabled(Context context) {
        try {
            return Settings.System.getInt(
                context.getContentResolver(),
                Settings.System.HAPTIC_FEEDBACK_ENABLED,
                1
            ) != 0;
        } catch (Throwable ignored) {
            return true;
        }
    }

    @SuppressWarnings("deprecation")
    private Vibrator getVibrator() {
        Context context = getContext();
        if (context == null) {
            return null;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            VibratorManager manager = (VibratorManager) context.getSystemService(
                Context.VIBRATOR_MANAGER_SERVICE
            );
            return manager != null ? manager.getDefaultVibrator() : null;
        }
        return (Vibrator) context.getSystemService(Context.VIBRATOR_SERVICE);
    }
}
