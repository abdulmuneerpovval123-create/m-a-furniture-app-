# Business email setup — mafurniture.in

Saved progress (4 Aug 2026). Continue from the checklist below.

## Goal

Budget-friendly business emails on your domain:

- `info@mafurniture.in`
- `sales@mafurniture.in`
- `orders@mafurniture.in`

**Plan:** Free Cloudflare Email Routing → forward to Gmail. Do **not** buy GoDaddy Microsoft 365 unless needed later.

**Domain registrar:** GoDaddy  
**Domain:** `mafurniture.in`

---

## Status

| Step | Done? |
|------|--------|
| Cloudflare account created | Pending |
| Domain added on Cloudflare (Free plan) | Pending |
| GoDaddy nameservers pointed to Cloudflare | Pending |
| Cloudflare domain status = Active | Pending |
| Email Routing enabled + aliases created | Pending |
| Gmail “Send mail as” set up | Pending |

---

## Steps (continue tomorrow)

### 1. Cloudflare — add domain

1. Open [https://dash.cloudflare.com](https://dash.cloudflare.com) (sign up / log in).
2. **Add a site** → `mafurniture.in` → **Free** plan.
3. Copy the **2 nameservers** Cloudflare shows (example: `ada.ns.cloudflare.com`).

### 2. GoDaddy — change nameservers

1. [GoDaddy Domain Control Center](https://dcc.godaddy.com) → **Domains** → `mafurniture.in`.
2. **DNS** / **Domain Settings** → **Nameservers** → **Change** → **Enter my own nameservers**.
3. Paste Cloudflare’s 2 nameservers → Save.
4. Wait until Cloudflare shows domain **Active** (15 min–24 hours).

### 3. Cloudflare — Email Routing

1. Cloudflare → **Email** → **Email Routing** → Enable.
2. Add destination: your personal Gmail.
3. Create aliases:
   - `info@mafurniture.in`
   - `sales@mafurniture.in`
   - `orders@mafurniture.in`

### 4. Gmail — reply as business address

1. Gmail → ⚙️ → **See all settings** → **Accounts and Import**.
2. **Send mail as** → **Add another email address**.
3. Name: `MA Furniture` · Email: `info@mafurniture.in`.
4. Treat as alias → verify with the code sent to you.
5. When composing, choose `info@mafurniture.in` in **From**.

---

## Later (optional, still cheap)

If you want a real mailbox app (not just forwarding): **Zoho Mail** free/Lite.  
Skip Google Workspace / GoDaddy Microsoft 365 until needed.

---

## When you continue

Message in chat: **ready for email setup** and say which step you are on (or paste the 2 Cloudflare nameservers).
