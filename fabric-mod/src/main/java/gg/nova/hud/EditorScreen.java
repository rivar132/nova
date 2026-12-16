package gg.nova.hud;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.text.Text;
import org.lwjgl.glfw.GLFW;

import java.util.Map;

/**
 * In-game HUD editor. Input is polled from GLFW each frame so the mod does not depend on Screen input method signatures.
 * Drag to move, +/- to scale, B background, D border, S shadow, C cycle color, click the list to show or hide, Esc to save and close.
 */
public final class EditorScreen extends Screen {
    private static final String[] COLORS = {"#FFFFFF", "#8B5CF6", "#4F7CFF", "#34D399", "#F5B84B", "#E5526B"};
    private String selected;
    private boolean dragging, mouseWasDown;
    private float offX, offY;
    private final boolean[] keyWas = new boolean[GLFW.GLFW_KEY_LAST + 1];

    public EditorScreen() {
        super(Text.literal("NOVA HUD Editor"));
    }

    @Override
    public boolean shouldPause() {
        return false;
    }

    private boolean pressedOnce(long win, int key) {
        boolean down = GLFW.glfwGetKey(win, key) == GLFW.GLFW_PRESS;
        boolean fire = down && !keyWas[key];
        keyWas[key] = down;
        return fire;
    }

    @Override
    public void render(DrawContext ctx, int mx, int my, float delta) {
        MinecraftClient mc = MinecraftClient.getInstance();
        HudConfig cfg = NovaHudClient.config;
        long win = GLFW.glfwGetCurrentContext();
        boolean down = GLFW.glfwGetMouseButton(win, GLFW.GLFW_MOUSE_BUTTON_LEFT) == GLFW.GLFW_PRESS;
        boolean clicked = down && !mouseWasDown;
        int sw = mc.getWindow().getScaledWidth(), sh = mc.getWindow().getScaledHeight();

        // element list (left)
        int rowH = mc.textRenderer.fontHeight + 2, listW = 96;
        ctx.fill(2, 12, 2 + listW, 14 + HudConfig.ORDER.length * rowH, 0xAA000000);
        boolean inList = mx >= 2 && mx <= 2 + listW && my >= 12 && my < 14 + HudConfig.ORDER.length * rowH;
        for (int i = 0; i < HudConfig.ORDER.length; i++) {
            String id = HudConfig.ORDER[i];
            HudConfig.Element e = cfg.elements.get(id);
            int y = 14 + i * rowH;
            if (clicked && inList && my >= y && my < y + rowH) {
                e.enabled = !e.enabled;
                selected = id;
                NovaHudClient.save();
            }
            int col = id.equals(selected) ? 0xFF8B5CF6 : e.enabled ? 0xFFFFFFFF : 0xFF777777;
            ctx.drawText(mc.textRenderer, (e.enabled ? "[x] " : "[ ] ") + id, 5, y, col, false);
        }

        // hit-test and drag
        if (clicked && !inList) {
            selected = null;
            for (Map.Entry<String, float[]> en : HudRenderer.BOUNDS.entrySet()) {
                HudConfig.Element e = cfg.elements.get(en.getKey());
                float[] b = en.getValue();
                if (e != null && e.enabled && b[2] > 0 && mx >= b[0] && mx <= b[0] + b[2] && my >= b[1] && my <= b[1] + b[3]) {
                    selected = en.getKey();
                    dragging = true;
                    offX = mx - b[0];
                    offY = my - b[1];
                }
            }
        }
        if (dragging && down && selected != null) {
            HudConfig.Element e = cfg.elements.get(selected);
            e.x = Math.max(0f, Math.min(1f, (mx - offX) / sw));
            e.y = Math.max(0f, Math.min(1f, (my - offY) / sh));
        }
        if (dragging && !down) {
            dragging = false;
            NovaHudClient.save();
        }
        mouseWasDown = down;

        // keys for the selected element
        if (selected != null) {
            HudConfig.Element e = cfg.elements.get(selected);
            boolean changed = false;
            if (pressedOnce(win, GLFW.GLFW_KEY_EQUAL)) { e.scale = Math.min(4f, e.scale + 0.1f); changed = true; }
            if (pressedOnce(win, GLFW.GLFW_KEY_MINUS)) { e.scale = Math.max(0.5f, e.scale - 0.1f); changed = true; }
            if (pressedOnce(win, GLFW.GLFW_KEY_B)) { e.bg = !e.bg; changed = true; }
            if (pressedOnce(win, GLFW.GLFW_KEY_D)) { e.border = !e.border; changed = true; }
            if (pressedOnce(win, GLFW.GLFW_KEY_S)) { e.shadow = !e.shadow; changed = true; }
            if (pressedOnce(win, GLFW.GLFW_KEY_C)) {
                int idx = 0;
                for (int i = 0; i < COLORS.length; i++) if (COLORS[i].equalsIgnoreCase(e.color)) idx = i;
                e.color = COLORS[(idx + 1) % COLORS.length];
                changed = true;
            }
            if (changed) { cfg.prepare(); NovaHudClient.save(); }
        }

        // outlines
        for (Map.Entry<String, float[]> en : HudRenderer.BOUNDS.entrySet()) {
            HudConfig.Element e = cfg.elements.get(en.getKey());
            if (e == null || !e.enabled) continue;
            float[] b = en.getValue();
            if (b[2] <= 0) continue;
            int col = en.getKey().equals(selected) ? 0xFF8B5CF6 : 0x55FFFFFF;
            int x0 = (int) b[0] - 1, y0 = (int) b[1] - 1, x1 = (int) (b[0] + b[2]) + 1, y1 = (int) (b[1] + b[3]) + 1;
            ctx.fill(x0, y0, x1, y0 + 1, col);
            ctx.fill(x0, y1 - 1, x1, y1, col);
            ctx.fill(x0, y0, x0 + 1, y1, col);
            ctx.fill(x1 - 1, y0, x1, y1, col);
        }
        String help = "Drag to move  |  +/- scale  |  B background  D border  S shadow  C color  |  Click the list to show/hide  |  Esc saves and closes";
        ctx.drawCenteredTextWithShadow(mc.textRenderer, help, sw / 2, sh - 14, 0xFFFFFFFF);
    }

    @Override
    public void close() {
        NovaHudClient.save();
        super.close();
    }
}
