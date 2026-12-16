package gg.nova.hud;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.font.TextRenderer;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.render.RenderTickCounter;
import net.minecraft.entity.EquipmentSlot;
import net.minecraft.entity.LivingEntity;
import net.minecraft.item.ItemStack;
import net.minecraft.util.hit.EntityHitResult;
import net.minecraft.util.math.MathHelper;
import net.minecraft.util.math.Vec3d;

import java.util.HashMap;
import java.util.Map;

public final class HudRenderer {
    private HudRenderer() {}

    /** Last drawn screen-space bounds per element: x, y, width, height. Used by the in-game editor. */
    static final Map<String, float[]> BOUNDS = new HashMap<>();
    private static final Map<String, String[]> TEXT = new HashMap<>();
    private static long nextRefresh;
    private static boolean refresh;
    private static final EquipmentSlot[] ARMOR = {EquipmentSlot.HEAD, EquipmentSlot.CHEST, EquipmentSlot.LEGS, EquipmentSlot.FEET};
    private static final String[] NONE = new String[0];

    public static void render(DrawContext ctx, RenderTickCounter tickCounter) {
        MinecraftClient mc = MinecraftClient.getInstance();
        Metrics.frame();
        if (mc.player == null || mc.world == null || mc.options.hudHidden) return;
        Metrics.pollClicks(mc);

        long now = System.nanoTime();
        refresh = now >= nextRefresh;
        if (refresh) nextRefresh = now + 100_000_000L; // text refreshes 10x per second, not every frame

        HudConfig cfg = NovaHudClient.config;
        int sw = mc.getWindow().getScaledWidth(), sh = mc.getWindow().getScaledHeight();
        for (String id : HudConfig.ORDER) {
            HudConfig.Element e = cfg.elements.get(id);
            if (e != null && e.enabled) drawElement(ctx, mc, cfg, id, e, sw, sh);
        }
        if (cfg.crosshair.enabled) drawCrosshair(ctx, cfg.crosshair, sw, sh);
    }

    private static void drawElement(DrawContext ctx, MinecraftClient mc, HudConfig cfg, String id, HudConfig.Element e, int sw, int sh) {
        float x = e.x * sw, y = e.y * sh;
        TextRenderer font = mc.textRenderer;
        float w, h;
        ctx.getMatrices().pushMatrix();
        ctx.getMatrices().translate(x, y);
        ctx.getMatrices().scale(e.scale, e.scale);
        switch (id) {
            case "keystrokes" -> {
                w = 64;
                h = 20 + 22 + 22 + 14;
                box(ctx, e, (int) w + 2 * e.padding, (int) h + 2 * e.padding, false);
                drawKeys(ctx, mc, font, e, e.padding);
                w += 2 * e.padding;
                h += 2 * e.padding;
            }
            case "armor" -> {
                int rows = 0;
                for (EquipmentSlot s : ARMOR) if (!mc.player.getEquippedStack(s).isEmpty()) rows++;
                w = 46 + 2 * e.padding;
                h = rows * 18 + 2 * e.padding;
                if (rows > 0) {
                    box(ctx, e, (int) w, (int) h, true);
                    String[] t = cached(id, mc, rows);
                    int r = 0;
                    for (EquipmentSlot s : ARMOR) {
                        ItemStack st = mc.player.getEquippedStack(s);
                        if (st.isEmpty()) continue;
                        ctx.drawItem(st, e.padding, e.padding + r * 18);
                        if (r < t.length) ctx.drawText(font, t[r], e.padding + 19, e.padding + r * 18 + 4, e.cText, e.shadow);
                        r++;
                    }
                } else { w = 0; h = 0; }
            }
            case "cooldown" -> {
                w = 38 + 2 * e.padding;
                h = 5 + 2 * e.padding;
                box(ctx, e, (int) w, (int) h, true);
                float p = MathHelper.clamp(mc.player.getAttackCooldownProgress(0f), 0f, 1f);
                ctx.fill(e.padding, e.padding, e.padding + Math.round(38 * p), e.padding + 5, e.cText);
            }
            default -> {
                String[] lines = cached(id, mc, 0);
                if (lines.length == 0) { w = 0; h = 0; break; }
                int lh = font.fontHeight + Math.round(cfg.lineSpacing);
                int tw = 0;
                for (String l : lines) tw = Math.max(tw, font.getWidth(l));
                w = tw + 2 * e.padding;
                h = lines.length * lh - Math.round(cfg.lineSpacing) + 2 * e.padding;
                box(ctx, e, (int) w, (int) h, true);
                for (int i = 0; i < lines.length; i++) ctx.drawText(font, lines[i], e.padding, e.padding + i * lh, e.cText, e.shadow);
            }
        }
        ctx.getMatrices().popMatrix();
        float[] b = BOUNDS.computeIfAbsent(id, k -> new float[4]);
        b[0] = x; b[1] = y; b[2] = w * e.scale; b[3] = h * e.scale;
    }

