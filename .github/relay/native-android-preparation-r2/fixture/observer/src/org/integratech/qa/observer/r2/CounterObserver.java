package org.integratech.qa.observer.r2;

import android.accessibilityservice.AccessibilityServiceInfo;
import android.app.Activity;
import android.app.Instrumentation;
import android.app.UiAutomation;
import android.graphics.Rect;
import android.os.Bundle;
import android.os.Process;
import android.os.SystemClock;
import android.view.InputDevice;
import android.view.MotionEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityWindowInfo;
import java.util.ArrayList;
import java.util.List;

/**
 * Self-targeting instrumentation: executes in separate observer package.
 * Inputs are system accessibility snapshots and actual system touch injection.
 * It does not read target internals, use shell, start target, or modify settings.
 * Controller independently corroborates process, package and UI observations.
 */
public final class CounterObserver extends Instrumentation {
    private static final String TARGET = "org.integratech.qa.counter.r2";
    private static final String OBSERVER = "org.integratech.qa.observer.r2";
    private static final int MAX_NODES = 256;
    private static final long STATE_TIMEOUT = 5000;
    private static final long HOST_WITNESS_WINDOW = 4000;
    private String scenario = "invalid";
    private String nonce;
    private String stage = "setup";
    private UiAutomation ui;
    private int visited;
    private static final class State {
        final String counter, neutral;
        final int windowId;
        State(String counter, String neutral, int windowId) {
            this.counter = counter;
            this.neutral = neutral;
            this.windowId = windowId;
        }
        int windowId() { return windowId; }
        @Override public boolean equals(Object other) {
            if (!(other instanceof State)) return false;
            State that = (State)other;
            return windowId == that.windowId && counter.equals(that.counter) &&
                    neutral.equals(that.neutral);
        }
        @Override public int hashCode() {
            return java.util.Objects.hash(counter, neutral, windowId);
        }
    }

    @Override public void onCreate(Bundle args) {
        super.onCreate(args);
        String incoming = args == null ? null : args.getString("scenario");
        if ("boot_identity".equals(incoming) || "neutral_touch".equals(incoming) ||
            "increment_touch".equals(incoming) || "reset_accessibility".equals(incoming)) {
            scenario = incoming;
        }
        nonce = args == null ? null : args.getString("nonce");
        start();
    }

    private void require(boolean condition) {
        if (!condition) throw new AssertionError(stage);
    }

    private void marker(String next) {
        stage = next;
        Bundle b = new Bundle();
        b.putString("stream", "\nR2_STAGE=" + next + "\n");
        sendStatus(1, b);
    }

    private void readyForHostWitness() {
        // PID/UID are hints for the independent controller. Never sufficient evidence.
        marker("host_witness_window");
        Bundle b = new Bundle();
        b.putInt("observer_pid", Process.myPid());
        b.putInt("observer_uid", Process.myUid());
        b.putString("stream", "\nR2_READY=" + scenario + "\n");
        sendStatus(1, b);
        // No API/socket/marker receipt from host; host must independently observe
        // the process during this fixed bound or fail the qualification.
        SystemClock.sleep(HOST_WITNESS_WINDOW);
    }

    private static boolean textEqual(CharSequence actual, String expected) {
        return actual != null && expected.contentEquals(actual);
    }

    private static boolean targetNode(AccessibilityNodeInfo node) {
        return node != null && textEqual(node.getPackageName(), TARGET);
    }

    private AccessibilityNodeInfo activeRoot() {
        AccessibilityNodeInfo root = ui.getRootInActiveWindow();
        if (!targetNode(root) || !root.isVisibleToUser()) return null;
        int matched = 0;
        List<AccessibilityWindowInfo> windows = ui.getWindows();
        if (windows.size() > 16) return null;
        for (AccessibilityWindowInfo window : windows) {
            if (window.getId() == root.getWindowId() &&
                window.getType() == AccessibilityWindowInfo.TYPE_APPLICATION &&
                window.isActive() && window.isFocused()) matched++;
        }
        return matched == 1 ? root : null;
    }

