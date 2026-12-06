// Wirebird site Worker: serves the built site and the /api routes.
//   GET  /api/health      -> { ok, pilot, configured, signups }
//   GET  /api/listings    -> licensed listings (needs RENTCAST_API_KEY)
//   POST /api/early-list  -> stores a signup in KV (needs the SIGNUPS binding)
import listings from "./listings.js"

const json = (body, status) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } })
const clean = (v, max) => String(v == null ? "" : v).replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max)

async function earlyList(request, env) {
    if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405)
    // Same-origin only: a browser on another site cannot post here.
    const origin = request.headers.get("Origin")
    if (origin && new URL(origin).host !== new URL(request.url).host) return json({ error: "forbidden" }, 403)
    if (!env.SIGNUPS) return json({ error: "not_configured", message: "No SIGNUPS store is bound to this Worker." }, 503)
    let body
    try {
        body = await request.json()
    } catch (e) {
        return json({ error: "bad_request" }, 400)
    }
    const email = clean(body && body.email, 200).toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "bad_email" }, 400)
    const entry = { email, name: clean(body.name, 120), area: clean(body.area, 120), note: clean(body.note, 1000), at: new Date().toISOString() }
    await env.SIGNUPS.put("signup:" + email, JSON.stringify(entry))
    return json({ ok: true }, 200)
}

export default {
    async fetch(request, env = {}) {
        const url = new URL(request.url)
        if (url.pathname === "/api/early-list") return earlyList(request, env)
        if (url.pathname === "/api/health") return json({ ok: true, pilot: "San Jose", configured: Boolean(env.RENTCAST_API_KEY), signups: Boolean(env.SIGNUPS) }, 200)
        if (url.pathname.startsWith("/api/")) {
            const inner = new URL(request.url)
            inner.pathname = url.pathname.slice(4)
            return listings.fetch(new Request(inner.toString(), request), env)
        }
        if (env.ASSETS) return env.ASSETS.fetch(request)
        return new Response("Not found", { status: 404 })
    },
}
