// Run with: node test/test.mjs
// Uses a fake RentCast and a fake KV store. No network and no API key needed.
import assert from "node:assert/strict"
import worker, { normalize } from "../worker/listings.js"

const saleRow = {
    id: "101-Example-St,-San-Jose,-CA-95112",
    formattedAddress: "101 Example St, San Jose, CA 95112",
    addressLine1: "101 Example St",
    addressLine2: null,
    city: "San Jose",
    state: "CA",
    zipCode: "95112",
    latitude: 37.34,
    longitude: -121.89,
    propertyType: "Single Family",
    bedrooms: 3,
    bathrooms: 2,
    squareFootage: 1500,
    lotSize: 5800,
    yearBuilt: 1958,
    hoa: { fee: 0 },
    status: "Active",
    price: 1250000,
    listedDate: "2026-11-20T00:00:00.000Z",
    lastSeenDate: "2026-12-04T00:00:00.000Z",
    daysOnMarket: 15,
    mlsName: "ExampleMLS",
}
const rentRow = { ...saleRow, id: "9-Sample-Ave", addressLine1: "9 Sample Ave", propertyType: "Condo", price: 3400, squareFootage: null }
const outside = { ...saleRow, id: "far", latitude: 37.77, longitude: -122.42, city: "San Francisco" }
const broken = { ...saleRow, id: "no-price", price: null }

let upstream = 0
let failUpstream = false
let lastKey = null
globalThis.fetch = async (url, init) => {
    upstream++
    lastKey = init.headers["X-Api-Key"]
    if (failUpstream) return new Response("quota", { status: 429 })
    const rows = String(url).includes("/listings/sale") ? [saleRow, outside, broken] : [rentRow]
    return new Response(JSON.stringify(rows), { status: 200, headers: { "X-Total-Count": String(rows.length) } })
}
function kv() {
    const m = new Map()
    return { get: async (k) => m.get(k) ?? null, put: async (k, v) => void m.set(k, v), _m: m }
}
const get = (path, env, origin) => worker.fetch(new Request("https://api.test" + path, { headers: origin ? { Origin: origin } : {} }), env)

// normalize
const n = normalize(saleRow, "sale")
assert.equal(n.type, "House")
assert.equal(n.hood, "San Jose 95112")
assert.equal(n.address, "101 Example St")
assert.equal(n.source, "RentCast")
assert.equal(normalize(outside, "sale"), null, "outside the pilot is dropped")
assert.equal(normalize(broken, "sale"), null, "no price is dropped")
assert.equal(normalize(rentRow, "rent").sqft, null, "missing square footage stays null, not 0")

// not configured
let res = await get("/listings", {})
assert.equal(res.status, 503)
assert.equal(upstream, 0, "no upstream call without a key")

// health
res = await get("/health", { RENTCAST_API_KEY: "k" })
assert.deepEqual(await res.json(), { ok: true, pilot: "San Jose", configured: true })

// first load: one upstream call per mode
const env = { RENTCAST_API_KEY: "secret-key", CACHE: kv() }
res = await get("/listings", env)
let body = await res.json()
assert.equal(res.status, 200)
assert.equal(upstream, 2)
assert.equal(lastKey, "secret-key")
assert.equal(body.count, 2)
assert.deepEqual(body.listings.map((l) => l.mode).sort(), ["rent", "sale"])
assert.deepEqual(body.cache, ["miss", "miss"])
assert.ok(!JSON.stringify(body).includes("secret-key"), "key never appears in a response")
assert.equal(res.headers.get("Access-Control-Allow-Origin"), "*")

// second load: served from cache
res = await get("/listings?mode=sale", env)
body = await res.json()
assert.equal(upstream, 2, "cached, no new upstream call")
assert.equal(body.count, 1)
assert.deepEqual(body.cache, ["fresh"])

// expired cache and the provider failing: serve the stale copy
for (const [k, v] of env.CACHE._m) env.CACHE._m.set(k, JSON.stringify({ ...JSON.parse(v), fetchedAt: 0 }))
failUpstream = true
res = await get("/listings?mode=sale", env)
body = await res.json()
assert.equal(res.status, 200)
assert.deepEqual(body.cache, ["stale"])
assert.equal(body.count, 1)

// provider failing with nothing cached
res = await get("/listings?mode=sale", { RENTCAST_API_KEY: "k", CACHE: kv() })
assert.equal(res.status, 502)
failUpstream = false

// input checks and CORS
assert.equal((await get("/listings?mode=bogus", env)).status, 400)
assert.equal((await get("/nope", env)).status, 404)
res = await get("/health", { ALLOWED_ORIGINS: "https://wirebird.example,*.framer.app" }, "https://my-site.framer.app")
assert.equal(res.headers.get("Access-Control-Allow-Origin"), "https://my-site.framer.app")
res = await get("/health", { ALLOWED_ORIGINS: "https://wirebird.example" }, "https://evil.example")
assert.equal(res.headers.get("Access-Control-Allow-Origin"), "https://wirebird.example")
res = await worker.fetch(new Request("https://api.test/listings", { method: "OPTIONS" }), env)
assert.equal(res.status, 204)
res = await worker.fetch(new Request("https://api.test/listings", { method: "POST" }), env)
assert.equal(res.status, 405)

console.log("All tests passed. Upstream calls made:", upstream)