    private void collect(AccessibilityNodeInfo node, String text,
                         List<AccessibilityNodeInfo> found, int depth) {
        if (node == null) return;
        require(depth <= 32 && ++visited <= MAX_NODES);
        if (targetNode(node) && textEqual(node.getText(), text)) found.add(node);
        for (int i = 0; i < node.getChildCount(); i++) {
            collect(node.getChild(i), text, found, depth + 1);
        }
    }

    private AccessibilityNodeInfo unique(AccessibilityNodeInfo root, String text) {
        visited = 0;
        List<AccessibilityNodeInfo> found = new ArrayList<>();
        collect(root, text, found, 0);
        if (found.size() != 1) return null;
        AccessibilityNodeInfo node = found.get(0);
        return node.isVisibleToUser() && node.getWindowId() == root.getWindowId() ? node : null;
    }

    private Rect visibleBounds(AccessibilityNodeInfo root, AccessibilityNodeInfo node) {
        Rect window = new Rect(), bounds = new Rect();
        root.getBoundsInScreen(window);
        node.getBoundsInScreen(bounds);
        if (window.isEmpty() || bounds.isEmpty() || !window.contains(bounds)) return null;
        return bounds;
    }

    private AccessibilityNodeInfo button(AccessibilityNodeInfo root, String label) {
        AccessibilityNodeInfo node = unique(root, label);
        if (node == null || !node.isEnabled() || !node.isClickable() ||
            !textEqual(node.getClassName(), "android.widget.Button") ||
            visibleBounds(root, node) == null) return null;
        return node;
    }

    private State observe(String counter, String neutral) {
        AccessibilityNodeInfo root = activeRoot();
        if (root == null) return null;
        // All three controls must be uniquely identifiable and native.
        if (button(root, "NEUTRAL") == null || button(root, "INCREMENT") == null ||
            button(root, "RESET") == null) return null;
        AccessibilityNodeInfo c = unique(root, counter), n = unique(root, neutral);
        if (c == null || n == null || visibleBounds(root, c) == null ||
            visibleBounds(root, n) == null) return null;
        // Reject ambiguous state labels, even if one matches the expected text.
        if (countStateLabels(root, "COUNTER:") != 1 ||
            countStateLabels(root, "NEUTRAL:") != 1) return null;
        return new State(counter, neutral, root.getWindowId());
    }

    private int countStateLabels(AccessibilityNodeInfo root, String prefix) {
        visited = 0;
        return countStateLabels(root, prefix, 0);
    }

    private int countStateLabels(AccessibilityNodeInfo node, String prefix, int depth) {
        if (node == null) return 0;
        require(depth <= 32 && ++visited <= MAX_NODES);
        int count = targetNode(node) && node.getText() != null &&
                    node.getText().toString().startsWith(prefix) ? 1 : 0;
        for (int i = 0; i < node.getChildCount(); i++) {
            count += countStateLabels(node.getChild(i), prefix, depth + 1);
        }
        return count;
    }

    private State stableState(String counter, String neutral) {
        long end = SystemClock.elapsedRealtime() + STATE_TIMEOUT;
        State prior = null;
        int stable = 0;
        while (SystemClock.elapsedRealtime() < end) {
            State now = observe(counter, neutral);
            if (now != null && now.equals(prior)) stable++;
            else stable = now == null ? 0 : 1;
            if (stable >= 3) return now;
            prior = now;
            SystemClock.sleep(150);
        }
        throw new AssertionError(stage);
    }

