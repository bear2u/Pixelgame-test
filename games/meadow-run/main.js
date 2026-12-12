// @ts-check
// pixel-game: a one-level side-scrolling platformer on pixelcore, with sprites from pixel-asset.
// Derived from pixelcore's game page (MIT, github.com/xikhar/pixelcore) and the forest game it was tested on.
//
// What is where (edit these, not this file, for a new level):
//   plan.json      the map and the picture: planes, ground and ledges (`cast: 'slab'` shapes on the play plane are the
//                  collision grid), the light. pixelcore's refkit.mjs writes it; plan-check checks it.
//   level.json     what plays: the hero's sprite and feel, enemies (sprite, patrol x0..x1), pickups, the goal, texts
//   sprites/       pixel-asset sheets (*.js from to_js.py, *.png + *.json for the checks); index.js is generated
//   scenery.js     bake stages for the planes the plan leaves empty (hills, trees, bushes): unlit albedo + normals
//   palette.json   THE palette ([] = the full one: run palette.sh to reduce it; sprite colours are always kept)
//
// Contract with the checks (game_qa.py, playtest.py):
//   ?demo=1               the autopilot plays from start to goal (route: run, jump every enemy, the pilot jumps gaps)
//   ?probe=side&e=i       the hero walks into enemy i from the left: a HIT must happen
//   ?probe=stomp&e=i      the hero drops onto enemy i: a STOMP must happen, no hit
//   inspect().figs        [[sprite, frame, facing, x, feetY], ...] every figure drawn this tick
//   inspect()             x, y, camRaw, done, stuck, falls, hits, stomps, picked, ticks
import plan from './plan.json' with { type: 'json' };
import LEVEL from './level.json' with { type: 'json' };
import PALFILE from './palette.json' with { type: 'json' };
import { SPRITES } from './sprites/index.js';
import { scenery } from './scenery.js';
import { spriteFigure, createPatrol, touch, paletteNearest } from './actors.js';
import {
  createApp, createSequencer, STEP, setFrame, withUrlEnv, bakeScene, blockoutScene, planGrid, planShapeBox, Z,
  rampFrom, buildPalette, registerPalette, hexToLinear,
  shapeMask, shapeFn, formRelief, patternOf, paintSurface,
  createTilemap, createMoverWorld, createPlatformer, createPilot, createVirtualInput, createCamera,
  createWind, createLife, createLamp, createCollider, font, scaleFont, makeStyle,
} from './engine/pixelcore.js';

const [W, H] = plan.size, S = setFrame(W, H), px = S.px;
const L = /** @type {any} */ (LEVEL);

// ---- 1. The plan: picture, palette, collision ---------------------------------------------------------------------
const PLAY = (plan.planes.find((/** @type {any} */ p) => p.depth === 0 && p.name !== 'sky') ?? {}).name;
const isSlab = (/** @type {any} */ s) => s.plane === PLAY && s.material?.cast === 'slab' && s.figure !== true;
const B = blockoutScene(plan, { view: [W, H], figures: false });
const ART = blockoutScene({ ...plan, shapes: plan.shapes.filter((/** @type {any} */ s) => !isSlab(s)) }, { view: [W, H], figures: false });
const GRID = planGrid(plan, [W, H], { slopes: true });
const slab = plan.shapes.filter(isSlab).sort((/** @type {any} */ a, /** @type {any} */ b) => b.shape.box?.[2] * b.shape.box?.[3] - a.shape.box?.[2] * a.shape.box?.[3])[0];
const GROUND = (slab && plan.palette.ramps[slab.material.ramp]) || [0x2b313c, 0x454d5a, 0x5f6878, 0x848e9d, 0xa9b3c2];
const GBODY = Math.min(GROUND.length - 2, Math.max(1, slab?.material.body ?? GROUND.length >> 1));
const TOP = L.groundTop ? rampFrom(L.groundTop.map((/** @type {string} */ h) => parseInt(h.slice(1), 16)), 5) : GROUND;

