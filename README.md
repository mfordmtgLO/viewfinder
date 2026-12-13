# 🔭 Viewfinder — Video Source

Describe a video in plain words, get 20 back, keep your picks in a **stable**
of up to 20 — then serve them to any of your own projects that has a video
player. Built for fun and family sharing: it only ever serves Mike's own
tools and sites, so the connections are as simple as possible. No accounts,
no tokens, nothing sensitive.

## Households — the share-link setup (same as MyMealPlanner)

Open the app fresh and it asks for your name (plus an optional second
name). That creates your **household** and generates your **household
code** — an 8-letter code carried in the app link:

```
https://YOUR-DEPLOYMENT.vercel.app/?h=<code>
```

- The app greets you by name every time it opens: **"Welcome, Kailand"**
  (or "Welcome, Kailand & Maya" for two names).
- **Share this app** copies that link. Whoever opens it joins *your*
  household — same stables, same playlists — no separate sign-up.
- Already have a code? Paste it into the Join box on the setup card.
- Each household's stables, playlists and outputs are stored separately
  under its code. Feeds for a household carry the code too:
  `/api/stable/<slug>?h=<code>`, `/api/playlist/<slug>?h=<code>`,
  `/api/out/<channel>?h=<code>`. No code = the shared default space.
- The code personalizes and separates; it is not a password. This app is
  for family sharing, and that is deliberate.

## How it works

- **Search:** Gemini turns your description into a tight search query, the
  YouTube Data API finds up to 20 embeddable videos.
- **Player:** one big embedded player; a stable rail of results underneath.
  Tap any video, any time — the list never reshuffles.
- **Add by link:** paste a YouTube, Instagram or web video link straight
  into the stable.
- **Song mode 🎵:** flip the search toggle to Song and Viewfinder finds
  official audio instead of videos. Songs show big square **album-cover
  art** instead of a video frame, and Play just plays the music (the player
  shrinks down under the cover). Spotify, SoundCloud and direct audio-file
  links are recognized as songs automatically when pasted. Every item
  carries a `kind` (`video` or `song`) and a `cover` field, so a receiving
  app — say a workout-playlist page fed by a stable of songs — can render
  an album wall and play through it. That makes a stable a playlist.
- **Stable:** your 20 keepers, saved server-side (Vercel Blob), named with a
  simple slug (`main`, `forge`, `family-favs`…).

## Music playlists (the big collections)

A stable is a 20-item serving tray. A **playlist** is a music library:
up to **5,000 songs per playlist**, as many playlists as you like — 50
playlists of a few thousand songs each is the design case.

```
GET /api/playlist/<slug>                 → one page (offset/limit) + total
GET /api/playlist/<slug>?full=1          → everything
GET /play/playlist/<slug>                → album-wall player: filter box,
                                           shuffle play, tap any cover to
                                           start there; YouTube songs
                                           auto-advance through the queue
```

Fill a playlist the cheap way: **import a whole YouTube playlist by link**
(dashboard → Music playlists → Import). Import costs 1 API unit per 50
songs; searching costs 100 units per search — so bulk comes in by import
and pasted links, and search is for finding individual gems. You can also
append a stable's songs into a playlist from the dashboard.

