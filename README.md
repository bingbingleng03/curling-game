# 🥌 Curling Clash

A complete, single-file curling game in TypeScript. You (red) play a
three-end match against an AI skip (yellow) that draws to the house and
throws takeouts at your shot stone.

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
| Aim | Mouse (dotted guide previews the curl) |
| Spin | `A` / `D` or the spin buttons (−1 … +1) |
| Charge power | Hold mouse button or `Space` (white tick = tee weight) |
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
