package gg.nova.hud;

import net.minecraft.client.MinecraftClient;

import java.lang.management.ManagementFactory;

/** Cheap, allocation-free metric collection. Everything here is read-only game state. */
final class Metrics {
    private Metrics() {}

    private static final long[] FRAMES = new long[2400];
    private static int fi, fc;
    private static long last;

    static void frame() {
        long now = System.nanoTime();
        if (last != 0) {
            FRAMES[fi] = now - last;
            fi = (fi + 1) % FRAMES.length;
            if (fc < FRAMES.length) fc++;
        }
        last = now;
    }

    static int avgFps() {
        if (fc == 0) return 0;
        long sum = 0;
        for (int i = 0; i < fc; i++) sum += FRAMES[i];
        return sum == 0 ? 0 : (int) (1_000_000_000L * fc / sum);
    }

    static float avgFrameMs() {
        if (fc == 0) return 0;
        long sum = 0;
        for (int i = 0; i < fc; i++) sum += FRAMES[i];
        return sum / (float) fc / 1_000_000f;
    }

    /** 99th percentile frame time (ms): the "worst 1%" frames. Allocates a copy, so only call a few times a minute. */
    static float p99FrameMs() {
        if (fc < 30) return 0;
        long[] c = java.util.Arrays.copyOf(FRAMES, fc);
        java.util.Arrays.sort(c);
        return c[Math.min(c.length - 1, (int) (c.length * 0.99))] / 1_000_000f;
    }

    private static long gcPrevMs, gcPrevAt;

    /** Share of wall-clock time spent in garbage collection since the previous call, in percent. */
    static float gcPercent() {
        long ms = 0;
        for (var b : ManagementFactory.getGarbageCollectorMXBeans()) {
            long t = b.getCollectionTime();
            if (t > 0) ms += t;
        }
        long now = System.nanoTime();
        float pct = 0;
        if (gcPrevAt != 0) {
            long dt = (now - gcPrevAt) / 1_000_000L;
            if (dt > 0) pct = (ms - gcPrevMs) * 100f / dt;
        }
        gcPrevMs = ms;
        gcPrevAt = now;
        return Math.max(0f, pct);
    }

    static final class ClickCounter {
        private final long[] stamps = new long[128];
        private int head, count;

        void click(long now) {
            stamps[head] = now;
            head = (head + 1) % stamps.length;
            if (count < stamps.length) count++;
        }

        int cps(long now) {
            int n = 0;
            for (int i = 0; i < count; i++) {
                int idx = (head - 1 - i + stamps.length) % stamps.length;
                if (now - stamps[idx] <= 1_000_000_000L) n++; else break;
            }
            return n;
        }
    }

    static final ClickCounter LEFT = new ClickCounter(), RIGHT = new ClickCounter();
    private static boolean lDown, rDown;

    /** Rising-edge detection on the player's own attack/use keys, sampled every rendered frame. Read-only. */
    static void pollClicks(MinecraftClient mc) {
        boolean l = mc.options.attackKey.isPressed();
        boolean r = mc.options.useKey.isPressed();
        long now = System.nanoTime();
        if (l && !lDown) LEFT.click(now);
        if (r && !rDown) RIGHT.click(now);
        lDown = l;
        rDown = r;
    }

    private static final com.sun.management.OperatingSystemMXBean OS =
        ManagementFactory.getOperatingSystemMXBean() instanceof com.sun.management.OperatingSystemMXBean o ? o : null;
    private static long nextCpu;
    static int cpuPercent;

    static void sampleCpu() {
        long now = System.nanoTime();
        if (OS == null || now < nextCpu) return;
        nextCpu = now + 1_000_000_000L;
        double v = OS.getCpuLoad();
        cpuPercent = v < 0 ? 0 : (int) Math.round(v * 100);
    }
}
