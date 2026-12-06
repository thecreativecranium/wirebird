# Wirebird

Standalone site for the San Jose pilot: a React front end plus a small Cloudflare Worker for the API routes. One deploy serves both.

## What is in it

| Part | Status |
| --- | --- |
| Address search (OpenStreetMap, Photon) | Live in the browser, no key |
| City record: zoning, General Plan, growth area, planning applications, permits (City of San José GIS) | Live in the browser, no key |
| Map and nearby places in 12 categories (OpenFreeMap, Overpass) | Live in the browser, no key |
| Browse homes | Labeled demonstration listings until a RentCast key is set, then licensed live listings |
| Early list form | Saves to a KV store once one is bound; says "not connected" until then |
| Schools, hazards, transit, noise, crime, value history, HOA | Not built. Listed on the report as not connected |

## Run it locally

    npm install
    npm run dev        # front end only, http://localhost:5173
    npm test           # Worker tests, no network or keys needed

## Put it online (GitHub Pages)

Every push to `main` builds and publishes the site through GitHub Actions. One-time setup: repo Settings, Pages, Source: GitHub Actions. On Pages the browse section shows labeled sample listings and the early list form reports that signups are not connected, because both need the Worker below.

## Add the API later (Cloudflare, free tier)

1. Create a free Cloudflare account.
2. `npm install`
3. `npx wrangler login`
4. `npm run deploy`  It prints the site's address (wirebird.<your-subdomain>.workers.dev).

Optional, in any order, each followed by `npm run deploy`:

- Early list: `npx wrangler kv namespace create SIGNUPS`, paste the id into `wrangler.toml`, uncomment the block. Read signups with `npx wrangler kv key list --binding SIGNUPS --remote`.
- Live listings: get a RentCast API key (free plan: 50 requests a month), then `npx wrangler secret put RENTCAST_API_KEY`. Also create the `CACHE` namespace the same way so the quota is not spent on repeat visits. Never put the key in a file or in chat.
- Your own domain: add it under the Worker's Settings, Domains and Routes.

## Layout

    src/App.tsx                    pages, navigation, footer
    src/components/AddressSearch   hero search
    src/components/HomeDiscovery   list and map of homes
    src/components/Report          the location report
    worker/index.js                /api/health, /api/early-list, static files
    worker/listings.js             /api/listings (RentCast, cached)

## Before you invite the public

- Photon and Overpass are shared community services with fair-use limits. Fine for a pilot, not for real traffic; plan a paid geocoder and your own places source.
- RentCast provides no photos, so listing cards use a drawn placeholder.
- Have a fair housing attorney review the report before adding crime or demographic data.
