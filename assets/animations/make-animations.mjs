// Builds the mascot animations from the four pixel-art mascots.
// Reads the original SVGs (assets/*.svg), rebuilds every frame on the same pixel grid,
// and writes, for each mascot and animation (<anim> is walk, happy, sad, celebrate or impatient):
//   <name>-<anim>.svg               animated SVG, loops by itself (use it as <img>)
//   <name>-<anim>-sheet.svg         the frames of one cycle side by side
//   png/<name>-<anim>-sheet.png     the same sheet as PNG, 1 px per art pixel (scale it up without smoothing)
//   png/<name>-<anim>-sheet@4x.png  the same sheet as PNG, 4 px per art pixel
//   gif/<name>-<anim>-left.gif      animated GIF, 4x, facing left (same loop as the animated SVG)
//   gif/<name>-<anim>-right.gif     animated GIF, 4x, facing right
//   animations.json                 frame size, frame counts, timing and file names
// and embeds the SVGs in preview.html and in the web game (web/index.html), so those pages work on their own.
// walk:  one walk cycle; the animated loop repeats it and blinks about every 3 s.
// happy: a short reaction that starts and ends standing; the animated loop adds a short standing pause.
// sad:   a short, very exaggerated reaction to a wrong step (a startled jump, then sobbing under a storm cloud);
//        like happy, it starts and ends standing.
// celebrate: the big finish for the end of a game: confetti, a dance and each mascot's own acrobatic tricks;
//        it starts and ends standing too.
// impatient: standing and tapping a foot with annoyed eyes and a ticking clock, a loop to show while time runs short.
// Every animation uses the same frame size and the same spot for the mascot, so they can be swapped in place.
// Usage: node assets/animations/make-animations.mjs [assetsDir] [outDir]
// (defaults: the folder above this script, and this script's folder). Needs only Node, no packages.
// Set ASCII=1 (or ASCII=walk, ASCII=happy, ASCII=sad, ASCII=celebrate, ASCII=impatient) to print frames as letters, one per pixel, for checking edits.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(process.argv[2] ?? path.join(here, '..'));
const OUT = path.resolve(process.argv[3] ?? here);

// Every frame is W x H art pixels; the feet stand on the bottom row, with room above for jumps.
const W = 24, H = 24, GROUND = H - 1;
const SCALE = 10; // default display size of the SVGs: 10 screen px per art pixel

// One letter per colour of the mascot palette.
const PAL = {
  k: '#000000', w: '#ffffff', b: '#087cfa', p: '#6b57ff', y: '#fcf84a', a: '#fdb60d', o: '#fc801d',
  r: '#fe2857', m: '#dd1265', g: '#21d789', l: '#3dea62', P: '#ff45ed', c: '#07c3f2', G: '#7d7d7d',
};
const SYM = Object.fromEntries(Object.entries(PAL).map(([k, v]) => [v, k]));
SYM['#fff'] = 'w';

// ---------- pixel grid ----------
class Grid {
  constructor(m) { this.m = new Map(m ?? []); }
  static key(r, c) { return r + ',' + c; }
  get(r, c) { return this.m.get(Grid.key(r, c)); }
  set(r, c, v) { if (v) this.m.set(Grid.key(r, c), v); else this.m.delete(Grid.key(r, c)); return this; }
  clone() { return new Grid(this.m); }
  each(fn) { for (const [k, v] of this.m) { const [r, c] = k.split(',').map(Number); fn(r, c, v); } }
  // rows of letters; '.' or ' ' keeps what is there, '_' erases
  paint(rows, r0 = 0, c0 = 0) {
    rows.forEach((row, i) => [...row].forEach((ch, j) => {
      if (ch !== '.' && ch !== ' ') this.set(r0 + i, c0 + j, ch === '_' ? null : ch);
    }));
    return this;
  }
  // move the pixels inside rows r0..r1, cols c0..c1 by (dr, dc)
  shift(r0, r1, c0, c1, dr, dc) {
    const moved = [];
    this.each((r, c, v) => { if (r >= r0 && r <= r1 && c >= c0 && c <= c1) moved.push([r, c, v]); });
    moved.forEach(([r, c]) => this.set(r, c, null));
    moved.forEach(([r, c, v]) => this.set(r + dr, c + dc, v));
    return this;
  }
  // stretch: row r is doubled and everything above it moves up one row (feet stay planted)
  dupRow(r) {
    const g = new Grid();
    this.each((rr, c, v) => { if (rr < r) g.set(rr - 1, c, v); else if (rr === r) { g.set(r - 1, c, v); g.set(r, c, v); } else g.set(rr, c, v); });
    return g;
  }
  // squash: row r is removed and everything above it moves down one row
  delRow(r) {
    const g = new Grid();
    this.each((rr, c, v) => { if (rr < r) g.set(rr + 1, c, v); else if (rr > r) g.set(rr, c, v); });
    return g;
  }
  dropRows(from) { const g = new Grid(); this.each((r, c, v) => { if (r < from) g.set(r, c, v); }); return g; }
}

const rowsGrid = rows => new Grid().paint(rows);

