package gg.nova.hud;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.LinkedHashMap;
import java.util.Map;

/** Mirrors the JSON written by the NOVA launcher (config/nova-hud.json). Positions are fractions of the screen. */
public final class HudConfig {
    public static final String[] ORDER = {"fps", "avgfps", "frametime", "ping", "memory", "cpu", "cps", "keystrokes", "sprint", "sneak", "armor",
        "weapon", "potions", "coords", "direction", "biome", "dimension", "time", "speed", "health", "hunger", "cooldown", "target"};
    private static final Gson GSON = new GsonBuilder().setPrettyPrinting().create();

    public int version = 1;
    public String theme = "modern-purple";
    public int editorKey = 344; // GLFW_KEY_RIGHT_SHIFT
    public float lineSpacing = 1f;
    public Map<String, Element> elements = new LinkedHashMap<>();
    public Crosshair crosshair = new Crosshair();

    public static final class Element {
        public boolean enabled;
        public float x = 0.01f, y = 0.02f, scale = 1f;
        public String color = "#FFFFFF", bgColor = "#000000", borderColor = "#8B5CF6";
        public boolean bg = true, border, shadow = true;
        public float bgOpacity = 0.4f;
        public int padding = 3;
        // parsed once, not per frame
        public transient int cText = 0xFFFFFFFF, cBg = 0x66000000, cBorder = 0xFF8B5CF6, cBgSolid = 0x000000, cBorderSolid = 0x8B5CF6;

        void prepare() {
            cText = 0xFF000000 | parse(color, 0xFFFFFF);
            cBgSolid = parse(bgColor, 0x000000);
            cBg = (Math.round(Math.max(0f, Math.min(1f, bgOpacity)) * 255) << 24) | cBgSolid;
            cBorderSolid = parse(borderColor, 0x8B5CF6);
            cBorder = 0xFF000000 | cBorderSolid;
        }
    }

    public static final class Crosshair {
        public boolean enabled;
        public String style = "plus";
        public int size = 5, gap = 3, thickness = 1;
        public String color = "#FFFFFF";
        public boolean outline = true;
        public transient int cColor = 0xFFFFFFFF;
    }

    static int parse(String hex, int fallback) {
        try {
            return Integer.parseInt(hex.substring(1), 16) & 0xFFFFFF;
        } catch (Exception e) {
            return fallback;
        }
    }

    void prepare() {
        for (String id : ORDER) elements.computeIfAbsent(id, k -> new Element());
        for (Element e : elements.values()) e.prepare();
        crosshair.cColor = 0xFF000000 | parse(crosshair.color, 0xFFFFFF);
    }

    static HudConfig load(Path file) {
        HudConfig cfg = null;
        try {
            if (Files.exists(file)) cfg = GSON.fromJson(Files.readString(file), HudConfig.class);
        } catch (Exception e) {
            NovaHudClient.LOGGER.warn("Could not read {}: {}", file, e.getMessage());
        }
        if (cfg == null) {
            cfg = new HudConfig();
            Element fps = new Element();
            fps.enabled = true;
            cfg.elements.put("fps", fps);
        }
        if (cfg.elements == null) cfg.elements = new LinkedHashMap<>();
        if (cfg.crosshair == null) cfg.crosshair = new Crosshair();
        cfg.prepare();
        return cfg;
    }

    void save(Path file) {
        try {
            Files.createDirectories(file.getParent());
            Path tmp = file.resolveSibling(file.getFileName() + ".part");
            Files.writeString(tmp, GSON.toJson(this));
            Files.move(tmp, file, StandardCopyOption.REPLACE_EXISTING);
        } catch (IOException e) {
            NovaHudClient.LOGGER.warn("Could not save HUD config: {}", e.getMessage());
        }
    }
}
