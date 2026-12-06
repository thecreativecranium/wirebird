import { useEffect, useRef, useState, type ReactNode } from "react"

// ---------- Sun position (standard astronomical formulas, no data source needed) ----------
const RAD = Math.PI / 180
export function sunPosition(date: number, lat: number, lon: number) {
    const d = date / 86400000 - 0.5 + 2440588 - 2451545
    const M = RAD * (357.5291 + 0.98560028 * d)
    const C = RAD * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M))
    const L = M + C + RAD * 102.9372 + Math.PI
    const e = RAD * 23.4397
    const dec = Math.asin(Math.sin(L) * Math.sin(e))
    const ra = Math.atan2(Math.sin(L) * Math.cos(e), Math.cos(L))
    const phi = RAD * lat
    const H = RAD * (280.16 + 360.9856235 * d) + RAD * lon - ra
    const altitude = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H))
    // Compass bearing of the sun: 0 = north, 90 = east.
    const azimuth = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi)) + Math.PI
    return { altitude, azimuth }
}
// Pacific wall-clock time to a UTC timestamp, daylight saving included.
export function pacificToUtc(y: number, m: number, d: number, minutes: number) {
    const want = Date.UTC(y, m, d, 0, minutes)
    const guess = want + 8 * 3600000
    const p: Record<string, number> = {}
    new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" })
        .formatToParts(new Date(guess))
        .forEach((x) => { if (x.type !== "literal") p[x.type] = Number(x.value) })
    const shown = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute)
    return want - (shown - guess)
}
const COMPASS = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"]
const compass = (bearing: number) => COMPASS[((Math.round(bearing / (Math.PI / 4)) % 8) + 8) % 8]
const FT = 3.28084

// ---------- Building data (OpenStreetMap through Overpass) ----------
type Pt = [number, number] // metres east, metres north of the address
type Bldg = { id: number; ring: Pt[]; h: number; recorded: boolean; pitched: boolean; area: number; cx: number; cy: number; kind: string }
type Road = { pts: Pt[]; w: number }
export type Scene = { buildings: Bldg[]; roads: Road[]; trees: Pt[]; target: Bldg | null }

function ringArea(r: Pt[]) {
    let a = 0
    for (let i = 0; i < r.length; i++) { const j = (i + 1) % r.length; a += r[i][0] * r[j][1] - r[j][0] * r[i][1] }
    return a / 2
}
function inside(r: Pt[], x: number, y: number) {
    let hit = false
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        if (r[i][1] > y !== r[j][1] > y && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) hit = !hit
    }
    return hit
}
function heightOf(tags: any, area: number): { h: number; recorded: boolean } {
    const h = parseFloat(tags.height)
    if (h > 1.5 && h < 400) return { h, recorded: true }
    const lv = parseFloat(tags["building:levels"])
    if (lv > 0 && lv < 100) return { h: lv * 3, recorded: true }
    const k = tags.building
    if (/^(garage|garages|shed|carport|roof|hut)$/.test(k)) return { h: 2.8, recorded: false }
    if (/^(apartments|hotel|dormitory)$/.test(k)) return { h: 12, recorded: false }
    if (area > 900) return { h: 8, recorded: false }
    return { h: 3.4, recorded: false } // assumed single story
}
const ROAD_W: Record<string, number> = { motorway: 16, trunk: 14, primary: 13, secondary: 11, tertiary: 9, residential: 7.5, unclassified: 7, service: 4, living_street: 6, footway: 1.6, path: 1.4, cycleway: 2, pedestrian: 4, steps: 1.6 }

export function parseScene(data: any, lat: number, lon: number): Scene {
    const kx = 111320 * Math.cos(lat * RAD)
    const proj = (g: any): Pt => [(g.lon - lon) * kx, (g.lat - lat) * 110540]
    const buildings: Bldg[] = []
    const roads: Road[] = []
    const trees: Pt[] = []
    ;(data.elements || []).forEach((el: any) => {
        const tags = el.tags || {}
        if (el.type === "node" && tags.natural === "tree" && el.lat != null) trees.push(proj(el))
        if (el.type !== "way" || !el.geometry) return
        const pts: Pt[] = el.geometry.map(proj)
        if (tags.building) {
            if (pts.length < 4) return
            const ring = pts.slice(0, -1)
            let area = ringArea(ring)
            if (area < 0) { ring.reverse(); area = -area }
            if (area < 6) return
            const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length
            const cy = ring.reduce((s, p) => s + p[1], 0) / ring.length
            const hh = heightOf(tags, area)
            const flat = /^(commercial|retail|industrial|warehouse|apartments|office|garage|garages|carport|school|hospital|parking)$/.test(tags.building) || area > 450 || tags["roof:shape"] === "flat"
            buildings.push({ id: el.id, ring, h: hh.h, recorded: hh.recorded, pitched: !flat, area, cx, cy, kind: String(tags.building) })
        } else if (tags.highway && ROAD_W[tags.highway]) {
            roads.push({ pts, w: ROAD_W[tags.highway] })
        }
    })
    let target = buildings.filter((b) => inside(b.ring, 0, 0))[0] || null
    if (!target) {
        const near = buildings.map((b) => ({ b, d: Math.hypot(b.cx, b.cy) })).sort((a, b) => a.d - b.d)[0]
        if (near && near.d < 35) target = near.b
    }
    return { buildings, roads, trees, target }
}
function fetchScene(lat: number, lon: number): Promise<Scene> {
    const a = "(around:120," + lat + "," + lon + ");"
    const q = '[out:json][timeout:25];(way["building"]' + a + 'way["highway"]' + a + 'node["natural"="tree"]' + a + ");out geom;"
    const ask = (url: string) =>
        fetch(url, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "data=" + encodeURIComponent(q) }).then((r) => {
            if (!r.ok) throw new Error("overpass " + r.status)
            return r.json()
        })
    return ask("https://overpass-api.de/api/interpreter").catch(() => ask("https://overpass.kumi.systems/api/interpreter")).then((d) => parseScene(d, lat, lon))
}

