# AGENTS.md: IDE Speedrun handover

Read by OpenCode, Kimi CLI, Codex, Junie/Air and any agent that follows the AGENTS.md convention.
Snapshot: 2026-12-05 23:59 CET. Older, more detailed notes: `.agents/HANDOFF.md` (plugin internals) and
`.agents/PLAN_RADA.md` (work plan in Serbian, phases 0–6).

## Deadline and submission (read first)

- JetBrains hackathon submission is due **2026-12-06 11:15 CET**.
- Submit the repo link: <https://github.com/jelisavac-l/jetbrains-hackathon-2026>.
- Also submit **up to 5 `.airsession` files**, which are session logs from **JetBrains Air**. Work done only in
  OpenCode or Kimi leaves no Air log, so do at least some visible work through Air as well.
- The user writes in Serbian (Bosnian/Croatian variants are fine). Answer in Serbian and keep code and comments in English.

## What the project is

A speedrun through a developer tool's own UI. The player gets a target (a hidden setting, a feature, an
Easter egg) and reaches it through menus and Settings with the fewest clicks and the shortest time.
**Par** is the number of clicks on the shortest route. Search Everywhere is locked, and unlocking it costs 15 s.

There are two deliverables, and both use one challenge format:

| Part | Path | Stack | State |
|---|---|---|---|
| Web game (tablet demo) | `web/index.html` | one file: HTML + CSS + vanilla JS, no build, no framework | playable, main focus of the last session |
| IntelliJ plugin (PC demo) | `plugin/` | Java 21 bytecode, IntelliJ Platform Gradle Plugin 2.20.1, Gradle 9.9.3 | builds, not yet played through by a human |
| Mascots / brand | `assets/` | pixel-art SVG/PNG/GIF (duck `patkica`, fox `lisica`, frog `zabica`, parrot `papagaj`) | duck is the plugin icon and the web logo mark |

## Web game (`web/index.html`)

Open the file in a browser. It is fully offline apart from Google Fonts. Everything lives in one `<script>`
block, in this order:

1. **IntelliJ replica**: state `st` / `DEF()`, `MENU`, `GEAR`, Settings tree `ST`, plugins `PL`, `applyState()`,
   menus, Settings dialog, dialogs, Search Everywhere (locked during runs).
2. **Challenges** `GO`: `{id, t:title, r:route[], f:fact, c:predicate(st)}`. Par = `r.length`. There are 15 of them.
   TODO: switch them to the shared JSON goal format (`plugin/src/main/resources/speedrun/challenges.json`).
3. **Single-task run**: `R` holds the goal, timer, clicks, penalty and mode. `startRun()`, `stopRun(win)`, `check()`, `hud()`.
   Clicks are counted by a capture `pointerdown` listener. Clicks on the HUD, the balloon, home and the leaderboard don't count.
4. **60-second Blitz** (default mode): `B` holds the queue, finds and skips. `startBlitz()`, `nextBlitzTask()`
   (fresh IDE per task), `blitzFound()`, `endBlitz()`. `tick()` counts down `BLITZ_MS` and pulses red in the last 10 s.
   Skip is free, and each search unlock takes 15 s off the clock.
5. **Celebration**: `grade(clicks, par, {best, top, pen})` returns tier 0–4 (Found it / Nice / Great / PERFECT /
   LEGENDARY). `FX` is canvas confetti, `chime()` uses WebAudio (Sound toggle), and `celebrate(c, ms, quick)` adds the banner, flash,
   count-up and vibration. A `prefers-reduced-motion` fallback exists. The user wants this to stay loud ("dopamine").
6. **Offline sessions + leaderboard** (localStorage, this device only):
   - `ide-sr:player` holds the name;
   - `ide-sr:sessions` = `{cur, list:[{id,name,at}]}`, where a session is one sitting or event;
   - `ide-sr:runs` = `[{sid,p,env,ch,ms,clicks,pen,at}]`; Blitz runs add `mode:'blitz', ch:'blitz', finds, over, perfect, skips`.
   - Rankings: `board(env,ch,sid)` for one task (best per player), `overall(env,sid)` for tasks solved and then
     total time, `blitzBoard(env,sid)` for finds and then extra clicks.
7. **Environments**: `ENVS` (intellij ready; teamcity and youtrack `ready:false` with `plan` titles), `CH[env]`,
   mini illustrations `ART[env]`. The leaderboard is **per environment**, because each environment has its own tasks.
8. **Start screen** is a 4-step wizard, with one step on screen at a time:
   1. **Player**: nickname only, with the line "Let's play together" under the field;
   2. **Mascot**: one card per mascot, no name, a check box marks the pick (`#pets`, calls `buddySet`; the Speedrun panel select follows);
   3. **Environment**: cards;
   4. **Mode**: Blitz / Single cards. The Lock search and Sound checkboxes are still in the DOM but hidden (both on); the Speedrun panel has its own Lock search switch.

   The four mascots wander over the start screen (the `.roam` layer, built at the end of the script). They show on step 1 only and keep to the free
   space: they bounce off the heading, the field and the buttons (no sad animation). With reduced motion the still crew on step 1 shows instead.

   `H.step`, `STEPS`, `stepOk()`, `renderSteps()` and `goStep()` drive it. Back is bottom-left, and Next / Start is bottom-right.
   Single starts with the player's next unsolved task. `H` holds step, env, ch and mode. `renderHome()` also renders the mode
   cards (`MART` illustrations). `showHome()` resets to step 1. Sessions still exist in data, but have no UI on the start screen. Hash routes `#intellij`, `#teamcity` and `#youtrack`
   preselect an environment, so the plugin can open a specific one.
   In the IDE (not on the start screen) the picked mascot follows the pointer (`.pal`, the PAL block at the end of the mascot
   code): it hops onto the top edge of the menu item, tree row or control under the pointer, and plays the happy / sad /
   celebrate reactions there. It replaces the walker in the Speedrun panel; with reduced motion the panel walker stays.
   When a game ends (a Blitz runs out, or the last unsolved task is found) `gameFinished()` shows the mascot jumping in the
   middle of the screen over "Game finished" (`.gfin`; celebrate, or sad after a Blitz with no finds). A click, a key or ~4 s closes it.
