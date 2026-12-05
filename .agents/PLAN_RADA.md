# IDE Speedrun: plan rada

Repo: <https://github.com/jelisavac-l/jetbrains-hackathon-2026>
Detaljan tehnički snapshot za agente: [.agents/HANDOFF.md](.agents/HANDOFF.md)

## Ideja u jednoj rečenici

„Wiki speedrun“ kroz alate za developere: igrač dobije cilj (skriveno podešavanje, nova funkcija, easter egg, npr. *instaliraj AI Assistant*) i do njega stiže kroz menije, Settings i Marketplace, što brže i sa što manje klikova. Search Everywhere je zaključan (+15 s ako ga otključaš).

## Šta pravimo

| Deo | Tehnologija | Gde se igra |
|---|---|---|
| **Web igra (tablet)** | jedan HTML fajl: HTML + CSS + vanilla JS, bez build-a | tablet/browser: lokalni sajt ili Claude artefakt |
| **IntelliJ plugin (PC)** | **Java 21**, IntelliJ Platform Gradle Plugin 2.20.1, Gradle 9.9.3 | u pravom IDE-u (IDEA, PyCharm, DataGrip… sve IntelliJ-based) |
| **Zajednički format izazova** | JSON (`challenges.json`) | isti fajl za oba dela |

Okruženja u igri: **IntelliJ IDE**, **TeamCity**, **YouTrack**. TeamCity i YouTrack su web aplikacije, dakle suštinski drugačiji interfejsi, i zato daju varijabilnost.

## Stanje danas (5. 12. 2026)

- [x] Web igra v1 (`web/index.html`): IntelliJ replika (≡ meni, ⚙ meni, Settings stablo, Plugins Marketplace, dijalozi, zaključan Search), 15 izazova, tajmer, klikovi, par, best time
- [x] Referentni prototip plugina (Java, **van repoa**, lokalno): Speedrun tool window, prepoznavanje cilja iz pravog IDE-a (setting / action / plugin), kazna za search, snimač ID-jeva akcija, izvoz menija i Settings-a u JSON. Build-uje se, ali **nije pokretan** u IDE-u ni verifikovan.
- [ ] Plugin u repou (`plugin/`): tim ga piše iznova, a iz prototipa može da preuzme delove (Gradle podešavanja, `Goals`, `Exporter`…)
- [ ] Meniji u web replici su pisani po sećanju i nisu provereni

---

## Faza 0: setup (svi, ~30 min)

- [ ] Instalirati **IntelliJ IDEA Ultimate**, a u njoj plugin **Plugin DevKit** iz Marketplace-a
- [ ] JDK 21 (*File › Project Structure › SDK*, ili postojeći `C:\Program Files\OpenLogic\jdk21`)
- [ ] Klonirati repo (web igra je već u `web/index.html`)
- [ ] Napraviti plugin projekat u `plugin/` (*New Project › IDE Plugin*, Java, Gradle) ili krenuti od referentnog prototipa; *Settings › Build Tools › Gradle › Gradle JVM = 21*
- [ ] Probati `.\gradlew.bat buildPlugin` i `.\gradlew.bat runIde`
- [ ] Otvoriti `web/index.html` u browseru i na tabletu

## Faza 1: plugin radi u pravom IDE-u (prioritet 1)

Cilj: demo na PC-ju koji stvarno radi. Funkcionalnost je ista kao u referentnom prototipu (opisana u [.agents/HANDOFF.md](.agents/HANDOFF.md)).

- [ ] Speedrun tool window (lista izazova, Start / Give up, tajmer, klikovi, par) + učitavanje `challenges.json`
- [ ] Prepoznavanje cilja: `AnActionListener` (akcije), čitanje podešavanja na 100 ms, instalirani pluginovi

- [ ] `runIde` → otvoriti tool window **Speedrun**, odigrati svih 14 izazova, beležiti šta ne prepoznaje
- [ ] Sa **Record action IDs** pronaći prave ID-jeve (Zen Mode, My Productivity…) i ispraviti `challenges.json`
- [ ] Proveriti reflektivne getere u `Goals.java` (compact mode, separate main menu, sticky lines) na 2025.3
- [ ] Proveriti da se brojač klikova ne povećava za klikove u samom tool window-u
- [ ] Izvoz: *Tools › IDE Speedrun › Export…* (obični i „deep“) → pregledati JSON u `~/ide-speedrun/`
- [ ] Ručna verifikacija (`verifyPlugin`, ili instalacija zip-a u PyCharm/DataGrip)

