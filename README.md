# IDE Speedrun

A "wiki speedrun" where the map is a developer tool's own UI. You get a target — a hidden setting, a buried feature, an Easter egg — and you have to reach it through menus, **Settings**, and the **Marketplace** as fast as possible, with as few clicks as possible.

**Search Everywhere is locked.** If you use it during a run, it costs **+15 seconds**.

The project ships the same game twice, sharing one challenge format:

| Deliverable | Stack | Where it runs |
|---|---|---|
| **Web game** | plain HTML + CSS + vanilla JS, one file, no build step | tablet / browser |
| **IntelliJ plugin** | Java 21, IntelliJ Platform Gradle Plugin 2.20.1 | inside a real IntelliJ-based IDE |

The plugin doesn't simulate the IDE — it reads **real IDE state** (settings, performed actions, installed plugins) to decide when you've found the target.

## Repository layout

```
web/index.html                         Web game (IntelliJ UI replica)
plugin/                                IntelliJ Platform plugin (Gradle, Java)
  build.gradle.kts
  gradle.properties                    machine-specific local IDE path
  src/main/java/dev/idespeedrun/
    SpeedrunService.java               game state: timer, clicks, penalty, best times
    SpeedrunPanel.java                 the "Speedrun" tool window
    SpeedrunToolWindowFactory.java     creates the tool window
    SpeedrunActionListener.java        feeds performed actions into the game
    Goals.java                         reads real IDE state to detect goals
    Challenge.java                     challenge model + goal types
    Challenges.java                    loads bundled/overridden challenges
  src/main/resources/
    META-INF/plugin.xml
    speedrun/challenges.json           shared challenge definitions
.agents/                               plan and handoff notes
```

## Playing the web game

**Play it online: <https://speedrun.25052001.xyz>** (on a tablet, use *Add to Home screen* to run it full screen).

Open [`web/index.html`](web/index.html) in any modern browser. There is no build step and no server required — the file is fully self-contained apart from Google Fonts.

It contains a close replica of an IntelliJ-style UI:

- main menu (`≡`) with submenus, plus the gear (`⚙`) menu;
- a full Settings dialog with a tree and OK / Apply / Cancel;
- Plugins (Marketplace / Installed) with install progress;
- About, Tip of the Day, My Productivity, and Background Image dialogs;
- Search Everywhere, locked while a run is active.

Settings changes are visible in the replica: ligatures, theme, whitespace dots, Compact Mode, Zen/Presentation Mode, the classic menu bar, and rainbow progress bars after installing Nyan Progress Bar.

The right-hand **Speedrun** panel shows the target, a live timer, your clicks vs par, and personal bests (stored in `localStorage`). On tablets in portrait it collapses into a bottom bar.