    private void rawTouch(String label, State before) {
        marker("target_bounds");
        AccessibilityNodeInfo root = activeRoot();
        require(root != null && root.getWindowId() == before.windowId());
        AccessibilityNodeInfo node = button(root, label);
        require(node != null);
        Rect first = visibleBounds(root, node);
        require(first != null);
        SystemClock.sleep(100);
        root = activeRoot();
        require(root != null && root.getWindowId() == before.windowId());
        node = button(root, label);
        Rect second = node == null ? null : visibleBounds(root, node);
        require(second != null && first.equals(second));
        float x = second.exactCenterX(), y = second.exactCenterY();
        long t = SystemClock.uptimeMillis();
        marker("touch_down");
        MotionEvent down = MotionEvent.obtain(t, t, MotionEvent.ACTION_DOWN, x, y, 0);
        down.setSource(InputDevice.SOURCE_TOUCHSCREEN);
        try { require(ui.injectInputEvent(down, true)); }
        finally { down.recycle(); }
        // Exactly one physical-style tap. No retap or accessibility fallback.
        SystemClock.sleep(70);
        marker("touch_up");
        MotionEvent up = MotionEvent.obtain(t, SystemClock.uptimeMillis(),
                MotionEvent.ACTION_UP, x, y, 0);
        up.setSource(InputDevice.SOURCE_TOUCHSCREEN);
        try { require(ui.injectInputEvent(up, true)); }
        finally { up.recycle(); }
        waitForIdleSync();
    }

    private void accessibilityReset(State before) {
        marker("accessibility_reset");
        AccessibilityNodeInfo root = activeRoot();
        require(root != null && root.getWindowId() == before.windowId());
        AccessibilityNodeInfo node = button(root, "RESET");
        require(node != null && node.getActionList().contains(
                AccessibilityNodeInfo.AccessibilityAction.ACTION_CLICK));
        require(node.performAction(AccessibilityNodeInfo.ACTION_CLICK));
        waitForIdleSync();
    }

    private void finishClosed(boolean passed) {
        Bundle report = new Bundle();
        // Not an attestation. The controller compares exact marker order,
        // host observations and installed package identities independently.
        String boundNonce = nonce != null && nonce.matches("[a-f0-9]{32}") ? nonce : "invalid";
        report.putString("stream", "\nR2_RESULT={\"nonce\":\"" + boundNonce + "\",\"scenario\":\"" + scenario +
                "\",\"status\":\"" + (passed ? "passed" : "failed") +
                "\",\"stage\":\"" + stage + "\"}\n");
        finish(passed ? Activity.RESULT_OK : Activity.RESULT_CANCELED, report);
    }

    @Override public void onStart() {
        try {
            require(!"invalid".equals(scenario) && nonce != null &&
                    nonce.matches("[a-f0-9]{32}"));
            require(OBSERVER.equals(getContext().getPackageName()) &&
                    OBSERVER.equals(getTargetContext().getPackageName()) &&
                    !TARGET.equals(getTargetContext().getPackageName()));
            ui = getUiAutomation();
            require(ui != null);
            AccessibilityServiceInfo info = ui.getServiceInfo();
            require(info != null);
            // This is the observer's own service configuration, not a system
            // accessibility setting or target-app permission change.
            info.flags |= AccessibilityServiceInfo.FLAG_RETRIEVE_INTERACTIVE_WINDOWS;
            ui.setServiceInfo(info);
            String preCounter = "reset_accessibility".equals(scenario) ? "COUNTER:1" : "COUNTER:0";
            String preNeutral = "increment_touch".equals(scenario) || "reset_accessibility".equals(scenario)
                    ? "NEUTRAL:1" : "NEUTRAL:0";
            marker("before_state");
            State before = stableState(preCounter, preNeutral);
            readyForHostWitness();
            marker("after_host_witness");
            State verified = stableState(preCounter, preNeutral);
            require(before.equals(verified));
            switch (scenario) {
                case "boot_identity" -> {}
                case "neutral_touch" -> rawTouch("NEUTRAL", verified);
                case "increment_touch" -> rawTouch("INCREMENT", verified);
                case "reset_accessibility" -> accessibilityReset(verified);
                default -> throw new AssertionError(stage);
            }
            marker("after_state");
            String postCounter = "increment_touch".equals(scenario) ? "COUNTER:1" : "COUNTER:0";
            String postNeutral = "boot_identity".equals(scenario) ? "NEUTRAL:0" : "NEUTRAL:1";
            State after = stableState(postCounter, postNeutral);
            require(after.windowId() == before.windowId());
            marker("complete");
            finishClosed(true);
        } catch (Throwable ignored) {
            // Never leak raw stack/path, UI tree or host identifiers.
            finishClosed(false);
        }
    }
}
