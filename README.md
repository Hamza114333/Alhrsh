# Alhrsh

**ALHRSH Billing & Quotation System** — Sanitary & Electrical Billing, Universal Product Matching (UPC), Multi-Brand Price Comparison, Paper Slip Photo Scanner, Plumber Loyalty & Rewards, Admin Role Permissions, and MongoDB Atlas Cloud Sync.

## Project Structure (Separated Frontend & Backend)

```text
Alhrsh/
├── frontend/     # React 19 + TypeScript + Vite + Tailwind CSS UI (deployable to Vercel)
├── backend/      # Node.js 22+ + Express REST API + SQLite + MongoDB Sync (deployable to Vercel / Node.js)
├── api/          # Vercel Serverless API entrypoint (unified full-stack Vercel deployment)
├── electron/     # Windows desktop (.exe) wrapper
└── Price Lists/  # Reference Sanitary & Electrical brand PDF price lists
```

## Quick Start (Local Development)

1. **Install dependencies:**
   ```bash
   npm install --prefix backend
   npm install --prefix frontend
   ```
2. **Build frontend & start server:**
   ```bash
   npm run build
   npm start
   ```
   Open `http://localhost:3001`.

3. **Run in Dev Mode (hot reload):**
   ```bash
   # Terminal 1 (Backend on :3001)
   npm run dev:server

   # Terminal 2 (Frontend Vite on :5173)
   npm run dev:client
   ```

## Live Deployment on Vercel

### Option A: Unified Full-Stack Vercel Deployment (Recommended)
- Root `vercel.json` builds `frontend/` into `frontend/dist` and deploys `api/index.mjs` (backed by `backend/**`) on the same origin (`/api/*`).
- Set environment variables in Vercel Project Settings:
  - `ALHRSH_SECRET`: random production JWT/HMAC secret (32+ chars)
  - `MONGODB_URI` & `MONGODB_DB_NAME`: your MongoDB Atlas connection string & database name
  - `GEMINI_API_KEY`: optional Gemini API key for Handwritten Paper Slip AI Scanner

### Option B: Separate Frontend & Backend Projects on Vercel
1. **Deploy Backend (`backend/`)**:
   - Import the repo into Vercel with **Root Directory** = `backend` (uses `backend/vercel.json` + `backend/api/index.mjs`).
   - Set `ALHRSH_SECRET`, `FRONTEND_ORIGIN` (your frontend Vercel URL), `MONGODB_URI`, and `MONGODB_DB_NAME`.
2. **Deploy Frontend (`frontend/`)**:
   - Import the repo into Vercel with **Root Directory** = `frontend` (uses `frontend/vercel.json`).
   - Set `VITE_API_BASE_URL` to your deployed backend Vercel URL.

## Security Architecture
- **No `localStorage` / `sessionStorage` storage**: Authentication uses `HttpOnly` session cookies (`SameSite=Lax` locally, `SameSite=None; Secure` over HTTPS), and unsaved drafts/user state stay strictly in the in-memory reactive store (`frontend/src/store/appStore.ts`).
