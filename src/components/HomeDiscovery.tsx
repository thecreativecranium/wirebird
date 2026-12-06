import { useEffect, useRef, useState } from "react"
import { loadMapLibre, MAP_STYLE, PILOT_BOUNDS, PILOT_CENTER } from "./maplibre"

export type Listing = { id: string; address: string; hood: string; mode: string; price: number; beds: number; baths: number; sqft: number | null; type: string; lat: number; lon: number; note?: string; daysOnMarket?: number | null }

// Demonstration listings. Addresses are invented and pins are approximate. Replaced by live data when apiUrl is set.
const SAMPLE: Listing[] = [
    { id: "s01", address: "412 Alder Street", hood: "Downtown", mode: "sale", price: 1285000, beds: 3, baths: 2, sqft: 1640, type: "House", lat: 37.3392, lon: -121.8906 },
    { id: "s02", address: "9 Kestrel Court", hood: "Willow Glen", mode: "sale", price: 1890000, beds: 4, baths: 3, sqft: 2210, type: "House", lat: 37.3052, lon: -121.9004 },
    { id: "s03", address: "27 Heron Way", hood: "Japantown", mode: "rent", price: 3450, beds: 2, baths: 1, sqft: 940, type: "Condo", lat: 37.3489, lon: -121.8948 },
    { id: "s04", address: "140 Wren Lane", hood: "Rose Garden", mode: "sale", price: 2150000, beds: 4, baths: 3, sqft: 2480, type: "House", lat: 37.3331, lon: -121.9252 },
    { id: "s05", address: "63 Swift Street", hood: "Naglee Park", mode: "rent", price: 4200, beds: 3, baths: 2, sqft: 1380, type: "House", lat: 37.3371, lon: -121.8732 },
    { id: "s06", address: "305 Finch Row", hood: "Berryessa", mode: "sale", price: 1125000, beds: 3, baths: 2, sqft: 1420, type: "Townhouse", lat: 37.3862, lon: -121.8604 },
    { id: "s07", address: "18 Starling Place", hood: "Cambrian", mode: "sale", price: 1640000, beds: 3, baths: 2, sqft: 1710, type: "House", lat: 37.2561, lon: -121.9302 },
    { id: "s08", address: "770 Lark Avenue", hood: "Evergreen", mode: "sale", price: 1980000, beds: 5, baths: 3, sqft: 2890, type: "House", lat: 37.3101, lon: -121.7902 },
    { id: "s09", address: "51 Plover Street", hood: "Almaden Valley", mode: "sale", price: 2390000, beds: 4, baths: 3, sqft: 2650, type: "House", lat: 37.2204, lon: -121.8602 },
    { id: "s10", address: "226 Martin Court", hood: "Alum Rock", mode: "rent", price: 2950, beds: 2, baths: 2, sqft: 1010, type: "Townhouse", lat: 37.3661, lon: -121.8271 },
    { id: "s11", address: "34 Swallow Way", hood: "West San Jose", mode: "sale", price: 985000, beds: 2, baths: 2, sqft: 1120, type: "Condo", lat: 37.3102, lon: -121.9748 },
    { id: "s12", address: "90 Linnet Lane", hood: "North San Jose", mode: "rent", price: 3800, beds: 2, baths: 2, sqft: 1150, type: "Condo", lat: 37.4003, lon: -121.9204 },
    { id: "s13", address: "615 Tern Street", hood: "Santa Teresa", mode: "sale", price: 1340000, beds: 3, baths: 2, sqft: 1560, type: "House", lat: 37.2352, lon: -121.8003 },
    { id: "s14", address: "47 Dipper Row", hood: "Blossom Valley", mode: "rent", price: 4650, beds: 4, baths: 2, sqft: 1820, type: "House", lat: 37.2502, lon: -121.8704 },
]

function priceLabel(l: Listing) {
    if (l.mode === "rent") return "$" + l.price.toLocaleString("en-US")
    if (l.price >= 1000000) return "$" + (l.price / 1000000).toFixed(2).replace(/0$/, "") + "M"
    return "$" + Math.round(l.price / 1000) + "K"
}
function readStore(key: string, session: boolean): any {
    try {
        const raw = (session ? window.sessionStorage : window.localStorage).getItem(key)
        return raw ? JSON.parse(raw) : null
    } catch (e) {
        return null
    }
}
function writeStore(key: string, value: any, session: boolean) {
    try {
        ;(session ? window.sessionStorage : window.localStorage).setItem(key, JSON.stringify(value))
    } catch (e) {}
}

