# NOVA CLIENT

Electron + React + TypeScript + SQLite Minecraft launcher for Windows 10/11.

## Build it (Windows)

1. Install Node.js 20 LTS from https://nodejs.org (tick "Automatically install the necessary tools" so native modules can compile).
2. Open a terminal in this folder and run:

        npm install
        npm run dev        # run the launcher with hot reload
        npm run dist       # build the installer -> release\NOVA CLIENT Setup 0.1.0.exe

No PC set up for Node? Push this folder to a GitHub repo and run the "Build Windows installer" workflow (Actions tab). The installer appears as a downloadable artifact.

## One-step updates (GitHub)

Uploading files to the repo's `main` branch now starts the build by itself. When it finishes (about 6 minutes), the installer is on the repo's **Releases** page under "Latest installer", as a normal download. No Actions page, no zip.

## Building the HUD mod (Fabric, Minecraft 1.21.11)

The in-game HUD is a separate Fabric mod in `fabric-mod/`. The GitHub workflow builds it first, copies the jar into the installer, and uploads it as its own artifact (`nova-hud-mod`). NOVA then installs it into an instance for you (PvP HUD page > Install HUD mod, or by switching to any PvP profile). It also installs Fabric API automatically.

- The mod was written without being able to compile it against Minecraft. **If the "Build HUD mod" step fails**, the launcher still builds (without the mod). Open the failed step, copy the red error lines, and send them to Claude. Fixes are usually a renamed method.
- To build it yourself: Java 21 and Gradle 9.2.1, then `cd fabric-mod` and `gradle build`.
- In game, press **Right Shift** to open the HUD editor (drag, +/- size, B/D/S/C for background, border, shadow, color). Changes made in the launcher reach a running game within a second.

## How the launcher is packaged

The main process is bundled into one file with esbuild (`npm run build:electron`), so libraries like archiver live inside it. Only a few packages stay outside the bundle (`electron`, `sql.js`, `systeminformation`, `adm-zip`). None of them need compiling, so the Windows build cannot fail on missing C++ tools. The database is sql.js (SQLite as WebAssembly), saved to `nova2.db` in the app data folder. This avoids "Cannot find module" errors in the installed app.

## Window and themes

NOVA uses its own frameless window with rounded corners and its own minimize and close buttons. The window has a fixed size (a transparent window cannot be resized on Windows). Settings > Appearance has the Liquid Glass theme, accent color and your own background image.

## Microsoft sign-in (set up once by whoever builds NOVA)

Players just click **Sign in with Microsoft**, pick their account in the browser, and are done. For that to work, the build must contain a **Mojang-approved app ID**. You do this once:

1. **Register the app.** portal.azure.com > App registrations > New registration. Name it anything without "Minecraft" or "Mojang" in it. Account type: **Personal Microsoft accounts only**.
2. **Add the redirect.** Authentication > Add a platform > **Mobile and desktop applications** > add `http://localhost` > Configure. Then under Advanced settings set **Allow public client flows** to **Yes** and Save.
3. **Get approved.** Submit the Application (client) ID and Directory (tenant) ID at https://aka.ms/mce-reviewappid. Mojang reviews weekly and emails you ("AppID Review Complete"). Use the **Application (client) ID**, not the Object ID.
4. **Put the ID in the build.** In the GitHub repo open `resources/auth.json`, click the pencil, and set it to `{ "clientId": "YOUR-APPLICATION-CLIENT-ID" }`, then commit and re-run the build workflow. The ID is not a secret.

For testing without rebuilding, paste the ID in NOVA at Settings > Microsoft account > Advanced.

If the browser sign-in ever fails at the redirect step, **Sign in with a code instead** works without the redirect.

Never use another launcher's ID. It is not yours to use and gets that launcher's users in trouble.

### Sign-in errors
- `HTTP 403 ... login_with_xbox` / "Invalid app registration": the ID is not on Mojang's allow list yet, or the ID in NOVA is not the one you submitted. After approval, give it some hours to take effect.
- `AADSTS50011` (redirect mismatch): add `http://localhost` as in step 2, or use the code sign-in.
- `AADSTS70002` / public client: turn on "Allow public client flows".
- "does not own Minecraft: Java Edition": use the account that bought Java Edition.
- "no Xbox profile": sign in once at xbox.com and create a gamertag.

## First run

1. Settings > Install Java 21 (or use one you have).
2. Instances > create "Fabric 1.21.11" > Play > Install > Launch.
3. Modrinth: search, open a project, Review install, Install. Mods: manage what is installed.
4. Performance: press OPTIMIZE MY MINECRAFT, review the changes, apply. Restore points are listed below.
5. NOVA AI works right away with built-in rules. For open-ended answers add an AI provider key in Settings.

## Troubleshooting

- "Java 21 was not found": Settings > Install Java 21.
- Login fails at the Minecraft step: your Azure app is not approved yet (see above).
