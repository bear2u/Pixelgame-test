// @ts-check
// pixel-game actors: the parts every small platformer needs, drawn on pixelcore's batch.
//   spriteFigure  a sprite sheet from pixel-asset (to_js.py: { w, h, colors, tags, anchor, frames[{ dur, runs }] })
//                 drawn run by run, px for px, mirrored for facing -1, its frame picked from the tag and the clock
//   createPatrol  an enemy that walks between x0 and x1 in WHOLE px, rests at each end, can be stunned
//   touch         one enemy against the hero's body: 'stomp' (falling onto its top), 'hit' (from the side), or null
//   paletteNearest the palette colour nearest to a colour: the HUD is drawn after the snap, so it picks from it
// No Math.random, no timers: everything is a function of the fixed tick, so the same seed replays the same run.

/** the frame of tag `tag` at `ms` into its loop (frame durations as set in Aseprite / the sheet JSON)
 * @param {any} art @param {string} tag @param {number} ms */
export function frameAt(art, tag, ms) {
  const [a, z] = art.tags[tag] ?? [0, art.frames.length - 1];
  let total = 0;
  for (let i = a; i <= z; i++) total += art.frames[i].dur;
  let t = ms % total, i = a;
  while (t >= art.frames[i].dur && i < z) { t -= art.frames[i].dur; i++; }
  return i;
}

/** draw frame i of `art` with its bottom-centre at (ax, ay), mirrored when f < 0. Whole px only.
 * The sheet's own facing (anchor.facing, default right) is the f > 0 direction.
 * @param {any} b the batch @param {any} art @param {number} i @param {number} ax @param {number} ay @param {number} f */
export function blit(b, art, i, ax, ay, f) {
  const R = art.frames[i].runs, top = ay - art.h, hw = art.w >> 1;
  const flip = (art.anchor?.facing === 'left') ? f > 0 : f < 0;
  for (let k = 0; k < R.length; k += 4) {
    const rx = R[k], n = R[k + 2];
    b.rect(flip ? ax + hw - rx - n : ax - hw + rx, top + R[k + 1], n, 1, art.colors[R[k + 3]]);
  }
}

/** the opaque box of a sheet over all its frames, from the bottom-centre: { left, right, top } in px
 * @param {any} art */
export function opaqueBox(art) {
  let x0 = art.w, x1 = 0, y0 = art.h;
  for (const f of art.frames) for (let k = 0; k < f.runs.length; k += 4) {
    x0 = Math.min(x0, f.runs[k]); x1 = Math.max(x1, f.runs[k] + f.runs[k + 2]); y0 = Math.min(y0, f.runs[k + 1]);
  }
  const hw = art.w >> 1;
  return { left: hw - x0, right: x1 - hw, top: art.h - y0 };
}

/**
 * A figure that follows a controller's anim ({ x, y, vx, vy, grounded, state, facing }).
 * Tags: the anim's state when the sheet has it (run, walk, idle, jump, fall), else idle on the ground, jump / fall in the air.
 * @param {any} art @param {{ pace?: (s: string, A: any) => number }} [o] pace: the cycle's speed factor per state
 */
export function spriteFigure(art, o = {}) {
  let state = Object.keys(art.tags)[0], ms = 0, x = 0, y = 0, facing = 1;
  const pick = (/** @type {any} */ A) => art.tags[A.state] ? A.state
    : A.grounded ? (art.tags.idle ? 'idle' : Object.keys(art.tags)[0])
    : (A.vy < 0 && art.tags.jump ? 'jump' : art.tags.fall ? 'fall' : art.tags.jump ? 'jump' : state);
  return {
    art,
    get state() { return state; },
    get facing() { return facing; },
    get x() { return x; },
    get y() { return y; },
    reset(/** @type {number} */ nx, /** @type {number} */ ny, f = 1) { x = nx; y = ny; facing = f; state = Object.keys(art.tags)[0]; ms = 0; },
    /** @param {number} dt @param {any} A */
    update(dt, A) {
      const s = pick(A), pace = o.pace ? o.pace(s, A) : 1;
      if (s !== state) { state = s; ms = 0; } else ms += dt * 1000 * pace;
      x = A.x; y = A.y; facing = A.facing < 0 ? -1 : 1;
    },
    frame() { return frameAt(art, state, ms); },
    /** @param {any} b */
    draw(b) { blit(b, art, this.frame(), Math.round(x), Math.round(y), facing); },
  };
}

