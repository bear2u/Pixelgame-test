// @ts-check
// Scenery: bake stages for the planes the plan leaves empty. This one is a MEADOW (the example game): far hills,
// a hedge line on its own rise, a few round trees, the goal flag, low bushes in front. REPLACE it for another world,
// keeping the shape of the export: scenery(o) -> { stages, tones, ramps, life? }.
//   stages  pixelcore StageDefs, each painting unlit mid-tone albedo with normals in its OWN layer's px
//           (ctx.toLayer for world anchors); the engine's key and haze do the light. Seeded, never Math.random.
//   tones   every colour a stage paints that is not a ramp below (planeTones output): they go into the palette
//   ramps   the ramps the stages paint with (the palette adds their lit mixes)
//   life    optional (life, baked) => void: add movers (warps, critters) to the game's one life manager
// Ramps are hue-shifted, dark → light: darks lean to violet / blue, lights to yellow.
import { rampFrom, Plate, planeTones, ridgeline, crownBand, treeTrunk, crownMass, hash2, shapeRect, shapePoly, formBevel, formPlane, patternOf, paintSurface } from './engine/pixelcore.js';

export const HILL = rampFrom([0x46607a, 0x5e7e8c, 0x7e9e9c, 0xa6c0b0, 0xd2e0c8], 5);
export const LEAF = rampFrom([0x1c2834, 0x284638, 0x3e663c, 0x5e8a44, 0x8eb052, 0xc6d070], 6);
export const BARK = rampFrom([0x281c26, 0x423036, 0x644838, 0x88663e, 0xae8c5a], 5);
export const BUSH = rampFrom([0x142028, 0x1e342e, 0x2e5036, 0x466c3c], 4);
export const FLAG = rampFrom([0x4a1a26, 0x8c2c2e, 0xd0503a, 0xf08a50, 0xffc68a], 5);
const HAZE = 0xbcd4d8;
/** flower heads: few, small, warm against the green (2 px clusters, never lone px) */
const BLOOM = [0xf4d36a, 0xe8789a, 0xf2ece0];

/**
 * @param {{ planes: any[], worldW: number, worldH: number, seed: number, level?: any, groundAt?: (x: number) => number }} o
 */
