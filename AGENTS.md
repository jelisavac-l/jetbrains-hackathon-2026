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

Live at <https://speedrun.25052001.xyz> (Cloudflare, static files from `web/`; `wrangler.jsonc` in the repo root).
Redeploy after a change: `npx wrangler@4 deploy` from the repo root (`npx wrangler@4 login` once). `web/.assetsignore` keeps
`web/tests` out of the upload. Tests: `node web/tests/run-tests.mjs` (headless Edge/Chrome, 31 tests).

Open the file in a browser. It is fully offline apart from Google Fonts. Everything lives in one `<script>`
block, in this order:

1. **IntelliJ replica**: state `st` / `DEF()`, `MENU`, `GEAR`, Settings tree `ST`, plugins `PL`, `applyState()`,
   menus, Settings dialog, dialogs, Search Everywhere (locked during runs).
2. **Challenges** `GO`: `{id, t:title, r:route[], f:fact, c:predicate(st)}`. Par = `r.length`. There are 15 of them.
   TODO: switch them to the shared JSON goal format (`plugin/src/main/resources/speedrun/challenges.json`).
3. **Single-task run**: `R` holds the goal, timer, clicks, penalty and mode. `startRun()`, `stopRun(win)`, `check()`, `hud()`.
   Clicks are counted by a capture `pointerdown` listener. Clicks on the HUD, the balloon, home and the leaderboard don't count.
