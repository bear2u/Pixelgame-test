// @ts-check
// A game: plan.json as a level that plays. `new-project --kind game` copies this file as main.js.
//
// ONE plan gives the picture and the collision. blockoutScene paints the plan's shapes, sky in bands, and returns the
// palette of the first frame (the lit ramps of every material: B.colors). planGrid turns the play plane's
// `cast: 'slab'` shapes (ground and ledges seen in section) into the 8 px collision grid, and the `ground` stage
// below paints exactly those tiles, so what looks solid is solid.
//   the level   a step one tile high becomes a slope (`slopes`): a walker holding one direction climbs it instead of
//               stopping dead. The world's two side walls stand INSIDE the grid (createTilemap `inset`): the grid's
//               own end stops the 8 px body, not the figure drawn round it, which the frame would cut. A taller step
//               is a wall the player jumps: make it one on purpose.
//   the ground  its cut face is painted as strata. Keep it to 12 % of the frame or less, or give it more than one
//               kind of layer: a tall face in one tone is the dead slab at the foot of the frame.
//   the hero    createPlatformer on that grid, drawn by createHero, starts at the plan's `start`; the camera
//               follows, so the FIRST VIEW is the frame round `start`: stage it like a still (the hero and the
//               subjects the brief names are in it).
//   the lamps   each lamp of the plan is a kit under ONE life manager (round.mjs reads __px.life). A lamp's body is
//               a plan shape with role 'light' at emissive 90–130; no bloom halo. A lamp set on a pane or an opening
//               that lies on a wall is SOFT at .3: its pool is the wall's glow, hard rings as a plain point light.
//   ?demo=1     an autopilot walks from start to the far end (every recorded game needs one). REPLACE its route.
//
//   node $S/scripts/node-run.mjs main.js --hold right --ticks 1800 --trace 60 --fields x,vx,state   # holding one way: account for every stop
//   node $S/scripts/shot.mjs index.html --out shots/first.png --view final,prelut,albedo,normal,light,occluder --step 60 --scale 2
//
// From here the plan stays the map and this file becomes the game: replace ART.stages entry by entry with bake
// stages of your own, and add every new ramp to the palette beside B.colors with its lit ramps (mixRamps).
import plan from './plan.json' with { type: 'json' };
import PAL48 from './art/palette48.json' with { type: 'json' };
import {
  createApp, createSequencer, STEP, setFrame, withUrlEnv, bakeScene, blockoutScene, planGrid, planShapeBox, Z,
  rampFrom, buildPalette, registerPalette, hexToLinear,
  shapeMask, shapeFn, formRelief, formPlane, patternOf, paintSurface,
  createTilemap, createMoverWorld, createPlatformer, createPilot, createVirtualInput, createCamera,
  createWind, createLife, createLamp, createCollider, font, scaleFont, createField, createWarp, createRide, makeStyle,
} from './engine/pixelcore.js';
import { forestStages, LEAF, BARK, MOUNT, BUSH, WOOD, ROOF } from './forest.js';
import { HERO_ART, PLANK_ART, HEDGEHOG_ART } from './sprites.js';   // drawn in Aseprite (art/*.aseprite), exported by tools/art/sheet_to_js.py

const [W, H] = plan.size, S = setFrame(W, H), px = S.px;      // every default length follows the plan's frame

// ---- 1. The plan: its picture, its palette, its collision -----------------------------------------------------
const PLAY = (plan.planes.find((/** @type {any} */ p) => p.depth === 0 && p.name !== 'sky') ?? {}).name;
/** ground and ledges seen in section: the collision grid, painted by the `ground` stage @param {any} s */
const isSlab = (s) => s.plane === PLAY && s.material?.cast === 'slab' && s.figure !== true;
const B = blockoutScene(plan, { view: [W, H], figures: false });      // light, lamps, regions, start, the palette
const ART = blockoutScene({ ...plan, shapes: plan.shapes.filter((/** @type {any} */ s) => !isSlab(s)) }, { view: [W, H], figures: false });
const GRID = planGrid(plan, [W, H], { slopes: true });
const slab = plan.shapes.filter(isSlab).sort((/** @type {any} */ a, /** @type {any} */ b) => b.shape.box?.[2] * b.shape.box?.[3] - a.shape.box?.[2] * a.shape.box?.[3])[0];
/** the ground's ramp and body step: those of the plan's largest slab */
const GROUND = (slab && plan.palette.ramps[slab.material.ramp]) || [0x2b313c, 0x454d5a, 0x5f6878, 0x848e9d, 0xa9b3c2];
const GBODY = Math.min(GROUND.length - 2, Math.max(1, slab?.material.body ?? GROUND.length >> 1));