    private static void box(DrawContext ctx, HudConfig.Element e, int w, int h, boolean withBg) {
        if (e.bg && withBg) ctx.fill(0, 0, w, h, e.cBg);
        if (e.border) {
            ctx.fill(0, 0, w, 1, e.cBorder);
            ctx.fill(0, h - 1, w, h, e.cBorder);
            ctx.fill(0, 0, 1, h, e.cBorder);
            ctx.fill(w - 1, 0, w, h, e.cBorder);
        }
    }

    private static void key(DrawContext ctx, TextRenderer f, HudConfig.Element e, int x, int y, int w, int h, String label, boolean down) {
        int bg = down ? (0xCC000000 | e.cBorderSolid) : e.cBg;
        if (e.bg || down) ctx.fill(x, y, x + w, y + h, bg);
        if (e.border) {
            ctx.fill(x, y, x + w, y + 1, e.cBorder);
            ctx.fill(x, y + h - 1, x + w, y + h, e.cBorder);
            ctx.fill(x, y, x + 1, y + h, e.cBorder);
            ctx.fill(x + w - 1, y, x + w, y + h, e.cBorder);
        }
        ctx.drawText(f, label, x + (w - f.getWidth(label)) / 2, y + (h - f.fontHeight) / 2 + 1, e.cText, e.shadow);
    }

    private static void drawKeys(DrawContext ctx, MinecraftClient mc, TextRenderer f, HudConfig.Element e, int p) {
        var o = mc.options;
        key(ctx, f, e, p + 22, p, 20, 20, "W", o.forwardKey.isPressed());
        key(ctx, f, e, p, p + 22, 20, 20, "A", o.leftKey.isPressed());
        key(ctx, f, e, p + 22, p + 22, 20, 20, "S", o.backKey.isPressed());
        key(ctx, f, e, p + 44, p + 22, 20, 20, "D", o.rightKey.isPressed());
        long now = System.nanoTime();
        String[] c = cached("keystrokes", mc, 0);
        key(ctx, f, e, p, p + 44, 31, 20, c.length > 0 ? c[0] : "L", o.attackKey.isPressed());
        key(ctx, f, e, p + 33, p + 44, 31, 20, c.length > 1 ? c[1] : "R", o.useKey.isPressed());
        key(ctx, f, e, p, p + 66, 64, 12, "\u2014", o.jumpKey.isPressed());
    }

    private static void drawCrosshair(DrawContext ctx, HudConfig.Crosshair c, int sw, int sh) {
        int cx = sw / 2, cy = sh / 2, t = c.thickness, lo = t / 2;
        int col = c.cColor;
        if (c.style.equals("dot")) {
            if (c.outline) ctx.fill(cx - lo - 1, cy - lo - 1, cx - lo + t + 1, cy - lo + t + 1, 0xFF000000);
            ctx.fill(cx - lo, cy - lo, cx - lo + t, cy - lo + t, col);
            return;
        }
        boolean top = !c.style.equals("cross");
        int[][] arms = {
            {cx - lo, cy - c.gap - c.size, t, c.size},   // up
            {cx - lo, cy + c.gap + 1, t, c.size},        // down
            {cx - c.gap - c.size, cy - lo, c.size, t},   // left
            {cx + c.gap + 1, cy - lo, c.size, t}         // right
        };
        for (int i = 0; i < 4; i++) {
            if (i == 0 && !top) continue;
            int[] a = arms[i];
            if (c.outline) ctx.fill(a[0] - 1, a[1] - 1, a[0] + a[2] + 1, a[1] + a[3] + 1, 0xFF000000);
        }
        for (int i = 0; i < 4; i++) {
            if (i == 0 && !top) continue;
            int[] a = arms[i];
            ctx.fill(a[0], a[1], a[0] + a[2], a[1] + a[3], col);
        }
    }

    /** Returns cached text, rebuilding it only when the 100 ms refresh tick fires. */
    private static String[] cached(String id, MinecraftClient mc, int extra) {
        String[] t = TEXT.get(id);
        if (t == null || refresh) {
            t = build(id, mc);
            TEXT.put(id, t);
        }
        return t;
    }

    private static String dur(ItemStack s) {
        if (!s.isDamageable()) return "";
        int max = s.getMaxDamage();
        return ((max - s.getDamage()) * 100 / Math.max(1, max)) + "%";
    }