// ---------- Geometry helpers ----------
function segDist(p: Pt, a: Pt, b: Pt) {
    const vx = b[0] - a[0], vy = b[1] - a[1]
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / (vx * vx + vy * vy || 1)))
    return Math.hypot(p[0] - a[0] - vx * t, p[1] - a[1] - vy * t)
}
function ringDist(a: Pt[], b: Pt[]) {
    let best = Infinity
    for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) {
        best = Math.min(best, segDist(a[i], b[j], b[(j + 1) % b.length]), segDist(b[j], a[i], a[(i + 1) % a.length]))
    }
    return best
}
/** Gaps between the home and the buildings around it, measured wall to wall from the mapped outlines. */
export function neighbours(s: Scene) {
    const t = s.target
    if (!t) return []
    return s.buildings
        .filter((b) => b !== t && Math.hypot(b.cx - t.cx, b.cy - t.cy) < 60)
        .map((b) => ({ id: b.id, gap: ringDist(t.ring, b.ring), side: compass(Math.atan2(b.cx - t.cx, b.cy - t.cy)) }))
        .sort((a, b) => a.gap - b.gap)
        .slice(0, 4)
}
// Tightest rectangle around the outline, turned to face the nearest street.
function frame(t: Bldg, roads: Road[]) {
    let best: any = null
    for (let i = 0; i < t.ring.length; i++) {
        const p = t.ring[i], q = t.ring[(i + 1) % t.ring.length]
        const a = Math.atan2(q[1] - p[1], q[0] - p[0]), c = Math.cos(a), s = Math.sin(a)
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
        t.ring.forEach((r) => { const x = r[0] * c + r[1] * s, y = -r[0] * s + r[1] * c; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) })
        const area = (x1 - x0) * (y1 - y0)
        if (!best || area < best.area) best = { area, c, s, mx: (x0 + x1) / 2, my: (y0 + y1) / 2, hx: (x1 - x0) / 2, hy: (y1 - y0) / 2 }
    }
    const centre: Pt = [best.mx * best.c - best.my * best.s, best.mx * best.s + best.my * best.c]
    const u: Pt = [best.c, best.s], v: Pt = [-best.s, best.c]
    let road: Pt | null = null, rd = Infinity
    roads.forEach((r) => {
        if (r.w < 4) return
        for (let i = 0; i < r.pts.length - 1; i++) {
            const a = r.pts[i], b = r.pts[i + 1], vx = b[0] - a[0], vy = b[1] - a[1]
            const k = Math.max(0, Math.min(1, ((centre[0] - a[0]) * vx + (centre[1] - a[1]) * vy) / (vx * vx + vy * vy || 1)))
            const p: Pt = [a[0] + vx * k, a[1] + vy * k], d = Math.hypot(p[0] - centre[0], p[1] - centre[1]) - r.w / 2
            if (d < rd) { rd = d; road = p }
        }
    })
    const to: Pt = road ? [(road as Pt)[0] - centre[0], (road as Pt)[1] - centre[1]] : [0, -1]
    // Candidate facing directions: [direction, half depth along it, half width across it].
    const opts: [Pt, number, number][] = [[u, best.hx, best.hy], [[-u[0], -u[1]], best.hx, best.hy], [v, best.hy, best.hx], [[-v[0], -v[1]], best.hy, best.hx]]
    const pick = opts.slice().sort((a, b) => b[0][0] * to[0] + b[0][1] * to[1] - (a[0][0] * to[0] + a[0][1] * to[1]))[0]
    const f = pick[0]
    const yard = road ? Math.min(9, Math.max(3.5, rd - pick[1] - 1.5)) : 6
    return { centre, f, s: [f[1], -f[0]] as Pt, hf: pick[1], hs: pick[2], yard }
}

