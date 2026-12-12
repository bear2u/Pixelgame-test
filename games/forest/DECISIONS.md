# Decisions

- **Deliverable:** game — 숲 속 횡스크롤 플랫포머, 한 레벨(4화면 폭), 단일 HTML 빌드 + 웹 배포.
- **Budget:** 90 min (지정 없음 → 작은 게임 기본값).
- **Frame:** 640×360 (BRIEF.md). 주인공 44 px (짧은 변의 12 %): BRIEF의 64 px는 360 px 높이에서 점프 공간이 모자라 44 px로 줄임. 정수배 확대, 카메라는 주인공을 따라 가로 스크롤.
- **Opening view:** x 0–640: 주인공(start 0.05), 첫 발판 ledgeA, 앞 나무 tree1, 숲 중경, 산, 캐노피. 오두막(hut)은 마지막 화면(x 2280–2440)이라 첫 화면 밖: 레벨의 목표.
- **Input:** 말로 된 요청 + BRIEF.md (숫자 규칙의 권위). 참조 이미지 없음.
- **Planes:** sky (L 73–100, 가장 밝음) · far 산 (53–69, 헤이즈 많음) · mid 숲 실루엣 (44–60) · near 나무 기둥 + 캐노피 (31–54) · play 땅/발판/나무/오두막 (39–95) · fore 고사리 (32–48, 가장 어두움).
- **Shapes:** 땅 4덩이 + 발판 4개 + 바위 계단 1 (slab = 충돌), play 나무 3그루(group ptrunk), near 기둥 6개(group ntrunk), 캐노피 띠, 숲 실루엣, 산 능선, 구름 2, 오두막+지붕+창, 고사리 4(group fern).
- **Forms:** 나무 = cylinder, 캐노피/숲/산/고사리 = relief, 지붕 = plane pitch 40, 오두막 = flat(boards).
- **Materials:** 땅 courses(지층), 나무 streaks 세로, 숲/캐노피 clumps, 오두막 boards, 지붕 courses. 캐노피 transl .4.
- **Light:** key 좌상단 (azimuth 135, elevation 45, #fff0d0, 1.1), fill near .4 / far .55, haze #b4c4bc 20→65 %. 램프 1: 오두막 창 #ffb868 radius .3.
- **Motion:** 캐노피·숲·고사리 → warp ← wind; 구름 → move ← wind (30 s); 창 → flicker; 주인공 → platformer.
- **Palette:** plan 12 ramps ≈ 59색 + 주인공 5 ramps; 목표 ≤ 48 (BRIEF) — 넘으면 줄임. 강조색: 창의 주황, 주인공 망토 1곳.
- **Sound:** none.
- **Anchor:** none
- **Regions to check:** ground(지층, 위 가장자리 밝음), canopy(잎 덩어리, 아래 가장자리 부채꼴), forest(먼 숲, 헤이즈), mountains(능선, 옅음), tree(원기둥, 좌측 밝음), hut(판자, 창빛 pool).
- **Out of scope / BANNED:** CRT 스캔라인, 신스웨이브 노을, 네온 비, 빛나는 버섯, 검정 외곽선, 반투명 파티클, 비정수 확대.

## 2026-12-12 — hero and planks drawn in Aseprite
- The user asked for the hero and the moving planks to be redrawn in Aseprite. This overrides pixelcore law 2
  (no pre-drawn bitmaps): the brief wins. The art carries its own painted shade; the engine lights it again (flat style).
- Source files: `art/hero.aseprite` (32×48, tags idle 2 f / run 6 f / jump / fall, durations set in Aseprite),
  `art/plank.aseprite` (48×10, tag ferry = 48 px, tag lift = 40 px left-aligned). Feet on row 46, outline on 47.
- How they were made: `tools/art/gen_hero.py` / `gen_plank.py` write pose-driven pixel grids; they are painted into
  the running Aseprite through the aseprite-ai-artist MCP (`draw` kind grid, one call per frame), tagged, saved and
  exported as spritesheet + JSON from Aseprite.
- Into the game: `tools/art/sheet_to_js.py games/forest/sprites.js HERO_ART=games/forest/art/hero PLANK_ART=games/forest/art/plank`
  turns the export into horizontal pixel runs (`sprites.js`, generated, no fetch so the single-file build still works).
  `main.js` draws them run by run in the batch (mirrored for facing -1); the colours join the palette as they are.
- Edit in Aseprite → File ▸ Export Sprite Sheet (horizontal, JSON array, tags) to `art/hero.png/.json` → re-run sheet_to_js → rebuild dist.

## 2026-12-12 — AI image → grid snap pipeline, one 48-colour palette, pixel QA
- Hedgehog NPC from an AI image (gpt-image, ChatGPT subscription): `generated-images/hedgehog-walk.png`, 2172×724,
  91 092 colours, 523 577 semi-transparent px. Mixed pixel sizes inside one image (eye steps 2–3 px, cheek blocks 13–14 px).
- Grid snap compared on it (`test/out/hedgehog/`): proper-pixel-art 11 px → 197×65, 19 col (colour drift, cyan specks,
  eyes lost); Pixel Snapper 8 px → 295×97, 102 col, 9 579 partial-alpha px; **unfake 13 px dominant → 169×55, kept**.
  Then `tools/art/ai_sprite.py` (alpha 0/255, specks, split, feet+front anchor) → 4 frames 38×30 → Aseprite (tag walk,
  160/120 ms) → `art/hedgehog.aseprite`. Walks x 292–540 on the first ground, by `sim.age` (never held).
- Palette: `tools/art/palette_reduce.py` picks 48 of the 165 game colours (weighted k-medoids, Oklab, lit pre-snap
  frames + sprites; kept #1a1210 outline, #e4ecea cloud, #5f4f3a far trunk). Mean error 0.0185 L-a-b (frames).
  `art/palette48.json` is THE palette; sprites remapped in Aseprite (palette set, remapArt); HUD colours snapped to it.
- QA: `tools/pixel_qa.py games/forest` → `shots/qa/report.md`. 43 checks: 40 PASS, 3 WARN, 0 FAIL. WARN: hero idle
  2 frames (BRIEF 4), hedgehog walk 4 frames (BRIEF 6–8), hero vs hut wall in grey at the clear screen (42 %).

## 2026-12-12 — the three QA warnings fixed (43/43 PASS)
- Hero idle 2 → 4 frames (rest, breath, scarf stir, blink; 500/500/500/140 ms). Outline made selective (gen_hero.py
  OUTLINE): darkest brown on hair, skin and legs, the tunic's own shade on the tunic and arms, dark red on the scarf.
  Tried and measured: tunic/hair in their own dark steps (hair #5a1a0e) lost the hero against the first trunk in grey (42 %).
- Hedgehog walk 4 → 6 frames: regenerated with the first sheet as reference (`generated-images/hedgehog-walk6.png`),
  unfake detect 9 px → 250×80 → ai_sprite 6 × 39×32 → Aseprite (140/100/120 ms) → palette48.
- Clear screen in grey: the hero stopped in front of the dark door, with the key light's actor shadow on the wall
  behind him. The door is now open on a lit room: plan shape `doorway` (like the window: emis 110, role light, its own
  lamp). The hero ends as a dark figure in a lit doorway (grey: 50 % → 100 %).

## 2026-12-12 — the hedgehog is a monster
- It was drawn only: no contact. Now a creature with state (whole-px patrol x 330–420 on the first ground, rests 1.2 s).
  Side contact: knockback (190 / 210 px/s), keys locked 0.3 s, 1.2 s grace with the hero blinking in whole frames,
  HITS on the HUD and the clear screen. Landed on from above (falling, feet within 10 px of its top): stomp, the hero
  bounces at 0.8 of a jump, the hedgehog lies dazed 2 s with three gold stars, harmless.
- The autopilot runs at it and jumps it (route step overHog): 0 hits. Verified: hold right → HITS 1 and knockback;
  a jump at 1.0 s lands on it → stomp.
- Found on the way: the lift stopped 4 px below ledge E's collision top, so the hero had to hop off it and flew over the
  three high acorns. The lift now stops at y 184, level with the ledge: walked on, 7 acorns in the demo (was 5).

## 2026-12-12 — sound (engine synth, no files)
- Each sound is a fact the game already emits: jump, land / land_hard (fall ≥ the controller's hard height), footsteps
  on the run cycle's two contact frames (not a timer), pickup (pitch climbs a semitone per acorn), hit (hurt + a high
  growl), stomp (hit + a high bounce), fall (low whoosh), home (a G-major bell arpeggio).
- Music: createSequencer, G major 84 bpm, 4 bars (bass roots, pluck chord tones, pad), music bus 0.42. Ambience: the
  wind loop bed at 0.35, and a bird (2–3 high pluck notes) every 2.5–7 s from a seeded rng.
- Mute: M key, or the ♫ button on touch screens (kept in localStorage). Nothing sounds before the first key or tap
  (the browser rule). Checked in headless Chrome: context running, 0 failed, every id started; a 12 s demo render
  peaks at −4.6 dBFS (rms −24).
