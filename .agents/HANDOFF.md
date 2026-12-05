# IDE Speedrun — handoff snapshot (2026-12-05)

Hackathon idea: a "wiki speedrun", but the map is a developer tool's own UI. The player gets a target
(a hidden setting, a new feature, an easter egg such as "install the AI Assistant plugin"), and reaches it
through menus, Settings and the Marketplace as fast as possible, with as few clicks as possible.
**Search Everywhere is locked**: unlocking it costs +15 s.

Two deliverables share **one challenge format**:
1. **Tablet / browser game**: a single HTML file with a replica of the UI. It can be a local site or a Claude artifact.
2. **IntelliJ Platform plugin**: the same game played in the *real* IDE, with goals detected from real IDE state.

## Files

| Path | What |
|---|---|
| `web/index.html` | Web game (current version: IntelliJ replica only). Also published as a private Claude artifact (owner only). |
| `assets/animations/` | Mascot animations (duck, frog, fox, parrot: walk, happy, sad, celebrate and impatient) as SVG, PNG sheets and GIFs, with `animations.json` and `preview.html`. `make-animations.mjs` rebuilds them and embeds the SVGs in `web/index.html` (the block between `<!-- embedded: … -->` and `<!-- /embedded -->`; don't edit it by hand). In the game, the mascot walks in the Speedrun panel, stands and taps its foot impatiently once a run takes longer than the best time on that challenge (30 s if there is none yet) or a Blitz is in its last 10 s, and cheers when a run is found (in Blitz, on every find). A counted click that is not a step of the target's route (`onRoute` in `web/index.html`, matched by label) plays the sad reaction: a startled jump, then sobbing under a storm cloud. When a game is finished (a Blitz ends with at least one find, or a win solves the player's last unsolved task) it plays the celebration instead of happy: confetti, a dance and each mascot's own acrobatic tricks. |
| `plugin/` | Empty for now: the team writes the plugin here (Java). |
| `PLAN_RADA.md` | Work plan (Serbian): phases, challenge tables, roles, git. |
| *(outside repo)* `ide-speedrun-plugin/` | **Reference prototype** of the plugin (Gradle, Java 21), kept locally by a teammate. It builds, but has never been run. It includes `README.md` and `src/main/resources/speedrun/challenges.json` (14 IntelliJ challenges). The team may reuse parts of it. |

## Languages / tooling

- **Web game:** plain HTML + CSS + vanilla JavaScript in one file, with no build step and no framework. Fonts come from Google Fonts (Inter, JetBrains Mono). Any editor works (IntelliJ IDEA Ultimate/WebStorm, VS Code). Open the file in a browser to run it.
- **Plugin:** **Java 21** on the IntelliJ Platform (ported from Kotlin on user request; Kotlin removed). Gradle Kotlin DSL build script, IntelliJ Platform Gradle Plugin 2.20.1, Gradle 9.9.3 wrapper, JDK 21.
  - IDE: **IntelliJ IDEA Ultimate** (for both the plugin and the web part) with the **Plugin DevKit** plugin. Open the plugin folder as a Gradle project and set Gradle JVM = 21.
  - The prototype compiles against the **locally installed IDE** (`localIde` in `gradle.properties`, a machine-specific path that each teammate sets; `-PlocalIde=...` also works). This avoids a multi-GB download.
  - `gradle.properties` sets `javax.net.ssl.trustStoreType=Windows-ROOT`. The corporate network does TLS inspection, and Gradle cannot download anything without this.
  - `sinceBuild = 242`, and the plugin depends only on `com.intellij.modules.platform`, so it runs in every IntelliJ-based IDE.

## Shared challenge format

```json
{"id":"lig","title":"Turn on font ligatures",
 "route":["⚙","Settings…","Editor","Font","Enable ligatures","OK"],   // par = route.length
 "fact":"Ligatures draw != -> >= as single glyphs.",
 "goal":{"type":"setting","key":"editor.ligatures","expect":true}}
```
Goal types:
- `setting`: a `key` plus `expect` (a boolean) or `value` (a substring match).
- `action`: `ids` (action IDs) and/or `texts` (menu text contains).
- `plugin`: `ids` and/or `nameContains`.

Setting keys known to the plugin (`Goals.java`): `editor.ligatures`, `editor.whitespace`, `editor.lineNumbers`, `editor.softWrap`, `editor.stickyLines`, `ui.powerSave`, `ui.presentation`, `ui.compact`, `ui.separateMainMenu`, `ui.lightTheme`, `ui.backgroundImage`, `keymap`.

## Plugin reference prototype (outside repo: `ide-speedrun-plugin/src/main/java/dev/idespeedrun/`)

- `SpeedrunService.java` is an app service. It holds the timer, counts mouse clicks via an `IdeEventQueue` dispatcher (clicks in its own tool window are ignored), applies the search penalty (`SearchEverywhere`, `GotoAction`…), stores best times in `PropertiesComponent`, and shows a win/abandon notification with the route and a fact. If a goal is already true at Start, it warns the player to undo it first.
- `Goals.java` reads real IDE state. Getters whose names changed between versions are called reflectively. Plugin goals also count plugins installed this session that are waiting for a restart (`InstalledPluginsState`).
- `SpeedrunActionListener.java` is an `AnActionListener` and feeds every performed action into the service.
- `SpeedrunToolWindowFactory.java` (+ `SpeedrunPanel`) is the right-hand "Speedrun" tool window: challenge list, Start / Give up, a "Lock search" checkbox, a "Record action IDs" log for authoring new challenges, Reload challenges and Export JSON.
- `Exporter.java` + `ExportAction.java` / `ExportDeepAction.java` provides *Tools › IDE Speedrun › Export…*. It writes `~/ide-speedrun/export-<code>-<build>.json` with the menus (`MainMenu`, `SettingsEntryPointGroup`, popups), the Settings tree and the challenges. The "deep" export also builds each Settings page off-screen and records its checkboxes, combos and labels. **Purpose:** generate exact replica data per IDE instead of hand-writing it.
- `~/ide-speedrun/challenges.json`, if present, overrides the bundled challenges ("Reload challenges" picks it up).

Status:
- **Compiles; never run in an IDE.** Tool window, goal detection and export are untested.
- **2026-12-05: repo plugin implemented** in `plugin/` (Java 21 bytecode, built with the IDE's bundled JBR 25 — `org.gradle.java.home=/usr/share/idea/jbr`). `./gradlew buildPlugin` passes; `runIde` loads the plugin with no exceptions. Exporter not ported (phase 5). Verified on IC-263.7307.353:
  - Action IDs confirmed: `ToggleZenMode`, `TogglePresentationMode`, `SearchEverywhere`, `GotoAction`, `EditorToggleShowWhitespaces`.
  - Ligatures moved to `AppEditorFontOptions.getFontPreferences().useLigatures()`; sticky lines getter is `areStickyLinesShown()`; classic menu bar is `UISettings.getMainMenuDisplayMode() == SEPARATE_TOOLBAR`; `PowerSaveMode` is now `com.intellij.ide.PowerSaveMode`.
  - **Not playable in IDEA Community sandbox:** `prod` (no Productivity Guide action shipped in IC), `fl` (Full Line completion is the ml.llm provider plugin, Ultimate-only), `ai` (needs Marketplace install). These stay for Ultimate; test in the sandbox with the other 12.
  - Not yet verified interactively: click counter vs tool window, +15 s penalty, per-goal polling (needs a human playthrough per PLAN_RADA phase 1).
- `verifyPlugin` was skipped on purpose (the user verifies manually). The verifier failed on Marketplace dependency resolution behind the corporate network. `build.gradle.kts` already lists local IDEs (IDEA, PyCharm 2024.2.4, DataGrip 2025.1.3) and passes the trust store to the verifier JVM.
- Some action IDs are guesses (`ToggleZenMode`, `ShowProductivityPopup`), so `texts` serves as a fallback. Confirm the real IDs with "Record action IDs".
- Build commands (PowerShell): `$env:JAVA_HOME="C:\Program Files\OpenLogic\jdk21"`, then `.\gradlew.bat buildPlugin`, `runIde`, `runPyCharm`, `runDataGrip`.

## Web game: what exists (`web/index.html`)

- IntelliJ-like replica:
  - main menu ≡ with submenus and a ⚙ gear menu;
  - a Settings dialog with the full tree and OK/Apply/Cancel;
  - Plugins (Marketplace/Installed) with install progress;
  - About / Tip of the Day / My Productivity / Background Image dialogs;
  - a Search Everywhere popup that is locked during a run.
- Effects are visible: ligatures, theme, whitespace dots, compact mode, Zen/Presentation mode, classic menu bar, rainbow progress bars after installing Nyan.
- Right-hand "Speedrun" panel: 15 challenges, timer, clicks, par, best time (localStorage). On tablets in portrait it becomes a bottom bar.
- Tested in the browser at tablet sizes. Menus and settings are **approximations from memory**, not verified against a real IDE.
- Challenges in the web file still use JS predicates (`GO` array). **TODO:** switch them to the shared JSON goal format.

## Next step (was in progress; not started in code)

Rebuild the web game with **environment variability**, a **start screen** and a **local leaderboard**. No APK is needed: it stays a local site or artifact.

1. **Start screen:**
   - player name (remembered);
   - environment cards with mini illustrations: *IntelliJ IDE*, *TeamCity*, *YouTrack* (the Jira-like product). These three were chosen because they are fundamentally different UIs;
   - mode: *Single challenge* or *Gauntlet* (5 random challenges, cumulative time);
   - a challenge list with personal bests;
   - "Lock search" option, Start button, Leaderboard button.
   - Hash routes `#intellij`, `#teamcity`, `#youtrack` preselect an environment (so the plugin can open a specific one).
2. **Game screen:** a common bottom HUD (Home, environment badge, goal and Gauntlet step k/5, timer, clicks / par, Give up). The environment UI fills the rest. Each environment is a module: `fresh()` state, `mount(root)`, `apply()` (derives the `set[key]` values and calls `check()`), `act(action)`, plus its challenges. Goals are evaluated by one shared evaluator with the shared JSON format. UI emits `emit(actionId, text)` for action goals.
3. **Local leaderboard** (localStorage, top 10 per `env:challengeId` and per `gauntlet:env`): name, time, clicks, date. Shows "#n on this device" after a win. Includes a clear button with an in-page confirm.
4. **TeamCity replica.** Web UI: dark header (Projects, Changes, Agents, Queue, Administration, avatar menu), sidebar project tree `wiki-run` › Build / Tests / Deploy. Pages:
   - config overview with Run, "…" (custom run) and Actions ▾ (Pause, Copy, Move, Delete, Edit);
   - Edit configuration: General, VCS, Build Steps, Triggers, Failure Conditions, Build Features, Dependencies, Parameters, Agent Requirements;
   - Edit project: Versioned Settings, Clean-up Rules…;
   - Profile: General with Theme, Access Tokens;
   - Admin.

   Challenges (key → route):
   - `tc.vcsTrigger`: add a VCS trigger to Build — Build › Edit configuration › Triggers › Add new trigger › VCS Trigger › Save
   - `tc.deployPaused`: pause Deploy — Deploy › Actions › Pause › Pause
   - `tc.tokenCreated`: create an access token — Avatar › Profile › Access Tokens › Create access token › Create
   - `tc.kotlinDsl`: versioned settings in Kotlin — Edit project › Versioned Settings › Synchronization enabled › Apply
   - `tc.testsTimeout`: fail Tests if it runs longer than 30 min — Tests › Edit configuration › Failure Conditions › "it runs longer than…" › Save
   - action `tc.runQueueTop`: custom run at the queue top — "…" › Put the build to the queue top › Run Build
   - `tc.theme` = Dark: Avatar › Theme › Dark
5. **YouTrack replica.** Left vertical nav (Issues, Dashboards, Agile Boards, Reports, Projects, Knowledge Base, Time; bottom: Administration, avatar). Pages: issue list and issue view, boards, project settings tabs (General, Fields, Workflows, Access, Time Tracking, Helpdesk), Profile (General/Appearance, Account Security, Notifications), Admin.

   Challenges:
   - `yt.theme` = Dark: Avatar › Profile › Appearance Dark › Save
   - `yt.timeTracking`: Projects › Wiki Run › Time Tracking › Enable › Save
   - `yt.kanbanBoard`: Agile Boards › New board › Kanban › Create
   - `yt.twoFactor`: Avatar › Profile › Account Security › Enable 2FA › Confirm
   - `yt.storyPoints`: Projects › Wiki Run › Fields › Add field › Story points › Add
   - `yt.helpdesk`: Projects › Wiki Run › Helpdesk › Enable helpdesk › Save
   - `yt.autoAssign`: Projects › Wiki Run › Workflows › Attach module › Auto-assign › Attach
6. **Plugin variability:**
   - (a) Add an optional `ides` field (product codes such as `IU`, `IC`, `DB`, `PY`) to challenges. Filter by `ApplicationInfo.build.productCode`, and add DataGrip and PyCharm packs (e.g. "open Data Sources and Drivers", "show Database Explorer", "open Python Console"), matched by action text.
   - (b) TeamCity and YouTrack are web apps, so the plugin cannot play them for real. Instead, bundle the web game in the plugin and open it in a **JCEF** tab (`JBCefBrowser`, load an extracted `file://…/game.html#teamcity`). The tool window gets an "Environment" combo: *This IDE (real)* / *TeamCity (simulated)* / *YouTrack (simulated)*.

## Design notes

- Neutral branding: no JetBrains logos. Badges are letter squares (IJ / TC / YT). Real feature names are used because the game is *about* those features.
- Int UI-like palette via CSS `light-dark()` tokens. An environment's theme challenge sets `color-scheme` on the environment root.
- Click counting uses `pointerdown` (capture) on interactive elements inside the environment, menus and modals. HUD clicks don't count.
