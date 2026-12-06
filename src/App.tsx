import { useEffect, useState, type FormEvent } from "react"
import AddressSearch from "./components/AddressSearch"
import HomeDiscovery from "./components/HomeDiscovery"
import Report from "./components/Report"

const HERO_PHOTO = "https://images.unsplash.com/photo-1679364297777-1db77b6199be?auto=format&fit=crop&q=80&w=2400"

function Nav({ path }: { path: string }) {
    const links: [string, string][] = [["/property", "Example report"], ["/how-it-works", "How it works"], ["/contact", "Contact"]]
    return (
        <header className="nav">
            <a className="nav-brand" href="#/"><span className="nav-mark" aria-hidden="true" />Wirebird</a>
            <nav className="nav-links" aria-label="Main">
                {links.map((l) => <a key={l[0]} href={"#" + l[0]} aria-current={path === l[0] ? "page" : undefined}>{l[1]}</a>)}
            </nav>
            <a className="btn btn-dark" href="#/contact" style={{ height: 44 }}>Early list</a>
        </header>
    )
}
function Footer() {
    return (
        <footer className="footer">
            <div className="footer-grid">
                <div style={{ maxWidth: 340 }}>
                    <div style={{ fontSize: 24, lineHeight: 1.2, letterSpacing: "-0.03em" }}>One address. Everything you should know before choosing where to live.</div>
                    <div style={{ marginTop: 12, opacity: 0.7, fontSize: 14 }}>Pilot: San Jose, California</div>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 8, fontSize: 15 }}>
                    <a href="#/property">Example report</a>
                    <a href="#/how-it-works">How it works</a>
                    <a href="#/contact">Early list</a>
                </div>
                <div style={{ maxWidth: 320, fontSize: 13, opacity: 0.7 }}>
                    Map data from OpenStreetMap contributors. Planning records from the City of San José. Wirebird reports are informational and are not legal, financial or real estate advice.
                </div>
            </div>
            <div className="footer-word" aria-hidden="true">Wirebird</div>
        </footer>
    )
}

function Home({ listingsUrl }: { listingsUrl: string }) {
    return (
        <main>
            <section className="hero" style={{ backgroundImage: "url(" + HERO_PHOTO + ")" }}>
                <div className="hero-in">
                    <span className="hero-eyebrow rise"><span className="dot dot-live" aria-hidden="true" />Location intelligence for home buyers and renters</span>
                    <h1 className="h1 rise" style={{ animationDelay: "0.15s" }}>Know how a place <span className="em">lives</span> before you sign.</h1>
                    <p className="lede rise" style={{ animationDelay: "0.3s" }}>Enter a San Jose address to see what the city has on file around it: zoning, what is being built nearby, and what is within reach.</p>
                    <div className="rise" style={{ animationDelay: "0.45s", maxWidth: 620 }}><AddressSearch /></div>
                </div>
            </section>

            <HomeDiscovery apiUrl={listingsUrl} />

            <section className="wrap section">
                <div className="section-head">
                    <div>
                        <div className="over">What a report covers</div>
                        <h2 className="h2" style={{ marginTop: 14 }}>The house is the <span className="em">start.</span></h2>
                    </div>
                    <p className="lede">Listings describe the building. Wirebird reports on the surroundings, with every item traced to a named source.</p>
                </div>
                <div className="three" style={{ marginTop: 40 }}>
                    {[
                        ["Live", "Zoning and land use", "The zoning on the lot, the General Plan designation, and whether it sits in a planned growth area."],
                        ["Live", "What is being built", "Planning applications under review and permits recently issued within half a mile, from the city's own records."],
                        ["Live", "What is within reach", "Groceries, gyms, schools, parks, transit and more on a live map, with distances."],
                        ["Next", "Assigned schools", "The schools an address is actually assigned to, which are often not the nearest ones."],
                        ["Next", "Hazards", "Flood zones, faults, liquefaction and fire zones from federal and state sources."],
                        ["Next", "Noise and transit", "Flight paths, freeways and rail, plus routes and schedules for buses and trains."],
                    ].map((c) => (
                        <div className="card" key={c[1]} style={{ padding: 26 }}>
                            <span className="pill"><span className={"dot " + (c[0] === "Live" ? "dot-live" : "dot-off")} aria-hidden="true" />{c[0] === "Live" ? "Live now" : "Not connected yet"}</span>
                            <h3 className="h3" style={{ marginTop: 18 }}>{c[1]}</h3>
                            <p style={{ margin: "8px 0 0", fontSize: 15, color: "var(--text-2)" }}>{c[2]}</p>
                        </div>
                    ))}
                </div>
            </section>
        </main>
    )
}

