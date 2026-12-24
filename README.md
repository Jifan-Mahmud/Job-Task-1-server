# Fieldbook — Server API

Express 5 + MongoDB + `jose-cjs` JWT + Stripe Checkout backend for **Fieldbook**, a turf and court hourly booking platform with three roles (`player`, `owner`, `admin`).

## Live Links & Repositories

- **Server Repo**: https://github.com/Jifan-Mahmud/Job-Task-1-server
- **Client Repo**: https://github.com/Jifan-Mahmud/Job-Task-1-client
- **Live Server URL**: `<add-render-or-railway-url-after-deploy>`
- **Live Client URL**: `<add-vercel-url-after-deploy>`

## Problem Statement

Sports squads booking local turfs often rely on phone calls and chat screenshots, which causes double-booked evening hours, unclear payment confirmation, and zero tracking for venue owners. Fieldbook provides a structured hourly reservation system with server-enforced conflict protection, Stripe test-mode payment verification, and role-based dashboards.

## Tech Stack

- **Runtime**: Node.js 22 + Express 5 (CommonJS)
- **Database**: MongoDB Atlas (`mongodb` driver v7) with unique & partial unique indexes
- **Authentication**: `jose-cjs` (HS256 JWT) + `bcryptjs` + `google-auth-library`
- **Validation**: `zod` v4
- **Payments**: Stripe Checkout (test mode, server-verified via `checkout.sessions.retrieve`)
- **Security**: `cors`, `cookie-parser`, `dotenv`, live DB user/block check inside `verifyJWT`

## Roles & Demo Accounts

Password for all seeded demo accounts: `Password123!`

| Role | Email | Permissions |
| --- | --- | --- |
| `player` | `player@fieldbook.dev` | Browse turfs, lock hourly slots, pay with Stripe, view receipts, edit/cancel/delete own pending bookings |
| `owner` | `owner@fieldbook.dev` | All player features plus create/edit/delete own turfs, approve/complete/cancel bookings on own venues, revenue stats |
| `admin` | `admin@fieldbook.dev` | Full platform stats, view all users, change roles, block/unblock accounts, moderate venues, audit all payments |

## Key Architecture & Design Decisions

### 1. Where the JWT is Stored and Why
The Express server signs an `HS256` JWT using `jose-cjs` containing only minimal claims (`sub`, `role`, `email`). On login/register/Google sign-in, Express returns the token **and** sets an `httpOnly` cookie; on the Next.js frontend, Route Handlers (`/api/auth/*` and `/api/backend/[...path]`) store that JWT in an **`HttpOnly`, `SameSite=Lax`, `Secure` (production) cookie on the frontend's own origin**.

Why this design:
- **XSS protection**: JavaScript in the browser cannot read the token via `document.cookie` or `localStorage`.
- **Cross-domain reliability**: Works smoothly when the frontend (Vercel) and backend (Render/Railway) sit on different domains, including Safari and mobile browsers.
- **Reload-safe private routes**: Refreshing `/dashboard/admin` or `/bookings/[id]` on the live site preserves session state cleanly.
- **Direct API compatibility**: `verifyJWT` also accepts `Authorization: Bearer <token>` for Postman, curl, and automated tests.

### 2. Preventing Double Booking at the Database Level
Checking `findOne()` before `insertOne()` alone leaves a race condition when two users click "Book" in the same millisecond. Fieldbook enforces a **MongoDB partial unique index** in `src/config/db.js`:

```js
database.collection("bookings").createIndex(
  { turfId: 1, date: 1, timeSlot: 1 },
  {
    unique: true,
    name: "unique_active_turf_slot",
    partialFilterExpression: {
      status: { $in: ["pending", "paid", "approved", "completed"] },
    },
  }
);
```

- Two concurrent bookings for the same turf, date, and slot cannot both succeed — MongoDB rejects the second with error `11000`, which `errorHandler.js` maps to `409 Conflict`.
- Because `cancelled` is excluded from `partialFilterExpression`, cancelling a booking automatically frees that slot for another player while preserving booking history.