4. **Blitz** (default mode, **60 s**; `#blitz=<seconds>` in the URL sets 20–600, e.g. `index.html#teamcity&blitz=120`):
   `B` holds the queue, finds and skips. `startBlitz()` (fresh environment once), `nextBlitzTask()`, `blitzFound()`,
   `endBlitz(all)`. `tick()` counts down `BLITZ_MS` and pulses red in the last 10 s. Skip is free, and each search unlock takes 15 s off the clock.
   - **One continuous game** (user's decision): a find never resets the screen or the clock. The next task shows and the player
     goes on from where they are; only Zen/Presentation mode is left. A task already true in the current state is passed over.
   - **+5 s per find** (user's decision): every Blitz find adds `FIND_BONUS_MS` to the clock (`B.bonus`; the game ends at `blitzEnd()`).
     The clock flashes green and a toast says +5 s. Runs store `bonus`; `ms` is the game time played.
   - **No repeats per nickname** (user's decision): `solvedBy(env)` = Single wins and Blitz finds of this nickname on this device, any session.
     A new game leaves them out; in the Speedrun list they show ✓ and are disabled; the result balloon offers the next unsolved task
     (`nextOpen`) and no Retry. Only when every task is solved do tasks repeat (toast).
     When the last task is found mid-game the Blitz ends early with "All found!"; when nothing is left at the start, repeats are allowed (toast).
   - Runs store their length (`dur`); `blitzBoard` only ranks runs of the current length (old runs without `dur` count as 60 s).
   - **Hints** (`useHint`, `hintTarget`, `hintTick`): 💡 level 1 shows the first two route steps and the step count (+5 s), level 2 rings
     the next control on screen (`#hring`) with a caption that says what to do (`stepDo`: Click “…”, Type 30, Pick 4h) and follows the route (+10 s).
     A ring target that is scrolled away is brought into view. Route steps are on-screen labels; `type …` = typing into a field (`typeScore`),
     `pick …` = choosing a value in a drop-down. The e2e tests solve **every task in all three environments by following the ring alone**. Penalties go into `R.pen` (in Blitz they come off the clock). Any hint caps
     the grade at Nice; a hinted find is never ⭐/perfect. `R.hstep` is the furthest route step clicked (`hintSeen`, matched by `stepScore`).
   - **Live progress** (`paintTasks`, called by `hud()`): a segment bar under the target (`#prog`) and "n of N done", `#progS` (n/N) in the
     phone bar, and list rows with a state: `s-now` (blue edge, Now badge), `s-found` (found in this Blitz, green, +points), `s-done`
     (solved before), `s-skip` (skipped in this Blitz, `B.skipped`). A find flashes its row (`flashTask`); the list scrolls to the current task.
   - **Hint and Skip** are big buttons under the target (`#hintB`, `#skipB`; `#hintS`, `#skipS` in the phone bar). After 15 s without a
     right step the Hint button pulses and says "Stuck? Take a hint". Skip in Single starts the next unsolved task without saving.
5. **Celebration**: `grade(clicks, par, {best, top, pen})` returns tier 0–4 (Found it / Nice / Great / PERFECT /
   LEGENDARY). `FX` is canvas confetti, `chime()` uses WebAudio (Sound toggle), and `celebrate(c, ms, quick)` adds the banner, flash,
   count-up and vibration. A `prefers-reduced-motion` fallback exists. The user wants this to stay loud ("dopamine").
6. **Offline sessions + leaderboard** (localStorage, this device only):
   - `ide-sr:player` holds the name;
   - `ide-sr:sessions` = `{cur, list:[{id,name,at}]}`, where a session is one sitting or event;
   - `ide-sr:runs` = `[{sid,p,env,ch,ms,clicks,pen,at}]`; Single runs add `hints`; Blitz runs add `mode:'blitz', ch:'blitz', finds, over, perfect, hints, ids, all, dur, skips`.
   - **Points** (user's decision): a find = 100 + up to 50 for clicks (−10 per click over par) + up to 50 for speed (−2 per second,
     penalties included) − 25 per hint, at least 10 (`findPts`, shown as `ptsWhy`). A Blitz that finds every task adds 5 per second left.
     Runs store `pts`. Boards rank each player's **latest** game (`latest()`): a new game replaces the old score, while every game stays
     in the history (`historyOf`, the "My history" entry of the leaderboard select). `board(env,ch,sid)` one task, `overall(env,sid)` the sum
     of latest points per task, `blitzBoard(env,sid)` latest Blitz of the current length. `highOf` marks a new high score.
7. **Environments**: `ENVS` (intellij, teamcity, youtrack; youtrack turns ready when its iframe says hello), `CH[env]`,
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
   `__blitz`, `''` (overall), `__hist` (my history) or a task id; tables show Points. The scope is a session or all time. Clearing asks for an in-page confirm.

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

### TeamCity environment (`#tc`, `body.env-tc`)

- A replica of the TeamCity **Sakura web UI** (2025-era): dark header (Projects, Changes, Agents, Build Queue,
  search, Administration, avatar menu with Profile and Theme), a project tree `wiki-run` › Build / Tests / Deploy,
  project and configuration pages with Run / … / Actions, *Edit configuration* (9 settings pages), *Edit project*
  (Versioned Settings and more), *Your profile* (General with Theme, Access Tokens), queue, agents, changes and admin pages.
- State `tc` / `TCDEF()` (fresh per task, like `st`), `tcRender()` redraws `#tc`. Navigation is `data-go="view[:config][:tab]"`,
  actions `data-a` (`tcAct`), form fields `data-f` held in a draft until Save / Apply. `data-r` sets the label `onRoute` matches.
- Tasks `TCGO` (7, ids `tc-*`) are the ones from PLAN_RADA phase 3. The engine is per environment: `R.env`, `setEnv()`,
  `resetEnv()`; runs, Blitz and the leaderboard save under the current environment. The TeamCity theme is independent of the IDE theme.
- When search is unlocked in TeamCity it opens the TeamCity search dialog (pages and settings), not Search Everywhere.

### YouTrack environment (`#yt` iframe, `body.env-yt`)

- `web/youtrack.html` (a teammate's replica) still works on its own. In the game it loads as `youtrack.html?embed` in an iframe:
  its own HUD, status bar and IntelliJ link are hidden, and the game runs the timer, clicks, Blitz, leaderboard and hints.
- They talk through `postMessage` (protocol in the comment above the embed block at the end of youtrack.html): the page sends
  `hello` (its tasks), `state` (ids of tasks true now), `click` (counted, and whether it was a route step) and `search` (Enter in the
  locked search box); the game sends `reset`, `task` (route + search lock), `ring` and `lock`. The ring and `stepScore` inside the
  page mirror the ones in index.html. A reset starts in the light theme, so the dark-theme task means something.
- 15 tasks (`GO` in youtrack.html), including the plan's 2FA, Story points field and Auto-assign workflow. Fixed there: two tasks were
  already true at the start (an estimation on DEMO-1, an existing Helpdesk/HD project, now Customer Support/SUP), Wiki Run was hidden
  from Projects, the knowledge base never scrolled to its comments, and routes now name the labels on screen.
- `body.env-web` is the shared class for web environments (hides the IDE chrome); `env-tc` / `env-yt` show the one in use.

### Tests

`node web/tests/run-tests.mjs` serves `web/` on a local HTTP port (so tests can reach into the YouTrack iframe) and runs
`web/tests/e2e.js` in headless Edge/Chrome (no npm deps; `BROWSER=<path>` to override, `TEST_FILE=<js>` to run another script).
It checks that no task is solved at the start, plays every TeamCity task at par (200 points), negative cases, the search lock,
solved-task locking, both hint levels, the nudge, **every task in every environment solved by the hint ring alone**, YouTrack in the
iframe, the continuous Blitz, All found, latest-game scores and history, `#blitz=` lengths, the leaderboard and an IntelliJ regression.
`--shot` saves tablet screenshots (`SHOT_ENV`, `SHOT_JS`).

### How it was tested before the test runner (Windows, no Node test deps installed)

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