const FOREST = forestStages({ planes: B.stack.planes, ground: Math.round(0.8889 * H), worldW: GRID.pxW, seed: B.seed });
/** golden acorns, dark cap to bright nut, hue-shifted (the one warm accent the forest does not hold) */
const ACORN = rampFrom([0x3a2026, 0x6e4228, 0xb07a34, 0xe8b44c, 0xfce48c], 5);
// THE game palette: 48 colours (BRIEF §3), chosen by tools/art/palette_reduce.py out of the full palette below (weighted
// k-medoids in Oklab over the lit frames and the sprites). Every frame is snapped to it; the sprites were remapped to it in
// Aseprite. FULL is kept as what the 48 were picked from: re-run the reduce after a new material or sprite.
export const FULL_PALETTE = buildPalette({ colors: [...B.colors, ...FOREST.tones, ...HERO_ART.colors, ...PLANK_ART.colors, ...HEDGEHOG_ART.colors], ramps: [LEAF, BARK, MOUNT, BUSH, WOOD, ROOF, ACORN] });
export const PALETTE = PAL48.map((/** @type {string} */ h) => parseInt(h.slice(1), 16));
registerPalette('plan', PALETTE);
/** the palette colour nearest to c (RGB distance): the HUD is drawn after the snap, so it picks its colours from it */
const inPalette = (/** @type {number} */ c) => PALETTE.reduce((b, p) => {
  const d = (q) => ((q >> 16 & 255) - (c >> 16 & 255)) ** 2 + ((q >> 8 & 255) - (c >> 8 & 255)) ** 2 + ((q & 255) - (c & 255)) ** 2;
  return d(p) < d(b) ? p : b;
}, PALETTE[0]);
const UI = { ink: inPalette(0xf4ecd0), shade: inPalette(0x2a2018), gold: inPalette(0xfce48c), warm: inPalette(0xffc878) };

// ---- the level's things: acorns to collect and the hanging planks that move ------------------------------------
/** acorn centres, world px: on the ground, over the gaps (on the jump's arc), on every ledge, three on the high ledge */
const ACORNS = [[180, 306], [500, 258], [632, 290], [880, 250], [1040, 202], [1232, 290], [1400, 174], [1420, 174], [1440, 174],
  [1570, 258], [1700, 306], [1876, 296], [1924, 296], [2116, 246], [2230, 306]];
/** the planks: a lift up to the high ledge, and a ferry over the last gap (deck top-left, px) */
const RIDES = [
  { name: 'lift', path: [[1332, 320], [1332, 184]], w: 40, h: 8, speed: 40, wait: 1.0 },
  { name: 'ferry', path: [[1804, 320], [1948, 320]], w: 48, h: 8, speed: 46, wait: 0.7 },
];
const S_DECK = makeStyle({ z: 0.44, occ: 0 }), S_ROPE = makeStyle({ z: 0.45, occ: 0 }), S_ACORN = makeStyle({ z: 0.37, occ: 0, shade: 'round' });

// The plan's key, fill and sky, one haze step per plane. areas: where life.areas writes the lamps' spill.
const ENV = withUrlEnv(B.stack.apply({ ...B.env, palette: 'plan', areas: [], bloom: { halo: 0 }, lights: { dither: 0.02 } }));

/** the plan's lamps as the checks read them (a light takes LINEAR rgb); soft at .3 on a pane or an opening on a wall */
const LIGHTS = B.lamps.map((l, i) => {
  const [w, h] = B.layerBox[l.layer], on = [0, 0];
  for (const s of /** @type {any[]} */ (plan.shapes)) {
    const b = B.layerOf[s.plane] === l.layer && !s.figure && planShapeBox(s.shape), u = b && l.x / w - b[0], v = b && l.y / h - b[1];
    if (b && u >= 0 && u <= b[2] && v >= 0 && v <= b[3]) on[/light|opening/.test(s.role) ? 0 : 1]++;
  }
  return { name: `lamp${i + 1}`, ...l, color: hexToLinear(l.color), kind: 'point', intensity: 1, ...(on[0] && on[1] ? { soft: true, intensity: 0.3 } : {}) };
});

/** The ground, from the grid's own tiles. @type {import('./engine/world/bake.js').StageDef} */
const ground = {
  name: 'ground', paint(ctx) {
    const P = ctx.layers.surface, s = /** @type {NonNullable<typeof ctx.surface>} */ (ctx.surface), seed = ctx.seed;
    const body = shapeMask(s.solid, s.w, s.h), crust = shapeFn(0, 0, s.w, s.h, (x, y) => (s.solid[y * s.w + x] && s.up[y * s.w + x] <= 4 ? 1 : 0));
    // STRATA: long courses laid along the ground on a relief body, so the cut face shows layers and takes the key on
    // its bumps. occ 255: the ground is what lamps must not shine through. Bumps under about 0.02 leave the form flat.
    paintSurface(P, body, formRelief({ surface: s, round: px(8), bumps: [[0.02 / S.k, S.len(9)], [0.06 / S.k, S.len(4)]], seed }),
      { ramp: GROUND, body: GBODY, pattern: patternOf('clumps', { cell: px(6), seed: seed + 1 }), wear: 0.5, occ: 255, seed: seed + 1 }, { z: Z.SURFACE });
    // the top two px face UP: the lit edge the hero walks on
    paintSurface(P, crust, formRelief({ surface: s, round: 2, seed: seed + 3 }), { ramp: LEAF, body: 3, pattern: patternOf('clumps', { cell: 3, seed: seed + 4 }), occ: 255 }, { z: Z.SURFACE, ztest: false });   // moss and grass on top
  },
};

