# Status (honest)

Nothing here has been run on Windows or against the live Mojang, Microsoft, Fabric or Modrinth servers yet. The code type-checks and the UI bundle builds. "Untested" means exactly that: expect some bugs on first run.

| Feature | State |
|---|---|
| App shell, sidebar, themes, settings (SQLite + migrations) | Implemented, untested |
| Hardware detection, RAM recommendation | Implemented, untested |
| Java detection, managed Java 21 download | Implemented, untested |
| Instances (create, duplicate, delete, open folder) | Implemented, untested |
| Vanilla + Fabric install, launch, console, crash report detection | Implemented, untested |
| Microsoft login (device code, encrypted tokens, entitlement check) | Implemented, untested |
| Modrinth browser (mods, resource packs, shaders; search, filters, sorting, detail page) | Implemented, untested |
| Install with dependency resolution, SHA-1 check, CDN-only downloads, backup first | Implemented, untested |
| Mod manager (enable/disable, remove, update check/update all, duplicate + missing-dependency + declared-conflict detection, drag-and-drop .jar, backups + restore) | Implemented, untested |
| Performance profiles (5 presets), hardware-tiered settings, JVM preset, options.txt editing, mod compatibility check, review-then-apply, restore points | Implemented, untested |
| NOVA AI: analysis from settings, mod metadata and logs; chat with history; provider (Anthropic or OpenAI-compatible) with encrypted key; built-in rules fallback | Implemented, untested |
| Not done in M2/M3 | .mrpack import/export, data packs, Quilt, bottleneck detection from live metrics (needs the Fabric mod), custom profile editor, resource-pack/shader enable toggles |
| Fabric HUD mod, PvP profiles | Not implemented (Milestone 4) |
| Screenshots, backups UI for worlds, crash viewer page, themes editor, updates | Not implemented (Milestone 5) |

Limits to know: "possible bottleneck" findings come from config, mod metadata and logs, not from measured frame times. NOVA makes no FPS-gain claims.
