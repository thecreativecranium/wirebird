import { useEffect, useId, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent } from "react"

interface AddressSearchProps {
    placeholder?: string
    buttonLabel?: string
    note?: string
    emptyMessage?: string
    notFoundMessage?: string
    linkLabel?: string
    link?: string
    style?: CSSProperties
}
type Hit = { label: string; sub: string; lat: number; lon: number }

const C = {
    surface: "var(--surface)",
    muted: "var(--muted)",
    text: "var(--text)",
    text2: "var(--text-2)",
    placeholder: "var(--text-3)",
    lime: "var(--lime)",
    limeHover: "var(--lime-hover)",
    ink: "var(--ink)",
    onImage: "rgb(255, 255, 255)",
    onImageMuted: "rgba(255, 255, 255, 0.75)",
}
const EASE = "cubic-bezier(0.22, 1, 0.36, 1)"
// Pilot area: west, south, east, north.
const BBOX = "-122.07,37.12,-121.58,37.48"

// Address lookup from OpenStreetMap data through the public Photon service.
function lookup(q: string, signal?: AbortSignal): Promise<Hit[]> {
    const url = "https://photon.komoot.io/api/?q=" + encodeURIComponent(q) + "&limit=6&lang=en&bbox=" + BBOX + "&lat=37.33&lon=-121.89"
    return fetch(url, { signal: signal })
        .then((r) => {
            if (!r.ok) throw new Error("lookup " + r.status)
            return r.json()
        })
        .then((data) => {
            const seen: Record<string, boolean> = {}
            const out: Hit[] = []
            ;((data && data.features) || []).forEach((f: any) => {
                const p = f.properties || {}
                const xy = f.geometry && f.geometry.coordinates
                if (!xy || xy.length < 2) return
                const street = p.street || (p.osm_key === "highway" ? p.name : "")
                const label = p.housenumber && street ? p.housenumber + " " + street : p.name || street
                if (!label) return
                const sub = [p.city || p.district || p.county, p.state, p.postcode].filter(Boolean).join(", ")
                const key = label + "|" + sub
                if (seen[key]) return
                seen[key] = true
                out.push({ label: label, sub: sub, lat: xy[1], lon: xy[0] })
            })
            return out.slice(0, 5)
        })
}

