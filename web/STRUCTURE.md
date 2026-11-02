# web/ — Prop Line Ledger site

Next.js 16 (App Router) + Tailwind v4 + Supabase Auth/Postgres + Stripe Billing,
deployed to Vercel with **Root Directory = `web`**. Lives beside the collector in
the same repo and reads the same Supabase tables the collector writes.

✅ = exists now · ⏳ = next steps

```
nba-pick/
├── collector/                      existing — GitHub Actions writes games, prop_snapshots, graded
├── supabase/
│   └── migrations/
│       └── 20261102230000_web_subscriptions.sql   ✅ profiles, RLS gate, get_ledger()
└── web/
    ├── .env.example                ✅ every variable, what it's for, which are public
    ├── next.config.ts              ✅ security headers, stripe kept server-side
    ├── package.json                ✅
    ├── postcss.config.mjs          ✅ Tailwind v4 plugin
    ├── tsconfig.json               ✅ strict
    └── src/
        ├── proxy.ts                ⏳ refreshes the Supabase session cookie on every request
        │                              (Next 16 renamed middleware.ts → proxy.ts; the old name
        │                               is deprecated)
        ├── app/
        │   ├── globals.css         ✅ design tokens from the ledger artifact (dark default)
        │   ├── layout.tsx          ✅ placeholder → ⏳ fonts + header
        │   ├── page.tsx            ✅ placeholder → ⏳ landing + pricing
        │   ├── not-found.tsx       ⏳ branded 404
        │   ├── error.tsx           ⏳ branded error boundary
        │   ├── (auth)/
        │   │   ├── login/page.tsx          ⏳
        │   │   └── signup/page.tsx         ⏳
        │   ├── auth/
        │   │   ├── callback/route.ts       ⏳ email-confirm / magic-link code exchange
        │   │   └── signout/route.ts        ⏳ POST only
        │   ├── account/page.tsx            ⏳ plan, renewal date, "Manage billing"
        │   ├── dashboard/
        │   │   ├── layout.tsx              ⏳ THE GATE: no user → /login, not active → /#pricing
        │   │   ├── page.tsx                ⏳ server component, calls get_ledger()
        │   │   ├── ledger-table.tsx        ⏳ client: sort, scan, color by over/under
        │   │   └── filters.tsx             ⏳ client: date, team, market; state in the URL
        │   └── api/stripe/
        │       ├── checkout/route.ts       ⏳ POST → Stripe Checkout session
        │       ├── portal/route.ts         ⏳ POST → Stripe Billing Portal
        │       └── webhook/route.ts        ⏳ verifies signature, writes profiles
        └── lib/
            ├── env.ts              ✅ public vars, read lazily
            ├── env.server.ts       ✅ secrets, `server-only`, Stripe test/live guard
            ├── plans.ts            ⏳ Monthly / Yearly → Stripe price ids
            ├── odds.ts             ⏳ decimal ↔ American, de-vig, formatting
            ├── stripe.ts           ⏳ lazy Stripe client
            └── supabase/
                ├── client.ts       ⏳ browser client (publishable key)
                ├── server.ts       ⏳ server-component client (cookie session)
                ├── admin.ts        ⏳ service-role client — webhook only
                └── database.types.ts  ⏳ generated: `npm run db:types`
```

## How a request flows

1. **Visitor** hits `/` → static landing page, no database call.
2. **Signs up** → Supabase Auth creates `auth.users` → trigger creates `profiles` row
   with `subscription_status = 'inactive'`.
3. **Clicks Subscribe** → `/api/stripe/checkout` creates (or reuses) a Stripe customer,
   stores its id on the profile, opens Checkout with `client_reference_id = user id`.
4. **Pays** → Stripe calls `/api/stripe/webhook` → signature verified → event id
   recorded in `stripe_events` (duplicates ignored) → profile updated with status,
   price, interval, paid-through date. Service-role key; the only writer of
   subscription fields.
5. **Opens `/dashboard`** → layout checks the session and profile → page calls
   `get_ledger(from, to)` with the **user's own session**, so RLS applies.
   A lapsed user who somehow skipped the redirect still gets zero rows, because
   the database enforces the gate, not the page.

## Webhook events handled

| Event | Why |
|---|---|
| `checkout.session.completed` | Links the Stripe customer to the user the first time |
| `customer.subscription.created` | Sets status, plan, paid-through date |
| `customer.subscription.updated` | **Not in the original list but required.** Fires on renewal, plan switch, cancel-at-period-end, and failed payment → `past_due`. Without it, those changes never reach the database |
| `customer.subscription.deleted` | Status → `canceled`, access ends |
| `invoice.paid` | Extends the paid-through date each billing cycle |

## Vercel setup

- Root Directory: `web` · Framework preset: Next.js · Node 20+
- Environment variables: everything in `.env.example`, set separately for
  Production (live Stripe keys) and Preview (test Stripe keys).
  `env.server.ts` refuses to run with the wrong mode for the environment.
- Supabase Auth → URL Configuration: add the production URL and
  `https://*-<team>.vercel.app/**` as redirect URLs, or email links 404 on previews.
- Stripe webhook endpoint: `https://<domain>/api/stripe/webhook`. Its signing
  secret differs from the one `stripe listen` prints locally.
