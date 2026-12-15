# Multi-Tournament Esports Auction & League Platform — Architecture & Migration Plan

## 1. Existing Codebase Audit

### Frontend Architecture (Before Upgrade)
- **Framework**: React 19 + TypeScript + Vite 8 + Tailwind CSS v4 + Motion.
- **Auction Module (`src/engine/auctionEngine.ts`, `src/pages/LiveAuctionArena.tsx`, `src/pages/RandomSelection.tsx`)**:
  - Client-side auction state (`AuctionState`), random wheel draw, live bidding (`+₹5 Cr`, `+₹2 Cr`, `+₹1 Cr`), Force Buy Coin Flip `2×`, and `1×` Auto-Sold squad completion for 2 teams (`₹100 Cr` purse each, 4 drafted + 1 captain).
- **Season 1 Analytics Module (`src/data/gameAnalyticsSeed.ts`, `src/engine/gameAnalyticsEngine.ts`, `src/pages/GameAnalyticsPage.tsx`)**:
  - `Team Ace vs INTREPID ESPORTS` BGMI Best of 9 (`1–1` score, Match 1 completed with `Sreekar` MVP, Match 2 completed with `Harsh` MVP and pending damage telemetry, Match 3 postponed, Matches 4–9 upcoming).
  - Normalized `0–10` performance rating model with weight redistribution and `N/A` preservation for missing metrics.
- **Key Architectural Gaps Identified**:
  1. Single-tournament state persisted only in browser `localStorage` (`bgmi_auction_state_v2`, `sapl_game_analytics_v1`).
  2. No server-side relational database, transactional guarantees, or multi-user real-time synchronization.
  3. Frontend-only PIN check instead of backend Role-Based Access Control (RBAC).
  4. No multi-tournament lifecycle linking **Tournament → Captains → Auction → Auto Roster → Matches → Performance → Player Valuation → Next Tournament**.

---

## 2. Target Architecture

### Backend (`server/`)
- **Runtime**: Express (`^4.21.2`) + Node 22 built-in ACID SQLite (`node:sqlite` / `DatabaseSync`) with `PRAGMA foreign_keys = ON` and `BEGIN IMMEDIATE` write transactions.
- **Database Schema (`server/db.ts`)**:
  - `users`, `sessions` (scrypt password hashing + HMAC-signed bearer tokens, RBAC `ADMIN` / `VIEWER`)
  - `players` (permanent player IDs, photos, IGNs, `current_base_price_inr`)
  - `teams` (`Team Ace`, `INTREPID ESPORTS`, expandable across seasons)
  - `tournaments`, `tournament_teams`, `captain_history`
  - `auctions`, `auction_lots` (enforces unique lot per player, budget ceilings, and slot counts inside DB transactions)
  - `tournament_rosters` (automatically maintained from captain assignment + confirmed `SOLD` auction lots)
  - `matches`, `match_player_performances` (`NULL` preserved as `N/A`), `mvp_awards`
  - `valuation_rules`, `player_valuation_history` (`PENDING` / `APPROVED` / `REJECTED` base price proposals separated strictly from historical `purchase_price_inr`)
  - `audit_logs` (immutable actor, timestamp, action, before/after state, reason)
- **Valuation & ROI Engine (`server/valuationEngine.ts`)**:
  - Evaluates each player's normalized performance against configurable weights (eliminations, damage, match rating, consistency, MVP bonus) when a match completes.
  - Generates bounded `PENDING` base-price updates rounded to clean `₹0.5 Cr` increments; approving updates `players.current_base_price_inr` for future auctions without mutating past `auction_lots.purchase_price_inr` or `tournament_rosters.purchase_price_inr`.
  - Computes real-time Purchase Price vs Utilized Valuation analytics per player and per team.
- **Real-Time Updates (`server/realtime.ts`)**:
  - Server-Sent Events (`GET /api/events`) emit live notifications on every committed DB transaction so public clients automatically refresh without manual reload.

### Frontend (`src/`)
- **API & Real-Time Store (`src/services/leagueApi.ts`)**:
  - Subscribes to `/api/events`, fetches normalized snapshots via `/api/league/snapshot`, verifies backend admin sessions via `/api/auth/*`, and transparently serves read-only seeded mode only if hosted purely statically without an API server.
- **Unified Public Navigation**:
  1. `Home / Current Tournament`
  2. `Tournaments & History`
  3. `Auctions & Rosters` (connected to existing Live Auction Wheel/Arena)
  4. `Match Centre`
  5. `Players & Leaderboards` (single central player profile unifying auction, roster, match, MVP & valuation history)
  6. `Player Market / Valuations` (Market base prices + Purchase vs Current Value ROI analytics)
  7. `Analytics`
- **Private Admin Workspace (`#/admin`)**:
  - Authenticated via backend `ADMIN` session token across 8 operational tabs: Dashboard, Tournament Management, Captain & Team Management, Auction Control, Roster Management, Match & Performance Entry, Valuation Approval, and Reports & Audit Logs.

---

## 3. Incremental Migration Plan
1. **Keep Existing Functionality Running**: Existing live auction routes (`#arena`, `#selection`, `#rankings`, `#rosters`, `#setup`, `#results`) remain functional and reachable.
2. **Automatic Season 1 Seed & Migration**: On first database boot, migrate verified Season 1 (`Team Ace vs INTREPID ESPORTS`, official 10 players with portraits, Season 1 initial base prices & auction transactions, Match 1 `Sreekar` MVP, Match 2 `Harsh` MVP with `N/A` damage telemetry, Match 3 Postponed, Matches 4–9 Upcoming) idempotently inside a transaction.
3. **Verify End-to-End Lifecycle**: Execute automated backend API + SQLite lifecycle tests covering Season 1 → valuation approvals → Season 2 creation with new captains & new auction → verifying Season 1 historical records remain untouched.
