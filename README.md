# Backhaul, play.eldttraining.us

A daily truck parking game. `public/index.html` is the whole game, `src/index.ts` is the API, and Cloudflare D1 holds players and runs.

## Set up the database (once)

```sh
npm install
cf auth login
cf d1 create --name backhaul          # copy the uuid it prints
```

Put the uuid in `cloudflare.config.ts`:

```ts
DB: bindings.d1({ name: "backhaul", id: "7d28d20b-0dfe-4bfd-8273-1e2713c96562" }),
```

The site creates its tables on first use. Put it online:

```sh
cf deploy
```

`cf deploy` also attaches the domain play.eldttraining.us. The eldttraining.us zone must be in the same Cloudflare account.

## What is stored

| Table         | What it holds                                                                               |
| ------------- | ------------------------------------------------------------------------------------------- |
| `players`     | Name, email and join date. Emails are never sent to the browser.                            |
| `runs`        | Each player's best time per yard, with its replay (20 positions a second).                  |
| `daily_top10` | The final top 10 of each day with replays. Saved at 08:05 UTC, just after midnight Pacific. |

Replays outside the top spot are dropped after a week. `daily_top10` is kept.

See the sign-ups: `cf d1 query 7d28d20b-0dfe-4bfd-8273-1e2713c96562 --sql "SELECT name, email, created_at FROM players ORDER BY created_at DESC"`

## Daily videos

Preview any of them in a browser: `/?show=map`, `/?show=new`, `/?show=top10&yard=364`, `/?show=win&yard=364`.

Make a day's two Instagram videos, with sound and captions, in `out/`:

```sh
python3 tools/daily.py morning     # map flyover, and "come try our new map"
python3 tools/daily.py names       # tonight's names, to check before posting
python3 tools/daily.py night       # top 10 with voiceover, and the #1 driver
```

With nobody on the leaderboard, the night videos show the map and say #1 is open. `--hide 2,5` replaces the names at those places with "Mystery driver". The voice (Kokoro) and music are free, and nothing is licensed.

## Work on it

`npm run dev` to run it, `npm test` and `npm run check` before pushing.
