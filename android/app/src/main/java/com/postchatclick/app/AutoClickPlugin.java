package com.postchatclick.app;

import android.content.Intent;
import android.net.Uri;
import android.provider.Settings;
import android.view.WindowManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "AndroidAutoClick")
public class AutoClickPlugin extends Plugin {

    @PluginMethod
    public void isAccessibilityEnabled(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("enabled", AutoClickAccessibilityService.instance != null);
        ret.put("running", AutoClickAccessibilityService.isRunning());
        call.resolve(ret);
    }

    @PluginMethod
    public void openAccessibilitySettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    @PluginMethod
    public void startAutoClick(PluginCall call) {
        if (AutoClickAccessibilityService.instance == null) {
            call.reject("Chưa bật quyền Hỗ trợ tiếp cận (Accessibility) cho Post Chat Click.");
            return;
        }
        float x = call.getFloat("x", 500f);
        float y = call.getFloat("y", 500f);
        long intervalMs = call.getInt("intervalMs", 500);
        AutoClickAccessibilityService.startClicking(x, y, intervalMs);
        JSObject ret = new JSObject();
        ret.put("running", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void stopAutoClick(PluginCall call) {
        AutoClickAccessibilityService.stopClicking();
        JSObject ret = new JSObject();
        ret.put("running", false);
        call.resolve(ret);
    }

    @PluginMethod
    public void setKeepScreenOn(PluginCall call) {
        boolean enabled = call.getBoolean("enabled", false);
        getActivity().runOnUiThread(() -> {
            if (enabled) {
                getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            } else {
                getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            }
        });
        JSObject ret = new JSObject();
        ret.put("keepScreenOn", enabled);
        call.resolve(ret);
    }

    @PluginMethod
    public void showFloatingOverlay(PluginCall call) {
        if (!Settings.canDrawOverlays(getContext())) {
            Intent intent = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:" + getContext().getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.reject("Hãy bật quyền Hiển thị trên ứng dụng khác rồi bấm lại.");
            return;
        }
        long intervalMs = call.getInt("intervalMs", 500);
        Intent svc = new Intent(getContext(), FloatingOverlayService.class);
        svc.putExtra("intervalMs", intervalMs);
        getContext().startService(svc);
        call.resolve();
    }

    @PluginMethod
    public void hideFloatingOverlay(PluginCall call) {
        getContext().stopService(new Intent(getContext(), FloatingOverlayService.class));
        call.resolve();
    }
}
