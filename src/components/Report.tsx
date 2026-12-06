import { useEffect, useRef, useState } from "react"
import { loadMapLibre, MAP_STYLE, milesBetween } from "./maplibre"
import HomeModel from "./HomeModel"

type Place = { kind: "address" | "listing" | "example"; label: string; sub: string; lat: number; lon: number; listing?: any }
const EXAMPLE: Place = { kind: "example", label: "St James Park", sub: "Downtown San Jose, CA", lat: 37.3392, lon: -121.8906 }

// ---------- City of San José planning GIS (public, no key) ----------
const SJ_GIS = "https://geo.sanjoseca.gov/server/rest/services/PLN/"
type City = { state: string; at: string; zoning: any; gp: any; growth: any; open: any[] | null; recent: any[] | null; building: number | null }

function arcQuery(path: string, params: string) {
    return fetch(SJ_GIS + path + "/query?" + params + "&f=json")
        .then((r) => {
            if (!r.ok) throw new Error("gis " + r.status)
            return r.json()
        })
        .then((d) => {
            if (!d || d.error) throw new Error("gis error")
            return d
        })
}
function useCityData(lat: number, lon: number): City {
    const [city, setCity] = useState<City>({ state: "loading", at: "", zoning: null, gp: null, growth: null, open: null, recent: null, building: null })
    useEffect(() => {
        let dead = false
        setCity((c) => ({ ...c, state: "loading" }))
        const pt = "geometry=" + lon + "," + lat + "&geometryType=esriGeometryPoint&inSR=4326"
        const near = (m: number) => pt + "&distance=" + m + "&units=esriSRUnit_Meter&outSR=4326"
        const safe = (p: Promise<any>) => p.catch(() => null)
        Promise.all([
            safe(arcQuery("PLN_LandDesignations/MapServer/5", pt + "&outFields=ZONING,PDUSE,PDDENSITY,APPROVALDATE&returnGeometry=false")),
            safe(arcQuery("PLN_LandDesignations/MapServer/1", pt + "&outFields=GPDESIGNATION,GPABBREVIATION&returnGeometry=false")),
            safe(arcQuery("PLN_LandDesignations/MapServer/3", pt + "&outFields=NAME,TYPE,JOBS,HOUSING,PLANURL&returnGeometry=false")),
            safe(arcQuery("PLN_PermitsAndComplaints/MapServer/4", near(800) + "&outFields=ADDRESS,FOLDERDESC,SUBDESC,REFERENCENUM")),
            safe(arcQuery("PLN_PermitsAndComplaints/MapServer/5", near(800) + "&outFields=ADDRESS,FOLDERDESC,SUBDESC,REFERENCENUM,ISSUEDATE")),
            safe(arcQuery("PLN_PermitsAndComplaints/MapServer/8", near(400) + "&returnCountOnly=true")),
        ]).then((r) => {
            if (dead) return
            const first = (d: any) => (d ? (d.features && d.features[0] ? d.features[0].attributes : "none") : null)
            const rows = (d: any) =>
                d && d.features
                    ? d.features
                          .map((f: any) => ({ ...f.attributes, mi: f.geometry ? milesBetween(lat, lon, f.geometry.y, f.geometry.x) : null }))
                          .sort((a: any, b: any) => (a.mi || 0) - (b.mi || 0))
                    : null
            setCity({
                state: r.every((x) => x === null) ? "error" : "ready",
                at: new Date().toISOString(),
                zoning: first(r[0]),
                gp: first(r[1]),
                growth: first(r[2]),
                open: rows(r[3]),
                recent: rows(r[4]),
                building: r[5] && typeof r[5].count === "number" ? r[5].count : null,
            })
        })
        return () => {
            dead = true
        }
    }, [lat, lon])
    return city
}
function zoningRead(code: string) {
    const c = String(code || "").toUpperCase()
    let kind = ""
    if (c.indexOf("OS") === 0) kind = "Open space"
    else if (c.indexOf("PQP") === 0) kind = "Public and quasi-public"
    else if (c.indexOf("R-") === 0 || c.indexOf("RM") === 0) kind = "Residential"
    else if (/^(MU|UV|UR|TR|DC|DT)/.test(c)) kind = "Mixed use or urban"
    else if (/^(TEC|LI|HI|IP|CIC)/.test(c)) kind = "Industrial or employment"
    else if (/^C/.test(c)) kind = "Commercial"
    else if (/^A/.test(c)) kind = "Agricultural"
    return kind + (c.indexOf("(PD)") >= 0 ? (kind ? " · " : "") + "planned development" : "")
}
function when(ms: any) {
    return typeof ms === "number" ? new Date(ms).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" }) : ""
}
const NA = "Not available right now"