const SC = scenery({ planes: B.stack.planes, worldW: GRID.pxW, worldH: GRID.pxH, seed: B.seed, level: LEVEL, groundAt: (x) => standAt(x)[1] });
const PICK = rampFrom((L.pickup?.ramp ?? ['#3a1830', '#7a2440', '#c0384a', '#f06a5a', '#ffc0a0']).map((/** @type {string} */ h) => parseInt(h.slice(1), 16)), 5);
const SPRITE_COLORS = Object.values(SPRITES).flatMap((/** @type {any} */ a) => a.colors);
/** every colour the game can make: the plan's lit ramps, the scenery, the sprites, the pickups */
export const FULL = buildPalette({ colors: [...B.colors, ...SC.tones, ...SPRITE_COLORS], ramps: [...SC.ramps, TOP, PICK] });
const PALETTE = PALFILE.length ? PALFILE.map((/** @type {string} */ h) => parseInt(h.slice(1), 16)) : FULL;
registerPalette('plan', PALETTE);
const near = paletteNearest(PALETTE);
const UI = { ink: near(0xf4ecd0), shade: near(0x2a2018), gold: near(0xfce48c), warm: near(0xffc878) };

const ENV = withUrlEnv(B.stack.apply({ ...B.env, palette: 'plan', areas: [], bloom: { halo: 0 }, lights: { dither: 0.02 } }));
const LIGHTS = B.lamps.map((l, i) => {
  const [w, h] = B.layerBox[l.layer], on = [0, 0];
  for (const s of /** @type {any[]} */ (plan.shapes)) {
    const b = B.layerOf[s.plane] === l.layer && !s.figure && planShapeBox(s.shape), u = b && l.x / w - b[0], v = b && l.y / h - b[1];
    if (b && u >= 0 && u <= b[2] && v >= 0 && v <= b[3]) on[/light|opening/.test(s.role) ? 0 : 1]++;
  }
  return { name: `lamp${i + 1}`, ...l, color: hexToLinear(l.color), kind: 'point', intensity: 1, ...(on[0] && on[1] ? { soft: true, intensity: 0.3 } : {}) };
});

/** The ground, from the grid's own tiles: a relief body in courses, a lit crust on top. @type {any} */
const ground = {
  name: 'ground', paint(/** @type {any} */ ctx) {
    const P = ctx.layers.surface, s = ctx.surface, seed = ctx.seed;
    const body = shapeMask(s.solid, s.w, s.h), crust = shapeFn(0, 0, s.w, s.h, (x, y) => (s.solid[y * s.w + x] && s.up[y * s.w + x] <= 3 ? 1 : 0));
    paintSurface(P, body, formRelief({ surface: s, round: px(8), bumps: [[0.02 / S.k, S.len(9)], [0.06 / S.k, S.len(4)]], seed }),
      { ramp: GROUND, body: GBODY, pattern: patternOf('clumps', { cell: px(6), seed: seed + 1 }), wear: 0.45, occ: 255, seed: seed + 1 }, { z: Z.SURFACE });
    paintSurface(P, crust, formRelief({ surface: s, round: 2, seed: seed + 3 }), { ramp: TOP, body: 3, pattern: patternOf('clumps', { cell: 3, seed: seed + 4 }), occ: 255 }, { z: Z.SURFACE, ztest: false });
  },
};

// ---- 2. Hero, enemies, pickups -------------------------------------------------------------------------------------
const HERO_ART = SPRITES[L.hero.sprite];
const HERO_H = HERO_ART.h - 4;
const END = Math.ceil(HERO_H / 2);
const MAP = createTilemap(GRID, { inset: END });
/** the controller's numbers: the default feel is for a 16 px body; a 44 px hero wants a wider body and a higher jump */
const FEEL = { BODY_W: 12, BODY_H: 32, RUN_MAX: 135, JUMP_SPEED: 355, END_MARGIN: 8, ...(L.hero.feel ?? {}) };
const S_HERO = makeStyle({ z: Z.HERO, occ: 0 }), S_ENEMY = makeStyle({ z: Z.HERO + 0.004, occ: 0 }), S_FX = makeStyle({ z: Z.HERO - 0.004, occ: 0 });
const S_PICK = makeStyle({ z: 0.37, occ: 0, shade: 'round' });
const HIT = { vx: 190, vy: 210, lock: 0.3, grace: 1.2, bounce: 0.8, ...(L.hit ?? {}) };
const IDLE = createVirtualInput(['left', 'right', 'up', 'down', 'jump']);