**Gotovo kad:** svih 14 izazova se završava u pravom IDE-u i izvoz daje validan JSON.

## Faza 2: web igra v2 (prioritet 1)

Cilj: tablet demo sa više okruženja.

- [ ] **Početni ekran**: ime igrača (pamti se), kartice okruženja (IntelliJ / TeamCity / YouTrack) sa malim ilustracijama, režim *Single* / *Gauntlet (5 nasumičnih)*, lista izazova sa ličnim rekordima, opcija „Lock search“, dugmad Start i Leaderboard
- [ ] **Hash rute** `#intellij`, `#teamcity`, `#youtrack`: plugin može da otvori konkretno okruženje
- [ ] **Zajednički HUD** u igri (dole): Home, okruženje, cilj (k/5 u Gauntlet-u), tajmer, klikovi / par, Give up
- [ ] **Engine okruženja**: svako okruženje je modul (`fresh`, `mount`, `apply`, `act`, izazovi) sa jednim zajedničkim evaluatorom ciljeva
- [ ] Prebaciti IntelliJ izazove sa JS funkcija na **JSON format iz plugina** (isti ključevi: `editor.ligatures`, `ui.powerSave`…)
- [ ] **Lokalni leaderboard** (localStorage): top 10 po izazovu i po Gauntlet-u (ime, vreme, klikovi, datum), „#n na ovom uređaju“, brisanje uz potvrdu

**Gotovo kad:** sa tableta se igra Single i Gauntlet u IntelliJ okruženju, a rezultati se vide na leaderboardu.

## Faza 3: TeamCity i YouTrack replike (prioritet 2)

**TeamCity** (tamni header, stablo projekta `wiki-run` › Build / Tests / Deploy, Edit configuration, Edit project, Profile, Admin):

| Izazov | Ključ | Ruta |
|---|---|---|
| Dodaj VCS trigger na Build | `tc.vcsTrigger` | Build › Edit configuration › Triggers › Add new trigger › VCS Trigger › Save |
| Pauziraj Deploy | `tc.deployPaused` | Deploy › Actions › Pause › Pause |
| Napravi access token | `tc.tokenCreated` | Avatar › Profile › Access Tokens › Create access token › Create |
| Versioned settings u Kotlin DSL-u | `tc.kotlinDsl` | Edit project › Versioned Settings › Synchronization enabled › Apply |
| Tests pada posle 30 min | `tc.testsTimeout` | Tests › Edit configuration › Failure Conditions › „runs longer than“ › Save |
| Custom build na vrh reda | action `tc.runQueueTop` | „…“ › Put the build to the queue top › Run Build |
| Tamna tema | `tc.theme` = Dark | Avatar › Theme › Dark |

**YouTrack** (leva navigacija: Issues, Dashboards, Agile Boards, Reports, Projects, Knowledge Base; Administration, avatar):

| Izazov | Ključ | Ruta |
|---|---|---|
| Tamna tema | `yt.theme` = Dark | Avatar › Profile › Appearance Dark › Save |
| Uključi time tracking | `yt.timeTracking` | Projects › Wiki Run › Time Tracking › Enable › Save |
| Kanban board | `yt.kanbanBoard` | Agile Boards › New board › Kanban › Create |
| Dvofaktorska autentifikacija | `yt.twoFactor` | Avatar › Profile › Account Security › Enable 2FA › Confirm |
| Polje „Story points“ | `yt.storyPoints` | Projects › Wiki Run › Fields › Add field › Story points › Add |
| Helpdesk | `yt.helpdesk` | Projects › Wiki Run › Helpdesk › Enable helpdesk › Save |
| Workflow Auto-assign | `yt.autoAssign` | Projects › Wiki Run › Workflows › Attach module › Auto-assign › Attach |

- [ ] Proveriti rute u pravom TeamCity-ju i YouTrack-u (ili u njihovoj dokumentaciji) i ispraviti nazive

**Gotovo kad:** oba okruženja imaju po 7 izazova koji se mogu završiti, uključujući Gauntlet i leaderboard.

