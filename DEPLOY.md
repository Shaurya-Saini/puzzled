# 🚀 Deploying Puzzled

Puzzled has two independently-deployed halves:

- **Backend** (Socket.IO server) → **Render**
- **Frontend** (React + Vite static site) → **Cloudflare Pages**

Deploy the backend first, because the frontend needs the backend's URL at build time.

---

## 0. Push to GitHub

```bash
cd puzzled
git init
git add .
git commit -m "Puzzled: co-op jigsaw"
git branch -M main
git remote add origin https://github.com/<you>/puzzled.git
git push -u origin main
```

---

## 1. Backend → Render

### Option A — Blueprint (uses `render.yaml`, fastest)

1. Go to <https://dashboard.render.com> → **New +** → **Blueprint**.
2. Connect your GitHub and pick the `puzzled` repo. Render reads `render.yaml` and proposes a
   web service called **puzzled-server**.
3. Click **Apply**. When prompted for the `CORS_ORIGIN` env var you can leave it blank for now
   (defaults to allow-all) and tighten it in step 3.

### Option B — Manual Web Service

1. **New +** → **Web Service** → connect the repo.
2. Settings:
   - **Root Directory:** `backend`
   - **Runtime:** Node
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type:** Free
   - **Health Check Path:** `/health`
3. Create the service.

When it finishes, copy the public URL — something like
`https://puzzled-server.onrender.com`. Open it in a browser; you should see
`{"ok":true,"service":"puzzled-server",...}`.

> ⚠️ **Do not** put a trailing slash on this URL when you use it below.

---

## 2. Frontend → Cloudflare Pages

1. Go to <https://dash.cloudflare.com> → **Workers & Pages** → **Create** → **Pages** →
   **Connect to Git**, and select the `puzzled` repo.
2. Build settings:
   - **Framework preset:** None (or Vite)
   - **Root directory:** `frontend`
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
3. **Environment variables** (add under *Settings → Variables* for **Production**):
   - `VITE_SERVER_URL` = the Render URL from step 1 (e.g. `https://puzzled-server.onrender.com`)
   - *(recommended)* `NODE_VERSION` = `22`
4. **Save and Deploy.**

> Vite inlines `VITE_SERVER_URL` at **build** time. If you add or change it after the first build,
> trigger a new deploy (Deployments → Retry/Redeploy) so it takes effect.

Cloudflare gives you a URL like `https://puzzled.pages.dev`.

---

## 3. Lock down CORS (recommended)

1. Back in Render → your service → **Environment** → set:
   - `CORS_ORIGIN` = your Pages URL, e.g. `https://puzzled.pages.dev`
     (comma-separate if you also use a custom domain or preview URLs).
2. Save — Render redeploys automatically.

---

## 4. Test it

1. Open your Pages URL in two windows.
2. Create a room in one, join with the code in the other.
3. If the second player can't connect: open the browser dev console and check that requests go to
   your **Render** URL, confirm `VITE_SERVER_URL` is set in Cloudflare, and that `CORS_ORIGIN`
   matches your Pages URL exactly (scheme + host, no trailing slash).

---

## Gotchas

| Symptom | Fix |
| --- | --- |
| Frontend loads but "Connecting…" never turns green | `VITE_SERVER_URL` missing/wrong, or not rebuilt after setting it. |
| Connects locally, fails in prod with CORS error | `CORS_ORIGIN` on Render doesn't match the Pages origin exactly. |
| First connection is slow / times out once | Render free tier was asleep; it wakes in a few seconds and reconnects. |
| Big images fail to upload | Server caps payloads at 25 MB; the UI caps uploads at 20 MB. |
