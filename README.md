# 🔭 Viewfinder — Video Source

Describe a video in plain words, get 20 back, keep your picks in a **stable**
of up to 20 — then serve them to any of your own projects that has a video
player. Built for fun and family sharing: it only ever serves Mike's own
tools and sites, so the connections are as simple as possible. No accounts,
no tokens, nothing sensitive.

## How it works

- **Search:** Gemini turns your description into a tight search query, the
  YouTube Data API finds up to 20 embeddable videos.
- **Player:** one big embedded player; a stable rail of results underneath.
  Tap any video, any time — the list never reshuffles.
- **Add by link:** paste a YouTube, Instagram or web video link straight
  into the stable.
- **Stable:** your 20 keepers, saved server-side (Vercel Blob), named with a
  simple slug (`main`, `forge`, `family-favs`…).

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
   - `GEMINI_API_KEY` — free, from [Google AI Studio](https://aistudio.google.com/apikey).
     (Optional: without it, search uses your words exactly as typed.)
   Then redeploy once (Deployments → ⋯ → Redeploy) so the keys take effect.
5. Open your deployment URL and build your stable.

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
- `api/out.js` — `GET/POST` a channel's now-serving video
- `api/_video.js` — the one standard video shape + link parsing
- `api/_blob.js` — tiny JSON store on Vercel Blob

## License

MIT — see `LICENSE`. Take it, tweak it, make it yours.
