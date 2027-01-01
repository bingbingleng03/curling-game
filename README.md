# 🥌 Curling Clash — Sweep. Smash. Steal the Button.

A full curling match in your browser: you 🔴 vs. Skipper 🤖, an AI skip
that reads the house — it **draws, guards, freezes, and takes out** your
shot stone, compensates for its own curl, and gets *more accurate when
it's behind in the final end*. Real hammer rules, sudden-death tiebreak,
3 ends (or a 90-second quick clash), 4 stones each.

**Fun in 10 seconds:** a live trajectory preview shows exactly where your
stone will curl and stop · the power bar is zoned GUARD / DRAW / TAKEOUT
with a TEE sweet-spot marker · sweep mid-slide to rescue a dying stone ·
granite clacks, sweep noise and fanfares are synthesized live with
WebAudio — **zero assets, one TypeScript file, touch-friendly.**

## Play

Open `index.html` in a browser (it loads the compiled `main.js`), or serve
the folder:

```sh
npx serve .
```

## Build from source

The game lives entirely in [`main.ts`](main.ts):

```sh
npx tsc main.ts --target ES2020 --module ESNext --outDir .
```

## How to play

| Action | Control |
| --- | --- |
| Aim | Mouse / touch (dotted guide previews the exact curl & stop point) |
| Spin | `A` / `D` or the spin buttons (−1 … +1) |
| Charge power | Hold mouse/touch or `Space` — GUARD / DRAW / TAKEOUT zones, yellow tick = tee weight |
| Throw | Release |
| Sweep | Hold `S` (or the sweep button) while your stone slides — less friction, straighter line |
| Restart | `R` |

## Rules implemented

- 3 ends, 4 stones per side per end, alternating throws.
- Real sliding physics: ice friction, spin-driven curl that grows as the
  stone slows, stone-on-stone collisions with spin transfer, side boards,
  and stones that cross the back line are removed.
- Standard scoring: only the team with the closest stone to the button
  scores, one point per stone closer than the opponent's best.
- The trailing team throws first in the next end.

## License

MIT — see [LICENSE](LICENSE).

[![make.fun · best-curling-game-20261228-2125](https://make.fun/badge/best-curling-game-20261228-2125.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![rank](https://make.fun/badge/best-curling-game-20261228-2125/bingbingleng03/curling-game/rank.svg)](https://make.fun/bounty/best-curling-game-20261228-2125/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![reward](https://make.fun/badge/best-curling-game-20261228-2125/bingbingleng03/curling-game/reward.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)

Built for the [make.fun “Make the best curling game” bounty](https://make.fun/bounty/best-curling-game-20261228-2125).
