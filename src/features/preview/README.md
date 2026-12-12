# Development Preview Mode

Preview mode serves invented DEMO data through the same customer API used by the PostgreSQL-backed application. The server chooses the data provider; the browser flag is never an authorization or environment boundary.

## Enable and disable

- `npm run dev` enables preview mode by default.
- For a local PostgreSQL-backed development run, set the server-side `JASDORQU_PREVIEW_MODE=disabled`, configure the normal database/guest/admin environment, and restart the server.
- Staging requires both `JASDORQU_APP_ENV=staging` and `JASDORQU_PREVIEW_STAGING_APPROVED=true`. Approval must be an explicit deployment decision.
- `NODE_ENV=production` does not enable preview mode. `NEXT_PUBLIC_APP_MODE` is not used as a security guard.

The `.env.example` file lists these variables without credentials. Never copy production secrets into a preview environment.

## What is simulated

The preview provider supplies one DEMO merchant, two DEMO outlets, eight products across the existing categories, variants, customizations, prices, availability, and in-memory stock. Demo cart and order requests are validated on the server. New orders and payment attempts are held in a process-local preview store; two example orders are seeded per preview session.

Payment attempts use the mock provider. The preview-only simulation endpoint generates a signed event server-side and passes it through the payment webhook handler. No provider, payment network, WhatsApp message, external webhook, or real transaction is contacted. The database-backed mock webhook endpoint is disabled while preview mode is active.

The admin dashboard reads and mutates separate DEMO rows. Changes are temporary and do not write to PostgreSQL. All screens mark preview content as DEMO.

## API provider boundary

`src/features/customer/server/customer-data-provider.ts` selects the preview or PostgreSQL customer data provider using server-side environment checks. Existing route paths remain the UI boundary:

- `GET /api/outlets`
- `GET /api/catalog?outletId=...`
- `POST /api/orders/quote`
- `GET|POST /api/orders`
- `GET|POST /api/orders/[orderId]/payment`
- `POST /api/preview/payments/simulate` (preview only)
- `GET|POST|PATCH /api/admin/operations`

In normal production mode, the existing PostgreSQL order, payment, webhook, and admin implementations remain in place. No migration is required for preview mode.

## Runtime limitations

Preview orders, payment state, and admin edits use process memory and reset when the server restarts. Multiple staging instances do not share that memory, so this implementation is for local development or an explicitly approved single-instance staging preview—not persistent staging data.