/** the first standing place at or after column x: [x, y of the ground's top] @param {number} x */
function standAt(x) {
  for (let e = (END >> 3) + 1, tx = Math.max(e, Math.min(GRID.w - 1 - e, x >> 3)); tx < GRID.w - e; tx++)
    for (let ty = 1; ty < GRID.h; ty++) if (GRID.kinds[ty * GRID.w + tx] === 1 && GRID.kinds[(ty - 1) * GRID.w + tx] === 0) return [tx * 8 + 4, ty * 8];
  return [x, GRID.pxH - 8];
}
/** the ground's top under x (the enemies' feet line) @param {number} x */
const groundAt = (x) => standAt(x)[1];
/** where the ground piece under (x, its top gy) begins: a waypoint left of an enemy must not fall in the gap before it
 * @param {number} x @param {number} gy */
function pieceStart(x, gy) { let tx = x >> 3; const ty = gy >> 3; while (tx > 0 && GRID.kinds[ty * GRID.w + tx - 1] === 1) tx--; return tx * 8; }
const GOAL = Math.round(L.goal <= 1 ? L.goal * GRID.pxW : L.goal);
/** checkpoints: the left end of every ground piece after the first (a fall returns to the last one passed) */
const CHECKS = plan.shapes.filter((/** @type {any} */ s) => isSlab(s) && s.shape.box && s.shape.box[1] + s.shape.box[3] >= 0.99 && s.shape.box[0] > 0)
  .map((/** @type {any} */ s) => Math.round(s.shape.box[0] * GRID.pxW) + 24).sort((a, b) => a - b);
const PICKUPS = /** @type {number[][]} */ (L.pickups ?? []);