// ---- 2. The hero ------------------------------------------------------------------------------------------------
// The hero is the Aseprite sprite art/hero.aseprite (tags idle, run, jump, fall; 32×48, feet on row 46, facing right),
// drawn run by run in the batch and mirrored for facing -1. Its frame durations are the ones set in Aseprite.
const HERO_H = 44;
/** the side walls stand half the hero's height inside the world: the figure (a stride wider than its body) stays whole in the frame */
const END = Math.ceil(HERO_H / 2);
const MAP = createTilemap(GRID, { inset: END });
const S_HERO = makeStyle({ z: Z.HERO, occ: 0 });
/** @param {any} art */
function spriteHero(art) {
  let state = 'idle', ms = 0, x = 0, y = 0, facing = 1;
  const hw = art.w >> 1;
  /** draw one frame of `art` with its bottom-centre at (ax, ay), mirrored when f < 0 */
  const blit = (/** @type {any} */ b, /** @type {number} */ i, /** @type {number} */ ax, /** @type {number} */ ay, /** @type {number} */ f) => {
    const R = art.frames[i].runs, top = ay - art.h;
    for (let k = 0; k < R.length; k += 4) {
      const rx = R[k], n = R[k + 2];
      b.rect(f > 0 ? ax - hw + rx : ax + hw - rx - n, top + R[k + 1], n, 1, art.colors[R[k + 3]]);
    }
  };
  return {
    states: { get state() { return state; } },
    get facing() { return facing; },
    reset(/** @type {number} */ nx, /** @type {number} */ ny, f = 1) { x = nx; y = ny; facing = f; state = 'idle'; ms = 0; },
    /** @param {number} dt @param {any} A the controller's anim */
    update(dt, A) {
      const s = art.tags[A.state] ? A.state : A.grounded ? 'idle' : A.vy < 0 ? 'jump' : 'fall';
      // the run cycle keeps pace with the feet: faster steps at full speed, slower when just setting off
      const pace = s === 'run' ? Math.min(1.3, Math.max(0.6, Math.abs(A.vx) / FEEL.RUN_MAX)) : 1;
      if (s !== state) { state = s; ms = 0; } else ms += dt * 1000 * pace;
      x = A.x; y = A.y; facing = A.facing < 0 ? -1 : 1;
    },
    frame() {
      const [a, z] = art.tags[state];
      let total = 0; for (let i = a; i <= z; i++) total += art.frames[i].dur;
      let t = ms % total, i = a;
      while (t >= art.frames[i].dur && i < z) { t -= art.frames[i].dur; i++; }
      return i;
    },
    draw(/** @type {any} */ r) { r.batch.style(S_HERO); blit(r.batch, this.frame(), Math.round(x), Math.round(y), facing); },
    blit,
  };
}
const HERO = spriteHero(HERO_ART);
// The hedgehog: an AI-generated sheet (generated-images/hedgehog-walk.png), snapped to its grid by unfake (13 px cells,
// dominant colour), cleaned and anchored by tools/art/ai_sprite.py, tagged and timed in Aseprite (art/hedgehog.aseprite).
// A MONSTER: it patrols the first ground left of ledge A (under the ledge the hero cannot jump, so a hit there could
// not be dodged), whole px, resting at each end. Touched from the side it knocks the hero back (HITS +1, a short loss
// of control, then a blinking grace); landed on from above it is stomped: the hero bounces, it lies dazed and harmless.
const HOGS = spriteHero(HEDGEHOG_ART), S_HOG = makeStyle({ z: Z.HERO + 0.004, occ: 0 }), S_DAZE = makeStyle({ z: Z.HERO - 0.004, occ: 0 });
const HOG = { x0: 330, x1: 420, y: 320, speed: 16, rest: 1.2, stun: 2.0, hw: 13, top: 24 };
/** knockback and its timings: px/s, s */
const HIT = { vx: 190, vy: 210, lock: 0.3, grace: 1.2, bounce: 0.8 };
/** the frame of tag `tag` at `ms` into its loop @param {any} art @param {string} tag @param {number} ms */
function frameAt(art, tag, ms) {
  const [a, z] = art.tags[tag]; let total = 0;
  for (let i = a; i <= z; i++) total += art.frames[i].dur;
  let t = ms % total, i = a;
  while (t >= art.frames[i].dur && i < z) { t -= art.frames[i].dur; i++; }
  return i;
}
const newHog = () => ({ x: HOG.x0, acc: 0, dir: 1, rest: 0, stun: 0, ms: 0 });
/** one tick of the hedgehog @param {ReturnType<typeof newHog>} h @param {number} dt */
function hogStep(h, dt) {
  if (h.stun > 0) { h.stun = Math.max(0, h.stun - dt); return; }
  if (h.rest > 0) { h.rest = Math.max(0, h.rest - dt); return; }
  h.ms += dt * 1000; h.acc += HOG.speed * dt;
  const n = Math.floor(h.acc); h.acc -= n; h.x += h.dir * n;            // whole px
  if ((h.dir > 0 && h.x >= HOG.x1) || (h.dir < 0 && h.x <= HOG.x0)) { h.x = Math.min(HOG.x1, Math.max(HOG.x0, h.x)); h.dir = -h.dir; h.rest = HOG.rest; }
}
/** what to draw: frame and facing (a resting hedgehog still faces the way it came) @param {ReturnType<typeof newHog>} h */
const hogPose = (h) => ({ x: h.x, f: h.rest > 0 ? -h.dir : h.dir, i: h.stun > 0 || h.rest > 0 ? 0 : frameAt(HEDGEHOG_ART, 'walk', h.ms) });
const PLANK = spriteHero(PLANK_ART);
/** the controller's numbers for a 44 px hero (the default feel is for a 16 px body): apex ≈ 70 px, a running jump ≈ 130 px */
const FEEL = { BODY_W: 12, BODY_H: 32, RUN_MAX: 135, JUMP_SPEED: 355, END_MARGIN: 8 };
const IDLE = createVirtualInput(['left', 'right', 'up', 'down', 'jump']);   // what a replay with nobody at the keys reads

