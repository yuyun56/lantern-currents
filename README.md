# Lantern Currents

[![make.fun](https://make.fun/badge/best-card-game-20261218-0000.svg)](https://make.fun/c/best-card-game-20261218-0000)
[![rank](https://make.fun/badge/best-card-game-20261218-0000/yuyun56/lantern-currents/rank.svg)](https://make.fun/c/best-card-game-20261218-0000)
[![reward](https://make.fun/badge/best-card-game-20261218-0000/yuyun56/lantern-currents/reward.svg)](https://make.fun/c/best-card-game-20261218-0000)

A suit-duel card game on a night river, built for the
[make.fun best card game competition](https://make.fun/c/best-card-game-20261218-0000).

Two lantern keepers duel trick by trick. The rival commits a card face
down first; you answer with one of yours, both flip together, and the
stronger current snuffs lanterns on the losing shore.

- **Suits:** Ember beats Leaf, Leaf beats Tide, Tide beats Ember (+3).
  Star is wild (+2 against anything) but costs extra light.
- **Cards:** value 1–9, light cost 1–4 shown as gold pips.
- **Tricks:** the winner snuffs lanterns equal to the effective margin
  + 2 (at most 8); a tie snuffs one lantern on each shore. Kindle (K)
  banks +3 light instead of answering, but loses 2 lanterns.
- **Match:** 20 lanterns each, +2 light and a draw every trick, and the
  duel ends when a shore goes dark or after 12 tricks.

## Play

```sh
node serve.ts            # then open http://localhost:8080
```

The game is static files under `game/` with no build step and no
network requests; any static HTTP server can serve it.

- Mouse: click a card to select it, click again (or Play) to play it.
- Keys: ←/→ or A/D choose, 1–7 jump, Enter/Space play, K kindle,
  H help, M mute, R restart.

## Hand in

```sh
MAKEFUN_OUTPUT_DIR=out node main.ts
```

`main.ts` copies `game/` and `screenshots/` to the output directory and
writes `dossier.json` with `buildDossier` from `vendor/makefun-game.ts`
(the kit's copy, unchanged).

## License

MIT — see [LICENSE](LICENSE).