// Read a mascot SVG made of equal squares into a Grid (row 0 / col 0 = top-left pixel).
function readSprite(file) {
  const s = fs.readFileSync(path.join(SRC, file), 'utf8');
  const styles = Object.fromEntries([...s.matchAll(/\.(cls-\d+)\s*\{\s*fill:\s*(#[0-9a-fA-F]+);/g)].map(m => [m[1], m[2].toLowerCase()]));
  const rects = [...s.matchAll(/<rect(?: class="(cls-\d+)")? x="([\d.]+)" y="([\d.]+)" width="([\d.]+)"/g)];
  const step = parseFloat(rects[0][4]);
  const x0 = Math.min(...rects.map(m => +m[2])), y0 = Math.min(...rects.map(m => +m[3]));
  const g = new Grid();
  for (const [, cls, x, y] of rects) {
    const hex = cls ? styles[cls] : '#000000';
    if (!SYM[hex]) throw new Error(`${file}: colour ${hex} is not in the palette`);
    g.set(Math.round((y - y0) / step), Math.round((x - x0) / step), SYM[hex]);
  }
  return g;
}

// Put layers on a W x H canvas. Each layer: [grid, rowOffset, colOffset]; later layers paint over earlier ones.
function compose(...layers) {
  const g = new Grid();
  for (const [src, dr, dc] of layers) src.each((r, c, v) => g.set(r + dr, c + dc, v));
  g.each((r, c) => { if (r < 0 || r >= H || c < 0 || c >= W) throw new Error(`pixel ${r},${c} is outside the ${W}x${H} frame`); });
  return g;
}

// Legs are drawn as rows whose last row is the ground (or `lift` rows above it, in a jump).
const legsLayer = (rows, ox, lift = 0) => [rowsGrid(rows), GROUND - rows.length + 1 - lift, ox];

// Little effects for the happy reaction, drawn on top: [name, row, col] in frame coordinates.
const EFFECTS = {
  heart: ['r.r', 'rrr', '.r.'],
  heartDot: ['r'],
  spark: ['.a.', 'aaa', '.a.'],
  sparkDot: ['a'],
  note: ['.bb', '.b.', 'bb.', 'bb.'],
  // a round clock for the impatient loop, its red hand pointing up, right, down, left
  clock0: ['..ppp..', '.pwrwp.', 'pwwrwwp', 'pwwkwwp', 'pwwwwwp', '.pwwwp.', '..ppp..'],
  clock1: ['..ppp..', '.pwwwp.', 'pwwwwwp', 'pwwkrrp', 'pwwwwwp', '.pwwwp.', '..ppp..'],
  clock2: ['..ppp..', '.pwwwp.', 'pwwwwwp', 'pwwkwwp', 'pwwrwwp', '.pwrwp.', '..ppp..'],
  clock3: ['..ppp..', '.pwwwp.', 'pwwwwwp', 'prrkwwp', 'pwwwwwp', '.pwwwp.', '..ppp..'],
  // for the sad reaction: a red "!", a storm cloud (small while it gathers) with rain and lightning, a puddle of tears
  bang: ['rr', 'rr', 'rr', '..', 'rr'],
  cloudS: ['.GGG.', 'GGGGG'],
  cloud: ['..GGG....', '.GGGGGGG.', 'GGGGGGGGG', '.GGGGGGG.'],
  rain0: ['.c...c...', '...c...c.', '.c...c...'],
  rain1: ['...c...c.', '.c...c...', '...c...c.'],
  bolt: ['.yy', 'yy.', 'yyy', '.y.', 'y..'],
  puddle1: ['cccccc'],
  puddle2: ['cccccccccccc'],
  puddle3: ['cccccccccccccccccc'],
};
const fx = items => items.map(([name, r, c]) => [rowsGrid(EFFECTS[name]), r, c]);

// Impatient loop, shared by all mascots: 8 frames, the front foot taps on frames 1 and 5,
// and the clock (top-left pixel at r, c) shakes from frame to frame while its hand goes round once.
const TAP = [0, 1, 0, 0, 0, 1, 0, 0];
const clock = (i, r, c) => [`clock${i >> 1}`, r, c + (i & 1)];

// Sad reaction, shared by all mascots (23 frames). The mascot jumps, startled, with a "!" over its head, lands,
// and sobs: it shakes from side to side, tears spray from the eye in two arcs, a storm cloud rains on it
// (with lightning) and a puddle of tears spreads under its feet. Then the cloud leaves and it stands up again.
//   body: the standing art; stand(g, lift): that art on the frame, `lift` rows above the ground
//   shocked, crying: the art with wide eyes / with eyes squeezed shut; squash, stretch: one row shorter / taller
//   eye: [row, col] of the eye on the frame when standing; cloudC: left column of the cloud; puddleC: middle of the puddle
const TEAR = [[-1, -1], [-2, -2], [-3, -3], [-3, -4], [-2, -5], [-1, -6], [1, -6], [3, -6]]; // one arc, as offsets from the eye
function sadFrames({ body, stand, shocked, crying, squash, stretch, eye: [er, ec], cloudC, puddleC }) {
  const dots = pts => { const g = new Grid(); for (const [r, c] of pts) if (r >= 0 && r < H && c >= 0 && c < W) g.set(r, c, 'c'); return [g, 0, 0]; };
  // every second point of both arcs; the two phases alternate, so the tears seem to fly
  const tears = (phase, r, c) => dots(TEAR.flatMap(([dr, dc], k) => (k % 2 === phase ? [[r + dr, c + dc], [r + dr, c - dc]] : [])));
  // lift: rows above the ground; dx: shake; low: 1 when squashed (the eye sits one row lower); tear, rain: phase 0 or 1;
  // cloud: 1 small, 2 big; puddle: size 1 to 3; drop: a last tear on the cheek
  const frame = (g, { lift = 0, dx = 0, low = 0, tear = -1, cloud = 0, rain = -1, bolt = false, puddle = 0, bang = false, drop = false } = {}) => {
    const over = [];
    if (cloud === 1) over.push(['cloudS', 1, cloudC + 2]);
    if (cloud === 2) over.push(['cloud', 0, cloudC]);
    if (rain >= 0) over.push(['rain' + rain, 4, cloudC]);
    if (bolt) over.push(['bolt', 4, cloudC + 6]);
    if (bang) over.push(['bang', Math.max(0, er - 9 - lift), ec - 5]);
    return compose(
      ...fx(puddle ? [['puddle' + puddle, GROUND, puddleC - 3 * puddle]] : []), // under the feet
      [stand(g, lift), 0, dx],
      ...(tear >= 0 ? [tears(tear, er + low, ec + dx)] : []),
      ...(drop ? [dots([[er + low + 2, ec + dx], [er + low + 3, ec + dx]])] : []),
      ...fx(over),
    );
  };
  const sob = Array.from({ length: 12 }, (_, i) => {
    const low = i % 2 ? 0 : 1;
    return frame(low ? squash(crying) : crying, {
      dx: i % 2 ? 1 : -1, low, tear: i % 2, cloud: 2, rain: i % 2, bolt: i === 4 || i === 5 || i === 10, puddle: Math.min(3, 1 + (i >> 2)),
    });
  });
  return [
    frame(body),
    frame(stretch(shocked), { lift: 1, bang: true }),
    frame(stretch(shocked), { lift: 3, bang: true }),
    frame(shocked, { lift: 3, bang: true }),
    frame(shocked, { lift: 1 }),
    frame(squash(crying), { low: 1, cloud: 1 }),
    ...sob,
    frame(squash(crying), { low: 1, cloud: 2, puddle: 3, drop: true }),
    frame(crying, { cloud: 1, puddle: 3, drop: true }),
    frame(crying, { puddle: 2, drop: true }),
    frame(crying, { puddle: 1 }),
    frame(body),
  ];
}

// Celebration, for the end of a game. Confetti falls the whole time while the mascot does its first trick,
// dances from side to side, does its second trick and ends with a jump among sparkles.
//   body: the standing art; h: the art with happy eyes; stand(g, lift): the art on the frame, `lift` rows above the ground
//   squash: one row shorter; groove: a small move for every second dance step (a tail flick, a throat puff...)
//   trick1, trick2: lists of [art, { lift, dx, rot, flip }]: rot turns the whole mascot by rot quarter turns clockwise,
//   flip mirrors it to face right. Both are exact on the pixel grid, so somersaults, cartwheels and spins stay crisp.
const CONFETTI = Array.from({ length: 16 }, (_, i) => ({ c: (i * 5 + 2) % W, r: (i * 7) % H, v: 1 + (i % 2), colour: 'rycgPab'[i % 7] }));
function confetti(f) {
  const g = new Grid();
  CONFETTI.forEach((p, i) => g.set((p.r + f * p.v) % H, (p.c + (((f + i) >> 1) & 1)) % W, p.colour)); // falls and sways
  return [g, 0, 0];
}
function celebFrames({ body, h, stand, squash, groove, trick1, trick2 }) {
  // The mascot as a layer. Turned or mirrored art keeps its middle where it was and is kept inside the frame,
  // so a turn that would dip below the ground rolls along it instead.
  const pose = (g, { lift = 0, dx = 0, rot = 0, flip = false } = {}) => {
    if (!rot && !flip) return [stand(g, lift), 0, dx];
    const base = stand(g, 0);
    let r0 = H, r1 = 0, c0 = W, c1 = 0;
    base.each((r, c) => { r0 = Math.min(r0, r); r1 = Math.max(r1, r); c0 = Math.min(c0, c); c1 = Math.max(c1, c); });
    const h0 = r1 - r0 + 1, w0 = c1 - c0 + 1, nh = rot % 2 ? w0 : h0, nw = rot % 2 ? h0 : w0;
    const fit = (v, max) => Math.max(0, Math.min(max, v));
    const top = fit(Math.round((r0 + r1 + 1) / 2 - nh / 2) - lift, H - nh), left = fit(Math.round((c0 + c1 + 1) / 2 - nw / 2) + dx, W - nw);
    const out = new Grid();
    base.each((r, c, v) => {
      let y = r - r0, x = flip ? w0 - 1 - (c - c0) : c - c0, hh = h0, ww = w0;
      for (let k = 0; k < rot; k++) { [y, x] = [x, hh - 1 - y]; [hh, ww] = [ww, hh]; }
      out.set(top + y, left + x, v);
    });
    return [out, 0, 0];
  };
  const dance = [[-1, 0], [-1, 1], [0, 0], [1, 0], [1, 1], [0, 0], [-1, 1], [1, 1]]
    .map(([dx, lift], i) => [i % 3 === 2 ? squash(h) : i % 2 ? groove(h) : h, { dx, lift }]);
  const seq = [
    [squash(h)],
    ...trick1,
    [squash(h)],
    ...dance,
    [squash(h)],
    ...trick2,
    [squash(h)],
    [h, { lift: 2 }, [['sparkDot', 4, 1], ['sparkDot', 5, 21]]],
    [h, { lift: 3 }, [['spark', 2, 0], ['spark', 3, 20], ['sparkDot', 0, 11]]],
    [h, { lift: 1 }, [['sparkDot', 1, 1], ['sparkDot', 2, 22], ['spark', 0, 10]]],
    [groove(h)],
    [h],
  ];
  return [
    compose([stand(body, 0), 0, 0]),
    ...seq.map(([g, o, items = []], i) => compose(confetti(i), pose(g, o), ...fx(items))),
    compose([stand(body, 0), 0, 0]),
  ];
}

// ---------- the mascots ----------
// Each one returns:
//   walk:      { cycle: [frame(opts)], frameMs }  where opts.blink closes the eyes
//   happy:     { frames: [Grid], frameMs }        starting and ending in the standing pose
//   sad:       { frames: [Grid], frameMs }        the same, built by sadFrames
//   celebrate: { frames: [Grid], frameMs }        the same, built by celebFrames from the mascot's own tricks
//   impatient: { cycle: [frame(opts)], frameMs, huffFrames }  standing and tapping a foot, annoyed eyes, a ticking clock;
//              opts.blink closes the eyes, opts.huff (frog only, on the first huffFrames frames of one cycle) puffs the throat

// Duck: waddles with a head bob, little orange feet and a flicking tail.
// Happy: closed happy eyes and blush, a big hop and a small hop, hearts floating up.
// Impatient: heavy-lidded eyes, front foot tapping, tail flicking with each tap.
function patkica(src) {
  const ox = 4, bottom = 14;
  const tailUp = g => g.clone().paint(['.bb.', '.yyb'], 5, 11);
  const headFwd = g => g.clone().shift(0, 6, 0, 10, 0, -1);
  const blink = g => g.clone().paint(['yyyy', 'yyyy', 'yyyy'], 2, 4).paint(['kkk'], 3, 5);
  const happyEyes = g => g.clone().paint(['ykky', 'kyyk', 'yyyy'], 2, 4).paint(['PP'], 5, 7);
  const annoyed = g => g.clone().paint(['yyyy', 'kkkk', 'yywk'], 2, 4);
  const squash = g => g.delRow(11), stretch = g => g.dupRow(11);
  const legs = {
    down: ['....o....o', '..ooo..ooo'],
    nearUp: ['....o....o', '.ooo.....o', '.......ooo'],
    farUp: ['....o....o', '....o.ooo.', '..ooo.....'],
    tap: ['..ooo....o', '.......ooo'],
  };
  const pose = (bodyFx, bob, leg) => o => {
    const b = bodyFx(o.blink ? blink(src) : src);
    return compose(legsLayer(leg, ox), [b, GROUND - 2 - bottom + bob, ox]);
  };
  const stand = (g, lift = 0, items = []) =>
    compose(legsLayer(legs.down, ox, lift), [g, GROUND - 2 - bottom - lift, ox], ...fx(items));
  const h = happyEyes(src);
  return {
    walk: {
      frameMs: 150,
      cycle: [pose(tailUp, 0, legs.down), pose(headFwd, -1, legs.nearUp), pose(tailUp, 0, legs.down), pose(headFwd, -1, legs.farUp)],
    },
    happy: {
      frameMs: 90,
      frames: [
        stand(src),
        stand(squash(h)),
        stand(stretch(h)),
        stand(h, 3, [['heartDot', 6, 17]]),
        stand(h, 4, [['heart', 3, 16]]),
        stand(h, 2, [['heart', 2, 16], ['heartDot', 7, 3]]),
        stand(squash(h), 0, [['heart', 1, 17], ['heart', 5, 2]]),
        stand(h, 0, [['heart', 0, 17], ['heart', 4, 2]]),
        stand(squash(h), 0, [['heartDot', 0, 18], ['heart', 3, 1]]),
        stand(h, 2, [['heart', 2, 1]]),
        stand(h, 1, [['heartDot', 2, 2]]),
        stand(squash(h)),
        stand(h),
        stand(h),
        stand(src),
      ],
    },
    sad: {
      frameMs: 90,
      frames: sadFrames({
        body: src, stand, squash, stretch, eye: [10, 9], cloudC: 6, puddleC: 10,
        shocked: src.clone().paint(['wwww', 'wkww', 'wwww'], 2, 4),
        crying: src.clone().paint(['yyyy', 'kyyk', 'ykky'], 2, 4),
      }),
    },
    celebrate: {
      frameMs: 90,
      frames: celebFrames({
        body: src, h, stand, squash, groove: tailUp,
        trick1: [[stretch(h), { lift: 2 }], [h, { lift: 5, rot: 1 }], [h, { lift: 6, rot: 2 }], [h, { lift: 5, rot: 3 }], [h, { lift: 2 }]],
        trick2: [[stretch(h), { lift: 2 }], [h, { lift: 5, rot: 3 }], [h, { lift: 6, rot: 2 }], [h, { lift: 5, rot: 1 }], [h, { lift: 2 }]],
      }),
    },
    impatient: {
      frameMs: 100,
      cycle: TAP.map((up, i) => o => {
        const b = o.blink ? blink(src) : annoyed(src);
        return compose(legsLayer(up ? legs.tap : legs.down, ox), [up ? tailUp(b) : b, GROUND - 2 - bottom, ox], ...fx([clock(i, 0, 14)]));
      }),
    },
  };
}

// Frog: hops along with squash and stretch.
// Happy: happy eyes, a high jump with sparkles, then a proud throat puff.
// Impatient: heavy-lidded eyes, front foot tapping, an annoyed throat puff now and then.
function zabica(src) {
  const ox = 3, bottom = 14;
  const blink = g => g.clone().paint(['bb', 'kk'], 2, 6);
  const happyEyes = g => g.clone().paint(['bkkb', 'kbbk'], 2, 5);
  const annoyed = g => g.clone().paint(['kkkb'], 2, 5);
  const tapUp = g => g.clone().shift(13, 14, 2, 5, -1, 0); // lift the front foot one row
  const puff = g => g.clone().paint(['pwwwww', 'pwwwwww', '.pwwww', '..p'], 8, 1);
  const squash = g => g.delRow(8);
  const stretch = g => g.dupRow(11);
  const pose = (fx_, lift) => o => compose([fx_(o.blink ? blink(src) : src), GROUND - bottom - lift, ox]);
  const stand = (g, lift = 0, items = []) => compose([g, GROUND - bottom - lift, ox], ...fx(items));
  const id = g => g;
  const h = happyEyes(src);
  return {
    walk: {
      frameMs: 80,
      cycle: [pose(id, 0), pose(squash, 0), pose(stretch, 0), pose(stretch, 2), pose(id, 3), pose(id, 3), pose(id, 1), pose(squash, 0)],
    },
    happy: {
      frameMs: 90,
      frames: [
        stand(src),
        stand(squash(h)),
        stand(stretch(h)),
        stand(stretch(h), 3, [['sparkDot', 6, 1]]),
        stand(h, 5, [['spark', 4, 0], ['sparkDot', 3, 21]]),
        stand(h, 5, [['sparkDot', 5, 1], ['spark', 2, 20], ['sparkDot', 1, 10]]),
        stand(h, 3, [['sparkDot', 3, 21], ['spark', 0, 9]]),
        stand(h, 1, [['sparkDot', 1, 10]]),
        stand(squash(h)),
        stand(puff(h)),
        stand(puff(h)),
        stand(h),
        stand(puff(h)),
        stand(h),
        stand(src),
      ],
    },
    sad: {
      frameMs: 90,
      frames: sadFrames({
        body: src, stand, squash, stretch, eye: [11, 9], cloudC: 5, puddleC: 11,
        shocked: src.clone().paint(['wwww', 'wkww'], 2, 5),
        crying: src.clone().paint(['kbbk', 'bkkb'], 2, 5),
      }),
    },
    celebrate: {
      frameMs: 90,
      frames: celebFrames({
        body: src, h, stand, squash, groove: puff,
        trick1: [[stretch(h), { lift: 3 }], [h, { lift: 5, rot: 1 }], [h, { lift: 7, rot: 2 }], [h, { lift: 8, rot: 3 }], [h, { lift: 9 }],
          [h, { lift: 8, rot: 1 }], [h, { lift: 7, rot: 2 }], [h, { lift: 5, rot: 3 }], [stretch(h), { lift: 2 }]],
        trick2: [[puff(h)], [puff(h), { lift: 1 }], [h], [puff(h), { lift: 1 }]],
      }),
    },
    impatient: {
      frameMs: 100,
      huffFrames: 4,
      cycle: TAP.map((up, i) => o => {
        let g = o.blink ? blink(src) : annoyed(src);
        if (o.huff) g = puff(g);
        if (up) g = tapUp(g);
        return compose([g, GROUND - bottom, ox], ...fx([clock(i, 1, 13)]));
      }),
    },
  };
}

// Fox: bouncy trot, legs spreading and gathering, tail swishing.
// Happy: happy eyes and blush, tail wagging, a little jump with sparkles.
// Impatient: heavy-lidded eyes, front paw tapping, tail swishing with each tap.
function lisica(src) {
  const ox = 2, bottom = 12;
  const body = src.dropRows(13);
  const swish = g => g.clone().shift(3, 6, 15, 19, 0, 1).paint(['p'], 5, 15).paint(['o'], 6, 15);
  const blink = g => g.clone().paint(['oo', 'kk'], 3, 6);
  const happyEyes = g => g.clone().paint(['okko', 'kook'], 3, 5).paint(['PP'], 5, 7);
  const annoyed = g => g.clone().paint(['kkko', 'owko'], 3, 5);
  const legs = {
    stand: ['...pmpmpppmpmp', '...ppppp..pppp'],
    spread: ['..pmp.pmpmpppmp', '..ppp.ppppp.ppp'],
    gatherA: ['...pmpmpppmpmp', '...pmppp.pmppp', '...ppp...ppp'],
    gatherB: ['...pmpmpppmpmp', '...pppmp.pppmp', '.....ppp...ppp'],
    tap: ['...pppppppmpmp', '..........pppp'],
  };
  const pose = (fx_, bob, leg) => o => {
    const b = fx_(o.blink ? blink(body) : body);
    return compose(legsLayer(leg, ox), [b, GROUND - 2 - bottom + bob, ox]);
  };
  const stand = (g, lift = 0, items = []) =>
    compose(legsLayer(legs.stand, ox, lift), [g, GROUND - 2 - bottom - lift, ox], ...fx(items));
  const id = g => g;
  const h = happyEyes(body);
  return {
    walk: {
      frameMs: 140,
      cycle: [pose(id, 0, legs.spread), pose(swish, -1, legs.gatherA), pose(id, 0, legs.spread), pose(swish, -1, legs.gatherB)],
    },
    happy: {
      frameMs: 100,
      frames: [
        stand(body),
        stand(swish(h)),
        stand(h),
        stand(swish(h), 0, [['sparkDot', 6, 4]]),
        stand(h, 2, [['spark', 4, 3]]),
        stand(swish(h), 3, [['sparkDot', 4, 4], ['spark', 3, 12]]),
        stand(h, 1, [['sparkDot', 3, 13], ['sparkDot', 7, 0]]),
        stand(swish(h), 0, [['spark', 6, 0]]),
        stand(h, 0, [['sparkDot', 7, 1]]),
        stand(swish(h)),
        stand(h),
        stand(body),
      ],
    },
    sad: {
      frameMs: 90,
      frames: sadFrames({
        body, stand, squash: g => g.delRow(9), stretch: g => g.dupRow(9), eye: [12, 8], cloudC: 4, puddleC: 10,
        shocked: body.clone().paint(['wwww', 'wkww'], 3, 5),
        crying: body.clone().paint(['kook', 'okko'], 3, 5),
      }),
    },
    celebrate: {
      frameMs: 90,
      frames: celebFrames({
        body, h, stand, squash: g => g.delRow(9), groove: swish,
        trick1: [[h, { rot: 3, dx: -1 }], [h, { rot: 2, dx: -2 }], [h, { rot: 1, dx: -1 }], [h],
          [h, { rot: 1, dx: 1 }], [h, { rot: 2, dx: 2 }], [h, { rot: 3, dx: 1 }]],
        trick2: [[h, { rot: 1 }], [swish(h), { rot: 2 }], [h, { rot: 2, lift: 1 }], [swish(h), { rot: 2 }], [h, { rot: 2, lift: 1 }], [h, { rot: 3 }]],
      }),
    },
    impatient: {
      frameMs: 100,
      cycle: TAP.map((up, i) => o => {
        const b = o.blink ? blink(body) : annoyed(body);
        return compose(legsLayer(up ? legs.tap : legs.stand, ox), [up ? swish(b) : b, GROUND - 2 - bottom, ox], ...fx([clock(i, 1, 13)]));
      }),
    },
  };
}

// Parrot: waddles on grey feet with a head bob, tail bouncing behind.
// Happy: happy eyes, a bobbing little dance, music notes floating up.
// Impatient: heavy-lidded eyes, front foot tapping, tail bouncing with each tap.
function papagaj(src) {
  const ox = 3, bottom = 14;
  const tailDown = g => g.clone().paint(['pyyp', '.pp.'], 13, 13);
  const headFwd = g => g.clone().shift(0, 5, 0, 16, 0, -1).paint(['p'], 5, 11);
  const step = g => headFwd(tailDown(g));
  const blink = g => g.clone().paint(['ww', 'kk'], 2, 4);
  const happyEyes = g => g.clone().paint(['wwk'], 3, 4);
  const annoyed = g => g.clone().paint(['kkk'], 2, 4);
  const legs = {
    down: ['......G..G', '.....GG.GG'],
    nearUp: ['......G..G', '....GG...G', '........GG'],
    farUp: ['......G..G', '......G.GG', '.....GG...'],
    tap: ['.....GG..G', '........GG'],
  };
  const pose = (fx_, bob, leg) => o => {
    const b = fx_(o.blink ? blink(src) : src);
    return compose(legsLayer(leg, ox), [b, GROUND - 2 - bottom + bob, ox]);
  };
  const stand = (g, lift = 0, items = []) =>
    compose(legsLayer(legs.down, ox, lift), [g, GROUND - 2 - bottom - lift, ox], ...fx(items));
  const id = g => g;
  const h = happyEyes(src);
  return {
    walk: {
      frameMs: 150,
      cycle: [pose(id, 0, legs.down), pose(step, -1, legs.nearUp), pose(id, 0, legs.down), pose(step, -1, legs.farUp)],
    },
    happy: {
      frameMs: 110,
      frames: [
        stand(src),
        stand(headFwd(h)),
        stand(h, 1, [['note', 4, 15]]),
        stand(headFwd(h), 0, [['note', 3, 15]]),
        stand(h, 1, [['note', 2, 16]]),
        stand(headFwd(h), 0, [['note', 1, 16], ['note', 5, 1]]),
        stand(tailDown(h), 2, [['note', 0, 17], ['note', 4, 1]]),
        stand(headFwd(h), 0, [['note', 3, 0]]),
        stand(h, 1, [['note', 2, 1]]),
        stand(h),
        stand(src),
      ],
    },
    sad: {
      frameMs: 90,
      frames: sadFrames({
        body: src, stand, squash: g => g.delRow(10), stretch: g => g.dupRow(10), eye: [9, 7], cloudC: 4, puddleC: 10,
        shocked: src.clone().paint(['ww', 'wk', 'ww'], 1, 4),
        crying: blink(src),
      }),
    },
    celebrate: {
      frameMs: 90,
      frames: celebFrames({
        body: src, h, stand, squash: g => g.delRow(10), groove: headFwd,
        trick1: [[h, { flip: true }], [h, { lift: 1 }], [h, { flip: true, lift: 2 }], [h, { lift: 2 }], [h, { flip: true, lift: 1 }], [h]],
        trick2: [[h, { lift: 2 }], [h, { lift: 5, rot: 1 }], [h, { lift: 6, rot: 2 }], [h, { lift: 5, rot: 3 }], [h, { lift: 2 }]],
      }),
    },
    impatient: {
      frameMs: 100,
      cycle: TAP.map((up, i) => o => {
        const b = o.blink ? blink(src) : annoyed(src);
        return compose(legsLayer(up ? legs.tap : legs.down, ox), [up ? tailDown(b) : b, GROUND - 2 - bottom, ox], ...fx([clock(i, 0, 13)]));
      }),
    },
  };
}

const MASCOTS = [
  { name: 'patkica', label: 'Duck', file: 'patkica.svg', build: patkica },
  { name: 'zabica', label: 'Frog', file: 'zabica.svg', build: zabica },
  { name: 'lisica', label: 'Fox', file: 'lisica.svg', build: lisica },
  { name: 'papagaj', label: 'Parrot', file: 'papagaj-05.svg', build: papagaj },
];

// ---------- SVG output ----------
// One <path> per colour; horizontal runs of a colour become one rectangle.
function framePaths(g) {
  const rows = new Map();
  g.each((r, c, v) => { if (!rows.has(r)) rows.set(r, []); rows.get(r).push([c, v]); });
  const byColour = {};
  for (const [r, cells] of [...rows].sort((a, b) => a[0] - b[0])) {
    cells.sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < cells.length;) {
      let j = i;
      while (j + 1 < cells.length && cells[j + 1][0] === cells[j][0] + 1 && cells[j + 1][1] === cells[i][1]) j++;
      const n = j - i + 1;
      byColour[cells[i][1]] = (byColour[cells[i][1]] ?? '') + `M${cells[i][0]} ${r}h${n}v1h-${n}z`;
      i = j + 1;
    }
  }
  return Object.entries(byColour).map(([s, d]) => `<path fill="${PAL[s]}" d="${d}"/>`).join('');
}

function svgDoc({ name, label, width, frames, strip, css }) {
  const defs = frames.map((g, i) => `<g id="${name}-f${i}">${framePaths(g)}</g>`).join('\n');
  const uses = strip.map((fi, k) => `<use href="#${name}-f${fi}" x="${k * W}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${H}" width="${width * SCALE}" height="${H * SCALE}" shape-rendering="crispEdges" role="img" aria-label="${label}">
<title>${label}</title>
${css ? `<style>${css}</style>\n` : ''}<defs>
<clipPath id="${name}-clip"><rect width="${width}" height="${H}"/></clipPath>
${defs}
</defs>
<g clip-path="url(#${name}-clip)"><g class="${name}-strip">${uses}</g></g>
</svg>
`;
}

// ---------- PNG and GIF output ----------
// Colour index 0 is transparent; index i is the i-th palette colour.
const PAL_KEYS = Object.keys(PAL);
const RGB = [[0, 0, 0], ...PAL_KEYS.map(k => [1, 3, 5].map(i => parseInt(PAL[k].slice(i, i + 2), 16)))];

// Frames side by side, `scale` screen px per art pixel; `flip` mirrors each frame to face right.
function raster(frames, scale, flip = false) {
  const w = frames.length * W * scale, h = H * scale, idx = new Uint8Array(w * h);
  frames.forEach((g, f) => g.each((r, c, v) => {
    const i = PAL_KEYS.indexOf(v) + 1, x0 = (f * W + (flip ? W - 1 - c : c)) * scale;
    for (let dy = 0; dy < scale; dy++) idx.fill(i, (r * scale + dy) * w + x0, (r * scale + dy) * w + x0 + scale);
  }));
  return { w, h, idx };
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function pngChunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  let c = 0xffffffff;
  for (const b of body) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE((c ^ 0xffffffff) >>> 0, body.length + 4);
  return out;
}
// Indexed-colour PNG with a transparent index 0.
function png({ w, h, idx }) {
  const raw = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++) raw.set(idx.subarray(y * w, (y + 1) * w), y * (w + 1) + 1); // filter byte 0 per row
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 3; // 8-bit palette indices
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), pngChunk('IHDR', ihdr),
    pngChunk('PLTE', Buffer.from(RGB.flat())), pngChunk('tRNS', Buffer.from([0])),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })), pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// GIF image data: LZW codes packed LSB-first, in sub-blocks of at most 255 bytes.
function lzw(indices, minCodeSize) {
  const clear = 1 << minCodeSize, eoi = clear + 1, bytes = [];
  let codeSize = minCodeSize + 1, next = eoi + 1, table = new Map(), acc = 0, bits = 0;
  const emit = code => { acc |= code << bits; bits += codeSize; while (bits >= 8) { bytes.push(acc & 0xff); acc >>>= 8; bits -= 8; } };
  emit(clear);
  let cur = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i], key = (cur << 8) | k, found = table.get(key);
    if (found !== undefined) { cur = found; continue; }
    emit(cur);
    if (next === 4096) { emit(clear); table = new Map(); next = eoi + 1; codeSize = minCodeSize + 1; }
    else { if (next >= 1 << codeSize) codeSize++; table.set(key, next++); }
    cur = k;
  }
  emit(cur); emit(eoi);
  if (bits > 0) bytes.push(acc & 0xff);
  const blocks = [];
  for (let i = 0; i < bytes.length; i += 255) { const part = bytes.slice(i, i + 255); blocks.push(part.length, ...part); }
  return Buffer.from([minCodeSize, ...blocks, 0]);
}
// Looping animated GIF; every frame is a full image with transparent index 0.
function gif(images, delayMs) {
  const { w, h } = images[0];
  let bits = 1; while (1 << bits < RGB.length) bits++;
  const table = Buffer.alloc(3 << bits); Buffer.from(RGB.flat()).copy(table);
  const u16 = v => [v & 0xff, v >> 8];
  const parts = [
    Buffer.from('GIF89a', 'ascii'), Buffer.from([...u16(w), ...u16(h), 0x80 | ((bits - 1) << 4) | (bits - 1), 0, 0]), table,
    Buffer.from([0x21, 0xff, 0x0b, ...Buffer.from('NETSCAPE2.0', 'ascii'), 0x03, 0x01, 0, 0, 0]), // loop forever
  ];
  for (const img of images) {
    parts.push(Buffer.from([0x21, 0xf9, 0x04, (2 << 2) | 1, ...u16(Math.round(delayMs / 10)), 0, 0])); // clear to transparent after each frame
    parts.push(Buffer.from([0x2c, 0, 0, 0, 0, ...u16(w), ...u16(h), 0]));
    parts.push(lzw(img.idx, Math.max(2, bits)));
  }
  parts.push(Buffer.from([0x3b]));
  return Buffer.concat(parts);
}

