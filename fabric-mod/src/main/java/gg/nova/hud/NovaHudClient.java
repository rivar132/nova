package gg.nova.hud;

import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
import net.fabricmc.fabric.api.client.rendering.v1.HudRenderCallback;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.client.MinecraftClient;
import org.lwjgl.glfw.GLFW;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.nio.file.Files;
import java.nio.file.Path;

public final class NovaHudClient implements ClientModInitializer {
    public static final Logger LOGGER = LoggerFactory.getLogger("nova-hud");
    public static volatile HudConfig config = new HudConfig();
    private static Path file;
    private static long mtime;
    private static int ticks;
    private static boolean keyWasDown;

    @Override
    public void onInitializeClient() {
        file = FabricLoader.getInstance().getConfigDir().resolve("nova-hud.json");
        reload();
        HudRenderCallback.EVENT.register(HudRenderer::render);
        ClientTickEvents.END_CLIENT_TICK.register(NovaHudClient::tick);
        LOGGER.info("NOVA HUD loaded");
    }

    private static void reload() {
        config = HudConfig.load(file);
        try {
            mtime = Files.exists(file) ? Files.getLastModifiedTime(file).toMillis() : 0;
        } catch (Exception ignored) {
            mtime = 0;
        }
    }

    public static void save() {
        config.save(file);
        try {
            mtime = Files.getLastModifiedTime(file).toMillis();
        } catch (Exception ignored) {
        }
    }

    private static void tick(MinecraftClient mc) {
        Metrics.sampleCpu();
        // Pick up changes the launcher wrote (checked twice per second at most)
        if (++ticks % 10 == 0) {
            try {
                long m = Files.exists(file) ? Files.getLastModifiedTime(file).toMillis() : 0;
                if (m != mtime && !(mc.currentScreen instanceof EditorScreen)) reload();
            } catch (Exception ignored) {
            }
        }
        // Open the in-game editor with the configured key (Right Shift by default)
        long window = GLFW.glfwGetCurrentContext();
        boolean down = window != 0 && GLFW.glfwGetKey(window, config.editorKey) == GLFW.GLFW_PRESS;
        if (down && !keyWasDown && mc.currentScreen == null && mc.player != null) mc.setScreen(new EditorScreen());
        keyWasDown = down;
    }
}
