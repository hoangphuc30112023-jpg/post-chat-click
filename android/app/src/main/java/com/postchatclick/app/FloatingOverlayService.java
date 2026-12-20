package com.postchatclick.app;

import android.app.Service;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.IBinder;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.TextView;

public class FloatingOverlayService extends Service {
    private WindowManager windowManager;
    private LinearLayout controlBar;
    private TextView targetView;
    private WindowManager.LayoutParams barParams;
    private WindowManager.LayoutParams targetParams;
    private long intervalMs = 500L;

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null) {
            intervalMs = intent.getLongExtra("intervalMs", 500L);
        }
        return START_STICKY;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
        int overlayType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE;

        // 1. Draggable Target Crosshair
        targetView = new TextView(this);
        targetView.setText("+");
        targetView.setTextColor(Color.WHITE);
        targetView.setTextSize(22f);
        targetView.setGravity(Gravity.CENTER);
        GradientDrawable targetBg = new GradientDrawable();
        targetBg.setShape(GradientDrawable.OVAL);
        targetBg.setColor(Color.argb(180, 37, 99, 235));
        targetBg.setStroke(4, Color.WHITE);
        targetView.setBackground(targetBg);

        targetParams = new WindowManager.LayoutParams(
                110, 110, overlayType,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
                PixelFormat.TRANSLUCENT);
        targetParams.gravity = Gravity.TOP | Gravity.START;
        targetParams.x = 300;
        targetParams.y = 600;
        makeDraggable(targetView, targetParams);
        windowManager.addView(targetView, targetParams);

        // 2. Floating Control Bar
        controlBar = new LinearLayout(this);
        controlBar.setOrientation(LinearLayout.HORIZONTAL);
        controlBar.setPadding(20, 14, 20, 14);
        GradientDrawable barBg = new GradientDrawable();
        barBg.setCornerRadius(36f);
        barBg.setColor(Color.argb(230, 22, 24, 28));
        barBg.setStroke(2, Color.argb(100, 255, 255, 255));
        controlBar.setBackground(barBg);

        TextView playBtn = new TextView(this);
        playBtn.setText("▶ Chạy");
        playBtn.setTextColor(Color.parseColor("#4ade80"));
        playBtn.setTextSize(14f);
        playBtn.setPadding(12, 4, 18, 4);
        playBtn.setOnClickListener(v -> {
            if (AutoClickAccessibilityService.isRunning()) {
                AutoClickAccessibilityService.stopClicking();
                playBtn.setText("▶ Chạy");
                playBtn.setTextColor(Color.parseColor("#4ade80"));
            } else {
                int[] loc = new int[2];
                targetView.getLocationOnScreen(loc);
                float cx = loc[0] + targetView.getWidth() / 2f;
                float cy = loc[1] + targetView.getHeight() / 2f;
                AutoClickAccessibilityService.startClicking(cx, cy, intervalMs);
                playBtn.setText("⏸ Dừng");
                playBtn.setTextColor(Color.parseColor("#f87171"));
            }
        });

        TextView closeBtn = new TextView(this);
        closeBtn.setText("✕");
        closeBtn.setTextColor(Color.WHITE);
        closeBtn.setTextSize(14f);
        closeBtn.setPadding(14, 4, 8, 4);
        closeBtn.setOnClickListener(v -> {
            AutoClickAccessibilityService.stopClicking();
            stopSelf();
        });

        controlBar.addView(playBtn);
        controlBar.addView(closeBtn);

        barParams = new WindowManager.LayoutParams(
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.WRAP_CONTENT,
                overlayType,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
                PixelFormat.TRANSLUCENT);
        barParams.gravity = Gravity.TOP | Gravity.START;
        barParams.x = 60;
        barParams.y = 220;
        makeDraggable(controlBar, barParams);
        windowManager.addView(controlBar, barParams);
    }

    private void makeDraggable(View view, WindowManager.LayoutParams params) {
        view.setOnTouchListener(new View.OnTouchListener() {
            private int initX, initY;
            private float touchX, touchY;
            @Override
            public boolean onTouch(View v, MotionEvent event) {
                switch (event.getAction()) {
                    case MotionEvent.ACTION_DOWN:
                        initX = params.x;
                        initY = params.y;
                        touchX = event.getRawX();
                        touchY = event.getRawY();
                        return false;
                    case MotionEvent.ACTION_MOVE:
                        params.x = initX + (int) (event.getRawX() - touchX);
                        params.y = initY + (int) (event.getRawY() - touchY);
                        windowManager.updateViewLayout(view, params);
                        return true;
                }
                return false;
            }
        });
    }

    @Override
    public void onDestroy() {
        super.onDestroy();
        if (windowManager != null) {
            if (controlBar != null) windowManager.removeView(controlBar);
            if (targetView != null) windowManager.removeView(targetView);
        }
    }
}