const SEASONS: [string, number, number][] = [["Today", -1, -1], ["Mar 20", 2, 20], ["Jun 21", 5, 21], ["Sep 22", 8, 22], ["Dec 21", 11, 21]]
function clock(min: number) {
    const h = Math.floor(min / 60), m = min % 60
    return ((h + 11) % 12) + 1 + ":" + (m < 10 ? "0" : "") + m + (h < 12 ? " AM" : " PM")
}
const LENSES: { k: string; n: string; live: boolean; soon?: string }[] = [
    { k: "sun", n: "Sunlight", live: true },
    { k: "privacy", n: "Neighbors", live: true },
    { k: "solar", n: "Solar", live: true },
    { k: "noise", n: "Noise", live: false, soon: "Road, rail and flight-path noise from the federal transportation noise map. Not connected yet, so nothing is shown." },
    { k: "terrain", n: "Elevation", live: false, soon: "Ground elevation and slope from the national elevation survey. Not connected yet." },
    { k: "trees", n: "Tree cover", live: false, soon: "Canopy height and coverage from public aerial laser scans. Not connected yet. Only individually mapped trees appear in the model today." },
    { k: "wind", n: "Wind", live: false, soon: "Prevailing wind from the nearest weather station. Airflow around a single house cannot be simulated credibly, so this will stay a regional reading." },
    { k: "views", n: "Views", live: false, soon: "What is visible from the home needs real building and tree heights first. Planned after the elevation and tree data." },
]