    private static String[] build(String id, MinecraftClient mc) {
        var p = mc.player;
        switch (id) {
            case "fps": return new String[]{"FPS: " + mc.getCurrentFps()};
            case "avgfps": return new String[]{"Avg FPS: " + Metrics.avgFps()};
            case "frametime": return new String[]{String.format("Frame: %.1f ms", Metrics.avgFrameMs())};
            case "ping": {
                var h = mc.getNetworkHandler();
                if (h == null || mc.isInSingleplayer()) return new String[]{"Ping: --"};
                var pe = h.getPlayerListEntry(p.getUuid());
                return new String[]{"Ping: " + (pe == null ? "--" : pe.getLatency() + " ms")};
            }
            case "memory": {
                Runtime r = Runtime.getRuntime();
                long used = (r.totalMemory() - r.freeMemory()) >> 20, max = r.maxMemory() >> 20;
                return new String[]{"Mem: " + used + " / " + max + " MB"};
            }
            case "cpu": return new String[]{"CPU: " + Metrics.cpuPercent + "%"};
            case "cps": {
                long now = System.nanoTime();
                return new String[]{"CPS: " + Metrics.LEFT.cps(now) + " | " + Metrics.RIGHT.cps(now)};
            }
            case "keystrokes": {
                long now = System.nanoTime();
                return new String[]{"L " + Metrics.LEFT.cps(now), "R " + Metrics.RIGHT.cps(now)};
            }
            case "sprint": return new String[]{p.isSprinting() ? "Sprinting" : "Walking"};
            case "sneak": return new String[]{p.isSneaking() ? "Sneaking" : "Standing"};
            case "armor": {
                int n = 0;
                String[] tmp = new String[4];
                for (EquipmentSlot s : ARMOR) {
                    ItemStack st = p.getEquippedStack(s);
                    if (!st.isEmpty()) tmp[n++] = dur(st);
                }
                String[] out = new String[n];
                System.arraycopy(tmp, 0, out, 0, n);
                return out;
            }
            case "weapon": {
                ItemStack s = p.getMainHandStack();
                if (s.isEmpty()) return new String[]{"Hand: empty"};
                String d = dur(s);
                return new String[]{s.getName().getString() + (d.isEmpty() ? "" : " " + d)};
            }
            case "potions": {
                var effects = p.getStatusEffects();
                if (effects.isEmpty()) return NONE;
                String[] out = new String[effects.size()];
                int i = 0;
                for (var ef : effects) {
                    String time;
                    if (ef.isInfinite()) time = "\u221E";
                    else { int s = ef.getDuration() / 20; time = (s / 60) + ":" + String.format("%02d", s % 60); }
                    out[i++] = ef.getEffectType().value().getName().getString() + " " + (ef.getAmplifier() + 1) + "  " + time;
                }
                return out;
            }
            case "coords": return new String[]{String.format("XYZ: %.1f / %.1f / %.1f", p.getX(), p.getY(), p.getZ())};
            case "direction": {
                String f = p.getHorizontalFacing().asString();
                return new String[]{Character.toUpperCase(f.charAt(0)) + f.substring(1) + " (" + Math.round(MathHelper.wrapDegrees(p.getYaw())) + ")"};
            }
            case "biome": return new String[]{"Biome: " + mc.world.getBiome(p.getBlockPos()).getKey().map(k -> k.getValue().getPath()).orElse("?")};
            case "dimension": return new String[]{"Dim: " + mc.world.getRegistryKey().getValue().getPath()};
            case "time": {
                long t = mc.world.getTimeOfDay() % 24000L;
                return new String[]{String.format("Time: %02d:%02d", (t / 1000 + 6) % 24, (t % 1000) * 60 / 1000)};
            }
            case "speed": {
                Vec3d v = p.getVelocity();
                return new String[]{String.format("Speed: %.1f b/s", Math.sqrt(v.x * v.x + v.z * v.z) * 20)};
            }
            case "health": {
                float a = p.getAbsorptionAmount();
                return new String[]{String.format("HP: %.1f", p.getHealth()) + (a > 0 ? String.format(" +%.1f", a) : "")};
            }
            case "hunger": return new String[]{"Food: " + p.getHungerManager().getFoodLevel()};
            case "target": {
                if (mc.crosshairTarget instanceof EntityHitResult hit && hit.getEntity() instanceof LivingEntity le) {
                    return new String[]{le.getName().getString(), String.format("%.1f / %.1f HP  %.1fm", le.getHealth(), le.getMaxHealth(), p.distanceTo(le))};
                }
                return NONE;
            }
            default: return NONE;
        }
    }
}