> Menus and settings in the replica are approximations from memory, not exported from a real IDE. See [Roadmap](#roadmap).

## Building and running the plugin

### Prerequisites

- IntelliJ IDEA (Ultimate recommended) with the **Plugin DevKit** plugin.
- A JDK 21 toolchain for the plugin bytecode. The build itself may run on the IDE's bundled JBR (Java 25), because `javac` 21 cannot read 2026.3 platform class files.
- A locally installed IntelliJ-based IDE to compile against (avoids a multi-GB download).

### 1. Point the build at your IDE

Edit `plugin/gradle.properties` for your machine, or pass the path on the command line with `-PlocalIde=...`:

```properties
# Linux example
localIde=/usr/share/idea
org.gradle.java.home=/usr/share/idea/jbr

# Windows example (forward slashes are fine)
# localIde=C:/Program Files/JetBrains/IntelliJ IDEA Ultimate
# org.gradle.java.home=C:/Program Files/JetBrains/IntelliJ IDEA Ultimate/jbr
```

`gradle.properties` is committed with Linux paths, so every teammate adjusts it locally (or overrides `localIde`).

### 2. Build

```bash
cd plugin

# Windows
.\gradlew.bat buildPlugin

# macOS / Linux
./gradlew buildPlugin
```

The installable ZIP is written to `plugin/build/distributions/`.

### 3. Run in a sandbox IDE

```bash
# Windows
.\gradlew.bat runIde

# macOS / Linux
./gradlew runIde
```

Then open the **Speedrun** tool window on the right side.

### Build settings

- Plugin bytecode targets **Java 21** (`options.release = 21`).
- `sinceBuild = 242`, no `untilBuild` — the plugin depends only on `com.intellij.modules.platform`, so it should load in any IntelliJ-based IDE from 2024.2 on.
- `buildSearchableOptions` and the plugin verifier tasks are disabled; verification is done manually.

## How the game works

1. Pick a challenge from the **Speedrun** tool window.
2. Press **Start**.
3. Reach the target by clicking through the real IDE.
4. The plugin detects the goal (a setting changed, an action performed, a plugin installed) and shows a notification with:
   - your time and clicks vs par;
   - the fastest known route;
   - a "Did you know" fact about the feature.

A few rules:

- **Clicks** are counted with an event-queue dispatcher; clicks inside the Speedrun tool window itself are ignored.
- **Search penalty:** using `SearchEverywhere` / `GotoAction` / `GotoClass` / `GotoFile` / `GotoSymbol` while search is locked adds +15 s once per run.
- **Already-true goals:** if the target is already active when you press Start, the run warns you to undo it first — the win only counts once the goal has been seen off and then on again.
- **Best times** are stored per challenge in `PropertiesComponent`.

Three challenges (`ai`, `prod`, `fl`) are Ultimate-only in practice: AI Assistant and Full Line completion need the Ultimate/ML plugin, and Productivity Guide isn't shipped in the Community sandbox. The other twelve can be played there.

## Challenge format

Challenges live in [`plugin/src/main/resources/speedrun/challenges.json`](plugin/src/main/resources/speedrun/challenges.json). If `~/ide-speedrun/challenges.json` exists, it overrides the bundled file; **Reload challenges** in the tool window re-reads it.

```json
{
  "id": "lig",
  "title": "Turn on font ligatures",
  "route": ["⚙", "Settings…", "Editor", "Font", "Enable ligatures", "OK"],
  "fact": "Ligatures draw != -> >= as single glyphs.",
  "goal": { "type": "setting", "key": "editor.ligatures", "expect": true }
}
```

- `route` is the fastest known path; its length is the click **par**.
- `fact` is the "Did you know" text shown after a won or abandoned run.

Goal types:

| Type | Fields | Matches when |
|---|---|---|
| `setting` | `key` + `expect` (boolean) or `value` (substring) | the real IDE setting has the expected state |
| `action` | `ids` (action IDs) and/or `texts` (menu text) | the action is performed |
| `plugin` | `ids` and/or `nameContains` | the plugin is enabled, or installed this session pending restart |

Setting keys known to `Goals.java`: `editor.ligatures`, `editor.whitespace`, `editor.lineNumbers`, `editor.softWrap`, `editor.stickyLines`, `editor.inlineCompletion`, `ui.powerSave`, `ui.compact`, `ui.separateMainMenu`, `ui.lightTheme`, `ui.backgroundImage`, `keymap`.

Getters that changed between IDE versions are called reflectively, and unknown/unreadable state is treated as "not satisfied" rather than failing the run.

## Authoring challenges

Action IDs and setting keys vary slightly between IDE versions. Use the **Record action IDs** toggle in the Speedrun panel:

1. Turn it on.
2. Perform the action in the IDE.
3. Watch the log: it shows `actionId | template text`.
4. Put the real ID into `ids` (or a reliable phrase into `texts`, which is matched case-insensitively) in `challenges.json`.
5. Press **Reload challenges**.

## Roadmap

Planned but not yet implemented (see [`.agents/PLAN_RADA.md`](.agents/PLAN_RADA.md) and [`.agents/HANDOFF.md`](.agents/HANDOFF.md)):

- [ ] Start screen with player name, environment cards, Single/Gauntlet modes, and a local leaderboard.
- [ ] TeamCity and YouTrack UI replicas with their own challenge packs.
- [ ] Shared goal evaluator in the web game using the plugin's JSON format (the web `GO` array still uses JS predicates).
- [ ] Per-product challenge packs (`ides` field) for DataGrip, PyCharm, and others.
- [ ] JCEF tab in the plugin to play the TeamCity/YouTrack simulations.
- [ ] Export menus and the Settings tree from the real IDE to generate exact replica data.

## Notes

- This is a hackathon prototype. The web replica's menus and settings are approximations, and some action IDs are best-effort guesses backed by the `texts` fallback.
- Neutral branding: no JetBrains logos. Real feature names are used because the game is about those features.
