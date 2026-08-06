# Deploy M A FURNITURE (permanent URL)

You do **not** need to buy hosting. Free permanent HTTPS URLs are enough. Buy a **domain name** only if you want something like `master.mafurniture.in`.

---

## Recommended: Netlify from GitHub (auto-deploy on every push)

Config files in this repo:

| File | Purpose |
|------|---------|
| [`netlify.toml`](netlify.toml) | Publish root, no-build command, SPA fallback, security/cache headers |
| [`_redirects`](./_redirects) | Same SPA fallback for Drop / simple deploys |
| [`.gitignore`](.gitignore) | Keeps `node_modules`, `.env`, secrets out of GitHub |

### A. Put the project on GitHub

1. Install [Git for Windows](https://git-scm.com/download/win) if `git` is not in your PATH.
2. Create a new **empty** repository on [GitHub](https://github.com/new) (no README if this folder already has files).
3. In PowerShell, from this project folder:

```powershell
cd D:\muneer\furniture-cut-optimizer
git init
git add .
git commit -m "Initial commit — M A Furniture cut optimizer"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/YOUR_REPO.git
git push -u origin main
```

Replace `YOUR_USERNAME` / `YOUR_REPO` with your GitHub values.

### B. Connect the repo in Netlify

1. Open [https://app.netlify.com](https://app.netlify.com) → sign up / log in (choose **GitHub**).
2. **Add new site** → **Import an existing project** → **GitHub**.
3. Authorize Netlify if asked, then select your repository.
4. Build settings (should auto-detect from `netlify.toml`):

| Setting | Value |
|---------|--------|
| Branch | `main` |
| Build command | `echo Static site — no build step` (from `netlify.toml`) |
| Publish directory | `.` (site root) |

5. Click **Deploy site**. Wait for status **Published**.
6. Copy the URL: `https://<random-name>.netlify.app`.

Every later `git push` to `main` triggers a new deploy automatically.

### C. After the first deploy

1. **Site configuration → Domain management** — optional custom domain (`mafurniture.in`).
2. **Supabase Auth → URL Configuration** — set **Site URL** (and Redirect URLs) to your Netlify URL.
3. Open the live site → **Product Master → Cloud & Excel** → paste Supabase URL + anon key → Sign in → Test → Push.

### D. Useful Netlify checks

- **Deploys** tab → open a failed deploy → **Deploy log** (usually wrong publish dir or empty repo).
- **Site configuration → Build & deploy → Continuous Deployment** → confirm GitHub repo + branch `main`.
- To redeploy without a code change: Deploys → **Trigger deploy** → **Deploy site**.

---

## Fastest (no Git): Netlify Drop

1. Open [https://app.netlify.com/drop](https://app.netlify.com/drop).
2. Drag this entire folder onto the page.
3. You get a permanent `*.netlify.app` URL.
4. Note: Drop does **not** auto-update from GitHub — use section **Recommended** above for that.

---

## Vercel (also free)

1. Sign up at [vercel.com](https://vercel.com).
2. Import the GitHub repo.
3. Framework preset: **Other**. Root = this folder. (`vercel.json` already has SPA rewrites.)
4. Deploy → copy the `*.vercel.app` URL.

---

## Custom domain (optional ~₹800–1500/year)

Buy from Namecheap, GoDaddy, or Squarespace Domains. Suggested:

- `mafurniture.in` / `mafurniture.com`
- or subdomain: `app.mafurniture.in`

Then in Netlify → **Domain management** → **Add a domain** → copy the DNS records into your registrar.

---

## Cloud database + auth (after the site is live)

1. Free project at [supabase.com](https://supabase.com)
2. SQL Editor → run `supabase/schema.sql`  
   (Existing projects that already ran the old schema: also run `supabase/auth-rls.sql`)
3. **Authentication → Users** → Add user (staff email + password), or allow one Create account from the app
4. **Authentication → URL Configuration** → Site URL = your deployed app URL (and localhost while developing)
5. Copy **Project URL** + **anon public** key from Project Settings → API
6. Open the app → **Product Master → Cloud & Excel** → paste keys → **Save** → **Sign in** → **Test** → **Push local → cloud**

Staff on other PCs: same URL + keys → Sign in with their user → **Pull cloud → local**.

Never paste the **service_role** key into the browser app.
