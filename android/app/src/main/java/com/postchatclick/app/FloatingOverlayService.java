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
import java.util.ArrayList;
import java.util.List;

public class FloatingOverlayService extends Service {
    private WindowManager windowManager;
    private LinearLayout controlBar;
    private final List<TextView> targets = new ArrayList<>();
    private WindowManager.LayoutParams barParams;
    private long intervalMs = 500L;
    private int overlayType;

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

    private void addTargetPoint(int x, int y) {
        if (targets.size() >= 10) return;
        TextView tv = new TextView(this);
        tv.setText(String.valueOf(targets.size() + 1));
        tv.setTextColor(Color.WHITE);
        tv.setTextSize(16f);
        tv.setGravity(Gravity.CENTER);
        GradientDrawable bg = new GradientDrawable();
        bg.setShape(GradientDrawable.OVAL);
        bg.setColor(Color.argb(190, 37, 99, 235));
        bg.setStroke(4, Color.WHITE);
        tv.setBackground(bg);

        WindowManager.LayoutParams params = new WindowManager.LayoutParams(
                100, 100, overlayType,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
                PixelFormat.TRANSLUCENT);
        params.gravity = Gravity.TOP | Gravity.START;
        params.x = x;
        params.y = y;
        makeDraggable(tv, params);
        windowManager.addView(tv, params);
        targets.add(tv);
    }

    @Override
    public void onCreate() {
        super.onCreate();
        windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
        overlayType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE;

        addTargetPoint(300, 600);

        controlBar = new LinearLayout(this);
        controlBar.setOrientation(LinearLayout.HORIZONTAL);
        controlBar.setPadding(18, 12, 18, 12);
        GradientDrawable barBg = new GradientDrawable();
        barBg.setCornerRadius(36f);
        barBg.setColor(Color.argb(235, 22, 24, 28));
        barBg.setStroke(2, Color.argb(100, 255, 255, 255));
        controlBar.setBackground(barBg);

        TextView playBtn = new TextView(this);
        playBtn.setText("▶ Chạy");
        playBtn.setTextColor(Color.parseColor("#4ade80"));
        playBtn.setTextSize(14f);
        playBtn.setPadding(10, 4, 14, 4);
        playBtn.setOnClickListener(v -> {
            if (AutoClickAccessibilityService.isRunning()) {
                AutoClickAccessibilityService.stopClicking();
                playBtn.setText("▶ Chạy");
                playBtn.setTextColor(Color.parseColor("#4ade80"));
            } else {
                float[][] pts = new float[targets.size()][2];
                for (int i = 0; i < targets.size(); i++) {
                    TextView tv = targets.get(i);
                    int[] loc = new int[2];
                    tv.getLocationOnScreen(loc);
                    pts[i][0] = loc[0] + tv.getWidth() / 2f;
                    pts[i][1] = loc[1] + tv.getHeight() / 2f;
                }
                AutoClickAccessibilityService.startMultiClicking(pts, intervalMs);
                playBtn.setText("⏸ Dừng");
                playBtn.setTextColor(Color.parseColor("#f87171"));
            }
        });

        TextView addBtn = new TextView(this);
        addBtn.setText("+ Điểm");
        addBtn.setTextColor(Color.parseColor("#60a5fa"));
        addBtn.setTextSize(14f);
        addBtn.setPadding(10, 4, 14, 4);
        addBtn.setOnClickListener(v -> addTargetPoint(320 + targets.size() * 45, 620 + targets.size() * 45));

        TextView closeBtn = new TextView(this);
        closeBtn.setText("✕");
        closeBtn.setTextColor(Color.WHITE);
        closeBtn.setTextSize(14f);
        closeBtn.setPadding(10, 4, 6, 4);
        closeBtn.setOnClickListener(v -> {
            AutoClickAccessibilityService.stopClicking();
            stopSelf();
        });

        controlBar.addView(playBtn);
        controlBar.addView(addBtn);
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
            for (TextView tv : targets) {
                windowManager.removeView(tv);
            }
            targets.clear();
        }
    }
}
