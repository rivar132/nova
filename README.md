# NOVA CLIENT (Milestones 1 to 5)

Electron + React + TypeScript + SQLite Minecraft launcher for Windows 10/11.

## Build it (Windows)

1. Install Node.js 20 LTS from https://nodejs.org (tick "Automatically install the necessary tools" so native modules can compile).
2. Open a terminal in this folder and run:

        npm install
        npm run dev        # run the launcher with hot reload
        npm run dist       # build the installer -> release\NOVA CLIENT Setup 0.1.0.exe

No PC set up for Node? Push this folder to a GitHub repo and run the "Build Windows installer" workflow (Actions tab). The installer appears as a downloadable artifact.

## Building the HUD mod (Fabric, Minecraft 1.21.11)

The in-game HUD is a separate Fabric mod in `fabric-mod/`. The GitHub workflow builds it first, copies the jar into the installer, and uploads it as its own artifact (`nova-hud-mod`). NOVA then installs it into an instance for you (PvP HUD page > Install HUD mod, or by switching to any PvP profile). It also installs Fabric API automatically.

- The mod was written without being able to compile it against Minecraft. **If the "Build HUD mod" step fails**, the launcher still builds (without the mod). Open the failed step, copy the red error lines, and send them to Claude. Fixes are usually a renamed method.
- To build it yourself: Java 21 and Gradle 9.2.1, then `cd fabric-mod` and `gradle build`.
- In game, press **Right Shift** to open the HUD editor (drag, +/- size, B/D/S/C for background, border, shadow, color). Changes made in the launcher reach a running game within a second.

## How the launcher is packaged

The main process is bundled into one file with esbuild (`npm run build:electron`), so libraries like archiver live inside it. Only four packages stay outside the bundle (`electron`, `better-sqlite3`, `systeminformation`, `adm-zip`). This avoids "Cannot find module" errors in the installed app.

## Window and themes

NOVA uses its own frameless window with rounded corners and its own minimize and close buttons. The window has a fixed size (a transparent window cannot be resized on Windows). Settings > Appearance has the Liquid Glass theme, accent color and your own background image.

## Microsoft login setup (required to launch the game)

NOVA signs in with Microsoft's "device code" method. You get a short code, type it on microsoft.com, and NOVA never sees your password. It needs an app registration that you own (free).

### Part 1: Register the app in Azure
1. Go to https://portal.azure.com and sign in with any Microsoft account. (A free account works. If it asks you to create an Azure account, you can skip paid services.)
2. Search for **App registrations** in the top search bar and open it.
3. Click **New registration**.
4. Name: `NOVA CLIENT`.
5. Supported account types: choose **Personal Microsoft accounts only**. (If you do not see this option, pick the "Accounts in any organizational directory and personal Microsoft accounts" option.)
6. Leave Redirect URI empty. Click **Register**.
7. On the Overview page, copy the **Application (client) ID**. It looks like `xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx`.
8. In the left menu click **Authentication**. Scroll to **Advanced settings**, set **Allow public client flows** to **Yes**, and click **Save**.

### Part 2: Get Mojang's approval
New apps are blocked from Minecraft services until Mojang approves them. Without this, sign-in succeeds at Microsoft but fails at the Minecraft step.
1. Open https://aka.ms/AppRegInfo and fill in the form with your Application (client) ID, a short description (a personal Minecraft launcher), and your email.
2. Approval can take from a few days to a couple of weeks. You will get an email.

### Part 3: Sign in inside NOVA
1. Open NOVA CLIENT > **Settings** > **Microsoft login**.
2. Paste the Application (client) ID and click **Save**.
3. Click **Sign in with Microsoft** (bottom of the sidebar, or **Add account** in Settings).
4. A window shows a code and your browser opens to microsoft.com/link. Type the code and approve with your Minecraft account.
5. NOVA checks that the account owns Minecraft: Java Edition. Your name appears in the sidebar when it works.

### If sign-in fails
- "No Microsoft app (client) ID is set": do Part 3 step 2.
- Error mentioning public client or `invalid_client`: redo Part 1 step 8.
- "Minecraft services rejected the login": your app is not approved yet (Part 2). Wait for the email.
- "does not own Minecraft: Java Edition": sign in with the account that bought Java Edition. Bedrock-only accounts will not work.
- "no Xbox profile": go to xbox.com, sign in once, create a gamertag, and retry.
- Child accounts need to be added to a Microsoft family by an adult first.

## First run

1. Settings > Install Java 21 (or use one you have).
2. Instances > create "Fabric 1.21.11" > Play > Install > Launch.
3. Modrinth: search, open a project, Review install, Install. Mods: manage what is installed.
4. Performance: press OPTIMIZE MY MINECRAFT, review the changes, apply. Restore points are listed below.
5. NOVA AI works right away with built-in rules. For open-ended answers add an AI provider key in Settings.

## Troubleshooting

- `better-sqlite3` build errors: install Visual Studio Build Tools ("Desktop development with C++"), then `npm install` again.
- "Java 21 was not found": Settings > Install Java 21.
- Login fails at the Minecraft step: your Azure app is not approved yet (see above).
