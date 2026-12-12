# Meadow Run — decisions

Deliverable: game (pixel-game skill test). Anchor: none.

- FRAME 640×360, whole-number scales only; level 1920 px (three screens), the camera follows the hero.
- OPENING VIEW the hero on the first ground, a tree behind, the first ledge with two berries ahead.
- PLANES sky (bands + three clouds on the wind), far hills (hazed), mid hedge line on its rise, near round trees,
  play (soil in courses with a grass crust, flowers, the goal flag), fore (dark bushes at the foot).
- LEVEL grounds 0–520, 600–1020, 1100–1430, 1510–1920 (gaps 80, 80, 80 px); ledges at 300/272, 760/264, 1220/256,
  1590/246 (never over a gap: a jump under a ledge bumps the head). Goal flag at x 1830.
- HERO the forest game's hero (32×48 sheet, 44 px; idle 4, run 6, jump, fall), feel BODY 12×32, run 135 px/s,
  jump 355 px/s: apex ≈ 70 px, a running jump ≈ 130 px.
- ENEMIES the pixel-asset beetle (27×24, walk 6 frames 140/100/120 ms): x 700–900 at 18 px/s, x 1560–1700 at 22 px/s.
  Side contact: knockback, keys locked 0.3 s, 1.2 s grace. Landed on: stomp, the beetle dazed 2 s.
- PICKUPS 12 berries on the jump arcs and the ledges.
- PALETTE 64 colours (palette.sh): the 32 sprite colours kept, the scene's 112 thinned to 32 more; mean error 0.0149.
- SOUND engine synth only: jump, land, pickup (a semitone up per berry), hit, stomp, fall, goal jingle; footsteps on the
  run cycle's contact frames; a C-major loop at 96 bpm; a wind bed. M / ♫ mutes.
- QA playtest 14/14 PASS (goal at 13.9 s, 0 falls, 0 hits, 1 stomp); game_qa 52/52 PASS; dist/meadow-run.html 2.6 MB,
  Chrome --strict 0 errors.