/** @param {any} app @param {any} baked */
function createSim(app, baked) {
  const seed = app.seed, demo = !!app.param('demo', false), probe = String(app.param('probe', '')), pe = Number(app.param('e', 0));
  const [sx, sy] = standAt(Math.round((L.start ?? B.start[0] / GRID.pxW) <= 1 ? (L.start ?? B.start[0] / GRID.pxW) * GRID.pxW : L.start));
  const cam = createCamera({ viewW: W, viewH: H, seed });
  const PROBE = createVirtualInput(['left', 'right', 'up', 'down', 'jump']);
  const HERO = spriteFigure(HERO_ART, { pace: (s, A) => (s === 'run' ? Math.min(1.3, Math.max(0.6, Math.abs(A.vx) / FEEL.RUN_MAX)) : 1) });
  const sim = {
    cam, goal: GOAL, done: false, stuck: 0, falls: 0, hits: 0, stomps: 0, ticks: 0, age: 0, check: sx, lock: 0, grace: 0, blink: 0,
    hero: HERO, enemies: /** @type {ReturnType<typeof createPatrol>[]} */ ([]),
    world: /** @type {any} */ (null), ctl: /** @type {any} */ (null), pilot: /** @type {any} */ (null),
    life: /** @type {any} */ (null), wind: /** @type {any} */ (null), got: /** @type {number[]} */ ([]), pops: /** @type {number[][]} */ ([]),
    reset() {
      sim.world = createMoverWorld(MAP);
      sim.ctl = createPlatformer(sim.world, sx - (FEEL.BODY_W >> 1), sy - FEEL.BODY_H, { feel: FEEL, onEvent: (/** @type {string} */ type, /** @type {any} */ e) => app.events.emit(type, e) });
      sim.enemies = (L.enemies ?? []).map((/** @type {any} */ e) => createPatrol({ ...e, art: SPRITES[e.sprite], y: e.y ?? groundAt(e.x0) }));
      sim.got = PICKUPS.map(() => 0); sim.pops = [];
      sim.lock = 0; sim.grace = 0; sim.blink = 0; sim.hits = 0; sim.stomps = 0;
      // the route: run at each enemy and jump it (a running jump from `over` px out), the pilot jumps gaps by itself
      const over = (/** @type {any} */ en) => ({ run: (/** @type {any} */ p, /** @type {any} */ hero) => {
        const d = en.x - hero.anim.x;
        if (d < -en.hw - 10 && hero.grounded) return true;
        p.input.hold('right');
        if ((hero.grounded && d > 0 && d < (L.hero.over ?? 56)) || (!hero.grounded && hero.vy < 0)) p.input.hold('jump');
        return false;
      } });
      const steps = [...sim.enemies].sort((a, b) => a.x - b.x).flatMap((en) => [{ to: Math.max(en.x - 90, pieceStart(en.x, en.y) + 12) }, over(en)]);
      sim.pilot = createPilot(sim.ctl, [...steps, ...(L.route ?? []), { to: GOAL }], { onEvent: (/** @type {string} */ type) => { if (type === 'stuck') sim.stuck++; } });
      sim.done = false; sim.stuck = 0; sim.falls = 0; sim.ticks = 0; sim.age = 0; sim.check = sx;
      if (probe && sim.enemies[pe]) {                            // a probe: the hero where it must meet enemy pe
        const en = sim.enemies[pe];
        if (probe === 'side') sim.ctl.place(Math.max(en.x - 70, pieceStart(en.x, en.y) + FEEL.BODY_W) - (FEEL.BODY_W >> 1), en.y - FEEL.BODY_H);   // on its ground piece
        else sim.ctl.place(en.x - (FEEL.BODY_W >> 1), en.y - en.top - FEEL.BODY_H - 40);
      }
      HERO.reset(sim.ctl.anim.x, sim.ctl.anim.y, 1);
      sim.wind = createWind({ x: S.len(10), gust: S.len(16), seed });
      ENV.areas.length = 0;
      sim.life = createLife({ wind: sim.wind, events: app.events, collider: createCollider({ tilemap: MAP }), view: [W, H], seed, layers: B.stack });
      for (const [i, l] of B.lamps.entries()) {
        const plane = B.stack.planes.find((p) => p.name === l.layer);
        const { name, color, intensity, soft } = LIGHTS[i];
        sim.life.add(createLamp({ x: l.x, y: l.y, color, intensity, soft, radius: l.radius, model: 'steady', important: i === 0, name, ...(plane ? { plane } : {}) }));
      }
      SC.life?.(sim.life, baked);
      cam.setScene({ pxW: GRID.pxW, pxH: GRID.pxH });
      cam.snap(sim.ctl.body);
    },
    /** One fixed tick. @param {number} dt @param {any} input */
    step(dt, input) {
      const { world, ctl, pilot, life } = sim;
      world.update(dt);
      if (demo) pilot.update(dt);
      if (probe === 'side') PROBE.hold('right');
      PROBE.update();
      for (const en of sim.enemies) en.step(dt);
      ctl.update(dt, sim.lock > 0 ? IDLE : probe ? PROBE : demo ? pilot.input : input);   // knocked back: no keys for a moment
      sim.lock = Math.max(0, sim.lock - dt); sim.grace = Math.max(0, sim.grace - dt); sim.blink = Math.max(0, sim.blink - dt);
      for (const en of sim.enemies) {
        const t = touch(en, ctl.body, ctl.vy);
        if (t === 'stomp') {
          ctl.vy = -FEEL.JUMP_SPEED * HIT.bounce; en.stomped(); sim.grace = Math.max(sim.grace, 0.25); sim.stomps++;
          sim.pops.push([en.x, en.y - en.top, 0]); app.events.emit('stomp', { x: en.x, y: en.y });
        } else if (t === 'hit' && sim.grace <= 0) {
          const away = Math.sign(ctl.anim.x - en.x) || -en.dir;
          ctl.vx = away * HIT.vx; ctl.vy = -HIT.vy; sim.lock = HIT.lock; sim.grace = sim.blink = HIT.grace; sim.hits++;
          sim.pops.push([(ctl.anim.x + en.x) >> 1, en.y - (en.top >> 1), 0]); app.events.emit('hit', { x: en.x, y: en.y });
        }
      }
      if (ctl.body.y > GRID.pxH + px(40)) {                     // fell: back to the last checkpoint, counted
        const [cx, cy] = standAt(sim.check); ctl.place(cx - (FEEL.BODY_W >> 1), cy - FEEL.BODY_H);
        sim.falls++; app.events.emit('fall', {}); HERO.reset(ctl.anim.x, ctl.anim.y, 1); sim.cam.snap(ctl.body);
      }
      if (ctl.anim.grounded && !sim.done) for (const c of CHECKS) if (ctl.anim.x >= c && sim.check < c) sim.check = c;
      if (!sim.done) sim.ticks++;                               // the RECORD clock: stops at the goal
      sim.age++;                                                // the WORLD clock: never held (enemies, blinking, bobbing)
      const bx = ctl.anim.x, by = ctl.anim.y;
      PICKUPS.forEach(([ax, ay], i) => {
        if (!sim.got[i] && Math.abs(ax - bx) < 11 && ay > by - HERO_H + 6 && ay < by + 4) { sim.got[i] = 1; sim.pops.push([ax, ay, 0]); app.events.emit('pickup', { i }); }
      });
      for (const p of sim.pops) p[2]++;
      sim.pops = sim.pops.filter((p) => p[2] < 24);
      if (ctl.anim.x >= GOAL - 6 && !sim.done) { sim.done = true; app.events.emit('goal', {}); }
      HERO.update(dt, ctl.anim);
      life.actor(ctl.body, ctl.anim.vx, ctl.anim.vy);
      life.update(dt, sim.cam);
      sim.cam.update(dt, ctl.body);
    },
  };
  sim.reset();
  return sim;
}

