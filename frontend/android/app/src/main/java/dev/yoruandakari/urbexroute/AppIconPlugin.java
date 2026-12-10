package dev.yoruandakari.urbexroute;

import android.content.ComponentName;
import android.content.Context;
import android.content.pm.PackageManager;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Dynamic Android launcher icon switcher backed by manifest <activity-alias> entries.
 * Always enables the target alias before disabling the previous one with DONT_KILL_APP
 * so the app never transiently loses its launcher entry.
 */
@CapacitorPlugin(name = "AppIcon")
public class AppIconPlugin extends Plugin {

    private static final String ICON_GLASS = "glass";
    private static final String ICON_FLAT = "flat";

    private static final String ALIAS_GLASS = ".LauncherGlass";
    private static final String ALIAS_FLAT = ".LauncherFlat";

    @PluginMethod
    public void getIcon(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            call.reject("Context unavailable");
            return;
        }
        JSObject result = new JSObject();
        result.put("icon", resolveActiveIcon(context));
        result.put("supported", true);
        call.resolve(result);
    }

    @PluginMethod
    public void setIcon(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            call.reject("Context unavailable");
            return;
        }

        String requested = call.getString("icon", "");
        if (!ICON_GLASS.equals(requested) && !ICON_FLAT.equals(requested)) {
            call.reject("Unsupported icon id: " + requested);
            return;
        }

        String current = resolveActiveIcon(context);
        if (current.equals(requested)) {
            JSObject result = new JSObject();
            result.put("icon", current);
            result.put("changed", false);
            call.resolve(result);
            return;
        }

        PackageManager pm = context.getPackageManager();
        String pkg = context.getPackageName();
        ComponentName glassComp = new ComponentName(pkg, pkg + ALIAS_GLASS);
        ComponentName flatComp = new ComponentName(pkg, pkg + ALIAS_FLAT);

        ComponentName enableComp = ICON_FLAT.equals(requested) ? flatComp : glassComp;
        ComponentName disableComp = ICON_FLAT.equals(requested) ? glassComp : flatComp;

        try {
            // Enable the target alias first so a launcher entry always remains active
            pm.setComponentEnabledSetting(
                enableComp,
                PackageManager.COMPONENT_ENABLED_STATE_ENABLED,
                PackageManager.DONT_KILL_APP
            );
            pm.setComponentEnabledSetting(
                disableComp,
                PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                PackageManager.DONT_KILL_APP
            );

            JSObject result = new JSObject();
            result.put("icon", requested);
            result.put("changed", true);
            call.resolve(result);
        } catch (Throwable err) {
            call.reject("Failed to switch app icon", err instanceof Exception ? (Exception) err : null);
        }
    }

    private String resolveActiveIcon(Context context) {
        PackageManager pm = context.getPackageManager();
        String pkg = context.getPackageName();
        ComponentName flatComp = new ComponentName(pkg, pkg + ALIAS_FLAT);
        int flatState = pm.getComponentEnabledSetting(flatComp);
        if (flatState == PackageManager.COMPONENT_ENABLED_STATE_ENABLED) {
            return ICON_FLAT;
        }
        return ICON_GLASS;
    }
}
