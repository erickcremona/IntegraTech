package org.integratech.qa.counter.r2;

import android.app.Activity;
import android.os.Bundle;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * Synthetic native counter, distinct from legal consent, teaching or finance.
 * No persistence, network, exported service, instrumentation, or QA backdoor.
 */
public final class CounterActivity extends Activity {
    private int counter;
    private int neutral;
    private TextView counterLabel;
    private TextView neutralLabel;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        counter = 0;
        neutral = 0;

        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setPadding(dp(24), dp(36), dp(24), dp(24));

        counterLabel = label(panel);
        neutralLabel = label(panel);
        button(panel, "NEUTRAL", () -> { neutral++; render(); });
        button(panel, "INCREMENT", () -> { counter++; render(); });
        button(panel, "RESET", () -> { counter = 0; render(); });

        setContentView(panel);
        render();
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }
    private TextView label(LinearLayout parent) {
        TextView value = new TextView(this);
        value.setTextSize(20);
        value.setSaveEnabled(false);
        value.setImportantForAccessibility(android.view.View.IMPORTANT_FOR_ACCESSIBILITY_YES);
        parent.addView(value, new LinearLayout.LayoutParams(-1, dp(48)));
        return value;
    }
    private void button(LinearLayout parent, String text, Runnable action) {
        Button value = new Button(this);
        value.setAllCaps(false);
        value.setText(text);
        value.setSaveEnabled(false);
        // Keep standard native input: no forced touch-mode focus or custom click path.
        value.setOnClickListener(v -> action.run());
        parent.addView(value, new LinearLayout.LayoutParams(-1, dp(56)));
    }
    private void render() {
        counterLabel.setText("COUNTER:" + counter);
        neutralLabel.setText("NEUTRAL:" + neutral);
    }
}