**Naming & organizing.** Every playlist has a human name ("Morning
Workout") on top of its address slug (`morning-workout`). The dashboard
keeps a **Your Playlists** directory — open, rename or delete any of them.
In the playlist player you control the organization: a **filter box**
(artist or song), **sort** (playlist order / title A–Z / artist A–Z /
newest first), **grid or list view**, and shuffle play. Your sort and
view choices are remembered on the device. `GET /api/playlist` (no slug)
returns the whole directory as JSON.

## iPhone / PWA

Viewfinder is a full Progressive Web App: web manifest, service worker
(app shell cached, API always live), safe-area layout, and no-zoom form
fields. On iPhone: open the site in Safari → **Share → Add to Home
Screen** — it installs with the tree logo as its icon and runs
full-screen like a native app. The tree logo (`tree-logo.png`) is also
the in-app logo and the source of every icon size.

## The connectivity standard

One stable = one plain JSON address:

```
GET /api/stable/<slug>
→ { "stable": "forge", "updated": "…", "videos": [ { "title", "provider",
    "id", "watch", "embed", "url", "thumb" }, … ] }
```

One output channel = one plain "now serving" address. In the dashboard,
tap **Send →** on a video to route it to a channel:

```
GET /api/out/<channel>   → { "channel": "forge", "updated": "…", "video": { … } }
```

A receiving site needs three lines:

```js
fetch('https://YOUR-DEPLOYMENT.vercel.app/api/out/forge')
  .then(r => r.json())
  .then(v => { if (v.video) player.src = v.video.embed; });
```

No player code on your site? Point an iframe at the ready-made player page:

```
/play/<slug>          a player + the stable rail
/play/out/<channel>   a player showing whatever the channel is serving
                      (it re-checks every 30 seconds)
```

Every video always carries all three forms — `id`, `watch`, `embed` — so a
receiving player can take whichever it eats. Non-YouTube items may have
`embed: null` (their source blocks embedding); players should fall back to
the `watch` link.

## Set up your own copy (about 10 minutes)

1. **Get the code.** If this repo is a template: click **Use this template**
   → create your own repo. (Or fork it.)
2. **Deploy.** Go to [vercel.com](https://vercel.com) → Add New → Project →
   import your repo → Deploy. No build settings to change.
3. **Storage.** In the Vercel project: **Storage** tab → create a **Blob**
   store → connect it to the project. (This is where stables live. Without
   it the app still searches and plays, but stables only last on the device.)
4. **Keys.** In the Vercel project: **Settings → Environment Variables**, add:
   - `YOUTUBE_API_KEY` — free, see below.
   - `GEMINI_API_KEY` — free, see below.
   Then redeploy once (Deployments → ⋯ → Redeploy) so the keys take effect.
5. Open your deployment URL and build your stable.

### The keys — both free, no subscription, no credit card

You do **not** need a Google AI Studio subscription (or any paid Google
plan) to run your own Viewfinder. Both keys come from free tiers, and
each copy of the app uses its **own** keys — never share a key through a
repo or a chat; get your own, it takes minutes.

**Gemini key (free tier).** Gemini's only job in Viewfinder is turning
your plain-words description into a tight search query — one tiny call
per search — so the free tier is far more than this app can use.

1. Go to [aistudio.google.com](https://aistudio.google.com) and sign in
   with any Google account.
2. Click **Get API key → Create API key**. The key is made on the spot
   (a Google Cloud project is created behind the scenes; you never have
   to touch it). No billing setup, no credit card.
3. Paste the key as `GEMINI_API_KEY` in step 4 above.

Safety nets, built in:

- **No Gemini key at all?** Viewfinder still works — search just uses
  your words exactly as typed.
- **Hit the free-tier limit someday?** Same thing: searches keep
  working, just without the Gemini polish until the limit resets.

### Getting a YouTube API key (free)

1. Go to [console.cloud.google.com](https://console.cloud.google.com) and
   create a project (any name).
2. **APIs & Services → Library** → search **YouTube Data API v3** → Enable.
3. **APIs & Services → Credentials → Create Credentials → API key.**
4. Paste that key as `YOUTUBE_API_KEY` in step 4 above.

The free quota is 10,000 units a day and a search costs 100 — that's about
100 searches a day, far more than a personal stable needs. There is no
charge; if you somehow run out, searches just pause until the next day.

## Files

- `index.html` — the dashboard (search, player, stable, send-to)
- `play.html` — the bare player page other sites can iframe
- `api/search.js` — description → Gemini-refined YouTube search
- `api/parse.js` — a pasted link → the standard video shape (stores nothing)
- `api/stable.js` — `GET/POST` a stable of 20
- `api/household.js` + `api/_households.js` — household codes, names,
  share links, and per-household data namespaces
- `api/playlist.js` — `GET/POST` music playlists (5,000 songs each,
  paged reads, YouTube-playlist import)
- `api/out.js` — `GET/POST` a channel's now-serving video
- `api/_video.js` — the one standard video shape + link parsing
- `api/_blob.js` — tiny JSON store on Vercel Blob
- `manifest.webmanifest` + `sw.js` — the PWA shell (installable, offline
  shell, tree-logo icons)

## License

MIT — see `LICENSE`. Take it, tweak it, make it yours.
