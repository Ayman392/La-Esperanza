# LA ESPERANZA: agent rules

## Project
Perfume store and admin system for Bangladesh. Prices in BDT (৳).
The full requirements are in `docs/PRD.md`. Read it before planning any feature.

## Structure
- One Git repository using npm workspaces
- `client/`: Next.js storefront and admin screens
- `server/`: Express 5 API in TypeScript, with business logic and Prisma
- The client never accesses the database; it calls the server API
- No server actions or business logic in the client
- Forward `/api` requests from Next.js to the server so cookies stay same-origin

## Stack
- Next.js (App Router) with TypeScript in strict mode
- Tailwind CSS with shadcn/ui and HeroUI. Never use DaisyUI.
- Use shadcn/ui by default, HeroUI only where it adds something shadcn/ui lacks
- `@import "@heroui/styles";` is temporarily removed from `client/src/app/globals.css` while no HeroUI components are in use; restore it before adding any HeroUI component
- Wrap HeroUI components with `.heroui-theme` so HeroUI's `--muted` text token maps to `--muted-foreground` without conflicting with shadcn/ui's muted background surface
- PostgreSQL (hosted on Neon) with Prisma ORM; change the schema only through Prisma migrations

## Way of working
- Work on one small task at a time, then stop for review
- Show a plan before writing code
- Ask before adding a package or changing the database models
- If the PRD is unclear or an item is marked (proposed), ask

## Business rules
- Calculate prices, discounts, delivery charges and stock on the server
- Never trust totals sent by the browser
- Use database transactions when an order changes stock or payments
- Store money as whole taka (integers)
- Round percentage discounts down to the nearest whole taka
- Keep prices and delivery charges editable, not hard-coded in components
- Protect every admin page and admin API with a role check on the server

## Design
- Do not design UI on your own. The owner provides the source code of each component
- If a component or screen has no code yet, stop and ask for it
- Keep the given layout and styles; only connect data and logic
- If the given code conflicts with the performance, security or quality rules, explain and ask before changing it
- Mobile first
- Deep brown `#2A110E`, rose gold `#C9976A`, ivory `#F7F0E8`
- Serif headings, sans-serif body text

## Performance
- Use Next.js 16 (latest patch), Prisma 7 and TypeScript 6.0
- For other packages, use compatible stable releases; no beta or canary
- Check official docs for these versions; no deprecated APIs
- Do not upgrade a major version without asking
- Use Server Components by default; add "use client" only for interactivity
- Use next/image for photos and next/font for fonts
- Cache public product pages and refresh them when a product or stock changes
- Never cache carts, orders, accounts or admin data across users
- Add database indexes for common lookups and paginate long lists
- Load heavy parts such as dashboard charts only when needed
- Aim on mobile for LCP under 2.5 s, INP under 200 ms and CLS under 0.1

## Quality
- No `any` types
- Validate all input on the server with Zod
- Handle loading, empty and error states
- Run lint, type check and production build before saying a task is done
- Test order totals, discounts, free testers and stock changes

## Security
- Use a maintained auth library; never write password or session code yourself
- Require two-factor authentication for Owner accounts
- Check login, role and record ownership in every Express API route
- Public sign-up can never create an admin or set a role
- Use secure, HTTP-only, same-site session cookies and protect against CSRF
- Accept only expected fields; use Prisma queries or parameterized SQL to block SQL injection
- Rate limit login, checkout, order tracking, review and coupon requests
- Order tracking needs both order number and phone, and returns minimal data
- Never mark a bKash/Nagad payment as paid without owner verification
- Reject reused transaction IDs
- Limit upload type and size
- Set security headers, including a Content Security Policy
- Never log passwords, tokens or full customer details
- Run `npm audit` and review new packages before adding them
- Test that guests and members cannot reach admin pages, APIs or other orders

## Safety
- Keep secrets in `server/.env`; never commit any `.env` file or put secrets in the client
- Do not delete data or files without asking