// ---------- write everything ----------
// frames: the distinct frames; the first `sheetFrames` of them form the sheet.
// strip: frame indices of the animated loop, each shown for frameMs.
function writeAnimation(m, anim, label, { frames, sheetFrames, strip, frameMs }) {
  const id = `${m.name}-${anim}`; // prefix for ids, classes and keyframes, so several SVGs can sit inline in one page
  const N = strip.length, sheet = frames.slice(0, sheetFrames);
  const files = {
    animated: `${id}.svg`, sheet: `${id}-sheet.svg`,
    sheetPng: `png/${id}-sheet.png`, sheetPng4x: `png/${id}-sheet@4x.png`,
    gifLeft: `gif/${id}-left.gif`, gifRight: `gif/${id}-right.gif`,
  };
  const css = `.${id}-strip{animation:${id} ${N * frameMs}ms steps(${N}) infinite}`
    + `@keyframes ${id}{to{transform:translateX(-${N * W}px)}}`
    + `@media (prefers-reduced-motion:reduce){.${id}-strip{animation:none}}`;
  fs.writeFileSync(path.join(OUT, files.animated), svgDoc({ name: id, label, width: W, frames, strip, css }));
  fs.writeFileSync(path.join(OUT, files.sheet),
    svgDoc({ name: `${id}-sheet`, label: `${label}, ${sheetFrames} frames`, width: W * sheetFrames, frames: sheet, strip: [...sheet.keys()] }));
  fs.writeFileSync(path.join(OUT, files.sheetPng), png(raster(sheet, 1)));
  fs.writeFileSync(path.join(OUT, files.sheetPng4x), png(raster(sheet, 4)));
  for (const [file, flip] of [[files.gifLeft, false], [files.gifRight, true]])
    fs.writeFileSync(path.join(OUT, file), gif(strip.map(fi => raster([frames[fi]], 4, flip)), frameMs));
  if (process.env.ASCII === '1' || process.env.ASCII === anim) {
    console.log(`--- ${id}`);
    for (let i = 0; i < frames.length; i += 6) {
      const part = frames.slice(i, i + 6);
      for (let r = 0; r < H; r++) console.log(part.map(g => Array.from({ length: W }, (_, c) => g.get(r, c) ?? '.').join('')).join('  '));
      console.log();
    }
  }
  console.log(`${id}: ${sheetFrames} frames x ${frameMs} ms, loop ${N} frames (${N * frameMs} ms)`);
  return { frames: sheetFrames, frameMs, loopMs: N * frameMs, ...files };
}