/** checkpoints: the left end of each ground piece after the first (a fall returns to the last one passed) */
const CHECKS = plan.shapes.filter((/** @type {any} */ s) => /^g\d/.test(s.id) && s.shape.box[0] > 0).map((/** @type {any} */ s) => Math.round(s.shape.box[0] * GRID.pxW) + 24);

/** the first standing place at or after column x: [x, y of the ground's top] @param {number} x */
function standAt(x) {
  for (let e = (END >> 3) + 1, tx = Math.max(e, Math.min(GRID.w - 1 - e, x >> 3)); tx < GRID.w - e; tx++)
    for (let ty = 1; ty < GRID.h; ty++) if (GRID.kinds[ty * GRID.w + tx] === 1 && GRID.kinds[(ty - 1) * GRID.w + tx] === 0) return [tx * 8 + 4, ty * 8];
  return [x, GRID.pxH - 8];
}

/**
 * The running game, built fresh on every reset (same seed = the same run again).
 * @param {any} app
 */
function createSim(app, /** @type {any} */ baked) {
  const seed = app.seed, demo = !!app.param('demo', false), [sx, sy] = standAt(B.start[0]), goal = Math.round(0.921 * GRID.pxW);   // the hut's door
  const cam = createCamera({ viewW: W, viewH: H, seed });
  const sim = {
    cam, goal, done: false, stuck: 0, falls: 0, hits: 0, stomps: 0, ticks: 0, age: 0, check: sx,
    hog: newHog(), lock: 0, grace: 0, blink: 0,
    world: /** @type {any} */ (null), ctl: /** @type {any} */ (null), pilot: /** @type {any} */ (null),
    life: /** @type {any} */ (null), wind: /** @type {any} */ (null), warps: /** @type {any[]} */ ([]),
    rides: /** @type {any[]} */ ([]), got: /** @type {number[]} */ ([]), pops: /** @type {number[][]} */ ([]),
    reset() {
      sim.world = createMoverWorld(MAP);
      sim.ctl = createPlatformer(sim.world, sx - 6, sy - 32, { feel: FEEL, onEvent: (/** @type {string} */ type, /** @type {any} */ e) => app.events.emit(type, e) });
      sim.rides = RIDES.map((r) => createRide(sim.world, { path: r.path, w: r.w, h: r.h, speed: r.speed, wait: r.wait }));
      sim.got = ACORNS.map(() => 0); sim.pops = [];
      // the route: up the lift for the high acorns, down over the rock, the ferry over the last gap, to the hut
      const [lift, ferry] = sim.rides;
      sim.hog = newHog(); sim.lock = 0; sim.grace = 0; sim.blink = 0; sim.hits = 0; sim.stomps = 0;
      // first: run at the hedgehog and jump it (a running jump from 56 px out clears it), then the rest of the way
      const overHog = { run: (/** @type {any} */ p, /** @type {any} */ hero) => {
        const d = sim.hog.x - hero.anim.x;
        if (d < -HOG.hw - 10 && hero.grounded) return true;                  // landed past it
        p.input.hold('right');
        if ((hero.grounded && d > 0 && d < 56) || (!hero.grounded && hero.vy < 0)) p.input.hold('jump');
        return false;
      } };
      // off the lift along the high ledge on foot (the walk step would hop the deck's lip and fly over the acorn row)
      // (blocked at the ledge's edge: a short hop, jump held 3 ticks, just enough for the lip)
      let held = 0, hop = 0;
      const walkOn = (/** @type {number} */ x) => ({ run: (/** @type {any} */ p, /** @type {any} */ hero) => {
        p.input.hold('right');
        held = hero.grounded && Math.abs(hero.anim.vx) < 1 ? held + 1 : 0;
        if (held > 3 && hop === 0) hop = 3;
        if (hop > 0) { p.input.hold('jump'); hop--; if (hop === 0) held = 0; }
        return hero.anim.x >= x && hero.grounded;
      } });
      sim.pilot = createPilot(sim.ctl, [overHog, { to: 1320 }, { ride: lift, until: 1 }, walkOn(1450), { wait: 0.3 }, { to: 1790 }, { ride: ferry, until: 1 }, { to: goal }], { onEvent: (/** @type {string} */ type) => { if (type === 'stuck') sim.stuck++; } });
      sim.done = false; sim.stuck = 0; sim.falls = 0; sim.ticks = 0; sim.age = 0; sim.check = sx;
      HERO.reset(sim.ctl.anim.x, sim.ctl.anim.y, 1);
      // ONE wind and ONE manager for everything alive: add blades, hangers, critters, weather here (life.add)
      sim.wind = createWind({ x: S.len(10), gust: S.len(16), seed });
      ENV.areas.length = 0;
      sim.life = createLife({ wind: sim.wind, events: app.events, collider: createCollider({ tilemap: MAP }), view: [W, H], seed, layers: B.stack });
      // the canopy and the far treeline give to the same wind: lifted once from their own layers, rows shifted in whole px
      for (const w of sim.warps) w.remove();
      const air = sim.life.add(createField('wind', { amp: px(3) })), plane = (/** @type {string} */ n) => B.stack.planes.find((p) => p.name === n);
      const near = baked.buffers.near, mid = baked.buffers.mid;
      sim.warps = [
        sim.life.add(createWarp({ layer: near, name: 'near', x: 0, y: 0, w: near.w, h: 96, field: air, axis: 'rows', pin: 'top', amp: px(3), plane: plane('near') })),
        sim.life.add(createWarp({ layer: mid, name: 'mid', x: 0, y: Math.round(mid.h * 0.4), w: mid.w, h: Math.round(mid.h * 0.14), field: air, axis: 'rows', pin: 'bottom', amp: px(2), plane: plane('mid') })),
      ];
      for (const [i, l] of B.lamps.entries()) {
        const plane = B.stack.planes.find((p) => p.name === l.layer);   // a lamp behind the play plane lives in that layer's px
        const { name, color, intensity, soft } = LIGHTS[i];
        sim.life.add(createLamp({ x: l.x, y: l.y, color, intensity, soft, radius: l.radius, model: 'steady', important: i === 0, name, ...(plane ? { plane } : {}) }));
      }
      cam.setScene({ pxW: GRID.pxW, pxH: GRID.pxH });
      cam.snap(sim.ctl.body);                                  // the first view: the frame round the start
    },
    /** One fixed tick. @param {number} dt @param {any} input the keys, or the autopilot's */
    step(dt, input) {
      const { world, ctl, pilot, life, wind } = sim;
      world.update(dt);
      for (const r of sim.rides) r.update(dt);                 // the planks move before the actors
      if (demo) pilot.update(dt);
      hogStep(sim.hog, dt);
      ctl.update(dt, sim.lock > 0 ? IDLE : demo ? pilot.input : input);   // knocked back: the keys do nothing for a moment
      sim.lock = Math.max(0, sim.lock - dt); sim.grace = Math.max(0, sim.grace - dt); sim.blink = Math.max(0, sim.blink - dt);
      { // the hedgehog's body against the hero's
        const h = sim.hog, bd = ctl.body, top = HOG.y - HOG.top;
        if (h.stun <= 0 && bd.x < h.x + HOG.hw && bd.x + bd.w > h.x - HOG.hw && bd.y < HOG.y && bd.y + bd.h > top) {
          if (ctl.vy > 0 && bd.y + bd.h <= top + 10) {                     // from above: a stomp
            ctl.vy = -FEEL.JUMP_SPEED * HIT.bounce; h.stun = HOG.stun; sim.grace = Math.max(sim.grace, 0.25); sim.stomps++;
            sim.pops.push([h.x, top, 0]); app.events.emit('stomp', { x: h.x });
          } else if (sim.grace <= 0) {                                       // from the side: a hit
            const away = Math.sign(ctl.anim.x - h.x) || -h.dir;
            ctl.vx = away * HIT.vx; ctl.vy = -HIT.vy; sim.lock = HIT.lock; sim.grace = sim.blink = HIT.grace; sim.hits++; sim.pops.push([(ctl.anim.x + h.x) >> 1, HOG.y - 14, 0]);
            app.events.emit('hit', { x: h.x });
          }
        }
      }
      if (ctl.body.y > GRID.pxH + px(40)) {                     // fell: back to the last checkpoint, counted
        const [cx, cy] = standAt(sim.check); ctl.place(cx - 6, cy - 32);
        sim.falls++; app.events.emit('fall', {}); HERO.reset(ctl.anim.x, ctl.anim.y, 1); cam.snap(ctl.body);
      }
      if (ctl.anim.grounded && !sim.done) for (const c of CHECKS) if (ctl.anim.x >= c && sim.check < c) sim.check = c;
      if (!sim.done) sim.ticks++;
      sim.age++;                                               // never held: what the hedgehog walks by
      // acorns: picked when they overlap the body
      const bx = ctl.anim.x, by = ctl.anim.y;
      ACORNS.forEach(([ax, ay], i) => {
        if (!sim.got[i] && Math.abs(ax - bx) < 11 && ay > by - 38 && ay < by + 4) { sim.got[i] = 1; sim.pops.push([ax, ay, 0]); app.events.emit('pickup', { i }); }
      });
      for (const p of sim.pops) p[2]++;
      sim.pops = sim.pops.filter((p) => p[2] < 24);
      if (ctl.anim.x >= goal - 6 && !sim.done) { sim.done = true; app.events.emit('home', {}); }
      HERO.update(dt, ctl.anim);                  // the figure reads the controller; it never moves it
      life.actor(ctl.body, ctl.anim.vx, ctl.anim.vy);          // the hero parts and bumps things this tick
      life.update(dt, cam);
      cam.update(dt, ctl.body);
    },
  };
  sim.reset();
  return sim;
}

