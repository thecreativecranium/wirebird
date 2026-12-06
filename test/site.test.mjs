// Run with: node test/site.test.mjs   (no network, no keys)
import assert from "node:assert/strict"
import worker from "../worker/index.js"
globalThis.fetch = async () => new Response(JSON.stringify([{ id: "a", addressLine1: "1 Test St", city: "San Jose", zipCode: "95112", latitude: 37.34, longitude: -121.89, propertyType: "Condo", price: 900000 }]), { status: 200 })
const kv = () => { const m = new Map(); return { get: async (k) => m.get(k) ?? null, put: async (k, v) => void m.set(k, v), _m: m } }
const call = (path, env, init) => worker.fetch(new Request("https://wirebird.test" + path, init), env)
const post = (env, body, headers = {}) => call("/api/early-list", env, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) })

let r = await call("/api/health", {})
assert.deepEqual(await r.json(), { ok: true, pilot: "San Jose", configured: false, signups: false })
r = await call("/api/listings", {})
assert.equal(r.status, 503, "listings without a key say not configured")
r = await call("/api/listings?mode=sale", { RENTCAST_API_KEY: "k" })
assert.equal(r.status, 200)
assert.equal((await r.json()).listings[0].address, "1 Test St")

assert.equal((await post({}, { email: "a@b.co" })).status, 503, "no store: nothing saved, says so")
const store = kv()
assert.equal((await post({ SIGNUPS: store }, { email: "nope" })).status, 400)
assert.equal((await post({ SIGNUPS: store }, "{bad")).status, 400)
assert.equal((await post({ SIGNUPS: store }, { email: "a@b.co" }, { Origin: "https://evil.test" })).status, 403)
assert.equal((await call("/api/early-list", { SIGNUPS: store })).status, 405)
r = await post({ SIGNUPS: store }, { email: " Ana@Example.com ", name: "Ana", note: "x".repeat(5000) }, { Origin: "https://wirebird.test" })
assert.equal(r.status, 200)
const saved = JSON.parse(store._m.get("signup:ana@example.com"))
assert.equal(saved.name, "Ana")
assert.equal(saved.note.length, 1000)

r = await call("/property", { ASSETS: { fetch: async () => new Response("page") } })
assert.equal(await r.text(), "page", "pages come from the static assets")
console.log("Site tests passed")
