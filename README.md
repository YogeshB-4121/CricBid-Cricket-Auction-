# CricBid Arena — Real-Time Cricket Player Auction Platform

CricBid Arena is a full-stack, multiplayer, real-time cricket player auction web application inspired by IPL auction broadcasts. Hosts create configurable auction rooms (2–20 teams), each franchise receives a **₹100 Crore** virtual auction purse and one designated captain, the host registers players and sets their base prices into the auction pool, and captains compete in live Socket.IO bidding while spectators watch via shareable read-only broadcast links.

---

## Features

- **Initial Setup Wizard**: Starts by asking *"How many teams are participating in the auction?"* (2 to 20 teams), collects Team Name, Captain Name, Team Logo upload, Team Color, Captain Username, and Secure Access Credential, displays a preview, and locks teams on **CONFIRM TEAMS & CONTINUE**.
- **Role-Based Access Control (Host, Captain, Spectator)**:
  - **Host**: Full auction command console (register/edit/delete players & set base prices, lock/reopen pool, randomize order, start, pause, resume, pick next player, reset timer, mark SOLD/UNSOLD, re-auction unsold players, undo last sale with purse refund, end auction).
  - **Captain**: Private dashboard & live bidding console signed in via Room Code + Username + Credential. View purse, pool, and squad, and bid live without exceeding remaining purse.
  - **Spectator**: Zero-account, read-only live stream (`/auction/:roomCode/watch`) synced in real time via Socket.IO, including instant hydration for late joiners.
- **₹100 Crore Virtual Purse Engine**: All monetary values stored in integer Lakhs (`10000` Lakhs = `₹100 Cr`) with PostgreSQL row-level locking (`FOR UPDATE`), `CHECK (remaining_purse_lakhs >= 0)`, and transactional sale settlement.
- **Player Registration & Pool Management**: Supports the 4 official cricket roles (`Batter`, `Bowler`, `All-Rounder`, `Batter-Wicketkeeper`), image upload validation (PNG/JPEG/WEBP magic bytes), duplicate player prevention, search/filter/sort, and randomization.
- **Final Results & Permanent Squad Sharing**: Automatically generates shareable team squad links (`/auction/:roomCode/team/:teamId`), overall results (`/auction/:roomCode/results`), downloadable **Squad PDF** dossiers, and **CSV Team Reports**.

---

## Folder Structure

```text
cricket-auction/
├── backend/
│   ├── config/
│   │   ├── database.js          # PostgreSQL (pg) + local persistent PGlite adapter
│   │   ├── env.js               # Environment variables & defaults
│   │   └── supabase.js          # Supabase client & Realtime broadcast mirror
│   ├── db/
│   │   ├── migrations/
│   │   │   ├── 001_initial_schema.sql
│   │   │   └── 002_rls_policies.sql
│   │   └── migrate.js
│   ├── middleware/
│   │   ├── auth.js              # JWT + HTTP-only cookies + requireHost/requireCaptain
│   │   ├── errorHandler.js
│   │   ├── rateLimiter.js
│   │   └── upload.js            # Multer + magic-byte image validation
│   ├── routes/
│   │   ├── authRoutes.js
│   │   ├── captainRoutes.js
│   │   ├── hostRoutes.js
│   │   ├── pageRoutes.js        # Serves all 16 distinct pages + 404
│   │   ├── publicRoutes.js      # Spectator state, squads, results, PDF/CSV exports
│   │   └── roomRoutes.js
│   ├── services/
│   │   ├── auctionEngine.js     # Authoritative Socket.IO + DB transaction engine
│   │   ├── exportService.js     # PDFKit & CSV generators
│   │   ├── playerService.js
│   │   ├── roomService.js
│   │   └── utils.js
│   └── server.js
├── public/
│   ├── assets/                  # CricBid logo & Indian cricket legends hero artwork
│   ├── css/                     # tokens.css, base.css, components.css, auction.css, responsive.css
│   ├── js/
│   │   ├── api.js
│   │   ├── auth.js
│   │   ├── components.js
│   │   ├── socket.js
│   │   ├── squadView.js
│   │   ├── ui.js
│   │   └── pages/               # 15 modular ES6+ page controllers
│   └── vendor/                  # lucide.min.js
├── frontend/
│   └── pages/                   # 16 modular HTML5 pages
├── index.js                     # Vercel Fluid Compute & local HTTP/Socket.IO entrypoint
├── vercel.json                  # Vercel Fluid Compute configuration
├── tests/
│   └── e2e.test.js              # Automated full-workflow & Socket.IO E2E suite
├── .env.example
├── package.json
└── README.md
```

---

## Database Schema (PostgreSQL / Supabase)

10 relational tables defined in `backend/db/migrations/001_initial_schema.sql`:
1. `auction_rooms`
2. `teams`
3. `captains`
4. `players`
5. `auction_player_pool`
6. `bids`
7. `team_squads`
8. `auction_results`
9. `spectators`
10. `auction_events`

Supabase Row Level Security (RLS) policies are provided in `backend/db/migrations/002_rls_policies.sql`.

---

## Installation & Local Development

### Prerequisites
- **Node.js 20+** (tested on Node.js v24)
- Optional for production: A **Supabase** PostgreSQL project

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment
```bash
cp .env.example .env
```
By default (when `DATABASE_URL` is empty), CricBid Arena runs an embedded persistent PostgreSQL instance via `@electric-sql/pglite` at `./data/pgdata`, so you can develop and test immediately with zero external setup.

To connect to **Supabase PostgreSQL**:
1. Create a Supabase project.
2. Run `backend/db/migrations/001_initial_schema.sql` and `backend/db/migrations/002_rls_policies.sql` in the Supabase SQL Editor (or run `npm run migrate` with `DATABASE_URL` set).
3. Update `.env`:
```env
DB_DRIVER=postgres
DATABASE_URL=postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:6543/postgres
SUPABASE_URL=https://<project>.supabase.co
SUPABASE_ANON_KEY=<anon-key>
SUPABASE_SERVICE_ROLE_KEY=<service-role-key>
JWT_SECRET=<64-char-random-secret>
```

### 3. Run Database Migrations & Start Server
```bash
npm run migrate
npm run dev
```
Open `http://localhost:4000` in your browser.

---

## Running Automated Tests

Run the full end-to-end test suite (covers room creation, 2–20 team setup, captain auth & isolation, duplicate player rejection, registration lock, Socket.IO real-time multi-captain bidding, purse validation, SOLD/UNSOLD, re-auction, undo last sale with purse refund, spectator late-join sync, final results, PDF & CSV exports, and all 16 HTML pages):
```bash
npm test
```

---

## Production Deployment

1. **Hosting**: Deploy the Node.js + Express + Socket.IO server on **Render**, **Railway**, **Fly.io**, or any Node-capable container host supporting WebSockets and HTTPS.
2. **Database**: Provision **Supabase** PostgreSQL and set `DB_DRIVER=postgres`, `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`.
3. **Security Environment Variables**:
   - `NODE_ENV=production`
   - `COOKIE_SECURE=true` (requires HTTPS)
   - `JWT_SECRET` set to a strong 64+ char CSPRNG string
   - `APP_URL` set to your HTTPS origin
4. **Start Command**: `npm run migrate && npm start`
