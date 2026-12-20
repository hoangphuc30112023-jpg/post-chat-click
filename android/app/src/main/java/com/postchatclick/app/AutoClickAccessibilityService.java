package com.postchatclick.app;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.graphics.Path;
import android.os.Handler;
import android.os.Looper;
import android.view.accessibility.AccessibilityEvent;

public class AutoClickAccessibilityService extends AccessibilityService {
    public static AutoClickAccessibilityService instance;
    private static final Handler handler = new Handler(Looper.getMainLooper());
    private static boolean running = false;
    private static float[][] points = new float[][]{{500f, 500f}};
    private static int pointIndex = 0;
    private static long intervalMs = 500L;

    private static final Runnable clickRunnable = new Runnable() {
        @Override
        public void run() {
            if (!running || instance == null || points.length == 0) return;
            float[] pt = points[pointIndex % points.length];
            pointIndex = (pointIndex + 1) % points.length;

            Path path = new Path();
            path.moveTo(pt[0], pt[1]);
            GestureDescription.StrokeDescription stroke = new GestureDescription.StrokeDescription(path, 0, 40);
            GestureDescription.Builder builder = new GestureDescription.Builder();
            builder.addStroke(stroke);
            instance.dispatchGesture(builder.build(), null, null);
            handler.postDelayed(this, intervalMs);
        }
    };

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        instance = this;
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {}

    @Override
    public void onInterrupt() {
        stopClicking();
    }

    @Override
    public void onDestroy() {
        super.onDestroy();
        stopClicking();
        instance = null;
    }

    public static void startClicking(float x, float y, long interval) {
        startMultiClicking(new float[][]{{x, y}}, interval);
    }

    public static void startMultiClicking(float[][] pts, long interval) {
        if (pts == null || pts.length == 0) return;
        points = pts;
        pointIndex = 0;
        intervalMs = Math.max(50L, interval);
        running = true;
        handler.removeCallbacks(clickRunnable);
        handler.post(clickRunnable);
    }

    public static void stopClicking() {
        running = false;
        handler.removeCallbacks(clickRunnable);
    }

    public static boolean isRunning() {
        return running;
    }
}