## Faza 4: varijabilnost plugina (prioritet 2)

- [ ] Polje `ides` u izazovima (product code: `IU`, `IC`, `DB`, `PY`…), pa filtriranje po `ApplicationInfo.getBuild().getProductCode()`
- [ ] Paketi izazova za **DataGrip** (Data Sources and Drivers, Database Explorer) i **PyCharm** (Python Console, Python Packages), prepoznavanje po tekstu akcije
- [ ] **TeamCity / YouTrack u pluginu**: ubaciti web igru u plugin i otvoriti je u JCEF tabu (`JBCefBrowser`, `file://…/game.html#teamcity`)
- [ ] U tool window dodati combo *Okruženje*: *Ovaj IDE (pravi)* / *TeamCity (simulacija)* / *YouTrack (simulacija)*

## Faza 5: tačni podaci i polish (prioritet 3)

- [ ] Replika učitava **JSON izvezen iz plugina** umesto ručno pisanih menija (za IntelliJ, DataGrip…)
- [ ] Više easter egg izazova (svako iz tima doda bar 2 koja ljudi ne znaju)
- [ ] Ikonica i naziv igre bez JetBrains logotipa (bedževi sa slovima: IJ / TC / YT)
- [ ] Objaviti web igru (Claude artefakt ili GitHub Pages) i proveriti je na tabletu

## Faza 6: demo i prezentacija

- [ ] Scenario (3 min):
  1. tablet: Gauntlet u IntelliJ-u;
  2. prebaci na TeamCity;
  3. leaderboard;
  4. PC: isti izazov u pravom IDE-u preko plugina („Found it, 7 clicks, par 4“);
  5. pokaži izvoz JSON-a i kako se dodaje novo okruženje.
- [ ] Rezervni plan: snimak ekrana demo-a ako mreža ili IDE zakažu
- [ ] Kratko objasniti vrednost: igra uči ljude funkcijama za koje ne znaju (posle svakog izazova ide „Did you know“)

---

## Predlog podele posla

| Osoba | Fokus |
|---|---|
| A | Plugin: faza 1 i 4 (Java) |
| B | Web engine, početni ekran, HUD, leaderboard: faza 2 |
| C | TeamCity i YouTrack replike, sadržaj izazova: faza 3 i 5 |
| Svi | Faza 0, testiranje na tabletu, demo |

## Git

Repo već ima strukturu `web/`, `plugin/`, `.agents/`. Šta gde ide:

```
/web/index.html            ← web igra (već ubačena)
/plugin/                   ← plugin (Gradle projekat, Java), tim ga piše
/plugin/src/main/resources/speedrun/challenges.json   ← zajednički izazovi
/.agents/HANDOFF.md        ← kontekst za AI agente (Claude, Air/Junie, Gemini)
PLAN_RADA.md, README.md
```

`.gitignore` (već dodat):
```
plugin/build/
plugin/.gradle/
plugin/.intellijPlatform/
plugin/.kotlin/
.idea/
*.iml
```

- Grane: `main` (uvek radi) i feature grane (`web-start-screen`, `plugin-java-fixes`, `env-teamcity`…), spajanje preko PR-a
- **Ne commitovati** `build/` i `.gradle/`. `gradle/wrapper/gradle-wrapper.jar`, `gradlew` i `gradlew.bat` **treba** commitovati
- `plugin/gradle.properties` sadrži `localIde` putanju ka lokalnom IDE-u: svaki član tima je menja za svoju mašinu (ili prosledi `-PlocalIde=...`)

## Poznati rizici

| Rizik | Rešenje |
|---|---|
| Korporativna mreža blokira Gradle | u `plugin/gradle.properties` dodati `systemProp.javax.net.ssl.trustStoreType=Windows-ROOT` (rešeno tako u prototipu) |
| Netačni meniji ili rute u replikama | izvoz iz plugina (IntelliJ), provera u pravom TeamCity/YouTrack-u |
| Pogrešni ID-jevi akcija | *Record action IDs* + rezervno poklapanje po tekstu (`texts`) |
| Claude artefakt ne sme da zove spoljne servere | igra je potpuno offline, nema problema |
| Brending | bez logotipa; pravi nazivi funkcija su u redu jer je igra o njima |