// ---- 3. Sound: the engine's synth, every sound a fact the game already emits ---------------------------------------
/** @param {any} app @param {any} sim */
function createSound(app, sim) {
  const au = app.audio, ev = app.events;
  au.setVolume('music', 0.42); au.setVolume('ambience', 0.5);
  ev.on('jump', (/** @type {any} */ e) => au.play('jump', { x: e.x, y: e.y, gain: 0.55 }));
  ev.on('land', (/** @type {any} */ e) => au.play(e.hard ? 'land_hard' : 'land', { x: e.x, y: e.y, gain: e.hard ? 0.8 : 0.45 }));
  ev.on('pickup', () => { const n = sim.got.reduce((/** @type {number} */ a, /** @type {number} */ b) => a + b, 0); au.play('pickup', { gain: 0.6, pitch: Math.pow(2, Math.min(n - 1, 12) / 12) }); });
  ev.on('hit', (/** @type {any} */ e) => { au.play('hurt', { x: e.x, y: e.y, gain: 0.9 }); au.play('growl', { x: e.x, y: e.y, gain: 0.35, pitch: 1.8 }); });
  ev.on('stomp', (/** @type {any} */ e) => { au.play('hit', { x: e.x, y: e.y, gain: 0.7, pitch: 1.3 }); au.play('jump', { x: e.x, y: e.y, gain: 0.5, pitch: 1.5 }); });
  ev.on('fall', () => au.play('whoosh', { gain: 0.7, pitch: 0.7 }));
  ev.on('goal', () => {
    ['G4', 'B4', 'D5', 'G5'].forEach((n, i) => au.note('bell', n, { delay: i * 0.14, gain: 0.5 }));
    au.note('pluck', 'G3', { delay: 0.56, gain: 0.5, len: 0.6 });
  });
  // footsteps from the run cycle's contact frames (each foot down), never from a timer
  const run = HERO_ART.tags.run ?? HERO_ART.tags.walk, CONTACT = run ? (L.hero.contact ?? [0, 3]).map((/** @type {number} */ k) => run[0] + k) : [];
  const M = L.music ?? {};
  const seq = createSequencer({ bpm: M.bpm ?? 96, stepsPerBeat: 2, tracks: M.tracks ?? [
    { voice: 'bass', steps: ['C3', null, null, null, 'G2', null, null, null, 'A2', null, null, null, 'F2', null, 'G2', null], len: 3, gain: 0.5 },
    { voice: 'pluck', steps: 'x.xx.x.x x.xx.x.x x.xx.x.x x.x.xx.x', gain: 0.3,
      notes: ['C5', 'E5', 'G5', 'E5', 'C5', 'D5', 'G4', 'B4', 'D5', 'B4', 'G4', 'A4', 'A4', 'C5', 'E5', 'C5', 'A4', 'G4', 'F4', 'A4', 'C5', 'A4', 'G4', 'B4'] },
    { voice: 'pad', steps: ['C4', null, null, null, null, null, null, null, 'A3', null, null, null, 'F3', null, null, null], len: 6, gain: 0.2 },
  ] });
  let clock = 0, wind = /** @type {any} */ (null), lastFrame = -1;
  return (/** @type {number} */ dt) => {
    clock += dt;
    seq.update(clock, au);
    if (!wind) wind = au.loop('wind', { gain: 0.25 });          // pending until the first key or tap
    const A = sim.ctl.anim, f = sim.hero.frame();
    if (f !== lastFrame && A.grounded && CONTACT.includes(f)) au.play('step', { x: A.x, y: A.y, gain: 0.3, pitch: f === CONTACT[0] ? 1 : 1.12 });
    lastFrame = f;
  };
}

