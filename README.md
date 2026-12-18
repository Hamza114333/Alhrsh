# Alhrsh

**ALHRSH Billing & Quotation System** — Sanitary & Electrical Billing, Universal Product Matching (UPC), Multi-Brand Price Comparison, Paper Slip Photo Scanner, Plumber Loyalty & Rewards, Admin Role Permissions, and MongoDB Atlas Cloud Sync.

## Project Structure (Separated Frontend & Backend)

```text
Alhrsh/
├── frontend/     # React 19 + TypeScript + Vite + Tailwind CSS UI (deployable to Vercel / Netlify)
├── backend/      # Node.js 22+ + Express REST API + SQLite + MongoDB Sync (deployable to Render / Railway / VPS)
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

## Live Deployment (Separate Frontend & Backend)

### 1. Deploy Backend (`backend/`)
- Host the `backend/` folder on **Render**, **Railway**, or any **Node.js >= 22.13** server (`npm install && npm start`).
- Set environment variables from `backend/.env.example`:
  - `ALHRSH_SECRET`: random production JWT secret
  - `FRONTEND_ORIGIN`: your live frontend URL (e.g. `https://alhrsh.vercel.app`)
  - `MONGODB_URI` & `MONGODB_DB_NAME`: your MongoDB Atlas connection string

### 2. Deploy Frontend (`frontend/`)
- Import this GitHub repository into **Vercel** or **Netlify** and set **Root Directory** to `frontend`.
- Build command: `npm run build` | Output directory: `dist`
- Set Environment Variable:
  - `VITE_API_BASE_URL`: your live backend URL (e.g. `https://your-backend.onrender.com`)

## Security Architecture
- **No `localStorage` / `sessionStorage` storage**: Authentication uses `HttpOnly` session cookies (`SameSite=Lax` locally, `SameSite=None; Secure` over HTTPS), and unsaved drafts/user state stay strictly in the in-memory reactive store (`frontend/src/store/appStore.ts`).