export function scenery(o) {
  const P = Object.fromEntries(o.planes.map((p) => [p.name, p]));
  const farT = planeTones(HILL, P.far.z, HAZE, 3, { from: 0.1, to: 0.9, minDL: 0.02 });
  const midT = planeTones(LEAF, P.mid.z, HAZE, 3, { from: 0.2, to: 0.8 });
  const midR = planeTones(LEAF, P.mid.z + 0.03, HAZE, 4, { from: 0.15, to: 0.85 });
  const goalX = o.level ? Math.round(o.level.goal <= 1 ? o.level.goal * o.worldW : o.level.goal) : Math.round(o.worldW * 0.95);

  /** @type {any} far: two ranges of soft round hills */
  const far = { name: 'scenery:far', paint(/** @type {any} */ ctx) {
    const L = ctx.layers.far, Pl = new Plate(L.w, L.h);
    ridgeline(Pl, { base: 0.5, amp: 0.14, tone: Math.min(2, farT.length), lit: farT.length, dark: 1, lightX: -1, freq: 0.004, ridge: 0.15, seed: o.seed + 1 });
    Pl.flush(L.brush({ z: P.far.z, occ: 0, emis: 0, mat: null }), farT);
  } };

  /** @type {any} mid: a hedge line on its rise, round crowns stacked down the slope */
  const mid = { name: 'scenery:mid', paint(/** @type {any} */ ctx) {
    const L = ctx.layers.mid, Pl = new Plate(L.w, L.h);
    crownBand(Pl, { edge: Math.round(L.h * 0.56), depth: Math.round(L.h * 0.08), up: true, size: 16, gaps: 0.25, lightX: -1,
      tones: { under: 1, body: 2, cap: 3 }, seed: o.seed + 2 });
    Pl.flush(L.brush({ z: P.mid.z, occ: 0, emis: 0, mat: null }), midT);
    L.brush({ z: P.mid.z - 0.01, occ: 0, emis: 0, mat: null });
    for (let x = 14, i = 0; x < L.w + 30; x += 26 + Math.round(hash2(i, 7, o.seed) * 30), i++) {
      const y = Math.round(L.h * (0.66 + hash2(i, 8, o.seed) * 0.22));
      crownMass(L, { x, y, rx: 18 + Math.round(hash2(i, 9, o.seed) * 12), ry: 12, ramp: midR, body: 1 + (i % 2), clumps: 3, gaps: 0.05, seed: o.seed + 90 + i });
    }
  } };

  /** @type {any} near: a few round trees standing apart, the meadow open between them */
  const near = { name: 'scenery:near', paint(/** @type {any} */ ctx) {
    const L = ctx.layers.near, z = P.near.z;
    L.brush({ z, occ: 0, emis: 0, mat: null });
    const foot = Math.round(L.h * 0.93);
    for (let x = 120, i = 0; x < L.w; x += 260 + Math.round(hash2(i, 1, o.seed) * 160), i++) {
      const w = 8 + Math.round(hash2(i, 2, o.seed) * 4), h = 70 + Math.round(hash2(i, 3, o.seed) * 40);
      const t = treeTrunk(L, { x, y: foot, h, w, lean: Math.round((hash2(i, 4, o.seed) - 0.5) * 8), flare: w * 0.5, limbs: 2, reach: 0.25, ramp: BARK, body: 1, seed: o.seed + 30 + i, detail: P.near.detail });
      crownMass(L, { x: t.top[0], y: t.top[1] - 6, rx: 44 + (i % 3) * 8, ry: 34, ramp: LEAF, body: 2, clumps: 5, gaps: 0.12, droop: 0.15, seed: o.seed + 60 + i });
    }
  } };

  /** @type {any} play: flowers along the grass and the goal flag */
  const play = { name: 'scenery:play', paint(/** @type {any} */ ctx) {
    const L = ctx.layers.surface, g = o.groundAt ?? (() => Math.round(o.worldH * 0.8889));
    L.brush({ z: 0.5, occ: 0, emis: 0, mat: null });
    for (let wx = 30, i = 0; wx < o.worldW - 20; wx += 22 + Math.round(hash2(i, 11, o.seed) * 40), i++) {
      const gy = g(wx); if (gy >= o.worldH - 8) continue;           // over a gap: none
      const [x, y] = ctx.toLayer('surface', wx, gy), c = BLOOM[i % BLOOM.length];
      L.put(x, y - 3, LEAF[2]); L.put(x, y - 2, LEAF[2]); L.put(x, y - 1, LEAF[3]);    // the stalk
      L.put(x - 1, y - 5, c); L.put(x, y - 5, c); L.put(x - 1, y - 4, c); L.put(x, y - 4, c);   // a 2x2 head
    }
    // the goal: a pole and a pennant, cut against the sky
    const gy = g(goalX), [x, y] = ctx.toLayer('surface', goalX, gy);
    const pole = shapeRect(x, y - 64, 3, 64);
    paintSurface(L, pole, formBevel(pole, { width: 1 }), { ramp: BARK, body: 2, occ: 255, seed: o.seed + 700 }, { z: 0.48 });
    const flag = shapePoly([[x + 3, y - 63], [x + 31, y - 55], [x + 3, y - 46]]);
    paintSurface(L, flag, formPlane({ pitch: 10 }), { ramp: FLAG, body: 2, pattern: patternOf('courses', { cell: [8, 3], seed: o.seed + 702 }), occ: 255, seed: o.seed + 703 }, { z: 0.47 });
  } };

  /** @type {any} fore: low dark bushes at the frame's foot, sparse */
  const fore = { name: 'scenery:fore', paint(/** @type {any} */ ctx) {
    const L = ctx.layers.fore;
    L.brush({ z: 0.22, occ: 0, emis: 0, mat: null });
    for (let wx = 40, i = 0; wx < o.worldW + 200; wx += 420 + Math.round(hash2(i, 12, o.seed) * 200), i++) {
      const [x] = ctx.toLayer('fore', wx, 0);
      crownMass(L, { x, y: L.h + 6, rx: 40 + (i % 3) * 10, ry: 20 + (i % 2) * 6, ramp: BUSH, body: 1, clumps: 4, gaps: 0.2, droop: 0, seed: o.seed + 600 + i });
    }
  } };

  return { stages: [far, mid, near, play, fore], tones: [...farT, ...midT, ...midR, ...BLOOM], ramps: [HILL, LEAF, BARK, BUSH, FLAG] };
}
