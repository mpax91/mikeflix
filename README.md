# MikeFlix

Mike's movie & TV library for friends and family, at **https://mikeflix.pages.dev**.

A mobile-first PWA that lets friends and family:

- **Browse & search** everything on the Plex server (rows for new arrivals, top rated, seasonal picks, genres)
- **Request** what's missing. Duplicate requests become 👍 votes, Mike gets an email, and requests flip to **Arrived 🎉** automatically when the title shows up
- **Report problems** on any movie, show or single episode (wrong episode, bad quality, audio sync, subtitles, won't play…). Mike gets an email with the file path
- **Play the Movie Night Machine**: who's watching (and are kids in the room), how much time, movie vs episodes, new vs classic, the weather and whether the fire's on, what's in your glass (wine, beer, liquor, gummies and how strong), what's for dinner, and the mood. Then swipe through a deck, pass the phone so everyone votes in secret, run a head-to-head showdown, and get a confetti winner reveal with **Watch in Plex**. There's also a 🎰 **Feeling lucky** slot machine
- Keep a **My List** (saved on the phone)
- Mike's MIKEFLIX trailer plays as the intro (once a day, tap to enter so the sound plays) and before every Movie Night Machine winner reveal. Files are in `app/public/intro/`

No login. Anyone with the link can use it.

## How it fits with MikeOS

```
Plex (NAS) ──nightly sync──▶ MikeOS Worker ──▶ D1: mikeos-db (plex_items …)
                                                    ▲
MikeFlix PWA (Pages) ──▶ mikeflix-api Worker ──────┘ reads plex_* , writes fam_*
                              └──▶ Plex (poster images only, edge-cached a week)
```

- The family Worker is **separate** from `mikeos-api` and only reads `plex_libraries` / `plex_items` (plus `tonight_settings.machine_id` for Play links). It writes only its own `fam_*` tables, and its migrations use their own `fam_migrations` bookkeeping table.
- It never returns file paths, watch history or the Plex token.
- Only **movie and TV libraries** are shown. Hide any others (home videos, workouts…) with `HIDDEN_LIBRARIES` in `worker/wrangler.toml`. **Set this before sharing the link.**
- Posters are fetched from Plex once per size and cached at Cloudflare for a week, so the NAS barely notices.
- Requests and reports are rate-limited per IP so the open app can't flood your inbox.

## One-time setup

1. **GitHub repo secrets** (Settings → Secrets → Actions):
   | Secret | Value |
   |---|---|
   | `CLOUDFLARE_API_TOKEN` | the "MikeFlix deploy (GitHub Actions)" token in Cloudflare (account ID is already in the config) |
   | `PLEX_SERVER_URL`, `PLEX_TOKEN` | same as the mikecos repo |
   | `RESEND_API_KEY` | free account at resend.com |
   | `ADMIN_KEY` | any long random string; unlocks `/#/manage` |
   | `TMDB_API_KEY` | *optional*. Free from themoviedb.org; adds poster search to requests |
2. **Edit `worker/wrangler.toml` `[vars]`:**
   - `NOTIFY_EMAIL`: where request/problem emails go
   - `FROM_EMAIL`: `onboarding@resend.dev` works for testing, but it only delivers to your Resend account's own address. Verify a domain in Resend (e.g. thebedfordbee.com) to send from it
   - `HIDDEN_LIBRARIES`: e.g. `Home Videos,Music Videos`
   - `APP_NAME`: rename the app here (also in `app/index.html` + `app/public/manifest.webmanifest`)
3. **Push to `main`.** The workflow applies the `fam_*` migration, deploys the Worker, sets the secrets, builds the app and deploys it to Cloudflare Pages (`mikeflix`).
4. If Cloudflare gives the Pages site a different hostname than `mikeflix.pages.dev`, put the real one in `ALLOWED_ORIGINS` and `APP_URL`.

## Using it

- Share the Pages URL. On Android, Chrome offers **Install app**. On iPhone it's **Share → Add to Home Screen**.
- **Watch in Plex** opens app.plex.tv on your server, so it works for anyone you've already shared the library with in Plex.
- **Manage view:** open `/#/manage` and enter `ADMIN_KEY`. From there you can mark requests *On it / Added / Declined* (with an optional note they'll see), close problem reports, and run the arrivals check on demand. Arrivals also run nightly at 10:15 UTC, after MikeOS's Plex sync.

## Local dev

```bash
cd worker && npm i && npm run db:local      # local D1 with sample titles
npx wrangler dev --var ADMIN_KEY:devkey     # http://localhost:8787
cd ../app && npm i && npm run dev           # http://localhost:5173
```

## Picker rules (no AI)

Ported from MikeOS Tonight (`docs/tonight.md`), tuned for guests:

- **Hard filters:** time (movie ≤ minutes + 5; a show fits if one episode does, and you get as many episodes as fit), kids in the room (G/PG/TV-Y/TV-G/TV-PG only), new (last 4 years) vs classic (20+ years), movie / episodes / short (stand-up or ≤ 75 min). Couch-locked gummies cap movies at 1h45.
- **Score:** 38 mood + 12 pairing (drinks, gummies, food, weather, fire) + 10 crowd + 15 rating + 10 time fit + 8 freshness + 8 this phone's swipe taste + 6 random (+30 when "Lean into Christmas" is on).
- The top 50 go into a weighted draw with a cap on how many share a lead genre, so no two decks are the same. Winners from the last 21 days are skipped on that phone.
