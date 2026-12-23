package com.postchatclick.app;

import android.Manifest;
import android.app.Activity;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.view.WindowManager;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.concurrent.atomic.AtomicInteger;

@CapacitorPlugin(name = "OmniNative")
public class OmniNativePlugin extends Plugin {
    private static final String CHANNEL_ID = "omnihub_general";
    private static final AtomicInteger NOTIF_SEQ = new AtomicInteger(100);

    @PluginMethod
    public void keepScreenOn(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }
        activity.runOnUiThread(() -> {
            if (enabled) {
                activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            } else {
                activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            }
            JSObject ret = new JSObject();
            ret.put("keepScreenOn", enabled);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void showNotification(PluginCall call) {
        Context ctx = getContext();
        if (ctx == null) {
            call.reject("Context unavailable");
            return;
        }
        String title = call.getString("title", "Post Chat Click");
        String body = call.getString("body", "");
        String tab = call.getString("tab", "");

        ensureNotificationChannel(ctx);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            JSObject ret = new JSObject();
            ret.put("shown", false);
            ret.put("reason", "permission_denied");
            call.resolve(ret);
            return;
        }

        Intent intent = new Intent(ctx, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (tab != null && !tab.isEmpty()) {
            intent.putExtra("omni_tab", tab);
        }

        int pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        int notifId = NOTIF_SEQ.incrementAndGet();
        PendingIntent pendingIntent = PendingIntent.getActivity(ctx, notifId, intent, pendingFlags);

        int iconRes = ctx.getApplicationInfo().icon != 0
            ? ctx.getApplicationInfo().icon
            : R.mipmap.ic_launcher;

        NotificationCompat.Builder builder = new NotificationCompat.Builder(ctx, CHANNEL_ID)
            .setSmallIcon(iconRes)
            .setContentTitle(title != null ? title : "Post Chat Click")
            .setContentText(body != null ? body : "")
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(pendingIntent);

        NotificationManagerCompat.from(ctx).notify(notifId, builder.build());

        JSObject ret = new JSObject();
        ret.put("shown", true);
        ret.put("id", notifId);
        call.resolve(ret);
    }

    @PluginMethod
    public void getCapabilities(PluginCall call) {
        Context ctx = getContext();
        boolean canNotify = false;
        if (ctx != null) {
            canNotify = NotificationManagerCompat.from(ctx).areNotificationsEnabled();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                canNotify = canNotify &&
                    ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
            }
        }
        JSObject ret = new JSObject();
        ret.put("platform", "android");
        ret.put("sdkInt", Build.VERSION.SDK_INT);
        ret.put("canNotify", canNotify);
        ret.put("supportsDisplayMedia", false);
        call.resolve(ret);
    }

    private void ensureNotificationChannel(Context ctx) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager manager = ctx.getSystemService(NotificationManager.class);
            if (manager != null && manager.getNotificationChannel(CHANNEL_ID) == null) {
                NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "Post Chat Click",
                    NotificationManager.IMPORTANCE_HIGH
                );
                channel.setDescription("Thông báo tin nhắn, tương tác và phát trực tiếp");
                manager.createNotificationChannel(channel);
            }
        }
    }
}