// ---- 4. The scene and the app --------------------------------------------------------------------------------------
let lifeStats = () => /** @type {any} */ (null);

/** @param {any} app */
function level(app) {
  const baked = bakeScene({ grid: GRID, layers: B.stack.layers, stages: [...SC.stages, ground, ...ART.stages], view: [W, H], size: B.size, seed: B.seed });
  const sim = createSim(app, baked);
  lifeStats = () => sim.life.stats;
  const sound = createSound(app, sim);
  const got = () => sim.got.reduce((a, b) => a + b, 0);
  const T = { pickups: 'BERRIES', goal: 'MADE IT', ...(L.text ?? {}) };
  return {
    camera: sim.cam,
    enter() { app.renderer.setEnvironment(ENV); app.renderer.preloadPalette('plan'); app.setLayers(baked); },
    update(/** @type {number} */ dt) {
      if (/** @type {any} */ (globalThis).__gameWaiting) return;   // a touch device before its first tap: the clock waits
      if (sim.done && app.input.pressed('jump')) { sim.reset(); return; }
      sim.step(dt, app.input);
      sound(dt);
    },
    drawUi(/** @type {any} */ ui) {
      const sec = (sim.ticks * STEP).toFixed(1), F = scaleFont(font.FONT_UI, 1), FB = scaleFont(font.FONT_BOLD, 2), ink = UI.ink, shade = UI.shade;
      font.draw(ui, `TIME ${sec}  FALLS ${sim.falls}  HITS ${sim.hits}`, 8, 8, { font: F, color: ink, shadow: shade });
      if (PICKUPS.length) font.draw(ui, `${T.pickups} ${got()}/${PICKUPS.length}`, W - 8, 8, { font: F, color: UI.gold, shadow: shade, align: 'right' });
      if (sim.done) {
        font.draw(ui, T.goal, W >> 1, (H >> 1) - 28, { font: FB, color: UI.warm, shadow: shade, align: 'center' });
        font.draw(ui, `${sec} s  ·  ${got()}/${PICKUPS.length}  ·  ${sim.falls} falls  ·  ${sim.hits} hits  ·  ${sim.stomps} stomps`, W >> 1, (H >> 1) - 2, { font: F, color: ink, shadow: shade, align: 'center' });
        font.draw(ui, 'JUMP TO PLAY AGAIN', W >> 1, (H >> 1) + 12, { font: F, color: ink, shadow: shade, align: 'center' });
      } else if (sim.ticks < 240) {
        const touchDev = globalThis.matchMedia?.('(pointer: coarse)').matches;
        font.draw(ui, touchDev ? 'BUTTONS: LEFT / RIGHT MOVE   JUMP JUMPS' : 'ARROWS / WASD MOVE   SPACE / Z JUMP', W >> 1, H - 20, { font: F, color: ink, shadow: shade, align: 'center' });
      }
    },
    time(/** @type {number} */ t) { sim.reset(); for (let i = 0, n = Math.round(t / STEP); i < n; i++) sim.step(STEP, IDLE); },
    render(/** @type {any} */ r) {
      const b = r.batch, t = sim.age;
      b.style(S_PICK);
      PICKUPS.forEach(([ax, ay], i) => {                         // a berry: a 2 px bob in held steps, its own phase
        if (sim.got[i]) return;
        const yy = ay + [0, 1, 2, 1][((t >> 4) + i) & 3];
        b.ellipse(ax + 0.5, yy + 1.5, 3.5, 3.5, 0, PICK[2]);
        b.rect(ax - 1, yy - 1, 2, 2, PICK[4]);                   // the glint on the lit side
        b.rect(ax, yy - 4, 1, 2, TOP[1]); b.rect(ax + 1, yy - 4, 2, 1, TOP[2]);   // the stalk and a leaf
      });
      for (const [x0, y0, k] of sim.pops) {                      // four bright px fly out and step down the ramp (no alpha)
        const d = 2 + (k >> 2), c = PICK[4 - Math.min(3, k >> 3)];
        b.rect(x0 - d, y0 - d, 2, 2, c); b.rect(x0 + d, y0 - d, 2, 2, c); b.rect(x0 - d, y0 + d - 4, 2, 2, c); b.rect(x0 + d, y0 + d - 4, 2, 2, c);
      }
      sim.life.draw(b, 0, r.camera);
      b.style(S_ENEMY); for (const en of sim.enemies) en.draw(b);
      b.style(S_FX);
      for (const en of sim.enemies) if (en.stun > 0 && !en.gone) {   // dazed: three stars circling, one place per 8 ticks
        const k = sim.age >> 3, top = en.y - en.top - 6;
        for (let j = 0; j < 3; j++) { const q = (k + j * 2) % 6, dx = [-8, -3, 3, 8, 3, -3][q], dy = [0, -2, -2, 0, 2, 2][q]; b.rect(en.x + dx - 1, top + dy - 1, 2, 2, UI.gold); }
      }
      b.style(S_HERO);
      if (!(sim.blink > 0 && (sim.age >> 2) & 1)) sim.hero.draw(b);   // hit: blink in whole frames (no alpha)
      sim.life.draw(b, 1);
      sim.life.drawFx(r.fx);
      sim.life.lights(r);
      sim.life.areas(ENV);
    },
    inspect() {
      const A = sim.ctl.anim, h = sim.hero;
      const figs = [[L.hero.sprite, h.frame(), h.facing, Math.round(h.x), Math.round(h.y), sim.blink > 0 && (sim.age >> 2) & 1 ? 0 : 1],
        ...sim.enemies.map((en, i) => { const p = en.pose(); return [L.enemies[i].sprite, p.i, p.f, p.x, p.y, en.gone ? 0 : 1]; })];
      return { x: Math.round(A.x), y: Math.round(A.y), vx: Math.round(A.vx), vy: Math.round(A.vy), grounded: !!A.grounded, state: A.state,
        camX: Math.round(sim.cam.x), camRaw: sim.cam.x, camY: sim.cam.y, goal: sim.goal, inset: END, done: sim.done, stuck: sim.stuck,
        falls: sim.falls, hits: sim.hits, stomps: sim.stomps, picked: got(), pickups: PICKUPS.length, ticks: sim.ticks, figs,
        enemyX: sim.enemies.map((en) => en.x), pilot: sim.pilot.report(), warnings: [...B.warnings, ...sim.life.warnings],
        lamps: B.lamps.length, regions: B.regions.length, life: { ...sim.life.stats }, palette: PALETTE.length, full: app.param('pal', false) ? FULL : undefined };
    },
    boxes() {
      const A = sim.ctl.anim;
      return [{ name: 'hero', role: 'hero', state: sim.hero.state, x: A.x - px(8), y: A.y - HERO_H - 2, w: px(16), h: HERO_H + 2 },
        ...sim.enemies.map((en, i) => ({ name: `enemy${i}`, state: en.stun > 0 ? 'stun' : en.wait > 0 ? 'rest' : 'walk', x: en.x - (SPRITES[L.enemies[i].sprite].w >> 1), y: en.y - SPRITES[L.enemies[i].sprite].h, w: SPRITES[L.enemies[i].sprite].w, h: SPRITES[L.enemies[i].sprite].h }))];
    },
  };
}

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('view'));
const app = await createApp({ canvas, width: W, height: H, seed: B.seed, scenes: { level }, initial: 'level',
  input: { preset: 'platformer' }, rendererOptions: { depth: B.stack.depth }, audio: { manifest: {}, storageKey: `${L.id ?? 'game'}.audio` } });
const page = /** @type {any} */ (globalThis).__px;
if (page) { page.life = () => lifeStats(); page.lights = () => LIGHTS; }
app.start();
canvas.focus();
// M: sound on / off (kept in localStorage by the audio's storageKey)
const snd = document.getElementById('snd');
const toggleSound = () => { app.audio.setMuted(!app.audio.muted); snd?.classList.toggle('off', app.audio.muted); };
snd?.classList.toggle('off', app.audio.muted);
snd?.addEventListener('click', (e) => { e.stopPropagation(); toggleSound(); canvas.focus(); });
addEventListener('keydown', (e) => { if (e.key === 'm' || e.key === 'M') toggleSound(); });