// ---- 3. The scene and the app -----------------------------------------------------------------------------------
/** the life counts of the running scene (round.mjs reads __px.life) */
let lifeStats = () => /** @type {any} */ (null);

/** @param {any} app */
function level(app) {
  const baked = bakeScene({ grid: GRID, layers: B.stack.layers, stages: [...FOREST.stages, ground, ...ART.stages], view: [W, H], size: B.size, seed: B.seed });
  const sim = createSim(app, baked);
  lifeStats = () => sim.life.stats;
  // ---- sound: the engine's synth only (no files). Every sound is a fact the game already emits.
  const au = app.audio, ev = app.events;
  au.setVolume('music', 0.42); au.setVolume('ambience', 0.5);
  ev.on('jump', (/** @type {any} */ e) => au.play('jump', { x: e.x, y: e.y, gain: 0.55 }));
  ev.on('land', (/** @type {any} */ e) => au.play(e.hard ? 'land_hard' : 'land', { x: e.x, y: e.y, gain: e.hard ? 0.8 : 0.45 }));
  ev.on('pickup', () => {                                     // the chime climbs with the count: a run of acorns is a scale
    const n = sim.got.reduce((a, b) => a + b, 0);
    au.play('pickup', { gain: 0.6, pitch: Math.pow(2, Math.min(n - 1, 12) / 12) });
  });
  ev.on('hit', (/** @type {any} */ e) => { au.play('hurt', { x: e.x, y: HOG.y, gain: 0.9 }); au.play('growl', { x: e.x, y: HOG.y, gain: 0.35, pitch: 1.8 }); });
  ev.on('stomp', (/** @type {any} */ e) => { au.play('hit', { x: e.x, y: HOG.y, gain: 0.7, pitch: 1.3 }); au.play('jump', { x: e.x, y: HOG.y, gain: 0.5, pitch: 1.5 }); });
  ev.on('fall', () => au.play('whoosh', { gain: 0.7, pitch: 0.7 }));
  ev.on('home', () => {                                       // a short jingle on the bell, under it the pluck
    ['G4', 'B4', 'D5', 'G5'].forEach((n, i) => au.note('bell', n, { delay: i * 0.14, gain: 0.5 }));
    au.note('pluck', 'G3', { delay: 0.56, gain: 0.5, len: 0.6 });
  });
  // footsteps from the run cycle's contact frames (each foot down), never from a timer
  const RUN0 = HERO_ART.tags.run[0], CONTACT = [RUN0, RUN0 + 3];
  let lastFrame = -1;
  // music: a calm loop in G major, 84 bpm, 4 bars (11.4 s): bass on the roots, a pluck on chord tones, a soft pad
  const seq = createSequencer({ bpm: 84, stepsPerBeat: 2, tracks: [
    { voice: 'bass', steps: ['G2', null, null, null, 'D2', null, null, null, 'E2', null, null, null, 'C2', null, 'D2', null], len: 3, gain: 0.55 },
    { voice: 'pluck', steps: 'x.xx.x.x x.xx.x.x x.xx.x.x x.x.xx.x', gain: 0.32,
      notes: ['G4', 'B4', 'D5', 'B4', 'G4', 'A4', 'D4', 'F#4', 'A4', 'F#4', 'D4', 'E4', 'E4', 'G4', 'B4', 'G4', 'E4', 'D4', 'C4', 'E4', 'G4', 'E4', 'D4', 'F#4'] },
    { voice: 'pad', steps: ['G3', null, null, null, null, null, null, null, 'E3', null, null, null, 'C3', null, null, null], len: 6, gain: 0.22 },
  ] });
  let clock = 0, wind = /** @type {any} */ (null), birdAt = 2.5, birdRng = B.seed * 9301 + 49297;
  const rnd = () => ((birdRng = (birdRng * 9301 + 49297) % 233280) / 233280);
  /** one tick of sound: music, the wind bed, birds, steps @param {number} dt */
  function sound(dt) {
    clock += dt;
    seq.update(clock, au);
    if (!wind) wind = au.loop('wind', { gain: 0.35 });          // pending until the first key or tap
    if (clock >= birdAt) {                                     // a bird somewhere in the canopy: two or three quick high notes
      const x = sim.cam.x + 80 + rnd() * 480, base = 76 + Math.floor(rnd() * 8), k = 2 + (rnd() < 0.4 ? 1 : 0);
      for (let i = 0; i < k; i++) au.note('pluck', base + (i % 2 ? 3 : 0), { delay: i * 0.09, gain: 0.08, len: 0.08 });
      birdAt = clock + 2.5 + rnd() * 4.5; void x;
    }
    const A = sim.ctl.anim, f = HERO.frame();
    if (f !== lastFrame && A.grounded && CONTACT.includes(f)) au.play('step', { x: A.x, y: A.y, gain: 0.3, pitch: f === CONTACT[0] ? 1 : 1.12 });
    lastFrame = f;
  }
  return {
    camera: sim.cam,
    enter() {
      app.renderer.setEnvironment(ENV);
      app.renderer.preloadPalette('plan');
      app.setLayers(baked);                                    // the whole result: per-stage bake times in node-run.mjs
    },
    update(/** @type {number} */ dt) {
      if (/** @type {any} */ (globalThis).__forestWaiting) return;   // a touch device before its first tap: the clock waits
      if (sim.done && app.input.pressed('jump')) { sim.reset(); return; }
      sim.step(dt, app.input);
      sound(dt);
    },
    drawUi(/** @type {any} */ ui) {
      const sec = (sim.ticks * STEP).toFixed(1), F = scaleFont(font.FONT_UI, 1), FB = scaleFont(font.FONT_BOLD, 2);
      const ink = UI.ink, shade = UI.shade;
      const got = sim.got.reduce((a, b) => a + b, 0);
      font.draw(ui, `TIME ${sec}  FALLS ${sim.falls}  HITS ${sim.hits}`, 8, 8, { font: F, color: ink, shadow: shade });
      font.draw(ui, `ACORNS ${got}/${ACORNS.length}`, W - 8, 8, { font: F, color: UI.gold, shadow: shade, align: 'right' });
      if (sim.done) {
        font.draw(ui, 'HOME AT LAST', W >> 1, (H >> 1) - 28, { font: FB, color: UI.warm, shadow: shade, align: 'center' });
        font.draw(ui, `${sec} s  ·  ${got}/${ACORNS.length} acorns  ·  ${sim.falls} falls  ·  ${sim.hits} hits`, W >> 1, (H >> 1) - 2, { font: F, color: ink, shadow: shade, align: 'center' });
        font.draw(ui, 'JUMP TO PLAY AGAIN', W >> 1, (H >> 1) + 12, { font: F, color: ink, shadow: shade, align: 'center' });
      } else if (sim.ticks < 240) {
        const touch = globalThis.matchMedia?.('(pointer: coarse)').matches;
        font.draw(ui, touch ? 'BUTTONS: LEFT / RIGHT MOVE   JUMP JUMPS' : 'ARROWS / WASD MOVE   SPACE / Z JUMP', W >> 1, H - 20, { font: F, color: ink, shadow: shade, align: 'center' });
      }
    },
    time(/** @type {number} */ t) {                             // a still or a clip: the state at scene time t, replayed
      sim.reset();
      for (let i = 0, n = Math.round(t / STEP); i < n; i++) sim.step(STEP, IDLE);
    },
    render(/** @type {any} */ r) {
      const b = r.batch, t = sim.ticks;
      // the planks (art/plank.aseprite: tag ferry 48 px, lift 40 px), each hung from the canopy on two ropes
      sim.rides.forEach((d, i) => {
        const x = Math.round(d.x), y = Math.round(d.y), R = RIDES[i], w = R.w;
        b.style(S_ROPE); b.rect(x + 3, 0, 1, y, 0xa08458); b.rect(x + w - 4, 0, 1, y, 0xa08458);
        b.style(S_DECK); PLANK.blit(b, PLANK_ART.tags[R.name][0], x + (PLANK_ART.w >> 1), y + PLANK_ART.h, 1);
      });
      // acorns: a 2 px bob in held steps, each at its own phase
      b.style(S_ACORN);
      ACORNS.forEach(([ax, ay], i) => {
        if (sim.got[i]) return;
        const yy = ay + [0, 1, 2, 1][((t >> 4) + i) & 3];
        b.ellipse(ax + 0.5, yy + 1.5, 3.5, 4, 0, ACORN[3]);        // the nut
        b.rect(ax - 3, yy - 3, 7, 3, ACORN[1]); b.rect(ax - 2, yy - 4, 5, 1, ACORN[1]);   // the cap
        b.rect(ax, yy - 6, 1, 2, ACORN[0]);                       // the stem
        b.rect(ax - 2, yy + 1, 1, 2, ACORN[4]);                   // a glint on the lit side
      });
      // a pickup: four bright px fly out and fade by stepping down the ramp (no alpha)
      for (const [px0, py0, k] of sim.pops) {
        const d = 2 + (k >> 2), c = ACORN[4 - Math.min(3, k >> 3)];
        b.rect(px0 - d, py0 - d, 2, 2, c); b.rect(px0 + d, py0 - d, 2, 2, c); b.rect(px0 - d, py0 + d - 4, 2, 2, c); b.rect(px0 + d, py0 + d - 4, 2, 2, c);
      }
      sim.life.draw(r.batch, 0, r.camera);                     // kits behind the hero
      { const h = hogPose(sim.hog); b.style(S_HOG); HOGS.blit(b, h.i, h.x, HOG.y, h.f); }
      if (sim.hog.stun > 0) {                                  // dazed: three stars circling over it, one place per 8 ticks
        b.style(S_DAZE); const k = sim.age >> 3, top = HOG.y - HEDGEHOG_ART.h - 6;
        for (let j = 0; j < 3; j++) { const q = (k + j * 2) % 6, dx = [-8, -3, 3, 8, 3, -3][q], dy = [0, -2, -2, 0, 2, 2][q]; b.rect(sim.hog.x + dx - 1, top + dy - 1, 2, 2, UI.gold); }
      }
      if (!(sim.blink > 0 && (sim.age >> 2) & 1)) HERO.draw(r);   // hit: blink in whole frames (no alpha)
      sim.life.draw(r.batch, 1);                               // kits in front
      sim.life.drawFx(r.fx);
      sim.life.lights(r);                                      // the lamps (the nearest ten lit a frame)
      sim.life.areas(ENV);                                     // their spill on the planes behind
    },
    // __px.state() merges inspect(): what node-run.mjs --trace prints and what a test asserts
    inspect() {
      const A = sim.ctl.anim;
      return { x: Math.round(A.x), y: Math.round(A.y), vx: Math.round(A.vx), vy: Math.round(A.vy), grounded: !!A.grounded, state: A.state, pose: HERO.states.state,
        camX: Math.round(sim.cam.x), camRaw: sim.cam.x, camY: sim.cam.y, heroFrame: HERO.frame(), heroFacing: HERO.facing, hogX: sim.hog.x, hogFrame: hogPose(sim.hog).i, hogFacing: hogPose(sim.hog).f, hogStun: +sim.hog.stun.toFixed(2), hits: sim.hits, stomps: sim.stomps, lock: +sim.lock.toFixed(2), goal: sim.goal, picked: sim.got.reduce((a, b) => a + b, 0), pilot: sim.pilot.report(), inset: END, done: sim.done, stuck: sim.stuck, warnings: [...B.warnings, ...sim.life.warnings], lamps: B.lamps.length, regions: B.regions.length, life: { ...sim.life.stats } };
    },
    // role 'hero' turns the face test of the lit-frame check on; state: the checks over a clip are per state
    boxes() { const A = sim.ctl.anim; const h = hogPose(sim.hog);
      return [{ name: 'hero', role: 'hero', state: HERO.states.state, x: A.x - px(8), y: A.y - HERO_H - 2, w: px(16), h: HERO_H + 2 },
        { name: 'hedgehog', state: h.i ? 'walk' : 'rest', x: h.x - (HEDGEHOG_ART.w >> 1), y: HOG.y - HEDGEHOG_ART.h, w: HEDGEHOG_ART.w, h: HEDGEHOG_ART.h }]; },
  };
}

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('view'));
const app = await createApp({ canvas, width: W, height: H, seed: B.seed, scenes: { level }, initial: 'level',
  input: { preset: 'platformer' }, rendererOptions: { depth: B.stack.depth }, audio: { manifest: {}, storageKey: 'game.audio' } });
const page = /** @type {any} */ (globalThis).__px;
if (page) { page.life = () => lifeStats(); page.lights = () => LIGHTS; }   // the kits and the lights, for the checks
app.start();
canvas.focus();
// M: sound on / off (kept in localStorage by the audio's storageKey)
const snd = document.getElementById('snd');
const toggleSound = () => { app.audio.setMuted(!app.audio.muted); snd?.classList.toggle('off', app.audio.muted); };
snd?.classList.toggle('off', app.audio.muted);
snd?.addEventListener('click', (e) => { e.stopPropagation(); toggleSound(); canvas.focus(); });
addEventListener('keydown', (e) => { if (e.key === 'm' || e.key === 'M') toggleSound(); });
