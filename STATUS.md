# Status (honest)

Nothing here has been run on Windows or against the live Mojang, Microsoft, Fabric or Modrinth servers yet. The launcher code type-checks, the UI bundle builds, and a few pure functions were checked with scripts (HUD config sanitizing, profile import sanitizing, options.txt editing). The Fabric HUD mod was only syntax-checked, never compiled.

| Feature | State |
|---|---|
| App shell, frameless rounded window, own minimize/close, themes (incl. Liquid Glass), accent color, background image | Implemented, untested |
| Settings, SQLite with migrations, hardware, Java detection and install | Implemented, untested |
| Instances, Vanilla + Fabric install, launch, console, stop | Implemented, untested |
| Microsoft login (device code, encrypted tokens, ownership check) | Implemented, untested |
| Modrinth browser, installs with dependencies, mod manager, backups of mods | Implemented, untested |
| Performance profiles, review-then-apply, restore points | Implemented, untested |
| NOVA AI (analysis, chat, provider, built-in rules fallback) | Implemented, untested |
| Fabric HUD mod: 23 elements, CPS, keystrokes, armor, potions, target, crosshair, in-game editor, live reload from launcher | Written, never compiled. Expect small API-name fixes on first build |
| HUD editor in launcher: drag preview, styles, 8 themes, import/export, install/update the mod | Implemented, untested |
| PvP profiles: 6 built-in, custom, create from current, edit, duplicate, export, import file or https link (inspect first), preview of all changes, apply with restore point, queue while game runs | Implemented, untested |
| NOVA AI recommends a PvP profile and links to the review screen | Implemented, untested |
| Resource packs (enable, priority, compat warnings, import), shaders (Iris selection) | Implemented, untested |
| Screenshots (browse, preview, open, delete to Recycle Bin), Servers (status ping, join), Backups (manual, scheduled, restore, rename, delete), Crash diagnostics, Notifications, Storage usage | Implemented, untested |

Added in the latest round (all implemented, untested): one-click browser sign-in with a built-in Mojang-approved app ID (`resources/auth.json`), code sign-in fallback, first-run "set everything up" button and Launch on Home, instance settings (name, RAM, JVM, Java path, notes, change Minecraft version or loader), Modrinth `.mrpack` import (Fabric/vanilla), instance export/import (.zip), Game Settings editor, system tray and close/minimize behavior, app icon, measured performance (FPS, 1% lows, CPU, memory, GC) recorded by the HUD mod and used by NOVA AI.

Not done: custom HUD fonts, hiding the vanilla crosshair (custom one draws on top), `.mrpack` export, data packs, Quilt/Forge, a hosted community profile library (you can import any https link), home dashboard widget rearranging, friends/social, launcher self-update, screenshot albums, GUI scale in the launcher preview (assumes 3).

Limits: findings from NOVA AI are possible causes, not measurements. The window is a fixed size.