/**
 * An enemy that patrols x0..x1 on the ground line y (its feet), whole px per tick, resting `rest` s at each end.
 * Stomped, it lies stunned for `stun` s and is harmless; `lives` stomps remove it (0: never).
 * @param {{ art: any, x0: number, x1: number, y: number, speed?: number, rest?: number, stun?: number, lives?: number, tag?: string }} o
 */
export function createPatrol(o) {
  const box = opaqueBox(o.art), tag = o.tag ?? (o.art.tags.walk ? 'walk' : Object.keys(o.art.tags)[0]);
  const P = { speed: 16, rest: 1.2, stun: 2.0, lives: 0, ...o };
  const e = {
    x: P.x0, y: P.y, dir: 1, acc: 0, wait: 0, stun: 0, ms: 0, stomps: 0, gone: false,
    /** half width and height of the body that touches (1 px inside the drawn figure) */
    hw: Math.max(2, Math.min(box.left, box.right) - 1), top: Math.max(4, box.top - 1),
    /** @param {number} dt */
    step(dt) {
      if (e.gone) return;
      if (e.stun > 0) { e.stun = Math.max(0, e.stun - dt); return; }
      if (e.wait > 0) { e.wait = Math.max(0, e.wait - dt); return; }
      e.ms += dt * 1000; e.acc += P.speed * dt;
      const n = Math.floor(e.acc); e.acc -= n; e.x += e.dir * n;            // whole px: no sub-px shimmer
      if ((e.dir > 0 && e.x >= P.x1) || (e.dir < 0 && e.x <= P.x0)) { e.x = Math.min(P.x1, Math.max(P.x0, e.x)); e.dir = -e.dir; e.wait = P.rest; }
    },
    /** what to draw: frame and facing (a resting enemy still faces the way it came) */
    pose() { return { x: e.x, y: e.y, f: e.wait > 0 ? -e.dir : e.dir, i: e.stun > 0 || e.wait > 0 ? o.art.tags[tag][0] : frameAt(o.art, tag, e.ms) }; },
    /** @param {any} b */
    draw(b) { if (!e.gone) { const p = e.pose(); blit(b, o.art, p.i, p.x, p.y, p.f); } },
    stomped() { e.stun = P.stun; e.stomps++; if (P.lives && e.stomps >= P.lives) e.gone = true; },
  };
  return e;
}

/**
 * One enemy against the hero's body ({ x, y, w, h }, y down) and vertical speed vy. A stomp is a FALLING body whose
 * feet are within `slack` px of the enemy's top; anything else that overlaps is a hit. Returns what happened, or null.
 * @param {ReturnType<typeof createPatrol>} e @param {{ x: number, y: number, w: number, h: number }} bd @param {number} vy
 * @param {{ slack?: number }} [o]
 */
export function touch(e, bd, vy, o = {}) {
  if (e.gone || e.stun > 0) return null;
  const top = e.y - e.top;
  if (!(bd.x < e.x + e.hw && bd.x + bd.w > e.x - e.hw && bd.y < e.y && bd.y + bd.h > top)) return null;
  return vy > 0 && bd.y + bd.h <= top + (o.slack ?? 10) ? 'stomp' : 'hit';
}

/** the palette colour nearest to c (RGB distance) @param {number[]} palette */
export const paletteNearest = (palette) => (/** @type {number} */ c) => palette.reduce((b, p) => {
  const d = (/** @type {number} */ q) => ((q >> 16 & 255) - (c >> 16 & 255)) ** 2 + ((q >> 8 & 255) - (c >> 8 & 255)) ** 2 + ((q & 255) - (c & 255)) ** 2;
  return d(p) < d(b) ? p : b;
}, palette[0]);
