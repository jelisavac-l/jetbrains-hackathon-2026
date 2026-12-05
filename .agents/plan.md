# IDE Speedrun Plugin (core game in real IDE)

## Overview

Build the IntelliJ Platform plugin in `plugin/` from scratch (Java 21, Gradle, IntelliJ Platform Gradle Plugin 2.20.1), implementing the same game as `web/index.html`: 15 challenges, timer, click counter vs par, locked Search Everywhere (+15 s penalty), best times, win notification with route + "Did you know" fact. Goal detection reads **real IDE state** (settings, performed actions, installed plugins). Assumption: the teammate's reference prototype is unavailable, so code follows the architecture described in [.agents/HANDOFF.md](.agents/HANDOFF.md); if the prototype is shared later, we port instead.

## Game data model

Shared challenge format in `plugin/src/main/resources/speedrun/challenges.json` (same as web, per HANDOFF):

```json
{"id":"lig","title":"Turn on font ligatures",
 "route":["\u2699","Settings\u2026","Editor","Font","Enable ligatures","OK"],
 "fact":"Ligatures draw != -> >= as single glyphs.",
 "goal":{"type":"setting","key":"editor.ligatures","expect":true}}
```

The 15 web challenges map to goal types:

- `setting` (`key` + `expect` bool or `value` substring): `lig` (editor.ligatures), `ws` (editor.whitespace), `compact` (ui.compact), `menu` (ui.separateMainMenu), `sticky` (editor.stickyLines, expect false), `fl` (editor.inlineCompletion, expect false — new key, verify on target build), `keymap` (keymap, value "Visual Studio"), `light` (ui.lightTheme), `bg` (ui.backgroundImage)
- `action` (`ids` and/or `texts` fallback): `zen` (ToggleZenMode / "Zen Mode"), `pres` (TogglePresentationMode / "Presentation Mode"), `prod` (ShowProductivityPopup / "My Productivity"), `power` (PowerSave toggle or setting ui.powerSave)
- `plugin` (`ids` and/or `nameContains`): `ai` ("AI Assistant"), `nyan` ("Nyan Progress Bar")

## Architecture

```mermaid
flowchart LR
    TW[SpeedrunToolWindow] -->|start/give up| SVC[SpeedrunService]
    EQ[IdeEventQueue dispatcher] -->|mouse clicks| SVC
    AL[SpeedrunActionListener] -->|performed actions| SVC
    GOALS[Goals poll 100ms] -->|setting/plugin state| SVC
    SE[SearchEverywhere action] -->|+15s penalty| SVC
    SVC -->|win: route+fact| NOTIF[Notification]
    SVC -->|best times| PC[PropertiesComponent]
```

## Implementation steps

1. **Gradle scaffold** in `plugin/`:
   - `settings.gradle.kts`, `build.gradle.kts` (IntelliJ Platform Gradle Plugin 2.20.1, Java 21 source/target, `sinceBuild=242`, dependency only on `com.intellij.modules.platform`)
   - **JDK decision (LTS):** Gradle daemon + javac run on **Java 25 LTS** via the IDE's bundled JBR (`org.gradle.java.home=/usr/share/idea/jbr` — has `javac`), because the local IDE 2026.3 (build 263) is compiled for Java 25 and `javac` 21 cannot read its class files. Plugin bytecode stays **Java 21 LTS** (`options.release.set(21)`), so it still loads on `sinceBuild=242` (JBR 21).
   - `gradle.properties`: `localIde=/usr/share/idea` (machine-specific, overridable with `-PlocalIde=...`); no Windows trustStore needed on Linux
   - Gradle wrapper (commit `gradlew`, `gradlew.bat`, wrapper jar per PLAN_RADA git rules)
   - `src/main/resources/META-INF/plugin.xml`: app service, tool window (right side, id "Speedrun"), `AnActionListener`, "Record action IDs" toggle
2. **`challenges.json`**: bundle the 15 challenges above at `src/main/resources/speedrun/challenges.json`; support `~/ide-speedrun/challenges.json` override + "Reload challenges" button.
3. **`SpeedrunService`** (app service): run state (challenge, t0, clicks, penalty, running), click counting via `IdeEventQueue` dispatcher (ignore clicks inside own tool window), search penalty when `SearchEverywhere`/`GotoAction` actions fire while locked, best times in `PropertiesComponent` (`ide-sr:<id>`), win/abandon handling with notification showing time, clicks vs par, fastest route, and the `fact`. Warn at Start if goal is already true (player must undo it first).
4. **`Goals`**: read real IDE state per key — `editor.ligatures`/`whitespace`/`lineNumbers`/`stickyLines` via `EditorSettingsExternalizable` / `EditorFactory` settings, `ui.powerSave` via `PowerSaveMode`, `ui.compact`/`ui.separateMainMenu` via `UISettings` (reflective getters where names changed between versions), `ui.lightTheme` via `LafManager`, `ui.backgroundImage` via `IdeBackgroundUtil`, `keymap` via `KeymapManager`, `editor.inlineCompletion` via registry/reflective getter (verify). Plugin goals via `PluginManagerCore` + `InstalledPluginsState` (counts installs pending restart).
5. **`SpeedrunActionListener`** (`AnActionListener`): feed every performed action's ID + template text into the service (action goals, search penalty, recorder log).
6. **`SpeedrunToolWindowFactory` + `SpeedrunPanel`**: challenge list (title, par, best time/checkmark), Start / Give up, live timer + clicks/par display, "Lock search" checkbox (default on), "Record action IDs" log for authoring, Reload challenges.
7. **Verify**: `./gradlew buildPlugin`, then `./gradlew runIde`; play all 15 challenges in the sandbox IDE, use Record action IDs to fix guessed action IDs (`ToggleZenMode`, `ShowProductivityPopup`, Full Line completion key) in `challenges.json`, confirm clicks in the tool window are not counted and the penalty applies.

## Key risks

- Guessed action IDs / reflective getters wrong on the installed build -> mitigated by Record action IDs + `texts` fallback, fixed during step 7.
- `ai` (AI Assistant) may not be installable in IDEA Community sandbox -> verify during `runIde`; if blocked, test with `nyan` and keep `ai` for Ultimate.
- `editor.inlineCompletion` key does not exist in the HANDOFF key list -> locate the real setting/registry key during verification, or fall back to an action goal.

## Out of scope (per user)

JCEF-embedded TeamCity/YouTrack simulated environments, per-IDE challenge packs (`ides` field), menu/Settings JSON exporter — later phases in PLAN_RADA.
