// Wirebird listings backend (Cloudflare Worker, single file).
//
// GET /health               -> { ok: true }
// GET /listings?mode=all    -> active sale and rental listings for the pilot city
//                              mode = sale | rent | all (default all)
//
// The RentCast key never leaves this Worker. Results are cached so the site
// can be browsed all day on a handful of upstream requests.

const RENTCAST = "https://api.rentcast.io/v1"
const PILOT = {
    city: "San Jose",
    state: "CA",
    // West, south, east, north. Listings outside this box are dropped.
    bounds: [-122.07, 37.12, -121.58, 37.48],
}
const TYPE_MAP = {
    "Single Family": "House",
    Condo: "Condo",
    Townhouse: "Townhouse",
    Manufactured: "Manufactured",
    "Multi-Family": "Multi-family",
    Apartment: "Apartment",
    Land: "Land",
}
const ENDPOINT = { sale: "/listings/sale", rent: "/listings/rental/long-term" }

export function normalize(row, mode) {
    if (!row || typeof row !== "object") return null
    const lat = Number(row.latitude)
    const lon = Number(row.longitude)
    const price = Number(row.price)
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(price) || price <= 0) return null
    const [w, s, e, n] = PILOT.bounds
    if (lon < w || lon > e || lat < s || lat > n) return null
    if (row.city && row.city !== PILOT.city) return null
    const num = (v) => (Number.isFinite(Number(v)) && v !== null && v !== "" ? Number(v) : null)
    return {
        id: String(row.id || row.formattedAddress || lat + "," + lon),
        address: row.addressLine1 || row.formattedAddress || "Address not provided",
        unit: row.addressLine2 || null,
        hood: PILOT.city + (row.zipCode ? " " + row.zipCode : ""),
        zip: row.zipCode || null,
        mode,
        price,
        beds: num(row.bedrooms) ?? 0,
        baths: num(row.bathrooms) ?? 0,
        sqft: num(row.squareFootage),
        lotSize: num(row.lotSize),
        yearBuilt: num(row.yearBuilt),
        hoaFee: row.hoa && num(row.hoa.fee),
        type: TYPE_MAP[row.propertyType] || row.propertyType || "Home",
        lat,
        lon,
        listedDate: row.listedDate || null,
        lastSeenDate: row.lastSeenDate || null,
        daysOnMarket: num(row.daysOnMarket),
        mlsName: row.mlsName || null,
        source: "RentCast",
    }
}

async function fetchMode(mode, env) {
    const maxPages = Math.max(1, Number(env.MAX_PAGES || 1))
    const out = []
    let total = null
    for (let page = 0; page < maxPages; page++) {
        const url = new URL(RENTCAST + ENDPOINT[mode])
        url.searchParams.set("city", PILOT.city)
        url.searchParams.set("state", PILOT.state)
        url.searchParams.set("status", "Active")
        url.searchParams.set("limit", "500")
        url.searchParams.set("offset", String(page * 500))
        url.searchParams.set("includeTotalCount", "true")
        const res = await fetch(url.toString(), { headers: { "X-Api-Key": env.RENTCAST_API_KEY, Accept: "application/json" } })
        if (!res.ok) throw new Error("rentcast_" + res.status)
        const header = res.headers.get("X-Total-Count")
        if (header !== null && header !== "") total = Number(header)
        const rows = await res.json()
        if (!Array.isArray(rows)) throw new Error("rentcast_shape")
        for (const row of rows) {
            const item = normalize(row, mode)
            if (item) out.push(item)
        }
        if (rows.length < 500) break
    }
    return { listings: out, total, truncated: total !== null && total > maxPages * 500 }
}

// Cache: Workers KV when a CACHE binding exists, otherwise memory for the life of the isolate.
const memory = new Map()
async function cacheGet(env, key) {
    if (env.CACHE) {
        const raw = await env.CACHE.get(key)
        return raw ? JSON.parse(raw) : null
    }
    return memory.get(key) || null
}
async function cachePut(env, key, value) {
    if (env.CACHE) await env.CACHE.put(key, JSON.stringify(value), { expirationTtl: 60 * 60 * 24 * 14 })
    else memory.set(key, value)
}

async function getMode(mode, env, now) {
    const key = "listings:" + PILOT.city + ":" + mode
    const hours = Number(env.CACHE_HOURS || 48)
    const cached = await cacheGet(env, key)
    if (cached && now - cached.fetchedAt < hours * 3600 * 1000) return { ...cached, cache: "fresh" }
    try {
        const fresh = await fetchMode(mode, env)
        const entry = { ...fresh, fetchedAt: now }
        await cachePut(env, key, entry)
        return { ...entry, cache: "miss" }
    } catch (err) {
        // Serve the last good copy rather than an empty map when the provider is down or the quota is spent.
        if (cached) return { ...cached, cache: "stale", error: String(err.message || err) }
        throw err
    }
}

function cors(request, env) {
    const origin = request.headers.get("Origin") || ""
    const allowed = String(env.ALLOWED_ORIGINS || "*").split(",").map((s) => s.trim()).filter(Boolean)
    const ok = allowed.includes("*") || allowed.includes(origin) || allowed.some((a) => a.startsWith("*.") && origin.endsWith(a.slice(1)))
    return {
        "Access-Control-Allow-Origin": allowed.includes("*") ? "*" : ok ? origin : allowed[0] || "null",
        "Access-Control-Allow-Methods": "GET, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        Vary: "Origin",
    }
}
function json(body, status, headers) {
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", ...headers } })
}

export default {
    async fetch(request, env = {}) {
        const headers = cors(request, env)
        if (request.method === "OPTIONS") return new Response(null, { status: 204, headers })
        if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405, headers)
        const url = new URL(request.url)

        if (url.pathname === "/health") return json({ ok: true, pilot: PILOT.city, configured: Boolean(env.RENTCAST_API_KEY) }, 200, headers)

        if (url.pathname === "/listings") {
            if (!env.RENTCAST_API_KEY) return json({ error: "not_configured", message: "RENTCAST_API_KEY is not set on this Worker." }, 503, headers)
            const mode = url.searchParams.get("mode") || "all"
            const modes = mode === "all" ? ["sale", "rent"] : mode === "sale" || mode === "rent" ? [mode] : null
            if (!modes) return json({ error: "bad_mode", message: "mode must be sale, rent or all." }, 400, headers)
            const now = Date.now()
            try {
                const parts = await Promise.all(modes.map((m) => getMode(m, env, now)))
                const listings = parts.flatMap((p) => p.listings)
                return json(
                    {
                        listings,
                        count: listings.length,
                        pilot: { city: PILOT.city, state: PILOT.state, bounds: PILOT.bounds },
                        source: "RentCast",
                        fetchedAt: new Date(Math.min(...parts.map((p) => p.fetchedAt))).toISOString(),
                        cache: parts.map((p) => p.cache),
                        truncated: parts.some((p) => p.truncated),
                        totals: Object.fromEntries(modes.map((m, i) => [m, parts[i].total])),
                    },
                    200,
                    { ...headers, "Cache-Control": "public, max-age=300" }
                )
            } catch (err) {
                return json({ error: "upstream_failed", message: String(err.message || err) }, 502, headers)
            }
        }
        return json({ error: "not_found" }, 404, headers)
    },
}