/** Address search for the hero. Suggests real addresses in the pilot area and opens the report for the chosen one. */
export default function AddressSearch(props: AddressSearchProps) {
    const {
        placeholder = "Enter a San Jose street address",
        buttonLabel = "See the report",
        note = "Pilot coverage: San Jose, California.",
        emptyMessage = "Enter a street address to continue.",
        notFoundMessage = "We could not find that address in San Jose.",
        linkLabel = "See the sample report",
        link = "#/property",
        style,
    } = props
    const uid = useId().replace(/:/g, "")
    const [value, setValue] = useState("")
    const [focused, setFocused] = useState(false)
    const [hovered, setHovered] = useState(false)
    const [buttonHovered, setButtonHovered] = useState(false)
    const [status, setStatus] = useState("idle")
    const [hits, setHits] = useState<Hit[]>([])
    const [open, setOpen] = useState(false)
    const [active, setActive] = useState(-1)
    const timer = useRef<number | null>(null)
    const ctrl = useRef<AbortController | null>(null)

    useEffect(() => {
        return () => {
            if (timer.current) window.clearTimeout(timer.current)
            if (ctrl.current) ctrl.current.abort()
        }
    }, [])

    function onType(next: string) {
        setValue(next)
        setActive(-1)
        if (status !== "idle") setStatus("idle")
        if (timer.current) window.clearTimeout(timer.current)
        if (ctrl.current) ctrl.current.abort()
        if (next.trim().length < 4) {
            setHits([])
            setOpen(false)
            return
        }
        timer.current = window.setTimeout(() => {
            const c = typeof AbortController !== "undefined" ? new AbortController() : null
            ctrl.current = c
            lookup(next.trim(), c ? c.signal : undefined)
                .then((list) => {
                    setHits(list)
                    setOpen(list.length > 0)
                })
                .catch(() => {})
        }, 280)
    }
    function go(hit: Hit) {
        try {
            window.sessionStorage.setItem("wirebird-place", JSON.stringify(hit))
            window.sessionStorage.setItem("wirebird-address", hit.label)
            window.sessionStorage.removeItem("wirebird-listing")
        } catch (e) {}
        setOpen(false)
        setValue(hit.label)
        if (link) window.location.assign(link)
    }
    function onSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        const trimmed = value.trim()
        if (!trimmed) {
            setStatus("empty")
            return
        }
        if (active >= 0 && hits[active]) return go(hits[active])
        if (hits.length) return go(hits[0])
        setStatus("searching")
        lookup(trimmed)
            .then((list) => {
                if (list.length) go(list[0])
                else setStatus("notfound")
            })
            .catch(() => setStatus("offline"))
    }
    function onKey(event: KeyboardEvent<HTMLInputElement>) {
        if (!open || !hits.length) return
        if (event.key === "ArrowDown") {
            event.preventDefault()
            setActive((active + 1) % hits.length)
        } else if (event.key === "ArrowUp") {
            event.preventDefault()
            setActive(active <= 0 ? hits.length - 1 : active - 1)
        } else if (event.key === "Escape") {
            setOpen(false)
        }
    }

    const ring = focused
        ? "0 0 0 4px rgba(200, 241, 105, 0.55), 0 14px 36px rgba(6, 18, 12, 0.3)"
        : hovered
          ? "0 0 0 1px rgba(255, 255, 255, 0.6), 0 14px 36px rgba(6, 18, 12, 0.3)"
          : "0 8px 24px rgba(6, 18, 12, 0.22)"
    const css =
        ".as" + uid + "-input::placeholder{color:" + C.placeholder + ";opacity:1}" +
        ".as" + uid + "-input{font-size:17px}" +
        ".as" + uid + "-opt{display:flex;flex-direction:column;gap:2px;width:100%;padding:12px 18px;border:none;background:transparent;color:" + C.text + ";font:inherit;text-align:left;cursor:pointer;border-radius:16px}" +
        ".as" + uid + "-opt:hover,.as" + uid + "-opt[aria-selected=true]{background:" + C.muted + "}" +
        "@media (max-width:809.98px){.as" + uid + "-label{display:none}.as" + uid + "-button{padding:0 8px !important}.as" + uid + "-input{font-size:16px}}" +
        "@media (prefers-reduced-motion:reduce){.as" + uid + "-form,.as" + uid + "-button,.as" + uid + "-arrow{transition:none !important}}"
    const message =
        status === "empty" ? emptyMessage : status === "searching" ? "Looking up that address…" : status === "notfound" ? notFoundMessage : status === "offline" ? "Address lookup is unavailable right now." : note

    return (
        <div style={{ position: "relative", width: "100%", display: "flex", flexDirection: "column", gap: 12, ...style }}>
            <style>{css}</style>
            {open && hits.length > 0 && (
                <div id={"as" + uid + "-list"} role="listbox" aria-label="Address suggestions" style={{ position: "absolute", left: 0, right: 0, bottom: "calc(100% + 10px)", padding: 8, borderRadius: 24, background: C.surface, boxShadow: "0 14px 36px rgba(6, 18, 12, 0.3)", zIndex: 5 }}>
                    {hits.map((h, i) => (
                        <button key={h.label + h.sub} type="button" role="option" aria-selected={i === active} className={"as" + uid + "-opt"} onMouseDown={(e) => e.preventDefault()} onClick={() => go(h)}>
                            <span style={{ fontSize: 16, fontWeight: 500, letterSpacing: "-0.01em" }}>{h.label}</span>
                            <span style={{ fontSize: 13, color: C.text2 }}>{h.sub}</span>
                        </button>
                    ))}
                    <div style={{ padding: "8px 18px 6px", fontSize: 12, color: C.placeholder }}>Addresses from OpenStreetMap</div>
                </div>
            )}
            <form
                className={"as" + uid + "-form"}
                onSubmit={onSubmit}
                onMouseEnter={() => setHovered(true)}
                onMouseLeave={() => setHovered(false)}
                role="search"
                noValidate
                style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 8px 8px 22px", borderRadius: 100, background: C.surface, boxShadow: ring, transform: hovered && !focused ? "translateY(-1px)" : "none", transition: "box-shadow 0.3s " + EASE + ", transform 0.3s " + EASE }}
            >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true" style={{ flex: "none", color: focused ? C.text : C.text2, transition: "color 0.2s " + EASE }}>
                    <path d="M12 21.5s7-5.6 7-11.5a7 7 0 1 0-14 0c0 5.9 7 11.5 7 11.5Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
                    <circle cx="12" cy="10" r="2.6" stroke="currentColor" strokeWidth="1.6" />
                </svg>
                <label htmlFor={"as" + uid} style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap" }}>Street address</label>
                <input
                    id={"as" + uid}
                    className={"as" + uid + "-input"}
                    name="address"
                    type="text"
                    value={value}
                    placeholder={placeholder}
                    autoComplete="off"
                    enterKeyHint="search"
                    role="combobox"
                    aria-expanded={open}
                    aria-controls={"as" + uid + "-list"}
                    aria-autocomplete="list"
                    aria-describedby={"as" + uid + "-msg"}
                    aria-invalid={status === "empty" || status === "notfound"}
                    onChange={(event) => onType(event.target.value)}
                    onKeyDown={onKey}
                    onFocus={() => { setFocused(true); if (hits.length) setOpen(true) }}
                    onBlur={() => { setFocused(false); setOpen(false) }}
                    style={{ flex: "1 1 0", minWidth: 0, height: 48, padding: 0, border: "none", outline: "none", background: "transparent", color: C.text, fontFamily: "inherit", letterSpacing: "-0.01em" }}
                />
                <button
                    type="submit"
                    className={"as" + uid + "-button"}
                    aria-label={buttonLabel}
                    onMouseEnter={() => setButtonHovered(true)}
                    onMouseLeave={() => setButtonHovered(false)}
                    style={{ flex: "none", display: "flex", alignItems: "center", gap: 12, height: 48, padding: "0 8px 0 22px", border: "none", borderRadius: 100, background: buttonHovered ? C.limeHover : C.lime, color: C.ink, fontFamily: "inherit", fontSize: 15, fontWeight: 500, cursor: "pointer", transition: "background 0.25s " + EASE }}
                >
                    <span className={"as" + uid + "-label"}>{buttonLabel}</span>
                    <span style={{ display: "grid", placeItems: "center", width: 32, height: 32, borderRadius: 100, background: C.ink }}>
                        <svg className={"as" + uid + "-arrow"} width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true" style={{ transform: buttonHovered ? "rotate(45deg)" : "none", transition: "transform 0.3s " + EASE }}>
                            <path d="M3.5 10.5 10.5 3.5M5 3.5h5.5V9" stroke="rgb(200, 241, 105)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                    </span>
                </button>
            </form>
            <p id={"as" + uid + "-msg"} role="status" aria-live="polite" style={{ margin: 0, paddingLeft: 22, minHeight: 20, fontSize: 14, lineHeight: 1.4, color: status === "idle" ? C.onImageMuted : C.onImage }}>
                {message}{" "}
                {(status === "notfound" || status === "offline") && link ? <a href={link} style={{ color: C.lime, textDecoration: "underline", textUnderlineOffset: 3 }}>{linkLabel}</a> : null}
            </p>
        </div>
    )
}
