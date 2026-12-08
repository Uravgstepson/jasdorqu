# JasdorQU source architecture

This project uses the Next.js App Router. Route entry points live in `app`,
while reusable UI, business features, infrastructure adapters, and shared
types stay outside route files.

## Boundaries

- `app/`: URL routes, layouts, loading states, and route-level composition.
- `components/`: reusable presentation components grouped by UI or audience.
- `features/`: business capabilities such as catalog, cart, checkout, orders,
  payments, availability, procurement, automation, and auth.
- `lib/`: infrastructure and cross-cutting helpers. Supabase adapters belong in
  `lib/supabase` once the project is configured; secrets must stay server-side.
- `types/`: shared domain contracts that can be used by UI and server code.

Keep route files thin. Business rules should live in a feature module and be
validated at the boundary before they reach persistence or external services.