for (const dir of ['', 'png', 'gif']) fs.mkdirSync(path.join(OUT, dir), { recursive: true });
const manifest = { frameWidth: W, frameHeight: H, facing: 'left', mascots: {} };

for (const m of MASCOTS) {
  const spec = m.build(readSprite(m.file));

  // walk: several cycles, eyes closed for one frame near the end (about every 3 s)
  const { cycle, frameMs: walkMs } = spec.walk, n = cycle.length;
  const cycles = Math.max(1, Math.round(3000 / (n * walkMs)));
  const walkFrames = [...cycle.map(f => f({})), cycle[0]({ blink: true })];
  const walkStrip = Array.from({ length: cycles * n }, (_, k) => (k === (cycles - 1) * n ? n : k % n));

  // happy: the reaction once, then standing still for about a second before it repeats
  const { frames: happyFrames, frameMs: happyMs } = spec.happy;
  const happyStrip = [...happyFrames.keys(), ...Array(Math.round(1000 / happyMs)).fill(0)];

  // sad: the reaction once, then standing still for about a second before it repeats
  const { frames: sadFr, frameMs: sadMs } = spec.sad;
  const sadStrip = [...sadFr.keys(), ...Array(Math.round(1000 / sadMs)).fill(0)];

  // celebrate: once, then standing still for about a second before it repeats
  const { frames: celFr, frameMs: celMs } = spec.celebrate;
  const celStrip = [...celFr.keys(), ...Array(Math.round(1000 / celMs)).fill(0)];

  // impatient: the tapping cycle several times (about 3 s), a huff in the second cycle, a blink at the start of the last
  const { cycle: impCycle, frameMs: impMs, huffFrames = 0 } = spec.impatient, ni = impCycle.length;
  const impCycles = Math.max(1, Math.round(3000 / (ni * impMs)));
  const impFrames = [], impKeys = [], impStrip = [];
  for (let c = 0; c < impCycles; c++) for (let i = 0; i < ni; i++) {
    const o = { blink: c === impCycles - 1 && i === 0, huff: c === 1 && i < huffFrames };
    const key = `${i}${o.blink ? 'b' : ''}${o.huff ? 'h' : ''}`;
    if (!impKeys.includes(key)) { impKeys.push(key); impFrames.push(impCycle[i](o)); }
    impStrip.push(impKeys.indexOf(key)); // the first cycle comes first, so the sheet is frames 0..ni-1
  }

  manifest.mascots[m.name] = {
    label: m.label,
    walk: writeAnimation(m, 'walk', `${m.label} walking`, { frames: walkFrames, sheetFrames: n, strip: walkStrip, frameMs: walkMs }),
    happy: writeAnimation(m, 'happy', `${m.label} happy`, { frames: happyFrames, sheetFrames: happyFrames.length, strip: happyStrip, frameMs: happyMs }),
    sad: writeAnimation(m, 'sad', `${m.label} sad`, { frames: sadFr, sheetFrames: sadFr.length, strip: sadStrip, frameMs: sadMs }),
    celebrate: writeAnimation(m, 'celebrate', `${m.label} celebrating`, { frames: celFr, sheetFrames: celFr.length, strip: celStrip, frameMs: celMs }),
    impatient: writeAnimation(m, 'impatient', `${m.label} impatient`, { frames: impFrames, sheetFrames: ni, strip: impStrip, frameMs: impMs }),
  };
}
fs.writeFileSync(path.join(OUT, 'animations.json'), JSON.stringify(manifest, null, 2) + '\n');