function PermitRows({ rows, dated }: { rows: any[]; dated: boolean }) {
    return (
        <div>
            {rows.slice(0, 5).map((p, i) => {
                const desc = p.FOLDERDESC && String(p.FOLDERDESC).trim().toUpperCase() !== "TEST" ? String(p.FOLDERDESC) : ""
                return (
                    <div key={(p.REFERENCENUM || "") + i} style={{ padding: "14px 0", borderTop: "1px dashed var(--border)" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "baseline" }}>
                            <span style={{ fontWeight: 500 }}>{p.SUBDESC || "Planning record"}</span>
                            <span className="cap" style={{ whiteSpace: "nowrap" }}>{typeof p.mi === "number" ? p.mi.toFixed(2) + " mi" : ""}</span>
                        </div>
                        <div className="cap">{[p.ADDRESS, p.REFERENCENUM, dated ? when(p.ISSUEDATE) : ""].filter(Boolean).join(" · ")}</div>
                        {desc && <div style={{ fontSize: 14, color: "var(--text-2)", marginTop: 4 }}>{desc.length > 170 ? desc.slice(0, 170) + "…" : desc}</div>}
                    </div>
                )
            })}
        </div>
    )
}

function CityRecord({ city }: { city: City }) {
    const z = city.zoning
    const g = city.gp
    const a = city.growth
    const facts: [string, string, string][] = [
        ["Zoning", z === null ? NA : z === "none" ? "No zoning record here" : String(z.ZONING || ""), z && z !== "none" ? [zoningRead(z.ZONING), z.PDUSE ? "PD use: " + z.PDUSE : "", z.APPROVALDATE ? "approved " + when(z.APPROVALDATE) : ""].filter(Boolean).join(" · ") : z === "none" ? "This point may be outside the San Jose city limits." : ""],
        ["General Plan 2040", g === null ? NA : g === "none" ? "No designation here" : String(g.GPDESIGNATION || g.GPABBREVIATION || ""), g && g !== "none" && g.GPABBREVIATION && g.GPABBREVIATION !== g.GPDESIGNATION ? "Code " + g.GPABBREVIATION : ""],
        ["Growth area", a === null ? NA : a === "none" ? "Not in a planned growth area" : String(a.NAME || ""), a && a !== "none" ? [a.TYPE, a.HOUSING ? Number(a.HOUSING).toLocaleString("en-US") + " homes planned" : "", a.JOBS ? Number(a.JOBS).toLocaleString("en-US") + " jobs planned" : ""].filter(Boolean).join(" · ") : ""],
    ]
    return (
        <section className="card" aria-label="City planning record" aria-busy={city.state === "loading"}>
            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "end", gap: 12 }}>
                <h2 className="rp-h2">What the <span className="em">city</span> has on file.</h2>
                <span className="pill"><span className="dot dot-live" aria-hidden="true" /> Live · City of San José</span>
            </div>
            {city.state === "loading" && <p style={{ margin: "20px 0 0", color: "var(--text-2)" }}>Asking the city's planning system…</p>}
            {city.state === "error" && <p style={{ margin: "20px 0 0", color: "var(--text-2)" }}>The city's planning system did not answer. Nothing is shown in its place.</p>}
            {city.state === "ready" && (
                <>
                    <div className="three" style={{ marginTop: 24 }}>
                        {facts.map((f) => (
                            <div key={f[0]} style={{ paddingTop: 16, borderTop: "1px solid var(--border)" }}>
                                <div className="over">{f[0]}</div>
                                <div style={{ fontSize: 22, letterSpacing: "-0.03em", fontWeight: 500, lineHeight: 1.15, marginTop: 8 }}>{f[1]}</div>
                                {f[2] && <div className="cap" style={{ marginTop: 6 }}>{f[2]}</div>}
                            </div>
                        ))}
                    </div>
                    {a && a !== "none" && a.PLANURL && <p className="cap" style={{ margin: "12px 0 0" }}><a href={a.PLANURL} target="_blank" rel="noopener noreferrer">Read the city's plan for this growth area</a></p>}

                    <h3 className="h3" style={{ marginTop: 32 }}>Planning applications under review within half a mile{city.open ? " · " + city.open.length : ""}</h3>
                    <p className="cap" style={{ margin: "4px 0 10px" }}>Applications are requests the city is reviewing. They are not approvals and may change or be withdrawn.</p>
                    {city.open === null ? <p className="cap">{NA}</p> : city.open.length === 0 ? <p className="cap">None on file.</p> : <PermitRows rows={city.open} dated={false} />}

                    <h3 className="h3" style={{ marginTop: 28 }}>Planning permits issued in the last 180 days{city.recent ? " · " + city.recent.length : ""}</h3>
                    <div style={{ marginTop: 10 }}>{city.recent === null ? <p className="cap">{NA}</p> : city.recent.length === 0 ? <p className="cap">None on file within half a mile.</p> : <PermitRows rows={city.recent} dated={true} />}</div>

                    <p style={{ margin: "24px 0 0", fontSize: 15 }}>Active building permits within a quarter mile: <strong style={{ fontWeight: 500 }}>{city.building === null ? NA : city.building}</strong></p>
                    <p className="cap line" style={{ marginBottom: 0 }}>Source: City of San José Planning GIS, retrieved {new Date(city.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}. Lists show the five nearest records. The zoning category is Wirebird's plain reading of the city's code, so confirm permitted uses with the Planning Division.</p>
                </>
            )}
        </section>
    )
}

// ---------- Places around the address (OpenStreetMap) ----------
const POI: { k: string; n: string; q: string[] }[] = [
    { k: "grocery", n: "Groceries", q: ['nwr["shop"~"^(supermarket|greengrocer)$"]'] },
    { k: "gym", n: "Gyms & fitness", q: ['nwr["leisure"~"^(fitness_centre|sports_centre)$"]'] },
    { k: "schools", n: "Schools", q: ['nwr["amenity"="school"]'] },
    { k: "parks", n: "Parks", q: ['nwr["leisure"~"^(park|playground|dog_park)$"]'] },
    { k: "transit", n: "Transit", q: ['nwr["railway"~"^(station|tram_stop)$"]', 'nwr["highway"="bus_stop"]', 'nwr["amenity"="bus_station"]'] },
    { k: "health", n: "Healthcare", q: ['nwr["amenity"~"^(hospital|clinic|doctors)$"]'] },
    { k: "coffee", n: "Coffee", q: ['nwr["amenity"="cafe"]'] },
    { k: "pharmacy", n: "Pharmacies", q: ['nwr["amenity"="pharmacy"]'] },
    { k: "food", n: "Restaurants", q: ['nwr["amenity"="restaurant"]'] },
    { k: "shopping", n: "Shopping", q: ['nwr["shop"~"^(mall|department_store)$"]'] },
    { k: "fun", n: "Entertainment", q: ['nwr["amenity"~"^(cinema|theatre|arts_centre)$"]', 'nwr["tourism"="museum"]'] },
    { k: "services", n: "Essential services", q: ['nwr["amenity"~"^(bank|post_office|library|fire_station|police)$"]'] },
]
type Poi = { id: string; name: string; kind: string; lat: number; lon: number; mi: number; hours: string }

function NeighborhoodMap({ lat, lon }: { lat: number; lon: number }) {
    const home: [number, number] = [lon, lat]
    const box = useRef<HTMLDivElement>(null)
    const mapRef = useRef<any>(null)
    const libRef = useRef<any>(null)
    const pins = useRef<any[]>([])
    const cache = useRef<Record<string, Poi[]>>({})
    const [state, setState] = useState("loading")
    const [cat, setCat] = useState("grocery")
    const [more, setMore] = useState(false)
    const [places, setPlaces] = useState<Poi[]>([])
    const [poiState, setPoiState] = useState("loading")
    const [sel, setSel] = useState("")
    const [big, setBig] = useState(false)

    useEffect(() => {
        let dead = false
        loadMapLibre()
            .then((ml) => {
                if (dead || !box.current) return
                libRef.current = ml
                const map = new ml.Map({ container: box.current, style: MAP_STYLE, center: home, zoom: 14.3, cooperativeGestures: true })
                map.addControl(new ml.NavigationControl({ showCompass: false }), "top-right")
                const el = document.createElement("div")
                el.setAttribute("aria-label", "The location in this report")
                el.innerHTML = '<div style="width:38px;height:38px;border-radius:38px;background:rgb(31,61,46);display:grid;place-items:center;box-shadow:0 0 0 4px rgba(200,241,105,.55)"><svg width="18" height="18" viewBox="0 0 18 18"><path d="M2.5 9 9 2.5 15.5 9v6.5h-13z" fill="rgb(200,241,105)"/></svg></div>'
                new ml.Marker({ element: el }).setLngLat(home).addTo(map)
                const ready = () => {
                    if (!dead) setState("ready")
                }
                map.once("styledata", ready)
                map.once("load", ready)
                mapRef.current = map
            })
            .catch(() => {
                if (!dead) setState("error")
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
        let dead = false
        setSel("")
        const hit = cache.current[cat]
        if (hit) {
            setPlaces(hit)
            setPoiState(hit.length ? "ready" : "empty")
            return
        }
        setPoiState("loading")
        const def = POI.filter((p) => p.k === cat)[0]
        const around = "(around:1600," + lat + "," + lon + ");"
        const query = "[out:json][timeout:20];(" + def.q.map((s) => s + around).join("") + ");out center 120;"
        const ask = (url: string) =>
            fetch(url, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "data=" + encodeURIComponent(query) }).then((r) => {
                if (!r.ok) throw new Error("overpass " + r.status)
                return r.json()
            })
        ask("https://overpass-api.de/api/interpreter")
            .catch(() => ask("https://overpass.kumi.systems/api/interpreter"))
            .then((data) => {
                if (dead) return
                const seen: Record<string, boolean> = {}
                const list: Poi[] = []
                ;(data.elements || []).forEach((e: any) => {
                    const tags = e.tags || {}
                    const la = e.lat != null ? e.lat : e.center && e.center.lat
                    const lo = e.lon != null ? e.lon : e.center && e.center.lon
                    if (!tags.name || la == null || lo == null || seen[tags.name]) return
                    seen[tags.name] = true
                    const kind = String(tags.shop || tags.amenity || tags.leisure || tags.railway || tags.tourism || (tags.highway === "bus_stop" ? "bus stop" : "")).replace(/_/g, " ")
                    list.push({ id: e.type + e.id, name: tags.name, kind, lat: la, lon: lo, mi: milesBetween(lat, lon, la, lo), hours: tags.opening_hours || "" })
                })
                list.sort((a, b) => a.mi - b.mi)
                const top = list.slice(0, 25)
                cache.current[cat] = top
                setPlaces(top)
                setPoiState(top.length ? "ready" : "empty")
            })
            .catch(() => {
                if (dead) return
                setPlaces([])
                setPoiState("error")
            })
        return () => {
            dead = true
        }
    }, [cat])

    useEffect(() => {
        const ml = libRef.current
        const map = mapRef.current
        pins.current.forEach((m) => m.remove())
        pins.current = []
        if (!ml || !map || state !== "ready") return
        places.forEach((p) => {
            const el = document.createElement("div")
            el.setAttribute("role", "button")
            el.setAttribute("aria-label", p.name)
            el.tabIndex = 0
            const dot = document.createElement("span")
            dot.className = "rp-pin" + (p.id === sel ? " on" : "")
            el.appendChild(dot)
            el.addEventListener("click", (ev) => {
                ev.stopPropagation()
                setSel(p.id)
            })
            el.addEventListener("keydown", (ev) => {
                if (ev.key === "Enter" || ev.key === " ") {
                    ev.preventDefault()
                    setSel(p.id)
                }
            })
            pins.current.push(new ml.Marker({ element: el }).setLngLat([p.lon, p.lat]).addTo(map))
        })
    }, [places, sel, state])

    useEffect(() => {
        const ml = libRef.current
        const map = mapRef.current
        if (!ml || !map || state !== "ready" || !places.length) return
        const b = new ml.LngLatBounds(home, home)
        places.forEach((p) => b.extend([p.lon, p.lat]))
        map.fitBounds(b, { padding: 56, maxZoom: 15.5, duration: 600 })
    }, [places, state])

    useEffect(() => {
        const map = mapRef.current
        const p = places.filter((x) => x.id === sel)[0]
        if (map && p) map.flyTo({ center: [p.lon, p.lat], zoom: Math.max(map.getZoom(), 15.5), duration: 600 })
    }, [sel])

    useEffect(() => {
        const timer = window.setTimeout(() => {
            if (mapRef.current) mapRef.current.resize()
        }, 60)
        if (!big) return () => window.clearTimeout(timer)
        const onKey = (ev: KeyboardEvent) => {
            if (ev.key === "Escape") setBig(false)
        }
        const prev = document.body.style.overflow
        document.body.style.overflow = "hidden"
        window.addEventListener("keydown", onKey)
        return () => {
            window.clearTimeout(timer)
            document.body.style.overflow = prev
            window.removeEventListener("keydown", onKey)
        }
    }, [big])

    const picked = places.filter((x) => x.id === sel)[0]
    const shown = POI.filter((p, i) => more || i < 6 || p.k === cat)

    return (
        <section className={"card" + (big ? " rp-big" : "")} aria-label="Map">
            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                <h2 className="rp-h2">What is <span className="em">around</span> it.</h2>
                <div className="chips noprint">
                    <button type="button" className="chip" onClick={() => { setSel(""); if (mapRef.current) mapRef.current.flyTo({ center: home, zoom: 14.3, duration: 600 }) }}>Recenter</button>
                    <button type="button" className="chip" aria-pressed={big} onClick={() => setBig(!big)}>{big ? "Close full screen" : "Full screen"}</button>
                </div>
            </div>
            <div className="chips" style={{ marginTop: 20 }} role="group" aria-label="Place categories">
                {shown.map((p) => <button key={p.k} type="button" className="chip" aria-pressed={cat === p.k} onClick={() => setCat(p.k)}>{p.n}</button>)}
                <button type="button" className="chip" aria-expanded={more} onClick={() => setMore(!more)} style={{ borderStyle: "dashed" }}>{more ? "Fewer" : "More categories"}</button>
            </div>
            <div className="rp-map" style={{ marginTop: 16 }}>
                <div ref={box} style={{ position: "absolute", inset: 0 }} />
                {state !== "ready" && <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", padding: 24, textAlign: "center", color: "var(--text-2)", fontSize: 15, pointerEvents: "none" }}>{state === "loading" ? "Loading the map…" : "The map could not load. Check the connection and reload the page."}</div>}
            </div>
            <div aria-live="polite" style={{ marginTop: 16, minHeight: 24 }}>
                {poiState === "loading" && <span style={{ color: "var(--text-2)" }}>Finding places from OpenStreetMap…</span>}
                {poiState === "error" && <span style={{ color: "var(--text-2)" }}>Places could not be loaded right now.</span>}
                {poiState === "empty" && <span style={{ color: "var(--text-2)" }}>No named places of this kind within about a mile.</span>}
                {poiState === "ready" && !picked && <span style={{ color: "var(--text-2)" }}>{places.length} places within about a mile. Select one for details.</span>}
                {picked && (
                    <div style={{ padding: "16px 18px", borderRadius: 18, background: "var(--muted)" }}>
                        <div className="h3">{picked.name}</div>
                        <div style={{ fontSize: 15, color: "var(--text-2)", marginTop: 4, textTransform: "capitalize" }}>{picked.kind}</div>
                        <div style={{ fontSize: 15, marginTop: 8 }}>{picked.mi.toFixed(1)} mi in a straight line · about {Math.max(1, Math.round(picked.mi * 20))} min on foot (estimate)</div>
                        <div className="cap" style={{ marginTop: 4 }}>{picked.hours ? "Hours as listed in OpenStreetMap: " + picked.hours : "Hours not listed. Ratings are not connected."}</div>
                    </div>
                )}
            </div>
            {places.length > 0 && (
                <div style={{ marginTop: 12 }}>
                    {places.slice(0, big ? 25 : 6).map((p) => (
                        <button key={p.id} type="button" className="rp-poi" aria-pressed={p.id === sel} onClick={() => setSel(p.id)}>
                            <span style={{ fontWeight: p.id === sel ? 500 : 400 }}>{p.name}</span>
                            <span className="cap" style={{ whiteSpace: "nowrap" }}>{p.mi.toFixed(1)} mi</span>
                        </button>
                    ))}
                </div>
            )}
            <p className="cap line" style={{ marginBottom: 0 }}>Map and places from OpenStreetMap, fetched live. Distances are straight lines and walking times are estimates at 3 mph.</p>
        </section>
    )
}

// ---------- Page ----------
export default function Report() {
    const [place, setPlace] = useState<Place>(EXAMPLE)
    const [ready, setReady] = useState(false)
    const [copied, setCopied] = useState(false)
    const [open, setOpen] = useState(false)
    const [facts, setFacts] = useState<any>(null)

    useEffect(() => {
        try {
            const rawPlace = window.sessionStorage.getItem("wirebird-place")
            const rawListing = window.sessionStorage.getItem("wirebird-listing")
            if (rawListing) {
                const l = JSON.parse(rawListing)
                if (typeof l.lat === "number" && typeof l.lon === "number") setPlace({ kind: "listing", label: l.address, sub: (l.hood || "San Jose") + ", CA", lat: l.lat, lon: l.lon, listing: l })
            } else if (rawPlace) {
                const p = JSON.parse(rawPlace)
                if (typeof p.lat === "number" && typeof p.lon === "number") setPlace({ kind: "address", label: p.label, sub: p.sub || "San Jose, CA", lat: p.lat, lon: p.lon })
            }
        } catch (e) {}
        setReady(true)
    }, [])
    useEffect(() => {
        if (!open) return
        const onKey = (ev: KeyboardEvent) => { if (ev.key === "Escape") setOpen(false) }
        window.addEventListener("keydown", onKey)
        return () => window.removeEventListener("keydown", onKey)
    }, [open])

    const city = useCityData(place.lat, place.lon)
    const l = place.listing
    const sampleListing = !!(l && l.sample)
    const words = place.label.split(" ")
    const z = city.zoning
    const g = city.gp
    const wait = city.state === "loading" ? "…" : "Unavailable"
    const rows: [string, string][] = [
        ["Zoning", z && z !== "none" ? String(z.ZONING) : z === "none" ? "No record" : wait],
        ["General Plan", g && g !== "none" ? String(g.GPABBREVIATION || g.GPDESIGNATION) : g === "none" ? "No record" : wait],
        ["Applications under review, half mile", city.open ? String(city.open.length) : wait],
        ["Permits issued, 180 days", city.recent ? String(city.recent.length) : wait],
        ["Active building permits, quarter mile", city.building === null ? wait : String(city.building)],
    ]
    const quick: [string, string, string][] = []
    if (l) quick.push([l.mode === "rent" ? "Rent" : "Price", "$" + Number(l.price).toLocaleString("en-US") + (l.mode === "rent" ? " / mo" : ""), sampleListing ? "Sample listing" : "RentCast"])
    if (l) quick.push(["Home", l.beds + " bd · " + l.baths + " ba" + (l.sqft ? " · " + Number(l.sqft).toLocaleString("en-US") + " sq ft" : ""), sampleListing ? "Sample listing" : "RentCast"])
    if (facts) quick.push(["Building outline", Math.round(facts.area * 10.7639).toLocaleString("en-US") + " sq ft", "Mapped footprint"])
    if (facts) quick.push(["Height", Math.round(facts.h * 3.28084) + " ft to eaves", facts.recorded ? "Recorded" : "Assumed, one story"])
    quick.push(["Zoning", rows[0][1], "City of San José"])
    quick.push(["Under review nearby", rows[2][1] + (city.open ? " applications" : ""), "City of San José"])

    function copy() {
        try {
            navigator.clipboard.writeText(window.location.href).then(() => {
                setCopied(true)
                window.setTimeout(() => setCopied(false), 2000)
            })
        } catch (e) {}
    }
    const header = (
        <div className="rp-head">
            <div style={{ minWidth: 0 }}>
                <div className="over">{place.kind === "example" ? "Example location" : place.kind === "listing" ? (l.mode === "rent" ? "For rent" : "For sale") + (sampleListing ? " · sample listing" : "") : "Location report"}</div>
                <h1 className="rp-title">{words.slice(0, -1).join(" ")} <span className="em">{words[words.length - 1]}.</span></h1>
                <p style={{ margin: "6px 0 0", fontSize: 17, color: "var(--text-2)" }}>{place.sub}</p>
            </div>
            <div className="rp-actions noprint">
                <a className="btn" href="#/">New search</a>
                <button type="button" className="btn btn-dark" aria-expanded={open} onClick={() => setOpen(true)}>Summary</button>
            </div>
            <dl className="rp-quick">
                {quick.map((q) => (
                    <div key={q[0]}><dt>{q[0]}</dt><dd>{q[1]}</dd><div className="cap">{q[2]}</div></div>
                ))}
            </dl>
        </div>
    )

    return (
        <main className="rp">
            <div className="rp-wide">
                {ready && <HomeModel key={"m" + place.lat + "," + place.lon} lat={place.lat} lon={place.lon} header={header} onFacts={setFacts} />}
            </div>
            <div className="wrap rp-main" style={{ marginTop: 56 }}>
                {place.kind !== "address" && (
                    <p className="cap" role="note" style={{ margin: 0 }}>
                        {place.kind === "example" ? "No address was chosen, so this page uses a point in downtown San Jose as an example. Everything shown for it is live." : sampleListing ? "This listing is a demonstration and its pin is approximate. The model, city records and places are live for the pin's location." : ""}
                    </p>
                )}
                {ready && <NeighborhoodMap key={place.lat + "," + place.lon} lat={place.lat} lon={place.lon} />}
                {ready && <CityRecord city={city} />}
                <details className="rp-more">
                    <summary>What is not connected yet</summary>
                    <ul className="list" style={{ marginTop: 14 }}>
                        {["Assigned schools and boundaries", "Flood, fire and seismic layers", "Transit routes and schedules", "Flight path and road noise", "Reported crime", "Property value history", "HOA documents"].map((s) => (
                            <li key={s} style={{ display: "flex", gap: 10 }}><span className="dot dot-off" style={{ marginTop: 5 }} aria-hidden="true" /><span>{s}</span></li>
                        ))}
                    </ul>
                </details>
            </div>

            {open && <div className="rp-scrim noprint" onClick={() => setOpen(false)} />}
            <aside className={"rp-drawer dark" + (open ? " on" : "")} aria-label="Report summary" aria-hidden={!open}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <div className="over">Live for this location</div>
                    <button type="button" className="hm-btn noprint" aria-label="Close summary" tabIndex={open ? 0 : -1} onClick={() => setOpen(false)}>×</button>
                </div>
                <div className="em" style={{ fontSize: 30, lineHeight: 1.05, marginTop: 10 }}>City records</div>
                <div style={{ marginTop: 16 }}>
                    {rows.map((r) => (
                        <div key={r[0]} className="rp-row"><span style={{ color: "var(--on-brand-muted)" }}>{r[0]}</span><span style={{ fontWeight: 500, textAlign: "right" }}>{r[1]}</span></div>
                    ))}
                </div>
                <p className="cap" style={{ margin: "16px 0 0" }}>Source: City of San José Planning GIS. Full records are further down the page.</p>
                <div className="noprint" style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 24 }}>
                    <button type="button" className="btn btn-lime" tabIndex={open ? 0 : -1} onClick={() => { try { window.print() } catch (e) {} }}>Print or save as PDF</button>
                    <button type="button" className="btn" tabIndex={open ? 0 : -1} onClick={copy}>{copied ? "Link copied" : "Copy link to this page"}</button>
                    <a className="btn" href="#/contact" tabIndex={open ? 0 : -1}>Join the early list</a>
                </div>
            </aside>
        </main>
    )
}
