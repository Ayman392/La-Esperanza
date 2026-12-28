# LA ESPERANZA — Pre-Launch Deployment Checklist

## 1. Client IP & Reverse Proxy Verification (Mandatory Before Launch)

Next.js `rewrites()` forwards `/api/*` requests to the Express server **without** appending `X-Forwarded-For` (`0` hops added by Next.js itself).

- **Local development**: keep `TRUST_PROXY_HOPS=0` in `server/.env`. Express ignores incoming `X-Forwarded-For` headers so clients cannot spoof IPs to bypass rate limits or falsify `Session.ipAddress`.
- **Production hosting**:
  1. Count only the **trusted edge reverse proxies** in front of the app that reliably append or overwrite `X-Forwarded-For` (for example, `1` behind Vercel, Cloudflare, Nginx, or Caddy; `2` if Cloudflare sits in front of Nginx).
  2. Set `TRUST_PROXY_HOPS` in `server/.env` strictly to that exact hop count. Never set `trust proxy` to `true`.
  3. **Verify on the actual production host before launch**:
     - Sign in from a real device and inspect the recorded `Session.ipAddress` in PostgreSQL — confirm it matches your real public IP, not `127.0.0.1` or a proxy IP.
     - Send 6 failed login requests with a changing fake `X-Forwarded-For` header through the production URL and confirm the 6th attempt returns `429 Too Many Requests`.

## 2. Direct Access to the Express Server

- **Check whether Express (`server/`) is directly reachable from the public internet.**
- Do **not** expose Express directly on a public port if `TRUST_PROXY_HOPS > 0`. Bind Express to loopback/private networking or firewall it so all external traffic must pass through the trusted reverse proxy and Next.js `/api` proxy.
- If Express is directly reachable while `TRUST_PROXY_HOPS > 0`, attackers can send spoofed `X-Forwarded-For` headers directly to Express to bypass IP-based rate limits.

## 3. Environment & Security Secrets

- Keep all secrets in server-side environment variables only (`server/.env` locally, host secret manager in production). Never expose secrets in `client/`.
- Confirm in production:
  - `NODE_ENV=production`
  - `BETTER_AUTH_SECRET` is at least 32 cryptographically random characters
  - `BETTER_AUTH_URL` and `CLIENT_ORIGIN` use the exact production `https://` origin
  - `DATABASE_URL` uses Neon's **pooled** endpoint; `DIRECT_URL` uses Neon's **direct** endpoint for `db:migrate:deploy`
- Run `npm run db:migrate:deploy --workspace=server` and `npm run db:seed --workspace=server` during deployment; never reset the production database.

## 4. Demo Data Cleanup

- Before launch, open `/admin/reviews` (or check the `Review` table) and confirm **all demo reviews (`isDemo = true`) have been deleted** so only genuine customer testimonials appear on the storefront. Do not run `db:seed:demo-reviews` in production.
