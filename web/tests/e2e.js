/* End-to-end tests for web/index.html (and youtrack.html in its iframe). run-tests.mjs serves web/ over HTTP, injects
   this file into index.html and loads it in headless Edge/Chrome. Everything goes through the UI: a test "click" is a
   pointerdown (what the game counts) followed by click(). Results land in <pre id="REPORT"> as JSON.
   Solved tasks are locked per nickname, so tests that need a fresh task list start with their own nickname. */
(async () => {
  const out = [], sleep = ms => new Promise(r => setTimeout(r, ms));
  const $ = (s, doc = document) => doc.querySelector(s);
  const ytDoc = () => $('#yt').contentDocument;
  const visible = el => !!el && el.getClientRects().length > 0;
  const find = (sel, doc = document) => {
    if (sel && sel.nodeType === 1) return sel; // also elements of the iframe, which are not instanceof this Element
    if (typeof sel === 'function') return sel();
    return [...doc.querySelectorAll(sel)].find(visible) || null;
  };
  async function press(sel, doc = document) {
    const el = find(sel, doc);
    if (!el) throw new Error('not found: ' + sel);
    const win = el.ownerDocument.defaultView;
    el.dispatchEvent(new win.PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
    el.click();
    await sleep(40);
    return el;
  }
  async function type(sel, value, doc = document) {
    const el = await press(sel, doc), win = el.ownerDocument.defaultView;
    el.value = value;
    el.dispatchEvent(new win.Event('input', { bubbles: true }));
    el.dispatchEvent(new win.Event('change', { bubbles: true }));
    await sleep(40);
  }
  const eq = (a, b, msg) => { if (a !== b) throw new Error(`${msg}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); };
  const ok = (v, msg) => { if (!v) throw new Error(msg); };
  async function test(name, fn) {
    try { await fn(); out.push({ name, pass: true }); }
    catch (e) { out.push({ name, pass: false, error: String(e && e.message || e) }); }
  }
  const runs = () => JSON.parse(localStorage.getItem('ide-sr:runs') || '[]');
  const last = () => runs()[runs().length - 1];
  const clicks = () => +$('#clicks').textContent;
  const secs = () => { const [m, x] = $('#clock').textContent.split(':'); return +m * 60 + +x; };
  const won = () => $('#bal').classList.contains('on') && !/abandoned/i.test($('#bal h3').textContent);
  /* closes the "Game finished" screen, and leaves Zen / Presentation mode (the Zen task ends in it, with the HUD hidden) */
  const dismiss = () => { document.querySelectorAll('.gfin').forEach(n => n.remove()); if (visible($('#zx'))) $('#zx').click(); };
  const closeBalloon = async () => { dismiss(); if ($('#bal').classList.contains('on')) await press('#bClose'); };
  const titles = () => [...document.querySelectorAll('#glist [data-g]')].map(b => b.dataset.g);

  /* Start screen wizard: player → mascot → environment → mode → start */
  async function startFromHome(env, mode, name = 'Tester') {
    dismiss();
    if (!$('#home').classList.contains('on')) await press('#homeBtn');
    else if (!visible($('#pname'))) await press('#steps [data-step="1"]');
    await type('#pname', name);
    await press('#go'); await press('#go');
    await press(`[data-env=${env}]`);
    await press('#go');
    await press(`[data-mode=${mode}]`);
    await press('#go');
    await sleep(env === 'youtrack' ? 400 : 60);
  }
  /* Single mode: switch to a task from the Speedrun panel (panel clicks are not counted) */
  async function pick(id) {
    await closeBalloon();
    const b = $(`#glist [data-g="${id}"]`);
    ok(b && !b.disabled, `task ${id} can be picked`);
    await press(b);
    if ($('#giveup').disabled) await press('#start');
    await sleep(document.body.classList.contains('env-yt') ? 300 : 40);
    eq(clicks(), 0, 'fresh run starts at 0 clicks');
  }
  /* One step of following the ring: press what it marks, or type / pick what its caption says. False when no ring. */
  async function ringStep() {
    dismiss();
    const doc = document.body.classList.contains('env-yt') ? ytDoc() : document, ring = $('#hring', doc);
    if (!ring.classList.contains('on')) return false;
    const b = ring.getBoundingClientRect(), cap = $('#hcap', doc).textContent;
    const under = doc.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    if (!under) return false;
    const sel = under.closest('label')?.querySelector('select') || under.closest('select');
    if (cap.startsWith('Type ')) {
      const v = cap.slice(5);
      await type(under.closest('label')?.querySelector('input,textarea') || under.closest('input,textarea') || under, /^(a|an) /.test(v) ? 'speedrun' : v, doc);
    } else if (cap.startsWith('Pick ') && sel) {
      await press(sel, doc);
      const o = [...sel.options].find(o => o.textContent.trim().toLowerCase() === cap.slice(5).toLowerCase());
      sel.value = o.value; sel.dispatchEvent(new doc.defaultView.Event('change', { bubbles: true }));
    } else await press(under.closest('button,a,label,.mi,.node,.row,[data-issue],[data-nav],[data-project],[data-tab],input,select,textarea,[data-bg]') || under, doc);
    return true;
  }
  /* Follows the hint ring until done() */
  async function followRing(done) {
    for (let k = 0; k < 30 && !done(); k++) { await ringStep(); await sleep(300); }
    return done();
  }
  async function solveAllByRing(env, name) {
    await startFromHome(env, 'single', name);
    const failed = [];
    for (const id of titles()) {
      await pick(id);
      await press('#hintB'); await press('#hintB');
      if (!await followRing(won)) {
        const doc = env === 'youtrack' ? ytDoc() : document;
        failed.push(`${id} (ring: ${$('#hring', doc).classList.contains('on') ? $('#hcap', doc).textContent : 'off'})`);
        await press('#giveup');
      }
    }
    ok(!failed.length, 'not solved by following the ring: ' + failed.join(', '));
  }

  /* The shortest route of every TeamCity task, as clicks in the replica. Lengths must equal the par in TCGO. */
  const TC = {
    'tc-vcs': ['.tcname[data-go="config:build"]', '[data-go="edit:build:general"]', '[data-go="edit:build:triggers"]', '[data-a=addtrig]', '[data-a="pick:VCS Trigger"]', '[data-a=savetrig]'],
    'tc-pause': ['.tcname[data-go="config:deploy"]', '[data-a="menu:act:deploy"]', '[data-a="pause:deploy"]', '[data-a=dopause]'],
    'tc-token': ['[data-a="menu:av"]', '.tcmenu [data-go="profile:general"]', '[data-go="profile:tokens"]', '[data-a=newtoken]', '[data-a=mktoken]'],
    'tc-dsl': ['[data-go="eproj:general"]', '[data-go="eproj:vs"]', () => $('#tc input[value=enabled]').closest('label'), '[data-a=savevs]'],
    'tc-timeout': ['.tcname[data-go="config:tests"]', '[data-go="edit:tests:general"]', '[data-go="edit:tests:fail"]', () => $('#tc [data-f=timeoutOn]').closest('label'), ['type', '#tc [data-f=timeout]', '30'], '[data-a=savefail]'],
    'tc-top': ['[data-a="custom:build"]', () => $('#tc [data-f=top]').closest('label'), '[data-a=runcustom]'],
    'tc-dark': ['[data-a="menu:av"]', '[data-a=thm]', '[data-a="theme:Dark"]'],
  };
  const TITLES = { 'tc-vcs': 'Add a VCS trigger to Build', 'tc-pause': 'Pause the Deploy configuration', 'tc-token': 'Create an access token', 'tc-dsl': 'Store versioned settings in Kotlin DSL', 'tc-timeout': 'Fail Tests after 30 minutes', 'tc-top': 'Put a custom build at the queue top', 'tc-dark': 'Switch to the dark theme' };
  const idOf = t => Object.keys(TITLES).find(k => TITLES[k] === t);
  async function play(route) { for (const s of route) { if (Array.isArray(s)) await type(s[1], s[2]); else await press(s); } }
  /* Blitz keeps the screen after a find, so a route played from the start page first goes back there */
  async function tcHome() { const x = find('.tcmodal [data-a=close]'); if (x) await press(x); await press('.tclogo'); }

  await sleep(300);
  localStorage.clear();
  for (let i = 0; i < 30 && $('[data-env=youtrack]')?.classList.contains('off') !== false; i++) await sleep(100);

  /* ---------- environments on the start screen ---------- */
  await test('all three environment cards are playable and look alike', async () => {
    await type('#pname', 'Tester'); await press('#go'); await press('#go');
    for (const env of ['intellij', 'teamcity', 'youtrack']) {
      const c = $(`[data-env=${env}]`);
      ok(c && !c.classList.contains('off') && !/coming soon/i.test(c.textContent), env + ' card is ready');
      await press(c); ok(!$('#go').disabled, env + ': Next is enabled');
    }
    ok(!/Planned for|not playable|Coming soon/.test($('#home').textContent), 'no "planned" list or "coming soon"');
  });

  await test('Random environment card picks one of the three at Start', async () => {
    const seen = new Set();
    for (let i = 0; i < 12 && seen.size < 3; i++) {
      await startFromHome('random', 'single', 'Rnd');
      const b = document.body.classList;
      const env = b.contains('env-tc') ? 'teamcity' : b.contains('env-yt') ? 'youtrack' : 'intellij';
      ok(!$('#home').classList.contains('on'), 'the game started');
      seen.add(env);
    }
    ok(seen.size >= 2, 'random start reached more than one environment: ' + [...seen].join(', '));
    await press('#homeBtn'); await press('#steps [data-step="3"]');
    ok($('[data-env=random]').classList.contains('on'), 'Random stays selected after a game');
  });

  await test('no task is already solved when it starts (all environments)', async () => {
    for (const env of ['intellij', 'teamcity', 'youtrack']) {
      await startFromHome(env, 'single', 'Fresh-' + env);
      for (const id of titles()) { await pick(id); await sleep(env === 'youtrack' ? 300 : 60); ok(!won(), `${env}/${id} is solved at the start`); }
      await press('#giveup');
    }
  });

  /* ---------- TeamCity ---------- */
  await test('TeamCity layout replaces the IDE chrome', async () => {
    await startFromHome('teamcity', 'single');
    ok(document.body.classList.contains('env-web') && document.body.classList.contains('env-tc'), 'body classes');
    ok(visible($('#tc .tch')) && !visible($('.top')) && !visible($('#yt')), 'TeamCity visible, IDE toolbar and YouTrack hidden');
    eq(titles().length, 7, 'Speedrun panel lists the 7 TeamCity tasks');
  });

  for (const [id, route] of Object.entries(TC)) {
    await test(`${id}: shortest route wins at par (${route.length} clicks) and scores 200`, async () => {
      await pick(id);
      const row = () => $(`#glist [data-g="${id}"]`);
      ok(row().classList.contains('s-now') && /Now/.test(row().textContent), 'the list marks the current task Now');
      ok(/^Task [0-9] of 7/.test($('#gstate').textContent) && $('#prog .s-now'), 'task number and progress segment');
      const before = runs().length;
      await play(route); await sleep(60);
      ok(row().classList.contains('s-done') && row().classList.contains('just'), 'the row turns done and flashes at once');
      ok(won(), 'result balloon shows a win');
      eq(clicks(), route.length, 'clicks');
      eq(runs().length, before + 1, 'one run saved');
      eq(last().env, 'teamcity', 'run env'); eq(last().ch, id, 'run challenge');
      eq(last().pts, 200, 'points: 100 + 50 clicks + 50 speed');
      ok(/200 pts/.test($('#bal').textContent), 'balloon shows the points');
    });
  }

  await test('negative cases: plain Run, XML, typing without Save do not win', async () => {
    await startFromHome('teamcity', 'single', 'Neg');
    await pick('tc-top'); await press('[data-a="run:build"]'); ok(!won(), 'a plain Run does not win');
    await press('[data-go=queue]'); ok(/Build #130/.test($('#tc').textContent), 'queue page lists the new build');
    await pick('tc-timeout'); await play(TC['tc-timeout'].slice(0, 5)); ok(!won(), 'not won before Save');
    ok($('#tc [data-f=timeoutOn]').checked, 'typing minutes ticks the checkbox');
    await pick('tc-dsl'); await play(TC['tc-dsl'].slice(0, 3));
    const s = $('#tc select[data-f=fmt]'); s.value = 'XML'; s.dispatchEvent(new Event('change', { bubbles: true }));
    await press('[data-a=savevs]'); ok(!won(), 'XML is not a win');
  });

  await test('an off-route click is counted, and the theme resets on the next run', async () => {
    await startFromHome('teamcity', 'single', 'Off');
    await pick('tc-dark');
    await press('[data-go=agents]'); eq(clicks(), 1, 'click on Agents counted');
    await play(TC['tc-dark']); await sleep(40);
    ok(won(), 'wins'); eq(clicks(), 4, 'par + 1');
    ok($('#tc').classList.contains('dark'), 'replica is dark after the win');
    await pick('tc-pause'); ok(!$('#tc').classList.contains('dark'), 'a new run starts light again');
  });

  await test('search is locked (+15 s dialog); unlocked it finds TeamCity pages; Escape closes menus', async () => {
    await startFromHome('teamcity', 'single', 'Neg');
    await pick('tc-pause');
    await press('[data-a=search]');
    ok($('#dm').classList.contains('on') && /locked/i.test($('#dt').textContent), 'lock dialog shows');
    await press('#df [data-d=unlock]');
    ok(visible($('#tcsq')), 'TeamCity search opens');
    const q = $('#tcsq'); q.value = 'failure'; q.dispatchEvent(new Event('input', { bubbles: true }));
    ok($('#tcsr').querySelectorAll('[data-go]').length >= 3, 'finds Failure Conditions for each configuration');
    await press('.tcmodal [data-a=close]');
    await press('[data-a="menu:av"]'); ok(visible($('#tc .tcmenu')), 'avatar menu open');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await sleep(30);
    ok(!$('#tc .tcmenu'), 'Escape closes it');
  });

  await test('Give up abandons the run and saves nothing', async () => {
    await pick('tc-token');
    const before = runs().length;
    await press('#giveup');
    ok(/abandoned/i.test($('#bal h3').textContent), 'balloon says abandoned');
    eq(runs().length, before, 'no run saved');
  });

  /* ---------- solved tasks are locked per nickname ---------- */
  await test('a solved task is locked in the list, Next offers an unsolved one, no Retry', async () => {
    await startFromHome('teamcity', 'single', 'Lock');
    await pick('tc-dark'); await play(TC['tc-dark']); await sleep(40);
    ok(won(), 'wins');
    ok($('#glist [data-g="tc-dark"]').disabled, 'tc-dark is disabled in the list');
    ok(!$('#glist [data-g="tc-pause"]').disabled, 'others stay open');
    ok(!$('#bRetry'), 'no Retry for a solved task');
    dismiss(); await press('#bNext'); ok($('#gtitle').textContent !== TITLES['tc-dark'], 'Next is another task');
    await startFromHome('teamcity', 'single', 'Lock');
    ok($('#gtitle').textContent !== TITLES['tc-dark'], 'a new game skips the solved task');
    ok($('#glist [data-g="tc-dark"]').disabled, 'still locked in a new game');
    await press('#giveup');
  });

  /* ---------- hints ---------- */
  await test('hint 1 shows the first two steps, adds 5 s and caps the grade; points drop by 25', async () => {
    await startFromHome('teamcity', 'single', 'Hint');
    await pick('tc-pause');
    await press('#hintB');
    ok(/Deploy.*Actions.*4 steps/.test($('#hintT').textContent), 'hint text: ' + $('#hintT').textContent);
    ok(secs() >= 5, 'clock includes +5 s');
    ok(/Show me/.test($('#hintB').textContent), 'second level offered');
    await play(TC['tc-pause']); await sleep(40);
    ok(won(), 'wins');
    ok(/\bg[01]\b/.test($('#bal .grade').className), 'grade capped at Nice');
    eq(last().hints, 1, 'hints saved'); eq(last().pts, 100 + 50 + 40 - 25, 'points: 5 s costs 10, the hint 25');
  });

  await test('hint 2 rings the next control with a caption, all the way', async () => {
    await pick('tc-timeout');
    await press('#hintB'); await press('#hintB');
    ok($('#hintB').disabled, 'no third hint'); ok(secs() >= 15, 'clock includes +15 s');
    const want = ['[data-go="config:tests"]', '[data-go="edit:tests:general"]', '[data-go="edit:tests:fail"]', 'label:has([data-f=timeoutOn])', '[data-f=timeout]', '[data-a=savefail]'];
    const caps = ['Click “Tests”', 'Click “Edit configuration”', 'Click “Failure Conditions”', 'Click “it runs longer than”', 'Type 30', 'Click “Save”'];
    const route = TC['tc-timeout'];
    for (let i = 0; i < route.length; i++) {
      await sleep(150);
      const ring = $('#hring'); ok(ring.classList.contains('on'), 'ring visible at step ' + (i + 1));
      eq($('#hcap').textContent, caps[i], 'caption at step ' + (i + 1));
      const b = ring.getBoundingClientRect(), under = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      ok(under && under.closest(want[i]), `step ${i + 1}: ring is on ${want[i]}`);
      await play([route[i]]);
    }
    await sleep(150);
    ok(won(), 'wins'); ok(!$('#hring').classList.contains('on'), 'ring hidden after the win');
  });

  await test('nudge after 15 s without a right step; Skip moves to another task', async () => {
    await pick('tc-dark');
    await sleep(16000);
    ok($('#hintB').classList.contains('nudge') && /Stuck/.test($('#hintT').textContent), 'Hint pulses and says Stuck');
    await press('[data-a="menu:av"]'); ok(!$('#hintB').classList.contains('nudge'), 'a right step clears it');
    const before = runs().length;
    await press('#skipB'); await sleep(40);
    ok($('#gtitle').textContent !== TITLES['tc-dark'], 'a different task');
    eq(clicks(), 0, 'fresh run'); eq(runs().length, before, 'skip saves nothing');
    await press('#giveup');
  });

  for (const [env, name] of [['intellij', 'RingIJ'], ['teamcity', 'RingTC'], ['youtrack', 'RingYT']])
    await test(`${env}: every task can be solved by following the hint ring alone`, () => solveAllByRing(env, name));

  /* ---------- YouTrack ---------- */
  await test('YouTrack runs in the game: iframe, clicks counted, search locked', async () => {
    await startFromHome('youtrack', 'single', 'YT');
    ok(document.body.classList.contains('env-yt') && visible($('#yt')) && !visible($('#tc')) && !visible($('.top')), 'iframe replaces the IDE');
    ok(ytDoc().body.classList.contains('embed') && !visible($('#hud', ytDoc())), 'its own HUD is hidden');
    eq(titles().length, 15, '15 YouTrack tasks');
    await pick('theme');
    await press('[data-nav=projects]', ytDoc()); await sleep(80);
    eq(clicks(), 1, 'a click in the iframe counts');
    const q = $('#q', ytDoc()); q.value = 'wiki'; q.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await sleep(80);
    ok($('#dm').classList.contains('on') && /locked/i.test($('#dt').textContent), 'Enter in the search box asks to unlock');
    await press('#df [data-d=x]');
    await press('#avatarBtn', ytDoc()); await press('[data-act=themeDark]', ytDoc()); await sleep(200);
    ok(won(), 'dark theme task wins'); eq(last().env, 'youtrack', 'saved under youtrack');
  });

  /* ---------- Blitz ---------- */
  await test('Blitz is one continuous minute: a find adds 5 s and keeps the screen', async () => {
    await startFromHome('teamcity', 'blitz', 'Tester');
    ok(secs() <= 60 && secs() > 55, 'Blitz lasts 60 s by default: ' + $('#clock').textContent);
    for (let k = 0; k < 7 && ['tc-top', 'tc-dark'].includes(idOf($('#gtitle').textContent)); k++) await press('#skipB');
    const id = idOf($('#gtitle').textContent), s0 = secs();
    await sleep(1000); await play(TC[id]); await sleep(300);
    const left = secs();
    eq(clicks(), 1, 'one find');
    ok($(`#glist [data-g="${id}"]`).classList.contains('s-found') && /[+][0-9]+/.test($(`#glist [data-g="${id}"] .b`).textContent), 'found task is green with its points, live');
    ok($('#glist .s-now') && $('#glist .s-now').dataset.g !== id && /1 found/.test($('#gstate').textContent), 'the next task is marked Now');
    ok(left >= s0 + 3 && left <= s0 + 4.5, `the find adds 5 s and the clock runs on: ${s0} → ${left}`);
    ok(/[+]5 s/.test($('#toast').textContent), 'toast says +5 s');
    ok(find('.tcmodal') || $('#tc .tctitle h1').textContent !== 'wiki-run', 'screen stays where the find happened');
    await sleep(500); ok(secs() < left, 'clock still counting down');
  });

  await test('Blitz leaves out solved tasks, then ends with All found and a time bonus', async () => {
    await startFromHome('teamcity', 'single', 'Fresh');
    await pick('tc-dark'); await play(TC['tc-dark']); await sleep(40); ok(won(), 'Fresh solved tc-dark');
    await startFromHome('teamcity', 'blitz', 'Fresh');
    const seen = [];
    for (let k = 0; k < 6; k++) {
      const id = idOf($('#gtitle').textContent);
      ok(id && id !== 'tc-dark', 'an unsolved TeamCity task: ' + $('#gtitle').textContent);
      seen.push(id); await tcHome(); await play(TC[id]); await sleep(60);
    }
    eq(new Set(seen).size, 6, 'six different tasks');
    ok($('#bal').classList.contains('on') && /All found/i.test($('#bal').textContent), 'Blitz ends with All found');
    const r = last(); eq(r.all, true, 'all found'); eq(r.finds, 6, 'six finds'); ok(!r.ids.includes('tc-dark'), 'ids saved');
    ok(r.pts > 6 * 100, 'points include finds and the time bonus: ' + r.pts);
  });

  await test('a returning player with nothing new gets repeats and a message', async () => {
    await startFromHome('teamcity', 'blitz', 'Fresh');
    ok(/repeat/i.test($('#toast').textContent), 'message: ' + $('#toast').textContent);
    ok(idOf($('#gtitle').textContent), 'a task is running');
    await press('#homeBtn');
  });

  await test('scores: the latest game replaces the old one on the board; history keeps both', async () => {
    await startFromHome('teamcity', 'blitz', 'Score');
    const id = idOf($('#gtitle').textContent); await play(TC[id]); await sleep(66000); // 60 s + 5 s for the find
    ok(/1 found/.test($('#bal').textContent), 'first game: 1 find');
    const first = last().pts; ok(first >= 200, 'first game points: ' + first);
    dismiss(); await press('#bAgain'); await sleep(61000);
    eq(last().pts, 0, 'second game: no finds, 0 points');
    dismiss(); await press('#bLb');
    const sel = $('#lbCh'); sel.value = '__blitz'; sel.dispatchEvent(new Event('change'));
    const row = [...$('#lbT').querySelectorAll('tr')].find(tr => /Score/.test(tr.textContent));
    ok(row && row.children[2].textContent.trim() === '0', 'board shows the latest game (0 pts)');
    sel.value = '__hist'; sel.dispatchEvent(new Event('change'));
    eq($('#lbT').querySelectorAll('tbody tr').length, 2, 'history lists both games');
    ok($('#lbT').textContent.includes(String(first)), 'history keeps the first score');
    await press('#lbX');
  });

  await test('Blitz length comes from #blitz= and boards are kept apart', async () => {
    await press('#homeBtn');
    location.hash = 'teamcity&blitz=45'; await sleep(80);
    await type('#pname', 'Fresh'); await press('#go'); await press('#go'); await press('#go');
    ok(/45-second Blitz/.test($('[data-mode=blitz]').textContent), 'mode card says 45-second');
    await press('#lbOpen'); await press('[data-lbe=teamcity]');
    const sel = $('#lbCh'); sel.value = '__blitz'; sel.dispatchEvent(new Event('change'));
    ok(/No runs yet/.test($('#lbT').textContent), '45 s board does not show 60 s games');
    await press('#lbX');
    await press('[data-mode=blitz]'); await press('#go'); await sleep(50);
    ok(secs() <= 45 && secs() > 40, 'clock starts at 45 s: ' + $('#clock').textContent);
    await press('#homeBtn');
    location.hash = ''; await sleep(80);
  });

  await test('Blitz in YouTrack: a find counts and the next task follows', async () => {
    await startFromHome('youtrack', 'blitz', 'YTB');
    const t = $('#gtitle').textContent;
    await press('#hintB'); await press('#hintB');
    await followRing(() => clicks() > 0 && $('#gtitle').textContent !== t);
    eq(+$('#clicks').textContent, 1, 'one find'); ok($('#gtitle').textContent !== t, 'next task shown');
    await press('#homeBtn');
  });

  await test('leaderboard: points columns and a tab per environment', async () => {
    await press('#lbOpen'); await press('[data-lbe=teamcity]');
    const sel = $('#lbCh');
    eq(sel.querySelectorAll('option').length, 3 + 7, 'Blitz + overall + history + 7 tasks');
    sel.value = ''; sel.dispatchEvent(new Event('change'));
    ok(/Points/.test($('#lbT thead').textContent) && /Tester/.test($('#lbT').textContent), 'overall ranks by points');
    await press('[data-lbe=youtrack]'); eq($('#lbCh').querySelectorAll('option').length, 3 + 15, 'YouTrack tab has its 15 tasks');
    await press('#lbX');
  });

  await test('leaderboard Clear deletes the runs in scope and keeps the others', async () => {
    const runs = () => JSON.parse(localStorage.getItem('ide-sr:runs') || '[]');
    const others = runs().filter(r => r.env !== 'teamcity').length;
    ok(runs().some(r => r.env === 'teamcity'), 'there are TeamCity runs to clear');
    await press('#lbOpen'); await press('[data-lbe=teamcity]');
    const sc = $('#lbSc'); sc.value = ''; sc.dispatchEvent(new Event('change')); // all sessions
    await press('[data-lb=ask]'); await press('[data-lb=yes]');
    eq(runs().filter(r => r.env === 'teamcity').length, 0, 'TeamCity runs are gone');
    eq(runs().length, others, 'runs of other environments stay');
    await press('#lbX');
  });

  await test('IntelliJ still works (regression)', async () => {
    await startFromHome('intellij', 'single', 'IJ');
    ok(!document.body.classList.contains('env-web') && visible($('.top')), 'IDE layout is back');
    await pick('power');
    await press('#mm');
    await press(() => [...document.querySelectorAll('.menu .mi')].find(m => m.textContent.replace('›', '').trim() === 'File'));
    await press(() => [...document.querySelectorAll('.menu .mi')].find(m => m.textContent.includes('Power Save Mode')));
    await sleep(40);
    ok(won(), 'Power Save Mode task wins'); eq(last().env, 'intellij', 'saved under intellij');
  });

  const pre = document.createElement('pre');
  pre.id = 'REPORT';
  pre.textContent = JSON.stringify(out);
  document.body.append(pre);
})();
