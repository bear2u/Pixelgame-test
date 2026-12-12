// @ts-check
// The forest: bake stages for the planes the plan leaves empty (far ridges, mid treeline, near trees and canopy, the
// play plane's trunks, the fore bushes). Everything is painted in its own layer's px (ctx.toLayer for world anchors),
// as unlit mid-tone albedo with normals; the engine's key and haze do the light. Seeded, no Math.random.
import { rampFrom, Plate, planeTones, ridgeline, crownBand, treeTrunk, crownMass, hash2, shapeRect, shapePoly, formBevel, formPlane, patternOf, paintSurface } from './engine/pixelcore.js';

// hue-shifted ramps, dark → light: darks lean to violet, lights to yellow (BRIEF.md §3)
export const LEAF = rampFrom([0x1c2230, 0x2a4038, 0x3e5e3a, 0x5e7e40, 0x8ea24e, 0xc4c46a], 6);
export const BARK = rampFrom([0x241a26, 0x3e2c30, 0x5e4436, 0x80603e, 0xa8865a], 5);
export const MOUNT = rampFrom([0x46506e, 0x62708e, 0x8292aa, 0xa8b4c4, 0xd0d6da], 5);
export const BUSH = rampFrom([0x161a26, 0x22322e, 0x34503a, 0x4e6c3e], 4);
export const HAZE = 0xb4c4bc;
export const WOOD = rampFrom([0x2e2026, 0x523a34, 0x7a5a44, 0xa07c56, 0xc8a670], 5);
export const ROOF = rampFrom([0x2c1c28, 0x4e2c30, 0x7a4234, 0xa4603e, 0xcc8a52], 5);

/** @param {number} a @param {number} b @param {number} t */
const lerp = (a, b, t) => a + (b - a) * t;

/**
 * @param {{ planes: any[], ground: number, worldW: number, seed: number }} o
 *   planes: the stack's planes (z, detail per name) · ground: the play plane's ground top y · worldW: scene px wide
 * @returns {{ stages: import('./engine/world/bake.js').StageDef[], tones: number[] }}
 */
