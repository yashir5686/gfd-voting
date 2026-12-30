# Ghori Fashion Designer — Farewell Event & Fashion Show Voting Platform

Live QR-based audience voting and admin control platform built for **Ghori Fashion Designer (GFD)**. Works on **Vercel + Upstash Redis** (for voting from anywhere on mobile data or Wi-Fi) **and** on a local Node server (`data/db.json`) with zero changes.

## Deploy on Vercel + Upstash Redis (Recommended for Tomorrow)

1. Push this folder to a **GitHub** repository (or run `npx vercel` from the project root).
2. In **Vercel**, import the repository — `vercel.json` automatically sets:
   - Build Command: `npm run build`
   - Output Directory: `dist`
   - Serverless API route: `/api/(.*)` -> `api/index.js`
   - SPA routing: `/admin` -> `index.html`
3. In your Vercel project, go to **Storage → Create Database → Upstash → Upstash for Redis** (free tier) and click **Connect to Project**.
   - Vercel automatically injects `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`.
4. Go to **Settings → Environment Variables** and add:
   - `ADMIN_PASSWORD` — choose a strong password for `/admin`
   - `SESSION_SECRET` — any long random string (keeps sessions valid across deployments)
   - `PUBLIC_URL` *(optional)* — your live domain (e.g. `https://gfd-voting.vercel.app`)
5. **Redeploy** once so the new environment variables take effect.
6. Open `https://<your-app>.vercel.app/admin`, log in with your `ADMIN_PASSWORD`, click **Clear 6 Samples** to add real contestants (photos are auto-compressed and stored in Redis under `/api/photo/:id`), then open **QR Poster** to print/download your event QR code.

### Important Event-Day Tip for Venue Wi-Fi vs Mobile Data
- Guests on **mobile data** each get their own IP address, so **Strict IP + Cookie + Device Token** (default) blocks repeat votes even in Incognito or across cleared cookies.
- If **many guests join the same venue Wi-Fi router** while hosted on Vercel, they will share one public IP. Either ask them to scan using mobile data, **or** switch **Admin → Settings → Duplicate Voter Lock Mode** to **Device + Cookie Only** right before voting starts.

## How Vercel + Upstash Redis Stays Safe Under Heavy Traffic
- **Atomic Lua Ballot Script (`server/db-adapter.js`):** Duplicate IP/cookie/device checks and ballot writes execute atomically inside Redis — zero lost votes and zero race-condition duplicates even when 100+ guests tap Submit simultaneously.
- **Separate Redis Keys & Caching:** Ballots live in `gfd:ballots` (Hash), photos live in `gfd:photo:*` (cached immutably by browsers), and approved public results are cached in `gfd:results_cache`.
- **Lightweight Live Sync:** On Vercel, phones sync via `GET /api/pulse` every ~2.5 seconds (reading only the tiny `gfd:meta` key, pausing when tabs are hidden) with smooth drift-free local countdowns anchored to server `endsAt`.

## Local Development / Local Wi-Fi Mode

If `UPSTASH_REDIS_REST_URL` is not set, the server automatically falls back to local atomic JSON storage (`data/db.json` and `data/uploads/`) with live SSE:

```bash
npm install
npm run build
npm start
```

- Public Voting Page: `http://localhost:3000`
- Admin Panel: `http://localhost:3000/admin` (starter password `gfd-admin-2026` unless `ADMIN_PASSWORD` is set)

## Admin Controls (`/admin`)
- **Timer & Live Tally:** Start/pause/extend/end/reset the 5-minute countdown, live accurate raw vote bars, unique IPs, and blocked duplicate attempts.
- **Contestants:** Add/edit/reorder/hide/delete candidates with auto-compressed photo uploads, plus one-click **Clear Samples**.
- **Results Control:** Immutable **accurate raw votes** alongside live public preview; **Make Winner** (`#1` regardless of votes), **Block Winner / Cannot Win** (`Never #1`, `Never Top 3`, or `Push to Bottom`), **Auto vs Manual Rankings**, hide individual contestants, optional vote adjustments, count visibility (`Rankings Only`, `Raw`, `Adjusted`), layout (`Full`, `Top 3 Podium`, `Winner Only`), and **Approve & Publish / Unpublish**.
- **Votes & IPs:** Search ballots/IPs, inspect blocked duplicate attempts, mask IPs, void/unblock individual ballots, export CSV, or reset test votes (type `RESET`).
- **QR Poster:** Offline SVG/PNG QR generator with one-click **Print Poster** and **Download PNG**.
