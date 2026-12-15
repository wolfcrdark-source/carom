# CAROM v2 — redesign notes

Branch `v2-redesign`. The hackathon entry on `main` is untouched; nothing here has been uploaded to Devvit.

## What stays

- One shared table per UTC day, generated from the date.
- The ball always launches straight up; you place one brass bumper and Launch.
- Fewest shots wins the Redis leaderboard; streaks are keyed by Reddit username.
- Every daily table is proven solvable by a physics search before anyone sees it.
- Local play without a Reddit login (`npm run preview`, then `/game.html`).

## What's new, and where the idea comes from

| Feature                              | Borrowed from                              | How it works in CAROM                                                                                                                                                                                                                                 |
| ------------------------------------ | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Weekday mechanics                    | Mario Maker / Peggle level themes          | Mon Classic Felt · Tue Pop Bumpers · Wed Portal Day · Thu Boost Pads · Fri Moving Parts (sliders) · Sat Carnival (portals + pops + pads) · Sun Drift (sliders + pads on slick felt). Mechanics arrive one at a time through the week.                 |
| Daily twist                          | Balatro boss blinds, roguelike modifiers   | 60% of days add a physics modifier: Slick Felt, Rubber Rails, Overdrive, Magnet Pocket or Heavy Ball. Shown on the intro card and in the HUD.                                                                                                         |
| Gems and 3 stars                     | Angry Birds / Cut the Rope stars, golf par | ★ pocket it, ★ par or better, ★ collect every gem (or ace it on gem-less tables). Gems are placed on the generator's own winning path, so 3 stars is always possible.                                                                                 |
| Golf words                           | Golf                                       | ACE / EAGLE / BIRDIE / PAR / BOGEY on the result card.                                                                                                                                                                                                |
| Chips × Mult scoring                 | Balatro                                    | Every contact adds chips and multiplier (bumper KISS, POP, WARP, ZOOM, GEM). Live counter in the bottom bar during the shot; score breakdown with par and gem bonuses on the result card.                                                             |
| Rising-note hits, slow-mo final shot | Peggle                                     | Each contact in a shot climbs a pentatonic scale. Because physics is deterministic, the game knows at launch if the shot will drop; near the pocket it slows to 25%, zooms in, darkens the edges and plays a heartbeat, then fireworks and a fanfare. |
| Aim guide to first contact           | Peggle                                     | Dotted preview from the cue to the first thing it hits, plus a short stub after a bumper kiss. Not the whole path.                                                                                                                                    |
| Emoji share grid                     | Wordle                                     | `CAROM #29 · 16 Dec 🌀`, stars, shots/par and points, one square per shot (🟥 far, 🟧 close, 🟨 lip-out, 🟩 pocketed), gems, twist, streak.                                                                                                           |
| Replay the #1 shot                   | Trackmania ghosts                          | The server stores the bumper spot of each player's best pocketing shot. Since the physics is deterministic, two numbers replay the entire shot. After you finish, "Watch #1" plays the leader's shot on your table.                                   |
| Ghosts                               | Racing games                               | Your best pocketed path (gold dashes) and your last attempt (blue dots) stay on the table.                                                                                                                                                            |
| Cue Case collection                  | Cosmetic unlocks in mobile games           | 8 ball skins with their own trail colors (Ivory, Ember, Mint Julep, Neon, Comet, Nebula, Solid Gold, Void) unlocked by stars, streaks, aces and 3-star clears. Purely cosmetic.                                                                       |
| Hint after 3 misses                  | Puzzle games                               | Lights a soft area near a solution; using it caps the run at 2 stars and adds 💡 to the share text.                                                                                                                                                   |
| Intro stamp card and object labels   | Balatro / Peggle                           | Each table opens with a tilted card (theme, blurb, twist, NEW! ribbon the first time). Labels float over portals, pads, sliders, gems and "DRAG ME" until the first launch.                                                                           |

## Onboarding (first 15 seconds)

1. Title screen with a live demo table → PLAY.
2. First table: banner "The ball only shoots UP ↑ · Drag the brass bumper onto the glowing ring", with an animated finger.
3. When the bumper gets close it snaps on with a PERFECT pop, and LAUNCH pulses.
4. The shot drops in slow-mo; the result card explains that new mechanics arrive through the week; one button goes to today's table.

## Look and feel

- Art deco billiards: mahogany frame with brass rails and diamond sights, felt tinted per theme, sunburst inlay, drifting dust motes.
- Glow sprites with additive blending, particle trails, shards, rings and star bursts, punchy rotating number popups, hit-stop and screen shake, flash, circular wipe transitions.
- Procedural audio only (Web Audio): compressor plus a small delay room, a lounge loop (walking bass, brushed hats, soft chords), and separate sounds for bumper, pins, pops, portals, pads, gems, the pocket drop, stars and unlocks. Phones get a short vibration on bumper hits and the pocket.
- The layout is 390×760 logical, scaled to fit any viewport. It fits a phone in portrait and centers on desktop expanded mode. The feed splash shows a live mini-preview of today's table, the theme and twist.
- Static layers (background, frame, felt) are cached offscreen. With software rendering in headless Chrome it holds 60 fps, or about 30 fps with the CPU throttled 4x.

## Server and Redis contract

- Same endpoints. `PostScoreReq` gains optional `stars`, `score` and `bumper`. `DailyRsp` gains an optional `topShot`.
- New key `shot:{date}:{username}` → `{x, y}`, written only when the leaderboard score improves. Off-table spots are ignored.
- Daily post titles now read like `CAROM #29 — 🌀 Portal Day · 16 Dec`, with the twist when there is one.
- `physics.ts` and `generate.ts` moved to `src/shared/` so the server can build titles.

## Tests

- `npm test`: type-check, Biome lint, unit tests and the build all pass. Unit tests cover the server, stars and share text, and the generator: 46 daily tables solvable, gems on the winning path, themes rotate, and generation is deterministic.
- `node tools/e2e.mjs`: the original smoke test, still passing.
- `MOCK_API=1 node tools/e2e-v2.mjs`: phone (390×760) and desktop (1280×800). It covers the splash, title, tutorial, five daily tables (a miss, then the winning spot), the top-shot replay and the Cue Case. It fails on any console error. Screenshots go to `shots/`.
- `node tools/record-v2.mjs` records `shots/carom-v2-gameplay.mp4` via a CDP screencast.
- `node tools/perf.mjs` measures frame time.
