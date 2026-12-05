# Astro Frontend

A minimal storefront built with [Astro](https://astro.build) and React. It exposes a product catalog with a client-side cart and PayU checkout integration.

## Project Structure

```
/
├── public/                # Static assets
└── src/
    ├── api/               # TypeScript API clients for products and categories
    ├── components/        # React components (cart, product lists, checkout, etc.)
    ├── config/            # Site configuration
    ├── hooks/             # Reusable React hooks
    ├── layouts/           # Shared page layouts
    ├── lib/               # Utility helpers (HTTP, assets, slug helpers)
    ├── pages/             # Astro pages & API routes
    ├── stores/            # Global state (e.g., shopping cart)
    └── styles/            # Global CSS and Tailwind setup
```

## Tooling

| Command | Action |
| --- | --- |
| `npm install` | Install dependencies |
| `npm run dev` | Start a dev server at `http://localhost:4321` |
| `npm run build` | Build the production site to `dist/` |
| `npm run preview` | Preview the built site locally |
| `npm run start` | Run the built server (`node ./dist/server/entry.mjs`) |
| `npm run astro ...` | Run Astro CLI commands like `npm run astro -- --help` |

## Features

### Shopping cart

Items can be added from product pages and are stored in a [Zustand](https://github.com/pmndrs/zustand) store that persists to `localStorage`. The cart drawer allows updating quantities or removing items.

### Wompi checkout

The shipping form posts to `/api/checkout/prepare`, which re-quotes on the server, creates the pending order in Django and returns the Wompi Web Checkout fields (Django computes the integrity signature; no Wompi credential lives in this app). A temporary `GET` form sends the buyer to `https://checkout.wompi.co/p/`; Wompi redirects back to `/checkout/response?id=<transaction>`, which asks Django for the verified status. Only server env var: `WOMPI_REDIRECT_URL` (optional, defaults to `/checkout/response` on the same domain).