// Embed the manifest and SVGs between a page's markers, so the page needs no other files and works however
// it is opened (a Claude artifact, a sandboxed viewer, a file:// page in JCEF can't load the files next to it).
// Each SVG becomes <template id="tpl-<file name without .svg>">; the manifest is <script type="application/json" id="manifest">.
// anims: which animations to embed; the page's manifest lists only those. sheets: also embed the frame sheets.
function embed(file, anims, sheets = false) {
  if (!fs.existsSync(file)) return;
  const [open, close] = ['<!-- embedded: written by make-animations.mjs -->', '<!-- /embedded -->'];
  const html = fs.readFileSync(file, 'utf8');
  const a = html.indexOf(open), b = html.indexOf(close);
  if (a < 0 || b < a) throw new Error(`${file}: missing the markers ${open} and ${close}`);
  const mascots = Object.fromEntries(Object.entries(manifest.mascots).map(([k, m]) => [k, { label: m.label, ...Object.fromEntries(anims.map(x => [x, m[x]])) }]));
  const svgs = Object.values(mascots).flatMap(m => anims.flatMap(x => sheets ? [m[x].animated, m[x].sheet] : [m[x].animated]));
  const embedded = [
    `<script type="application/json" id="manifest">${JSON.stringify({ ...manifest, mascots })}</script>`,
    ...svgs.map(f => `<template id="tpl-${f.replace(/\.svg$/, '')}">${fs.readFileSync(path.join(OUT, f), 'utf8').trim()}</template>`),
  ].join('\n');
  fs.writeFileSync(file, `${html.slice(0, a + open.length)}\n${embedded}\n${html.slice(b)}`);
  console.log(`${path.relative(process.cwd(), file)}: embedded ${svgs.length} SVGs`);
}
embed(path.join(OUT, 'preview.html'), ['walk', 'happy', 'sad', 'celebrate', 'impatient'], true); // every animation and its frames
embed(path.resolve(SRC, '..', 'web', 'index.html'), ['walk', 'happy', 'sad', 'celebrate', 'impatient']); // the web game: the animated SVGs