/** Interactive model of the home at an address, with lenses that change what the model shows. */
export default function HomeModel({ lat, lon, header, onFacts }: { lat: number; lon: number; header?: ReactNode; onFacts?: (f: any) => void }) {
    const mount = useRef<HTMLDivElement>(null)
    const api = useRef<any>(null)
    const [state, setState] = useState("loading")
    const [scene, setScene] = useState<Scene | null>(null)
    const [ready, setReady] = useState(0)
    const now = new Date()
    const [minutes, setMinutes] = useState(Math.min(1140, Math.max(420, Math.round((now.getHours() * 60 + now.getMinutes()) / 15) * 15)))
    const [season, setSeason] = useState(0)
    const [playing, setPlaying] = useState(false)
    const [north, setNorth] = useState(0)
    const [lens, setLens] = useState("")
    const [around, setAround] = useState(false)

    const md = season === 0 ? [now.getMonth(), now.getDate()] : [SEASONS[season][1], SEASONS[season][2]]
    const sun = sunPosition(pacificToUtc(now.getFullYear(), md[0], md[1], minutes), lat, lon)
    const showAround = around || lens === "privacy"
    const near = scene ? neighbours(scene) : []

    useEffect(() => {
        let dead = false
        setState("loading")
        fetchScene(lat, lon)
            .then((s) => {
                if (dead) return
                setScene(s)
                setState(s.buildings.length ? "ready" : "empty")
                if (onFacts && s.target) onFacts({ area: s.target.area, h: s.target.h, recorded: s.target.recorded })
            })
            .catch(() => { if (!dead) setState("error") })
        return () => { dead = true }
    }, [lat, lon])

    useEffect(() => {
        if (!scene || state !== "ready" || !mount.current) return
        let dead = false
        let cleanup = () => {}
        Promise.all([import("three"), import("three/examples/jsm/controls/OrbitControls.js")])
            .then(([T, OC]: any[]) => {
                if (dead || !mount.current) return
                const el = mount.current
                const renderer = new T.WebGLRenderer({ antialias: true, alpha: true })
                renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
                renderer.shadowMap.enabled = true
                renderer.shadowMap.type = T.PCFSoftShadowMap
                renderer.toneMapping = T.ACESFilmicToneMapping
                renderer.toneMappingExposure = 1.05
                el.appendChild(renderer.domElement)
                renderer.domElement.setAttribute("role", "img")
                renderer.domElement.setAttribute("aria-label", "3D model of the home. Drag to rotate.")
                renderer.domElement.style.touchAction = "pan-y"
                const world = new T.Scene()
                const home = new T.Group(), ctx = new T.Group()
                world.add(home, ctx)
                ctx.visible = false
                const t = scene.target
                const fr = t ? frame(t, scene.roads) : null
                const focus = new T.Vector3(fr ? fr.centre[0] : 0, 1.6, fr ? -fr.centre[1] : 0)

                const tex = (draw: (g: CanvasRenderingContext2D, n: number) => void, n: number) => {
                    const c = document.createElement("canvas")
                    c.width = c.height = n
                    draw(c.getContext("2d")!, n)
                    const x = new T.CanvasTexture(c)
                    x.wrapS = x.wrapT = T.RepeatWrapping
                    x.colorSpace = T.SRGBColorSpace
                    x.anisotropy = 8
                    return x
                }
                const mat = (c: string, o: any = {}) => new T.MeshStandardMaterial({ color: c, roughness: 0.9, metalness: 0, side: T.DoubleSide, ...o })
                const add = (g: any, m: any, parent: any, cast = true) => { const mesh = new T.Mesh(g, m); mesh.castShadow = cast; mesh.receiveShadow = true; parent.add(mesh); return mesh }
                const shapeOf = (ring: Pt[]) => new T.Shape(ring.map((p) => new T.Vector2(p[0], p[1])))
                const grow = (ring: Pt[], cx: number, cy: number, k: number) => ring.map((p) => [cx + (p[0] - cx) * k, cy + (p[1] - cy) * k] as Pt)
                const slab = (ring: Pt[], y0: number, y1: number, m: any, parent: any, cast = true) => {
                    const mesh = add(new T.ExtrudeGeometry(shapeOf(ring), { depth: y1 - y0, bevelEnabled: false }), m, parent, cast)
                    mesh.rotation.x = -Math.PI / 2
                    mesh.position.y = y0
                    return mesh
                }
                const hip = (b: Bldg, m: any, parent: any, over: number) => {
                    const rise = Math.min(3.2, 0.9 + Math.sqrt(b.area) * 0.16), pos: number[] = []
                    const top = grow(b.ring, b.cx, b.cy, 0.22), eave = grow(b.ring, b.cx, b.cy, over)
                    for (let i = 0; i < eave.length; i++) {
                        const j = (i + 1) % eave.length
                        const A = [eave[i][0], b.h, -eave[i][1]], B = [eave[j][0], b.h, -eave[j][1]], C2 = [top[j][0], b.h + rise, -top[j][1]], D = [top[i][0], b.h + rise, -top[i][1]]
                        pos.push(...A, ...B, ...C2, ...A, ...C2, ...D)
                    }
                    const g = new T.BufferGeometry()
                    g.setAttribute("position", new T.Float32BufferAttribute(pos, 3))
                    g.computeVertexNormals()
                    add(g, m, parent)
                    const cap = add(new T.ShapeGeometry(shapeOf(top)), m, parent)
                    cap.rotation.x = -Math.PI / 2
                    cap.position.y = b.h + rise
                }

                // ----- Surroundings: plain massing, shown on request -----
                const ground = add(new T.CylinderGeometry(132, 136, 3, 96), mat("#d5dfcc"), ctx, false)
                ground.position.y = -1.56
                const roadMat = mat("#f3f2ec")
                scene.roads.forEach((r) => {
                    for (let i = 0; i < r.pts.length - 1; i++) {
                        const a = r.pts[i], b = r.pts[i + 1], mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2
                        if (Math.hypot(mx, my) > 124) continue
                        const m = add(new T.PlaneGeometry(Math.hypot(b[0] - a[0], b[1] - a[1]) + r.w * 0.5, r.w), roadMat, ctx, false)
                        m.rotation.x = -Math.PI / 2
                        m.rotation.z = Math.atan2(b[1] - a[1], b[0] - a[0])
                        m.position.set(mx, -0.03, -my)
                    }
                })
                const wallN = mat("#f1efe8"), roofN = mat("#cfd4c9"), wallH = mat("#e8b84a"), tint: Record<number, any> = {}
                scene.buildings.forEach((b) => {
                    if (b === t || Math.hypot(b.cx, b.cy) > 126) return
                    const g = new T.Group()
                    ctx.add(g)
                    tint[b.id] = slab(b.ring, 0, b.h, wallN, g)
                    if (b.pitched) hip(b, roofN, g, 1.05)
                })
                const trunk = mat("#8a6f55"), leaves = [mat("#6f9a66"), mat("#82a878"), mat("#5f8a5a")]
                const tree = (p: Pt, parent: any, size: number) => {
                    const a = add(new T.CylinderGeometry(0.2 * size, 0.32 * size, 3 * size, 8), trunk, parent)
                    a.position.set(p[0], 1.5 * size, -p[1])
                    ;[[0, 4.6, 0, 2.4], [1.1, 3.9, 0.5, 1.7], [-0.9, 4.1, -0.7, 1.8]].forEach((c, i) => {
                        const m = add(new T.IcosahedronGeometry(c[3] * size, 2), leaves[i], parent)
                        m.position.set(p[0] + c[0] * size, c[1] * size, -p[1] + c[2] * size)
                    })
                }

                // ----- The home: mapped outline with illustrative detail -----
                let radius = 16
                if (t && fr) {
                    const P = (x: number, y: number): Pt => [fr.centre[0] + fr.s[0] * x + fr.f[0] * y, fr.centre[1] + fr.s[1] * x + fr.f[1] * y]
                    const x1 = fr.hs + 4, y0 = -(fr.hf + 4.5), y1 = fr.hf + fr.yard + 2.6, rr = 2.6
                    radius = Math.hypot(x1, Math.max(-y0, y1)) + 1
                    const lot: Pt[] = []
                    ;[[x1 - rr, y1 - rr, 0], [-x1 + rr, y1 - rr, 90], [-x1 + rr, y0 + rr, 180], [x1 - rr, y0 + rr, 270]].forEach((c) => {
                        for (let k = 0; k <= 8; k++) { const a = (c[2] + k * 11.25) * RAD; lot.push(P(c[0] + Math.cos(a) * rr, c[1] + Math.sin(a) * rr)) }
                    })
                    if (ringArea(lot) < 0) lot.reverse()
                    const grass = tex((g, n) => {
                        g.fillStyle = "#86a86c"; g.fillRect(0, 0, n, n)
                        for (let i = 0; i < 2600; i++) { g.fillStyle = ["#7c9f63", "#91b377", "#799a60", "#9aba80"][i % 4]; g.fillRect(Math.random() * n, Math.random() * n, 1.5, 2.5) }
                    }, 128)
                    grass.repeat.set(0.35, 0.35)
                    slab(lot, -0.7, 0, [mat("#ffffff", { map: grass }), mat("#d9cdb6")], home)
                    const paving = mat("#d7d0c4")
                    const strip = (xa: number, xb: number, ya: number, yb: number) => {
                        const ring: Pt[] = [P(xa, ya), P(xb, ya), P(xb, yb), P(xa, yb)]
                        if (ringArea(ring) < 0) ring.reverse()
                        const m = add(new T.ShapeGeometry(shapeOf(ring)), paving, home, false)
                        m.rotation.x = -Math.PI / 2
                        m.position.y = 0.025
                    }
                    strip(-x1 + rr, x1 - rr, y1 - 2.3, y1 - 0.9)

                    const levels = Math.max(1, Math.round(t.h / 3.1))
                    const siding = tex((g, n) => {
                        g.fillStyle = "#a9c0b0"; g.fillRect(0, 0, n, n)
                        g.fillStyle = "rgba(40,60,50,0.28)"; g.fillRect(0, n - 3, n, 3)
                        g.fillStyle = "rgba(255,255,255,0.22)"; g.fillRect(0, 0, n, 2)
                    }, 32)
                    siding.repeat.set(1, 1 / 0.2)
                    const trim = mat("#f5f1e6"), glass = mat("#3a4b54", { roughness: 0.25, metalness: 0.1 }), roofM = mat("#454f55", { roughness: 0.95 }), doorM = mat("#7c2f27"), stone = mat("#e2dccf")
                    slab(grow(t.ring, t.cx, t.cy, 1.012), 0, 0.32, mat("#d9d4c8"), home)
                    slab(t.ring, 0.3, t.h, [trim, mat("#ffffff", { map: siding })], home)
                    slab(grow(t.ring, t.cx, t.cy, 1.02), t.h - 0.28, t.h, trim, home)
                    hip(t, roofM, home, 1.09)

                    // Openings: placed by rule along each wall. Their positions are not recorded anywhere.
                    const edges = t.ring.map((p, i) => {
                        const q = t.ring[(i + 1) % t.ring.length], len = Math.hypot(q[0] - p[0], q[1] - p[1])
                        const d: Pt = [(q[0] - p[0]) / len, (q[1] - p[1]) / len], n: Pt = [d[1], -d[0]]
                        return { p, d, n, len, face: n[0] * fr.f[0] + n[1] * fr.f[1] }
                    })
                    const front = edges.filter((e) => e.face > 0.7 && e.len > 3).sort((a, b) => b.len - a.len)[0]
                    const at = (e: any, along: number, out: number, y: number) => {
                        const g = new T.Group()
                        g.position.set(e.p[0] + e.d[0] * along + e.n[0] * out, y, -(e.p[1] + e.d[1] * along + e.n[1] * out))
                        g.rotation.y = Math.atan2(e.n[0], -e.n[1])
                        home.add(g)
                        return g
                    }
                    const box = (w: number, h: number, d: number, m: any, parent: any, x = 0, y = 0, z = 0) => { const b = add(new T.BoxGeometry(w, h, d), m, parent); b.position.set(x, y, z); return b }
                    edges.forEach((e) => {
                        const n = Math.floor((e.len - 0.8) / 2.7)
                        for (let lv = 0; lv < levels; lv++) for (let k = 0; k < n; k++) {
                            const along = ((k + 0.5) / n) * e.len, sill = 0.95 + lv * 3
                            if (sill + 1.35 > t.h - 0.3) continue
                            if (e === front && lv === 0 && Math.abs(along - e.len / 2) < 1.5) continue
                            const g = at(e, along, 0.02, sill + 0.65)
                            box(1.18, 1.48, 0.1, trim, g)
                            box(0.98, 1.28, 0.04, glass, g, 0, 0, 0.05)
                            box(1.0, 0.05, 0.05, trim, g, 0, 0, 0.07)
                        }
                    })
                    if (front) {
                        const g = at(front, front.len / 2, 0, 0)
                        box(1.24, 2.3, 0.1, trim, g, 0, 1.45, 0.02)
                        box(0.98, 2.1, 0.06, doorM, g, 0, 1.37, 0.07)
                        box(3.0, 0.3, 1.7, stone, g, 0, 0.15, 0.85)
                        box(1.6, 0.16, 0.5, stone, g, 0, 0.08, 1.9)
                        box(3.3, 0.14, 2.0, roofM, g, 0, 2.72, 0.95).rotation.x = 0.16
                        box(0.14, 2.3, 0.14, trim, g, -1.35, 1.45, 1.6)
                        box(0.14, 2.3, 0.14, trim, g, 1.35, 1.45, 1.6)
                        const bush = [mat("#6c9163"), mat("#84a777"), mat("#5d8456")]
                        ;[-3.6, -2.5, 2.5, 3.6, 4.7, -4.7].forEach((x, i) => {
                            if (Math.abs(x) > front.len / 2 - 0.3) return
                            const m = add(new T.IcosahedronGeometry(0.5 + (i % 3) * 0.12, 2), bush[i % 3], g)
                            m.position.set(x, 0.42, 0.75)
                            m.scale.y = 0.82
                        })
                        // Walk from the door to the pavement.
                        const door: Pt = [front.p[0] + (front.d[0] * front.len) / 2, front.p[1] + (front.d[1] * front.len) / 2]
                        const dx = (door[0] - fr.centre[0]) * fr.s[0] + (door[1] - fr.centre[1]) * fr.s[1], dy = (door[0] - fr.centre[0]) * fr.f[0] + (door[1] - fr.centre[1]) * fr.f[1]
                        strip(dx - 0.65, dx + 0.65, dy + 2.1, y1 - 2.3)
                    }
                    scene.trees.forEach((p) => {
                        const x = (p[0] - fr.centre[0]) * fr.s[0] + (p[1] - fr.centre[1]) * fr.s[1], y = (p[0] - fr.centre[0]) * fr.f[0] + (p[1] - fr.centre[1]) * fr.f[1]
                        if (Math.abs(x) < x1 - 0.5 && y > y0 + 0.5 && y < y1 - 0.5) tree(p, home, 1)
                        else if (Math.hypot(p[0], p[1]) < 124) tree(p, ctx, 0.85)
                    })
                } else {
                    scene.trees.forEach((p) => { if (Math.hypot(p[0], p[1]) < 124) tree(p, ctx, 0.85) })
                }
                const catcher = add(new T.PlaneGeometry(600, 600), new T.ShadowMaterial({ opacity: 0.22 }), home, false)
                catcher.rotation.x = -Math.PI / 2
                catcher.position.set(focus.x, -0.7, focus.z)

                // ----- Light and camera -----
                const hemi = new T.HemisphereLight(0xffffff, 0xa9b6a6, 1)
                const light = new T.DirectionalLight(0xffffff, 2)
                light.castShadow = true
                light.shadow.mapSize.set(2048, 2048)
                light.shadow.bias = -0.0004
                light.shadow.normalBias = 0.25
                world.add(hemi, light, light.target)
                light.target.position.copy(focus)
                const cam = new T.PerspectiveCamera(24, 1, 1, 3000)
                const controls = new OC.OrbitControls(cam, renderer.domElement)
                controls.target.copy(focus)
                controls.enableZoom = false
                controls.enablePan = false
                controls.maxPolarAngle = Math.PI / 2 - 0.08
                controls.minPolarAngle = 0.25
                controls.enableDamping = true
                const fb = fr ? Math.atan2(fr.f[0], fr.f[1]) : Math.PI
                let wide = false
                const place = () => {
                    const r = wide ? 120 : radius, dist = (r / Math.sin(12 * RAD)) * (wide ? 0.78 : 1.02), b = fb - 0.7, e = (wide ? 40 : 27) * RAD
                    cam.position.set(focus.x + Math.sin(b) * Math.cos(e) * dist, focus.y + Math.sin(e) * dist, focus.z - Math.cos(b) * Math.cos(e) * dist)
                    const s = wide ? 150 : radius + 14, c = light.shadow.camera
                    c.left = -s; c.right = s; c.top = s; c.bottom = -s; c.near = 1; c.far = 900
                    c.updateProjectionMatrix()
                }
                place()

                let raf = 0
                const ask = () => { if (!raf) raf = requestAnimationFrame(draw) }
                const draw = () => { raf = 0; controls.update(); renderer.render(world, cam); setNorth(controls.getAzimuthalAngle()) }
                const size = () => {
                    const w = el.clientWidth, h = el.clientHeight
                    if (!w || !h) return
                    renderer.setSize(w, h, false)
                    cam.aspect = w / h
                    cam.updateProjectionMatrix()
                    ask()
                }
                const ro = new ResizeObserver(size)
                ro.observe(el)
                controls.addEventListener("change", ask)
                size()
                api.current = {
                    // real = true uses the computed sun; false uses a fixed studio light on the front of the home.
                    sun(altitude: number, azimuth: number, real: boolean) {
                        const alt = real ? altitude : 44 * RAD, az = real ? azimuth : fb + 0.9
                        const day = Math.max(0, Math.sin(alt)), low = Math.min(1, day * 3)
                        light.intensity = alt > 0 ? 0.7 + 2.3 * Math.min(1, day * 2.2) : 0
                        light.color.setRGB(1, 0.74 + 0.24 * low, 0.52 + 0.4 * low)
                        hemi.intensity = alt > 0 ? 0.6 + 0.5 * low : 0.5
                        hemi.color.setRGB(alt > 0 ? 1 : 0.72, alt > 0 ? 1 : 0.8, 1)
                        const a = Math.max(alt, 0.03)
                        light.position.set(focus.x + Math.sin(az) * Math.cos(a) * 400, Math.sin(a) * 400, focus.z - Math.cos(az) * Math.cos(a) * 400)
                        ask()
                    },
                    around(on: boolean) {
                        if (on === wide) return
                        wide = on
                        ctx.visible = on
                        catcher.visible = !on
                        place()
                        ask()
                    },
                    mark(ids: number[]) {
                        Object.keys(tint).forEach((k) => { tint[Number(k)].material = ids.indexOf(Number(k)) >= 0 ? wallH : wallN })
                        ask()
                    },
                    zoom(f: number) {
                        const v = cam.position.clone().sub(controls.target)
                        v.setLength(Math.min(520, Math.max(radius * 1.6, v.length() * f)))
                        cam.position.copy(controls.target).add(v)
                        ask()
                    },
                    reset() { place(); ask() },
                }
                setReady((n) => n + 1)
                cleanup = () => {
                    ro.disconnect()
                    if (raf) cancelAnimationFrame(raf)
                    controls.dispose()
                    renderer.dispose()
                    if (renderer.domElement.parentNode) renderer.domElement.parentNode.removeChild(renderer.domElement)
                    api.current = null
                }
            })
            .catch(() => { if (!dead) setState("nogl") })
        return () => { dead = true; cleanup() }
    }, [scene, state])

    const realSun = lens === "sun" || lens === "solar"
    useEffect(() => { if (api.current) api.current.sun(sun.altitude, sun.azimuth, realSun) }, [sun.altitude, sun.azimuth, realSun, ready])
    useEffect(() => { if (api.current) api.current.around(showAround) }, [showAround, ready])
    useEffect(() => { if (api.current) api.current.mark(lens === "privacy" ? near.map((n) => n.id) : []) }, [lens, ready, scene])
    useEffect(() => {
        if (!playing) return
        const id = window.setInterval(() => setMinutes((m) => (m >= 1260 ? 300 : m + 5)), 60)
        return () => window.clearInterval(id)
    }, [playing])
    useEffect(() => { if (lens !== "sun") setPlaying(false) }, [lens])

    const t = scene && scene.target
    const def = LENSES.filter((l) => l.k === lens)[0]
    // Daylight on the chosen date, sampled every five minutes.
    let lit = 0, peak = -1
    if (lens === "solar") for (let m = 0; m < 1440; m += 5) { const a = sunPosition(pacificToUtc(now.getFullYear(), md[0], md[1], m), lat, lon).altitude; if (a > 0) lit += 5; peak = Math.max(peak, a) }
    const dates = (
        <div className="chips" role="group" aria-label="Date">
            {SEASONS.map((s, i) => <button key={s[0]} type="button" className="chip" style={{ height: 44 }} aria-pressed={season === i} onClick={() => setSeason(i)}>{s[0]}</button>)}
        </div>
    )

    return (
        <section aria-label="Home model and lenses">
            <div className="hm-stage">
                <div ref={mount} style={{ position: "absolute", inset: 0 }} />
                {state !== "ready" && (
                    <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", padding: 24, textAlign: "center", color: "var(--ink)" }}>
                        {state === "loading" ? "Building the model from the mapped outline…" : state === "empty" ? "No building outlines are mapped at this location, so there is nothing to model." : state === "nogl" ? "This browser could not start 3D graphics." : "Building data could not be loaded right now."}
                    </div>
                )}
                {state === "ready" && (
                    <>
                        <div className="hm-over noprint" style={{ right: 16, top: 16, flexDirection: "column" }}>
                            <button type="button" className="hm-btn" aria-label="Zoom in" onClick={() => api.current && api.current.zoom(0.8)}>+</button>
                            <button type="button" className="hm-btn" aria-label="Zoom out" onClick={() => api.current && api.current.zoom(1.25)}>−</button>
                            <button type="button" className="hm-btn" aria-label="Reset view" onClick={() => api.current && api.current.reset()} style={{ fontSize: 15 }}>⟲</button>
                        </div>
                        <div className="hm-over" style={{ left: 16, top: 16, alignItems: "center" }}>
                            <span className="hm-north" role="img" aria-label="Arrow pointing north"><svg width="26" height="26" viewBox="0 0 26 26" style={{ transform: "rotate(" + north + "rad)" }}><path d="M13 3 18.5 21 13 17.5 7.5 21Z" fill="var(--forest)" /><text x="13" y="14.5" textAnchor="middle" fontSize="6.5" fontWeight="700" fill="var(--lime)">N</text></svg></span>
                            <button type="button" className="hm-pill noprint" aria-pressed={showAround} disabled={lens === "privacy"} onClick={() => setAround(!around)}>{showAround ? "Home only" : "Show surroundings"}</button>
                        </div>
                        {!t && <span className="hm-tag" style={{ top: 72, left: 16 }}>No building is mapped at this exact point</span>}
                        <span className="hm-tag hm-tag-b">Outline from the map · details illustrative</span>
                        <div className="hm-lenses noprint" role="group" aria-label="Lenses">
                            {LENSES.map((l) => (
                                <button key={l.k} type="button" className="hm-lens" aria-pressed={lens === l.k} onClick={() => setLens(lens === l.k ? "" : l.k)}>
                                    <span className={"dot " + (l.live ? "dot-live" : "dot-off")} aria-hidden="true" />{l.n}
                                </button>
                            ))}
                        </div>
                    </>
                )}
            </div>

            {header}

            {state === "ready" && lens !== "" && (
                <div className="hm-panel" aria-live="polite">
                    <div className="over">{def.n}{def.live ? "" : " · not connected yet"}</div>
                    {lens === "sun" && (
                        <>
                            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12, margin: "14px 0 8px" }}>
                                <button type="button" className="chip" style={{ height: 44 }} aria-pressed={playing} onClick={() => setPlaying(!playing)}>{playing ? "Pause" : "Play the day"}</button>
                                <div style={{ flex: "1 1 240px", minWidth: 0 }}>
                                    <label htmlFor="hm-time" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden" }}>Time of day</label>
                                    <input id="hm-time" className="hm-range" type="range" min={300} max={1260} step={5} value={minutes} onChange={(e) => { setPlaying(false); setMinutes(Number(e.target.value)) }} aria-valuetext={clock(minutes)} />
                                </div>
                                <div style={{ minWidth: 92, fontSize: 22, letterSpacing: "-0.03em", fontWeight: 500, textAlign: "right" }}>{clock(minutes)}</div>
                            </div>
                            {dates}
                            <p style={{ margin: "14px 0 0" }}>{sun.altitude > 0 ? "Sun " + Math.round(sun.altitude / RAD) + "° above the horizon, shining from the " + compass(sun.azimuth) + "." : "The sun is below the horizon at this time."} <span style={{ color: "var(--text-2)" }}>Pacific time. {showAround ? "Neighboring buildings cast shadows too." : "Turn on surroundings to include shadows from neighboring buildings."}</span></p>
                        </>
                    )}
                    {lens === "privacy" && (
                        <>
                            <p style={{ margin: "10px 0 0", color: "var(--text-2)", maxWidth: 720 }}>Gaps between this building and the nearest ones, measured wall to wall from the mapped outlines. The highlighted buildings are the ones listed.</p>
                            {near.length === 0 ? <p style={{ margin: "10px 0 0" }}>No other buildings are mapped within about 200 feet.</p> : (
                                <div className="hm-stats">
                                    {near.map((n) => <div key={n.id}><div className="hm-num">{Math.round(n.gap * FT)} ft</div><div className="cap">to the {n.side}</div></div>)}
                                </div>
                            )}
                            <p className="cap" style={{ margin: "12px 0 0" }}>Window positions and fences are not recorded, so sight lines are not shown.</p>
                        </>
                    )}
                    {lens === "solar" && (
                        <>
                            <div style={{ marginTop: 14 }}>{dates}</div>
                            <div className="hm-stats">
                                <div><div className="hm-num">{Math.floor(lit / 60)} h {lit % 60} min</div><div className="cap">of daylight on this date</div></div>
                                <div><div className="hm-num">{Math.round(peak / RAD)}°</div><div className="cap">highest sun angle</div></div>
                                {t && <div><div className="hm-num">{Math.round(t.area * 10.7639).toLocaleString("en-US")} sq ft</div><div className="cap">roof area seen from above</div></div>}
                            </div>
                            <p className="cap" style={{ margin: "12px 0 0" }}>Daylight and sun angle are astronomical facts for this location. Roof slope, shading from trees and panel output are not connected, so no energy estimate is given.</p>
                        </>
                    )}
                    {!def.live && <p style={{ margin: "10px 0 0", color: "var(--text-2)", maxWidth: 720 }}>{def.soon}</p>}
                </div>
            )}

            {state === "ready" && (
                <details className="hm-about">
                    <summary>How this model was made</summary>
                    <div className="hm-key">
                        <div><div className="hm-keyh"><span className="dot dot-live" aria-hidden="true" />Verified record</div><p className="cap">The building's outline, position, orientation and size, the streets and any individually mapped trees come from OpenStreetMap. Sun position is computed for this latitude, date and time.</p></div>
                        <div><div className="hm-keyh"><span className="dot dot-off" aria-hidden="true" />Estimate</div><p className="cap">{t ? (t.recorded ? "This building's height comes from its recorded height or floor count." : "No height is recorded for this building, so one story (" + Math.round(t.h * FT) + " ft to the eaves) is assumed.") : "Heights without a recorded value are assumed from the building type."} Shadow lengths depend on it.</p></div>
                        <div><div className="hm-keyh"><span className="dot dot-off" aria-hidden="true" />Illustration</div><p className="cap">Roof shape, siding, colors, windows, the door and porch, planting and the lot edge are drawn by rule to make the home readable. They are not taken from photos of this property.</p></div>
                    </div>
                </details>
            )}
        </section>
    )
}
