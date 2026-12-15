# SheraaAss Premier League (SPL) — Database-Free Static Deployment

An independent, production-ready static SPA build of the **SheraaAss Premier League (SPL)** tournament platform featuring verified Season 1 records with **zero backend servers, databases, API calls, or environment variables**.

## Verified Snapshot Data Included (`src/data/`)

- `src/data/staticLeagueSnapshot.json` — Read-only archive extracted from Season 1 (`Team Ace` ₹52 Cr / 1W-1L, `INTREPID ESPORTS` ₹93 Cr / 1W-1L, ₹145 Cr combined spend, ₹55 Cr remaining purse, M1 `Sreekar` MVP, M2 `Harsh` MVP, M3 Postponed, M4–M9 Upcoming, plus Relative `2^((Score - Median)/100)` player market valuations).
- `src/data/staticLiveSession.json` — Completed Season 1 auction draft state (`8/8 SOLD`, ₹145 Cr total expenditure) powering `#rosters`, `#results`, and `#analytics` (`Auction Finance`).

Persistent write actions (live captain bidding, wheel spins, match saving, resets) intentionally display an **Unavailable in Static Demo** notice and never fabricate saved data.

## Local Verification

```bash
npm install
npm run lint
npm test
npm run build
npm run preview
```

## Vercel Static Deployment

- **Framework Preset:** Vite
- **Build Command:** `npm run build`
- **Output Directory:** `dist`
- **Environment Variables:** None required