### 3. Live Role & Block Verification
`verifyJWT` re-loads the user document (excluding `passwordHash`) from MongoDB on every protected request so if an admin changes a user's role or blocks an account, the change takes effect immediately — even before the JWT expires.

### 4. Server-Verified Stripe Payments
Prices are always read from MongoDB on the server (never trusted from the client). After Checkout redirects back with `session_id`, `GET /api/payments/verify` calls `stripe.checkout.sessions.retrieve`, verifies `payment_status === "paid"` and `amount_total === amountBDT * 100`, and only then marks the booking and payment record as `paid`.

## API Endpoints

| Method | Endpoint | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Health check |
| `POST` | `/api/auth/register` | Public | Create `player` or `owner` account & issue JWT |
| `POST` | `/api/auth/login` | Public | Verify password & issue JWT |
| `POST` | `/api/auth/google` | Public | Verify Google ID token & issue JWT |
| `POST` | `/api/auth/logout` | Public | Clear auth cookie |
| `GET/PATCH` | `/api/auth/me` | `verifyJWT` | Get or update current user profile |
| `GET` | `/api/turfs` | Public | Server-side search, filter, sort, pagination |
| `GET` | `/api/turfs/mine` | `verifyOwner` | Owner's turfs (or all for admin) |
| `GET` | `/api/turfs/:id?date=YYYY-MM-DD` | Public | Venue details + live slot availability |
| `POST/PATCH/DELETE` | `/api/turfs` / `/api/turfs/:id` | `verifyOwner` | CRUD with ownership check |
| `POST` | `/api/bookings` | `verifyJWT` | Lock slot with server-side price & double-booking guard |
| `GET` | `/api/bookings/mine` | `verifyJWT` | Player booking history |
| `GET` | `/api/bookings/owner` | `verifyOwner` | Bookings for owner's turfs |
| `GET/PATCH/DELETE` | `/api/bookings/:id` | Owner/Booker/Admin | View receipt, edit pending, or delete non-paid |
| `PATCH` | `/api/bookings/:id/status` | Role-enforced | `paid → approved → completed` or `cancelled` |
| `POST` | `/api/payments/create-checkout-session` | `verifyJWT` | Create Stripe Checkout Session |
| `GET` | `/api/payments/verify?session_id=...` | `verifyJWT` | Verify Stripe payment & confirm booking |
| `GET` | `/api/dashboard/player` | `verifyJWT` | Player stats + bookings |
| `GET` | `/api/dashboard/owner` | `verifyOwner` | Owner stats + 7-day trend + turfs/bookings |
| `GET` | `/api/dashboard/admin` | `verifyAdmin` | Platform stats + 7-day trend + sport breakdown |
| `GET` | `/api/admin/users` | `verifyAdmin` | List/search/filter all users |
| `PATCH` | `/api/admin/users/:id/role` | `verifyAdmin` | Change user role |
| `PATCH` | `/api/admin/users/:id/block` | `verifyAdmin` | Block or unblock user |
| `GET` | `/api/admin/payments` | `verifyAdmin` | All Stripe payment records & revenue summary |

## Environment Variables

Copy `.env.example` to `.env` and fill in values (never commit `.env`):

```env
PORT=5000
NODE_ENV=development
MONGO_DB_URI=mongodb+srv://...
MONGO_DB_NAME=fieldbook
JWT_SECRET=a-random-string-at-least-32-characters
JWT_EXPIRES_IN=7d
CLIENT_ORIGIN=http://localhost:3000
GOOGLE_CLIENT_ID=your-google-oauth-client-id.apps.googleusercontent.com
STRIPE_SECRET_KEY=sk_test_your_stripe_secret_key
```

## Local Setup

```bash
npm install
npm run seed      # seeds 3 demo users + 8 sample turfs + creates MongoDB indexes
npm run dev       # starts Express API on http://localhost:5000
npm run check     # syntax verification across all modules
```

## Deployment (Render)

A ready-to-use `render.yaml` blueprint is included. Set `CLIENT_ORIGIN` to your live Vercel frontend URL (comma-separated if supporting multiple origins), provide a strong 32+ char `JWT_SECRET`, and configure `STRIPE_SECRET_KEY` and `GOOGLE_CLIENT_ID`.