/** Split list and map for browsing homes in the pilot area. Shows labeled demonstration listings until apiUrl is set. */
export default function HomeDiscovery({ apiUrl = "", reportLink = "#/property" }: { apiUrl?: string; reportLink?: string }) {
    const box = useRef<HTMLDivElement>(null)
    const mapRef = useRef<any>(null)
    const libRef = useRef<any>(null)
    const pins = useRef<Record<string, { marker: any; dot: HTMLElement }>>({})
    const cards = useRef<Record<string, HTMLElement | null>>({})
    const [all, setAll] = useState<Listing[]>(SAMPLE)
    const [source, setSource] = useState(apiUrl ? "loading" : "sample")
    const [mapState, setMapState] = useState("loading")
    const [mode, setMode] = useState("sale")
    const [maxPrice, setMaxPrice] = useState(0)
    const [beds, setBeds] = useState(0)
    const [kind, setKind] = useState("")
    const [onlySaved, setOnlySaved] = useState(false)
    const [saved, setSaved] = useState<Record<string, boolean>>({})
    const [bounds, setBounds] = useState<number[] | null>(null)
    const [hot, setHot] = useState("")
    const [sel, setSel] = useState("")
    const [view, setView] = useState("list")
    const [restored, setRestored] = useState(false)
    const [stamp, setStamp] = useState("")

    useEffect(() => {
        const s = readStore("wirebird-discovery", true)
        if (s) {
            if (s.mode) setMode(s.mode)
            if (s.maxPrice) setMaxPrice(s.maxPrice)
            if (s.beds) setBeds(s.beds)
            if (s.kind) setKind(s.kind)
        }
        setSaved(readStore("wirebird-saved", false) || {})
        setRestored(true)
    }, [])

    useEffect(() => {
        if (!apiUrl) {
            setAll(SAMPLE)
            setSource("sample")
            return
        }
        let dead = false
        setSource("loading")
        fetch(apiUrl)
            .then((r) => {
                if (!r.ok) throw new Error("listings " + r.status)
                return r.json()
            })
            .then((data) => {
                if (dead) return
                const rows = Array.isArray(data) ? data : data.listings
                if (!Array.isArray(rows)) throw new Error("listings shape")
                if (data && data.fetchedAt) setStamp(String(data.fetchedAt))
                setAll(rows)
                setSource("live")
            })
            .catch(() => {
                if (dead) return
                // Never present sample homes as live: show the labeled demonstration set instead.
                setAll(SAMPLE)
                setSource("sample")
            })
        return () => {
            dead = true
        }
    }, [apiUrl])

    useEffect(() => {
        let dead = false
        const s = readStore("wirebird-discovery", true)
        loadMapLibre()
            .then((ml) => {
                if (dead || !box.current) return
                libRef.current = ml
                const map = new ml.Map({ container: box.current, style: MAP_STYLE, center: s && s.center ? s.center : PILOT_CENTER, zoom: s && s.zoom ? s.zoom : 10.4, maxBounds: PILOT_BOUNDS, cooperativeGestures: true })
                map.addControl(new ml.NavigationControl({ showCompass: false }), "top-right")
                const ready = () => {
                    if (!dead) setMapState("ready")
                }
                map.once("styledata", ready)
                map.once("load", ready)
                map.on("moveend", () => {
                    if (dead || !box.current || box.current.clientWidth === 0) return
                    const b = map.getBounds()
                    setBounds([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()])
                    const c = map.getCenter()
                    const prev = readStore("wirebird-discovery", true) || {}
                    writeStore("wirebird-discovery", { ...prev, center: [c.lng, c.lat], zoom: map.getZoom() }, true)
                })
                map.on("click", () => setSel(""))
                mapRef.current = map
            })
            .catch(() => {
                if (!dead) setMapState("error")
            })
        return () => {
            dead = true
            if (mapRef.current) {
                mapRef.current.remove()
                mapRef.current = null
            }
        }
    }, [])

    useEffect(() => {
        if (!restored) return
        const prev = readStore("wirebird-discovery", true) || {}
        writeStore("wirebird-discovery", { ...prev, mode, maxPrice, beds, kind }, true)
    }, [mode, maxPrice, beds, kind, restored])

    const filtered = all.filter((l) => l.mode === mode && (!maxPrice || l.price <= maxPrice) && l.beds >= beds && (!kind || l.type === kind) && (!onlySaved || saved[l.id]))
    const filteredKey = filtered.map((l) => l.id).join(",")
    const visible = filtered.filter((l) => !bounds || (l.lon >= bounds[0] && l.lon <= bounds[2] && l.lat >= bounds[1] && l.lat <= bounds[3]))

    useEffect(() => {
        const ml = libRef.current
        const map = mapRef.current
        Object.keys(pins.current).forEach((k) => pins.current[k].marker.remove())
        pins.current = {}
        if (!ml || !map || mapState !== "ready") return
        filtered.forEach((l) => {
            const el = document.createElement("div")
            el.setAttribute("role", "button")
            el.setAttribute("aria-label", l.address + ", " + priceLabel(l))
            el.tabIndex = 0
            const dot = document.createElement("span")
            dot.className = "wd-pin"
            dot.textContent = priceLabel(l)
            el.appendChild(dot)
            const pick = (ev: Event) => {
                ev.stopPropagation()
                setSel(l.id)
                const card = cards.current[l.id]
                if (card && card.scrollIntoView) card.scrollIntoView({ block: "nearest", behavior: "smooth" })
            }
            el.addEventListener("click", pick)
            el.addEventListener("keydown", (ev) => {
                if (ev.key === "Enter" || ev.key === " ") {
                    ev.preventDefault()
                    pick(ev)
                }
            })
            el.addEventListener("mouseenter", () => setHot(l.id))
            el.addEventListener("mouseleave", () => setHot(""))
            pins.current[l.id] = { marker: new ml.Marker({ element: el }).setLngLat([l.lon, l.lat]).addTo(map), dot }
        })
    }, [filteredKey, mapState])

    useEffect(() => {
        Object.keys(pins.current).forEach((k) => {
            const on = k === hot || k === sel
            pins.current[k].dot.className = "wd-pin" + (on ? " on" : "")
            pins.current[k].marker.getElement().style.zIndex = on ? "5" : "1"
        })
    }, [hot, sel, filteredKey, mapState])

    useEffect(() => {
        const timer = window.setTimeout(() => {
            if (mapRef.current) mapRef.current.resize()
        }, 60)
        return () => window.clearTimeout(timer)
    }, [view])

    function toggleSave(id: string) {
        const next = { ...saved, [id]: !saved[id] }
        setSaved(next)
        writeStore("wirebird-saved", next, false)
    }
    function open(l: Listing) {
        try {
            window.sessionStorage.setItem("wirebird-listing", JSON.stringify({ ...l, sample: source === "sample" }))
            window.sessionStorage.removeItem("wirebird-address")
            window.sessionStorage.removeItem("wirebird-place")
        } catch (e) {}
        window.location.assign(reportLink)
    }
    function clear() {
        setMaxPrice(0)
        setBeds(0)
        setKind("")
        setOnlySaved(false)
        if (mapRef.current) mapRef.current.flyTo({ center: PILOT_CENTER, zoom: 10.4, duration: 600 })
    }
    const priceSteps = mode === "rent" ? [3000, 4000, 5000] : [1000000, 1500000, 2000000]
    const savedCount = Object.keys(saved).filter((k) => saved[k]).length
    const sample = source === "sample"

    return (
        <section className="wrap section" data-view={view} aria-label="Browse homes">
            <div className="section-head">
                <div>
                    <div className="over">Explore the pilot</div>
                    <h2 className="h2" style={{ marginTop: 14 }}>Or browse <span className="em">San Jose.</span></h2>
                </div>
                <p className="lede">{sample ? "Every home opens a location report. These are demonstration listings until the listing data service is connected." : "Homes for sale and rent inside the San Jose city limits. Each opens a location report."}</p>
            </div>

            <div className="wd-bar" role="group" aria-label="Filters">
                <div className="wd-seg">
                    <button type="button" aria-pressed={mode === "sale"} onClick={() => { setMode("sale"); setMaxPrice(0) }}>Buy</button>
                    <button type="button" aria-pressed={mode === "rent"} onClick={() => { setMode("rent"); setMaxPrice(0) }}>Rent</button>
                </div>
                <select className="wd-sel" aria-label="Maximum price" value={maxPrice} onChange={(e) => setMaxPrice(Number(e.target.value))}>
                    <option value={0}>Any price</option>
                    {priceSteps.map((p) => <option key={p} value={p}>{"Up to $" + (p >= 1000000 ? p / 1000000 + "M" : p.toLocaleString("en-US"))}</option>)}
                </select>
                <select className="wd-sel" aria-label="Bedrooms" value={beds} onChange={(e) => setBeds(Number(e.target.value))}>
                    <option value={0}>Any beds</option>
                    {[2, 3, 4].map((b) => <option key={b} value={b}>{b}+ beds</option>)}
                </select>
                <select className="wd-sel" aria-label="Home type" value={kind} onChange={(e) => setKind(e.target.value)}>
                    <option value="">Any type</option>
                    {["House", "Townhouse", "Condo"].map((k) => <option key={k} value={k}>{k}</option>)}
                </select>
                <button type="button" className="chip" style={{ height: 40 }} aria-pressed={onlySaved} onClick={() => setOnlySaved(!onlySaved)}>Saved{savedCount ? " · " + savedCount : ""}</button>
                <span style={{ flex: "1 1 auto" }} />
                <div className="wd-seg wd-toggle">
                    <button type="button" aria-pressed={view === "list"} onClick={() => setView("list")}>List</button>
                    <button type="button" aria-pressed={view === "map"} onClick={() => setView("map")}>Map</button>
                </div>
            </div>
            <div className="cap" style={{ marginTop: 14 }} aria-live="polite">
                {source === "loading" ? "Loading homes…" : visible.length + (visible.length === 1 ? " home" : " homes") + " in this part of the map" + (sample ? " · demonstration listings, not real homes" : stamp ? " · listings from RentCast, updated " + new Date(stamp).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "")}
            </div>

            <div className="wd-split">
                <div className="wd-list">
                    {visible.length === 0 && source !== "loading" && (
                        <div style={{ gridColumn: "1 / -1", padding: "40px 24px", borderRadius: 24, background: "var(--muted)", textAlign: "center" }}>
                            <div className="h3">No homes match here.</div>
                            <div className="cap" style={{ marginTop: 6 }}>Zoom out, move the map or clear the filters.</div>
                            <button type="button" className="chip" style={{ marginTop: 16 }} onClick={clear}>Clear filters and recenter</button>
                        </div>
                    )}
                    {visible.map((l, i) => (
                        <div
                            key={l.id}
                            ref={(node) => { cards.current[l.id] = node }}
                            className={"wd-card" + (l.id === sel || l.id === hot ? " on" : "")}
                            role="link"
                            tabIndex={0}
                            aria-label={"Open the report for " + l.address}
                            onMouseEnter={() => setHot(l.id)}
                            onMouseLeave={() => setHot("")}
                            onFocus={() => setHot(l.id)}
                            onBlur={() => setHot("")}
                            onClick={() => open(l)}
                            onKeyDown={(e) => { if (e.key === "Enter") open(l) }}
                        >
                            <div className="wd-thumb" style={{ background: i % 3 === 1 ? "var(--forest)" : "var(--muted)" }}>
                                <svg width="92" height="64" viewBox="0 0 92 64" fill="none" stroke={i % 3 === 1 ? "var(--lime)" : "var(--text)"} strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
                                    <path d="M8 58H84M18 58V30L46 10L74 30V58M38 58V40H54V58M26 36H34V44H26ZM58 36H66V44H58Z" />
                                </svg>
                                <span className="wd-tag">{l.mode === "rent" ? "For rent" : "For sale"}{sample ? " · sample" : ""}</span>
                                <button type="button" className="wd-save" aria-pressed={!!saved[l.id]} aria-label={(saved[l.id] ? "Remove " : "Save ") + l.address} onClick={(e) => { e.stopPropagation(); toggleSave(l.id) }} onKeyDown={(e) => e.stopPropagation()}>
                                    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 13.6S2.2 10.2 2.2 6.1A3 3 0 0 1 8 4.9a3 3 0 0 1 5.8 1.2c0 4.1-5.8 7.5-5.8 7.5Z" fill={saved[l.id] ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" /></svg>
                                </button>
                            </div>
                            <div style={{ padding: "16px 18px 18px" }}>
                                <div style={{ fontSize: 22, letterSpacing: "-0.03em", fontWeight: 500 }}>{"$" + l.price.toLocaleString("en-US")}{l.mode === "rent" ? <span className="cap"> / mo</span> : null}</div>
                                <div style={{ marginTop: 4, fontWeight: 500 }}>{l.address}</div>
                                <div className="cap">{l.hood} · {l.beds} bd · {l.baths} ba · {l.sqft ? l.sqft.toLocaleString("en-US") + " sq ft · " : ""}{l.type}</div>
                                <div style={{ marginTop: 10, paddingTop: 10, borderTop: "1px solid var(--border)", fontSize: 14, color: "var(--text-2)" }}>
                                    {typeof l.daysOnMarket === "number" ? l.daysOnMarket + (l.daysOnMarket === 1 ? " day" : " days") + " on the market · " : ""}Open the location report
                                </div>
                            </div>
                        </div>
                    ))}
                </div>
                <div className="wd-mapbox">
                    <div ref={box} style={{ position: "absolute", inset: 0 }} />
                    {mapState === "error" && <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", padding: 24, textAlign: "center", color: "var(--text-2)" }}>The map could not load. Check the connection and reload the page.</div>}
                </div>
            </div>
        </section>
    )
}
