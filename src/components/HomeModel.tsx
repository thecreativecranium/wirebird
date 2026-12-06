import { useEffect, useRef, useState } from "react"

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

// ---------- Building data (OpenStreetMap through Overpass) ----------
type Pt = [number, number] // metres east, metres north of the address
type Bldg = { id: number; ring: Pt[]; h: number; recorded: boolean; pitched: boolean; area: number; cx: number; cy: number; kind: string }
type Scene = { buildings: Bldg[]; roads: { pts: Pt[]; w: number }[]; trees: Pt[]; target: Bldg | null }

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
    if (/^(garage|garages|shed|carport|roof|hut)$/.test(k)) return { h: 3, recorded: false }
    if (/^(apartments|hotel|dormitory)$/.test(k)) return { h: 12, recorded: false }
    if (area > 900) return { h: 8, recorded: false }
    return { h: 5.5, recorded: false }
}
const ROAD_W: Record<string, number> = { motorway: 16, trunk: 14, primary: 13, secondary: 11, tertiary: 9, residential: 7.5, unclassified: 7, service: 4, living_street: 6, footway: 1.6, path: 1.4, cycleway: 2, pedestrian: 4, steps: 1.6 }

export function parseScene(data: any, lat: number, lon: number): Scene {
    const kx = 111320 * Math.cos(lat * RAD)
    const proj = (g: any): Pt => [(g.lon - lon) * kx, (g.lat - lat) * 110540]
    const buildings: Bldg[] = []
    const roads: { pts: Pt[]; w: number }[] = []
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

const SEASONS: [string, number, number][] = [["Today", -1, -1], ["Mar 20", 2, 20], ["Jun 21", 5, 21], ["Sep 22", 8, 22], ["Dec 21", 11, 21]]
function clock(min: number) {
    const h = Math.floor(min / 60), m = min % 60
    return ((h + 11) % 12) + 1 + ":" + (m < 10 ? "0" : "") + m + (h < 12 ? " AM" : " PM")
}

/** Interactive 3D model of the building at an address and its neighbours, with a sunlight and shadow simulator. */
export default function HomeModel({ lat, lon }: { lat: number; lon: number }) {
    const mount = useRef<HTMLDivElement>(null)
    const api = useRef<any>(null)
    const [state, setState] = useState("loading")
    const [scene, setScene] = useState<Scene | null>(null)
    const now = new Date()
    const [minutes, setMinutes] = useState(Math.min(1140, Math.max(360, Math.round((now.getHours() * 60 + now.getMinutes()) / 15) * 15)))
    const [season, setSeason] = useState(0)
    const [playing, setPlaying] = useState(false)
    const [north, setNorth] = useState(0)

    const md = season === 0 ? [now.getMonth(), now.getDate()] : [SEASONS[season][1], SEASONS[season][2]]
    const sun = sunPosition(pacificToUtc(now.getFullYear(), md[0], md[1], minutes), lat, lon)
    const up = sun.altitude > 0

    useEffect(() => {
        let dead = false
        setState("loading")
        fetchScene(lat, lon)
            .then((s) => { if (!dead) { setScene(s); setState(s.buildings.length ? "ready" : "empty") } })
            .catch(() => { if (!dead) setState("error") })
        return () => { dead = true }
    }, [lat, lon])

    // Build the 3D scene once the data is in.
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
                el.appendChild(renderer.domElement)
                renderer.domElement.setAttribute("aria-label", "3D model of the building and its surroundings. Drag to rotate.")
                renderer.domElement.setAttribute("role", "img")
                const world = new T.Scene()
                const cam = new T.PerspectiveCamera(28, 1, 1, 2000)
                const t = scene.target
                const focus = new T.Vector3(t ? t.cx : 0, 2, t ? -t.cy : 0)
                cam.position.set(focus.x + 105, 120, focus.z + 150)
                const controls = new OC.OrbitControls(cam, renderer.domElement)
                controls.target.copy(focus)
                controls.enableZoom = false
                controls.enablePan = false
                controls.maxPolarAngle = Math.PI / 2 - 0.12
                controls.minPolarAngle = 0.2
                controls.enableDamping = true
                renderer.domElement.style.touchAction = "pan-y"

                const hemi = new T.HemisphereLight(0xffffff, 0xb9c4b4, 1)
                world.add(hemi)
                const light = new T.DirectionalLight(0xffffff, 2)
                light.castShadow = true
                light.shadow.mapSize.set(2048, 2048)
                const sc = light.shadow.camera
                sc.left = -150; sc.right = 150; sc.top = 150; sc.bottom = -150; sc.near = 1; sc.far = 800
                light.shadow.bias = -0.0004
                light.shadow.normalBias = 0.4
                world.add(light, light.target)
                light.target.position.copy(focus)

                const mat = (c: string) => new T.MeshStandardMaterial({ color: c, roughness: 0.92, metalness: 0, side: T.DoubleSide })
                const ground = new T.Mesh(new T.CylinderGeometry(132, 136, 3, 96), mat("#dbe4d2"))
                ground.position.y = -1.5
                ground.receiveShadow = true
                world.add(ground)

                const roadMat = mat("#f6f5f0")
                scene.roads.forEach((r) => {
                    for (let i = 0; i < r.pts.length - 1; i++) {
                        const a = r.pts[i], b = r.pts[i + 1]
                        const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2
                        if (Math.hypot(mx, my) > 124) continue
                        const len = Math.hypot(b[0] - a[0], b[1] - a[1])
                        const m = new T.Mesh(new T.PlaneGeometry(len + r.w * 0.5, r.w), roadMat)
                        m.rotation.x = -Math.PI / 2
                        m.rotation.z = Math.atan2(b[1] - a[1], b[0] - a[0])
                        m.position.set(mx, 0.04, -my)
                        m.receiveShadow = true
                        world.add(m)
                    }
                })

                const wallN = mat("#f4f2eb"), roofN = mat("#d5d9cf"), wallT = mat("#9db8a6"), roofT = mat("#3f4b4f")
                scene.buildings.forEach((b) => {
                    if (Math.hypot(b.cx, b.cy) > 126) return
                    const mine = b === scene.target
                    const shape = new T.Shape(b.ring.map((p) => new T.Vector2(p[0], p[1])))
                    const walls = new T.Mesh(new T.ExtrudeGeometry(shape, { depth: b.h, bevelEnabled: false }), mine ? wallT : wallN)
                    walls.rotation.x = -Math.PI / 2
                    walls.castShadow = true
                    walls.receiveShadow = true
                    world.add(walls)
                    if (b.pitched) {
                        // Illustrative hipped roof: the footprint pulled toward its centre.
                        const rise = Math.min(3, 1.4 + Math.sqrt(b.area) * 0.08), k = 0.3, pos: number[] = []
                        const top = b.ring.map((p) => [b.cx + (p[0] - b.cx) * k, b.cy + (p[1] - b.cy) * k] as Pt)
                        const eave = b.ring.map((p) => [b.cx + (p[0] - b.cx) * 1.06, b.cy + (p[1] - b.cy) * 1.06] as Pt)
                        for (let i = 0; i < eave.length; i++) {
                            const j = (i + 1) % eave.length
                            const A = [eave[i][0], b.h, -eave[i][1]], B = [eave[j][0], b.h, -eave[j][1]], C2 = [top[j][0], b.h + rise, -top[j][1]], D = [top[i][0], b.h + rise, -top[i][1]]
                            pos.push(...A, ...B, ...C2, ...A, ...C2, ...D)
                        }
                        const g = new T.BufferGeometry()
                        g.setAttribute("position", new T.Float32BufferAttribute(pos, 3))
                        g.computeVertexNormals()
                        const roof = new T.Mesh(g, mine ? roofT : roofN)
                        roof.castShadow = true
                        roof.receiveShadow = true
                        world.add(roof)
                        const cap = new T.Mesh(new T.ShapeGeometry(new T.Shape(top.map((p) => new T.Vector2(p[0], p[1])))), mine ? roofT : roofN)
                        cap.rotation.x = -Math.PI / 2
                        cap.position.y = b.h + rise
                        cap.castShadow = true
                        world.add(cap)
                    } else if (mine) {
                        const cap = new T.Mesh(new T.ShapeGeometry(shape), roofT)
                        cap.rotation.x = -Math.PI / 2
                        cap.position.y = b.h + 0.05
                        world.add(cap)
                    }
                })
                const trunk = mat("#8a6f55"), leaf = mat("#7fa377")
                scene.trees.forEach((p) => {
                    if (Math.hypot(p[0], p[1]) > 124) return
                    const a = new T.Mesh(new T.CylinderGeometry(0.25, 0.35, 3, 8), trunk)
                    a.position.set(p[0], 1.5, -p[1])
                    const c = new T.Mesh(new T.IcosahedronGeometry(2.6, 1), leaf)
                    c.position.set(p[0], 5, -p[1])
                    a.castShadow = c.castShadow = true
                    world.add(a, c)
                })

                let raf = 0
                const draw = () => { raf = 0; controls.update(); renderer.render(world, cam); setNorth(controls.getAzimuthalAngle()) }
                const ask = () => { if (!raf) raf = requestAnimationFrame(draw) }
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
                    sun(altitude: number, azimuth: number) {
                        const day = Math.max(0, Math.sin(altitude))
                        const low = Math.min(1, day * 3)
                        light.intensity = altitude > 0 ? 0.6 + 2.2 * Math.min(1, day * 2.2) : 0
                        light.color.setRGB(1, 0.72 + 0.26 * low, 0.5 + 0.42 * low)
                        hemi.intensity = altitude > 0 ? 0.55 + 0.55 * low : 0.5
                        hemi.color.setRGB(altitude > 0 ? 1 : 0.72, altitude > 0 ? 1 : 0.8, 1)
                        const a = Math.max(altitude, 0.03)
                        light.position.set(focus.x + Math.sin(azimuth) * Math.cos(a) * 320, Math.sin(a) * 320, focus.z - Math.cos(azimuth) * Math.cos(a) * 320)
                        ask()
                    },
                    zoom(f: number) {
                        const v = cam.position.clone().sub(controls.target)
                        v.setLength(Math.min(420, Math.max(45, v.length() * f)))
                        cam.position.copy(controls.target).add(v)
                        ask()
                    },
                    reset() { cam.position.set(focus.x + 105, 120, focus.z + 150); ask() },
                }
                api.current.sun(sunRef.current.altitude, sunRef.current.azimuth)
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

    const sunRef = useRef(sun)
    sunRef.current = sun
    useEffect(() => { if (api.current) api.current.sun(sun.altitude, sun.azimuth) }, [sun.altitude, sun.azimuth])
    useEffect(() => {
        if (!playing) return
        const id = window.setInterval(() => setMinutes((m) => (m >= 1260 ? 300 : m + 5)), 60)
        return () => window.clearInterval(id)
    }, [playing])

    const t = scene && scene.target
    const from = COMPASS[Math.round(sun.azimuth / (Math.PI / 4)) % 8]
    const key: [string, string, string][] = [
        ["Verified record", "dot-live", "Building outlines, positions, streets and mapped trees from OpenStreetMap. Sun position from astronomical formulas for this latitude, date and time."],
        ["Estimate", "dot-off", t ? (t.recorded ? "This building's height comes from its recorded height or floor count. " : "This building has no recorded height, so " + t.h.toFixed(1) + " m is assumed. ") + "Shadow lengths follow from heights, so treat them as approximate." : "Heights without a recorded value are assumed from the building type."],
        ["Illustration", "dot-off", "Roof shapes, colours and tree sizes are drawn for readability. Windows, materials and landscaping are not modelled."],
    ]

    return (
        <section className="card" aria-label="3D model and sunlight">
            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "end", gap: 12 }}>
                <h2 className="rp-h2">Sunlight and <span className="em">shadow.</span></h2>
                <span className="pill"><span className="dot dot-live" aria-hidden="true" /> Live · OpenStreetMap</span>
            </div>
            <div className="hm-stage">
                <div ref={mount} style={{ position: "absolute", inset: 0 }} />
                {state !== "ready" && (
                    <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", padding: 24, textAlign: "center", color: "var(--text-2)" }}>
                        {state === "loading" ? "Building the model from mapped footprints…" : state === "empty" ? "No building outlines are mapped at this location, so there is nothing to model." : state === "nogl" ? "This browser could not start 3D graphics." : "Building data could not be loaded right now."}
                    </div>
                )}
                {state === "ready" && (
                    <>
                        <div className="hm-over noprint" style={{ right: 12, top: 12, flexDirection: "column" }}>
                            <button type="button" className="hm-btn" aria-label="Zoom in" onClick={() => api.current && api.current.zoom(0.8)}>+</button>
                            <button type="button" className="hm-btn" aria-label="Zoom out" onClick={() => api.current && api.current.zoom(1.25)}>−</button>
                            <button type="button" className="hm-btn" aria-label="Reset view" onClick={() => api.current && api.current.reset()} style={{ fontSize: 13 }}>⟲</button>
                        </div>
                        <div className="hm-over" style={{ left: 12, top: 12 }}>
                            <span className="hm-north" role="img" aria-label="Arrow pointing north"><svg width="26" height="26" viewBox="0 0 26 26" style={{ transform: "rotate(" + north + "rad)" }}><path d="M13 3 18.5 21 13 17.5 7.5 21Z" fill="var(--forest)" /><text x="13" y="14.5" textAnchor="middle" fontSize="6.5" fontWeight="700" fill="var(--lime)">N</text></svg></span>
                        </div>
                        <span className="pill" style={{ position: "absolute", left: 12, bottom: 12, background: "var(--surface)" }}>Drag to rotate</span>
                        {!t && <span className="pill" style={{ position: "absolute", right: 12, bottom: 12, background: "var(--surface)" }}>No building mapped at this exact point</span>}
                    </>
                )}
            </div>

            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12, marginTop: 20 }}>
                <button type="button" className="chip" style={{ height: 44 }} aria-pressed={playing} onClick={() => setPlaying(!playing)}>{playing ? "Pause" : "Play the day"}</button>
                <div style={{ flex: "1 1 260px", minWidth: 0 }}>
                    <label htmlFor="hm-time" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden" }}>Time of day</label>
                    <input id="hm-time" className="hm-range" type="range" min={300} max={1260} step={5} value={minutes} onChange={(e) => { setPlaying(false); setMinutes(Number(e.target.value)) }} aria-valuetext={clock(minutes)} />
                </div>
                <div style={{ minWidth: 92, fontSize: 22, letterSpacing: "-0.03em", fontWeight: 500, textAlign: "right" }}>{clock(minutes)}</div>
            </div>
            <div className="chips" role="group" aria-label="Date">
                {SEASONS.map((s, i) => <button key={s[0]} type="button" className="chip" style={{ height: 44 }} aria-pressed={season === i} onClick={() => setSeason(i)}>{s[0]}</button>)}
            </div>
            <p style={{ margin: "14px 0 0", color: "var(--text-2)" }} aria-live="polite">
                {up ? "Sun " + Math.round(sun.altitude / RAD) + "° above the horizon, shining from the " + from + "." : "The sun is below the horizon at this time."} Pacific time.
            </p>

            <div className="hm-key">
                {key.map((k) => (
                    <div key={k[0]} style={{ paddingTop: 16, borderTop: "1px solid var(--border)" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 500 }}><span className={"dot " + k[1]} aria-hidden="true" />{k[0]}</div>
                        <p className="cap" style={{ margin: "6px 0 0" }}>{k[2]}</p>
                    </div>
                ))}
            </div>
        </section>
    )
}