9. **Leaderboard dialog**: `L`, `openLb(env, ch, sid)`, `renderLb()`. It has environment tabs. The challenge select offers
   `__blitz`, `''` (overall) or a task id. The scope is a session or all time. Clearing asks for an in-page confirm.

### Design rules

- The start screen got a **Framer-style pass** after the unslop:
  - near-black canvas and a sticky header bar (brand, step pills, Leaderboard);
  - bold display headings (weight 650, tight tracking), each with one accent word;
  - a mascot crew on step 1, white pill Next / Start buttons and 24px cards.

  Accents: `#ff45ed` (IntelliJ, best at or under par), `#3dea62` (TeamCity, solved, Single), `#fe2857` (YouTrack, Blitz) and
  `#3574F0` (selection). Spacing follows an 8-point system.
- Before that, the **start screen was "unslopped"** with the skill in `.claude/skills/unslop/SKILL.md`. That means:
  - graphite IDE surfaces and one blue accent `#3574F0`;
  - no gradients, glows or emoji;
  - sentence-case labels and a 4px spacing grid;
  - speedrun split colours (gold `#E2B54C` = best at or under par, green = solved);
  - keycaps (`.kc`) and the pixel duck mark.

  Keep it that way.
- **Leave the rest as it is** (user's decision): the HUD, the leaderboard, the celebration and the IntelliJ replica.
  The replica imitates the real IDE on purpose, so don't "clean it up".
- Target device: **tablet**, both portrait and landscape. Check 820×1180, 1180×820 and 1024×768. Touch targets must be at least 44 px.
  At 860 px and below, the Speedrun panel becomes a bottom bar (`.mbarS`).
- No JetBrains logos. Badges are letter squares (IJ / TC / YT), and real feature names are fine.

### How it was tested (Windows, no Node test deps installed)

The checks use headless Edge: `"/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" --headless=new
--disable-gpu --user-data-dir=<tmp> --virtual-time-budget=3000 --dump-dom file:///<copy>.html`. A copy of
`index.html` gets an injected script that clicks through the flow and prints a `<pre id="REPORT">`. Screenshots
use `--screenshot=<png> --window-size=W,H`.

Caveat: headless does not advance CSS animations, so freeze them with an injected style to see final frames.
A syntax check: `node -e` with `new Function(<script body>)`.

## Plugin (`plugin/`)

- The classes are described in `README.md` and `.agents/HANDOFF.md` (`SpeedrunService`, `Goals`, `SpeedrunPanel`…).
- `./gradlew buildPlugin` passed on Linux, and on Windows with machine paths. `plugin/gradle.properties` is committed
  with **Linux paths**. On this Windows machine the overrides live in `S:\Gradle\gradle.properties`. IntelliJ IDEA 2026.3
  is installed at `S:\IntelliJ IDEA` (build 263.8311.190), and the Air plugin is installed.
- **Plugin DevKit is not installed** in IDEA 2026.3. Install it via Settings › Plugins › Marketplace.
  The CLI `idea64.exe installPlugins DevKit` only works while the IDE is closed.
- Not verified yet (phase 1 of PLAN_RADA): `runIde` and a manual playthrough of all challenges. Also unverified: the click counter
  ignores its own tool window, the +15 s penalty works, and guessed action IDs (`ToggleZenMode`, `ShowProductivityPopup`) are
  correct. Check those with "Record action IDs".

## Git

- `main` is the integration branch. Use feature branches and merge through PRs (PR #3 with all web work is merged).
- Commit message trailer used so far: `Co-Authored-By: <agent>`. Do not commit `build/`, `.gradle/` or `.intellijPlatform/`.
- The `gh` CLI is installed but **not logged in**. Run `gh auth login` once.
- The Windows shell is PowerShell, and Git Bash is available.
- Branch `web-unslop-home` holds the unslop, the wizard and the Framer pass, with a PR to `main`.

## Next steps (in priority order for the deadline)

1. Review and merge the `web-unslop-home` PR.
2. **Plugin phase 1**: `runIde`, play the challenges, fix action IDs and getters in `Goals.java`, and confirm the click counter and penalty.
   Without this there is no PC demo.
3. **Tablet test** of the web game on a real device. Publish it (GitHub Pages from the repo root works: `/web/`).
4. **TeamCity / YouTrack replicas** (phase 3). For each, add a module to `ENVS` / `CH` / `ART`: render its UI,
   derive state, `check()` goals, and set `ready:true`. The task routes are listed in `PLAN_RADA.md` and in `ENVS[].plan`.
   Blitz, leaderboards and the start screen already work per environment, so a new environment only needs its UI and tasks.
5. Switch the web challenges to the shared JSON format so the web and plugin share one file.
6. Demo script (3 min) and a backup screen recording. Collect the `.airsession` files for the submission.
