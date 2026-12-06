// Loads MapLibre GL once from a CDN and shares it between the maps on the site.
export function loadMapLibre(): Promise<any> {
    const w = window as any
    if (w.maplibregl) return Promise.resolve(w.maplibregl)
    if (w.__wbMapLibre) return w.__wbMapLibre
    w.__wbMapLibre = new Promise((resolve, reject) => {
        const link = document.createElement("link")
        link.rel = "stylesheet"
        link.href = "https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css"
        document.head.appendChild(link)
        const script = document.createElement("script")
        script.src = "https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js"
        script.async = true
        script.onload = () => (w.maplibregl ? resolve(w.maplibregl) : reject(new Error("maplibre missing")))
        script.onerror = () => reject(new Error("maplibre failed to load"))
        document.head.appendChild(script)
    })
    return w.__wbMapLibre
}
export const MAP_STYLE = "https://tiles.openfreemap.org/styles/positron"
export const PILOT_CENTER: [number, number] = [-121.886, 37.318]
export const PILOT_BOUNDS: [[number, number], [number, number]] = [[-122.07, 37.12], [-121.58, 37.48]]

export function milesBetween(lat1: number, lon1: number, lat2: number, lon2: number) {
    const rad = Math.PI / 180
    const dLat = (lat2 - lat1) * rad
    const dLon = (lon2 - lon1) * rad
    const a = Math.pow(Math.sin(dLat / 2), 2) + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.pow(Math.sin(dLon / 2), 2)
    return 2 * 3958.8 * Math.asin(Math.sqrt(a))
}