export function forestStages(o) {
  const P = Object.fromEntries(o.planes.map((p) => [p.name, p]));
  const farT = planeTones(MOUNT, P.far.z, HAZE, 3, { from: 0.1, to: 0.95, minDL: 0.02 });
  const midT = planeTones(LEAF, P.mid.z, HAZE, 3, { from: 0.15, to: 0.7 });
  const midBark = planeTones(BARK, P.mid.z, HAZE, 2, { from: 0.2, to: 0.6 });
  const midR = planeTones(LEAF, P.mid.z + 0.03, HAZE, 5, { from: 0.1, to: 0.85 });   // the wood under the treeline, a ramp of its own

  /** @type {import('./engine/world/bake.js').StageDef} far ridges: two ranges, the back one paler */
  const far = { name: 'forest:far', paint(ctx) {
    const L = ctx.layers.far, Pl = new Plate(L.w, L.h);
    ridgeline(Pl, { base: 0.44, amp: 0.2, tone: Math.min(2, farT.length), lit: farT.length, dark: 1, lightX: -1, freq: 0.005, ridge: 0.6, seed: o.seed + 1 });
    Pl.flush(L.brush({ z: P.far.z, occ: 0, emis: 0, mat: null }), farT);
  } };

  /** @type {import('./engine/world/bake.js').StageDef} mid: a treeline standing on its own hills, a few far trunks */
  const mid = { name: 'forest:mid', paint(ctx) {
    const L = ctx.layers.mid, Pl = new Plate(L.w, L.h);
    crownBand(Pl, { edge: Math.round(L.h * 0.5), depth: Math.round(L.h * 0.1), up: true, size: 20, gaps: 0.15, lightX: -1,
      tones: { under: 1, body: 2, cap: 3 }, seed: o.seed + 2 });
    Pl.flush(L.brush({ z: P.mid.z, occ: 0, emis: 0, mat: null }), midT);
    // the wood under the treeline: crowns stacked down the slope, each a step apart, so the band is masses, not one fill
    L.brush({ z: P.mid.z - 0.01, occ: 0, emis: 0, mat: null });
    for (let x = 10, i = 0; x < L.w + 30; x += 18 + Math.round(hash2(i, 7, o.seed) * 18), i++) {
      const y = Math.round(L.h * (0.6 + hash2(i, 8, o.seed) * 0.3));
      crownMass(L, { x, y, rx: 24 + Math.round(hash2(i, 9, o.seed) * 14), ry: 16, ramp: midR, body: 1 + (i % 2), clumps: 3, gaps: 0.05, seed: o.seed + 90 + i });
    }
  } };

  /** @type {import('./engine/world/bake.js').StageDef} near: tall trunks into a hanging canopy */
  const near = { name: 'forest:near', paint(ctx) {
    const L = ctx.layers.near, z = P.near.z;
    L.brush({ z, occ: 0, emis: 0, mat: null });
    const foot = Math.round(L.h * 0.93);
    for (let x = 60, i = 0; x < L.w; x += 150 + Math.round(hash2(i, 1, o.seed) * 130), i++) {
      const w = 10 + Math.round(hash2(i, 2, o.seed) * 8), lean = Math.round((hash2(i, 3, o.seed) - 0.5) * 16);
      const t = treeTrunk(L, { x, y: foot, h: foot + 10, w, lean, flare: w * 0.5, limbs: 2 + (i % 2), reach: 0.18, ramp: BARK, body: 1, seed: o.seed + 30 + i, detail: P.near.detail });
      for (let k = 0; k < t.tips.length; k += 2) crownMass(L, { x: t.tips[k], y: t.tips[k + 1], rx: 22 + (k % 3) * 6, ry: 13, ramp: LEAF, body: 2, clumps: 3, gaps: 0.3, seed: o.seed + 60 + i * 7 + k });
    }
    // the canopy roof: big lobed crowns hanging from the top edge, broken so the sky shows between
    for (let x = -20, i = 0; x < L.w + 40; x += 70 + Math.round(hash2(i, 4, o.seed) * 60), i++) {
      const ry = 26 + Math.round(hash2(i, 5, o.seed) * 22);
      crownMass(L, { x, y: Math.round(ry * 0.35), rx: 50 + Math.round(hash2(i, 6, o.seed) * 30), ry, ramp: LEAF, body: 2, clumps: 5, gaps: 0.25, droop: 0.35, seed: o.seed + 200 + i });
    }
  } };

  /** @type {import('./engine/world/bake.js').StageDef} play: a few big trunks behind the hero, rooted on the ground */
  const play = { name: 'forest:play', paint(ctx) {
    const L = ctx.layers.surface;
    L.brush({ z: 0.5, occ: 0, emis: 0, mat: null });
    const xs = [256, 1010, 1720, 2120];
    xs.forEach((wx, i) => {
      const [x] = ctx.toLayer('surface', wx, o.ground), w = 16 + (i % 2) * 6;
      const t = treeTrunk(L, { x, y: o.ground + 2, h: o.ground + 20, w, lean: (i % 2 ? 6 : -5), flare: w * 0.7, flareH: w * 1.4, knees: 2, limbs: 2, reach: 0.2, ramp: BARK, body: 2, seed: o.seed + 400 + i });
      for (let k = 0; k < t.tips.length; k += 2) crownMass(L, { x: t.tips[k], y: t.tips[k + 1], rx: 26, ry: 15, ramp: LEAF, body: 3, clumps: 3, gaps: 0.25, seed: o.seed + 420 + i * 5 + k });
      crownMass(L, { x: t.top[0], y: Math.max(8, t.top[1]), rx: 60, ry: 30, ramp: LEAF, body: 3, clumps: 5, gaps: 0.2, droop: 0.3, seed: o.seed + 450 + i });
    });
  } };

  /** @type {import('./engine/world/bake.js').StageDef} the hut at the end: board walls, a shingled roof, a dark door */
  const hut = { name: 'forest:hut', paint(ctx) {
    const L = ctx.layers.surface, W = o.worldW, g = o.ground;
    const x0 = Math.round(0.89 * W), w = 160, y0 = g - 72;
    const wall = shapeRect(x0, y0, w, 72);
    paintSurface(L, wall, formBevel(wall, { width: 2 }), { ramp: WOOD, body: 2, pattern: patternOf('boards', { cell: 6, seed: o.seed + 700 }), wear: 0.3, occ: 255, seed: o.seed + 701 }, { z: 0.5 });
    const roof = shapePoly([[x0 - 20, y0 + 2], [x0 + w / 2, y0 - 46], [x0 + w + 20, y0 + 2]]);
    paintSurface(L, roof, formPlane({ pitch: 40 }), { ramp: ROOF, body: 2, pattern: patternOf('courses', { cell: [10, 5], seed: o.seed + 702 }), wear: 0.2, occ: 255, seed: o.seed + 703 }, { z: 0.49 });
    const door = shapeRect(x0 + 70, g - 40, 22, 40);
    paintSurface(L, door, formBevel(door, { width: 2, profile: 'groove' }), { ramp: WOOD, body: 1, pattern: patternOf('boards', { cell: 5, seed: o.seed + 704 }), occ: 255, seed: o.seed + 705 }, { z: 0.48 });
  } };

  /** @type {import('./engine/world/bake.js').StageDef} fore: low dark bushes at the frame's foot, sparse */
  const fore = { name: 'forest:fore', paint(ctx) {
    const L = ctx.layers.fore;
    L.brush({ z: 0.22, occ: 0, emis: 0, mat: null });
    const xs = [20, 560, 1180, 1600, 2010, 2540];
    xs.forEach((wx, i) => {
      const [x] = ctx.toLayer('fore', wx, 0);
      crownMass(L, { x, y: L.h + 4, rx: 46 + (i % 3) * 12, ry: 22 + (i % 2) * 8, ramp: BUSH, body: 1, clumps: 4, gaps: 0.2, droop: 0, seed: o.seed + 600 + i });
    });
  } };

  return { stages: [far, mid, near, play, hut, fore], tones: [...farT, ...midT, ...midBark, ...midR] };
}

export { lerp };