function HowItWorks() {
    const steps: [string, string, string][] = [
        ["Locate", "We match the address you type to a point on the map, using OpenStreetMap address data limited to the pilot area.", "Address and coordinates"],
        ["Gather", "We ask public systems about that point: today the City of San José's planning records and OpenStreetMap places.", "A source and retrieval time on every section"],
        ["Show", "Records are shown as the source gives them. Where we add a plain-language reading, it is labeled as ours.", "Facts kept apart from interpretation"],
        ["Verify", "A report narrows what to check. It does not replace the Planning Division, the school district or an inspection.", "A list of what is not connected yet"],
    ]
    return (
        <main>
            <section className="wrap" style={{ paddingTop: 96 }}>
                <div className="over">How it works</div>
                <h1 className="h1" style={{ marginTop: 16, maxWidth: 900 }}>A report you can <span className="em">check.</span></h1>
                <p className="lede" style={{ marginTop: 24, maxWidth: 620 }}>Every section names where its information comes from and when it was retrieved. If a source does not answer, the section says so and stays empty.</p>
            </section>
            <section className="wrap section">
                <div className="three">
                    {[
                        ["Sources, named", "City records, OpenStreetMap and licensed listing data are labeled wherever they appear."],
                        ["Nothing invented", "Missing information is listed as not connected. We do not fill gaps with estimates or samples on a real address."],
                        ["No verdicts on neighborhoods", "We show records and distances. We do not rate areas as good or bad, and we do not use who lives somewhere to describe it."],
                    ].map((c) => (
                        <div className="card" key={c[0]} style={{ padding: 26 }}>
                            <h3 className="h3">{c[0]}</h3>
                            <p style={{ margin: "8px 0 0", fontSize: 15, color: "var(--text-2)" }}>{c[1]}</p>
                        </div>
                    ))}
                </div>
            </section>
            <section style={{ margin: "96px 12px 0" }}>
                <div className="card dark" style={{ borderRadius: 32, padding: "56px 0" }}>
                    <div className="wrap">
                        <div className="over">The method</div>
                        <h2 className="h2" style={{ marginTop: 14 }}>Four steps, <span className="em">no</span> black box.</h2>
                        <div className="steps">
                            {steps.map((s, i) => (
                                <div className="step" key={s[0]}>
                                    <div className="step-n">{"0" + (i + 1)}</div>
                                    <div><div className="h3" style={{ fontSize: 22 }}>{s[0]}</div><p style={{ margin: "6px 0 0", color: "var(--on-brand-muted)" }}>{s[1]}</p></div>
                                    <div><div className="over">You see</div><div style={{ marginTop: 6 }}>{s[2]}</div></div>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            </section>
        </main>
    )
}

function Contact() {
    const [state, setState] = useState("idle")
    function submit(e: FormEvent<HTMLFormElement>) {
        e.preventDefault()
        const data = Object.fromEntries(new FormData(e.currentTarget).entries())
        setState("sending")
        fetch("/api/early-list", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) })
            .then((r) => setState(r.ok ? "done" : r.status === 503 || r.status === 404 || r.status === 405 ? "off" : r.status === 400 ? "invalid" : "error"))
            .catch(() => setState("error"))
    }
    return (
        <main className="wrap" style={{ paddingTop: 96, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 48, alignItems: "start" }}>
            <div>
                <div className="over">Early list</div>
                <h1 className="h1" style={{ marginTop: 16 }}>Join the <span className="em">early</span> list.</h1>
                <p className="lede" style={{ marginTop: 24, maxWidth: 480 }}>Wirebird is starting in San Jose, California. Tell us where you are looking and we will write when reports cover your area.</p>
            </div>
            <form className="card" onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                <label className="field">Full name<input className="input" name="name" autoComplete="name" required /></label>
                <label className="field">Email<input className="input" name="email" type="email" autoComplete="email" placeholder="you@example.com" required /></label>
                <label className="field">City or ZIP code<input className="input" name="area" placeholder="San Jose, 95112" /></label>
                <label className="field">Anything else?<textarea className="input" name="note" placeholder="An address you are curious about, or what you most want to know." /></label>
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                    <span className="cap" role="status" aria-live="polite" style={{ flex: "1 1 220px" }}>
                        {state === "done" ? "You are on the list. Thank you." : state === "off" ? "Signups are not connected on this deployment yet, so nothing was saved." : state === "invalid" ? "Please enter a valid email address." : state === "error" ? "That did not go through. Please try again." : "We only use your details to write to you about Wirebird."}
                    </span>
                    <button className="btn btn-lime" type="submit" disabled={state === "sending" || state === "done"}>{state === "sending" ? "Sending…" : state === "done" ? "Joined" : "Join the early list"}</button>
                </div>
            </form>
        </main>
    )
}

function NotFound() {
    return (
        <main className="wrap" style={{ paddingTop: 120 }}>
            <h1 className="h1">Nothing <span className="em">here.</span></h1>
            <p className="lede" style={{ margin: "24px 0 32px" }}>That page does not exist.</p>
            <a className="btn btn-lime" href="#/">Back to the search</a>
        </main>
    )
}

export default function App() {
    const read = () => window.location.hash.replace(/^#/, "").replace(/\/+$/, "") || "/"
    const [path, setPath] = useState(read)
    useEffect(() => {
        const on = () => { setPath(read()); window.scrollTo(0, 0) }
        window.addEventListener("hashchange", on)
        return () => window.removeEventListener("hashchange", on)
    }, [])
    const [listingsUrl, setListingsUrl] = useState("")
    useEffect(() => {
        // Use live listings only when the backend says a listing data key is configured.
        fetch("/api/health")
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => { if (d && d.configured) setListingsUrl("/api/listings") })
            .catch(() => {})
    }, [])
    useEffect(() => {
        const titles: Record<string, string> = { "/": "Wirebird · Know how a place lives before you sign", "/property": "Location report · Wirebird", "/how-it-works": "How it works · Wirebird", "/contact": "Join the early list · Wirebird" }
        document.title = titles[path] || "Page not found · Wirebird"
    }, [path])
    return (
        <>
            <Nav path={path} />
            {path === "/" ? <Home listingsUrl={listingsUrl} /> : path === "/property" ? <Report /> : path === "/how-it-works" ? <HowItWorks /> : path === "/contact" ? <Contact /> : <NotFound />}
            <Footer />
        </>
    )
}
