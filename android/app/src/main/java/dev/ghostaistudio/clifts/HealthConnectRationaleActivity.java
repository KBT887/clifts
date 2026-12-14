package dev.ghostaistudio.clifts;

import android.app.Activity;
import android.graphics.Color;
import android.os.Bundle;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/**
 * Zero-network privacy rationale screen required by Android Health Connect
 * (ACTION_SHOW_PERMISSIONS_RATIONALE on Android 13 and ACTION_VIEW_PERMISSION_USAGE on Android 14+).
 */
public class HealthConnectRationaleActivity extends Activity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        int pad = (int) (24 * getResources().getDisplayMetrics().density);

        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(Color.parseColor("#1C1D1F"));

        LinearLayout container = new LinearLayout(this);
        container.setOrientation(LinearLayout.VERTICAL);
        container.setPadding(pad, pad * 2, pad, pad * 2);

        TextView title = new TextView(this);
        title.setText("C' Lifts & Health Connect");
        title.setTextColor(Color.parseColor("#F5F5F2"));
        title.setTextSize(22f);
        container.addView(title);

        TextView body = new TextView(this);
        body.setPadding(0, pad / 2, 0, pad);
        body.setTextColor(Color.parseColor("#B5B8BE"));
        body.setTextSize(15f);
        body.setLineSpacing(6f, 1.15f);
        body.setText(
            "Health Connect sync in C' Lifts is strictly optional and off by default.\n\n" +
            "When you turn it on in Settings, C' Lifts writes only completed strength training workouts " +
            "(start time, end time, duration, routine title, and set count) to Health Connect on this device.\n\n" +
            "C' Lifts never reads health data from Health Connect, never invents calories or heart rate, " +
            "and never sends your workout or health data to any server. You can turn sync off at any time in Settings."
        );
        container.addView(body);

        Button close = new Button(this);
        close.setText("Close");
        close.setAllCaps(false);
        close.setGravity(Gravity.CENTER);
        close.setOnClickListener(v -> finish());
        container.addView(close);

        scroll.addView(container);
        setContentView(scroll);
    }
}
