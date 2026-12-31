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

Create the tables, then put the site online:

```sh
cf d1 migrations apply 7d28d20b-0dfe-4bfd-8273-1e2713c96562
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

Save them as MP4 (needs ffmpeg):

```sh
npm install --no-save playwright && npx playwright install chromium
node tools/render.mjs map                 # morning reel, 9:16
node tools/render.mjs new                 # morning post, 4:5
node tools/render.mjs top10 --yard 364    # night reel, 9:16, plus timed voiceover lines
node tools/render.mjs win --yard 364      # night post, 4:5
```

Add sound with `--music song.mp3` and `--voice voice.mp3`. Music is lowered under the voice.

## Work on it

`npm run dev` to run it, `npm test` and `npm run check` before pushing.
