// Checks the sun maths against known values for San Jose (37.34 N, 121.89 W).
import assert from "node:assert/strict"
import { execSync } from "node:child_process"
execSync("npx esbuild src/components/HomeModel.tsx --bundle --format=esm --external:react --external:three --external:three/* --outfile=node_modules/.cache/hm.mjs --log-level=error")
const { sunPosition, pacificToUtc, parseScene } = await import("../node_modules/.cache/hm.mjs")
const deg = (r) => (r * 180) / Math.PI
const at = (m, d, min) => sunPosition(pacificToUtc(2026, m, d, min), 37.34, -121.89)
// Solar noon altitude = 90 - latitude + declination.
let s = at(5, 21, 13 * 60 + 8)   // June solstice, about 1:08 PM PDT
assert.ok(Math.abs(deg(s.altitude) - 76.1) < 0.7, "june noon altitude " + deg(s.altitude))
assert.ok(Math.abs(deg(s.azimuth) - 180) < 6, "june noon bearing " + deg(s.azimuth))
s = at(11, 21, 12 * 60 + 6)      // December solstice, about 12:06 PM PST
assert.ok(Math.abs(deg(s.altitude) - 29.2) < 0.7, "december noon altitude " + deg(s.altitude))
s = at(2, 20, 7 * 60 + 15)       // Equinox sunrise is near due east
assert.ok(Math.abs(deg(s.azimuth) - 90) < 4 && Math.abs(deg(s.altitude)) < 3, "equinox sunrise " + deg(s.azimuth) + " " + deg(s.altitude))
assert.ok(at(5, 21, 2 * 60).altitude < 0, "night is below the horizon")
assert.equal(pacificToUtc(2026, 6, 1, 720), Date.UTC(2026, 6, 1, 19), "PDT is UTC-7")
assert.equal(pacificToUtc(2026, 0, 1, 720), Date.UTC(2026, 0, 1, 20), "PST is UTC-8")
// Scene parsing: square house around the point, recorded floors, a road and a tree.
const g = (dx, dy) => ({ lat: 37.34 + dy / 110540, lon: -121.89 + dx / (111320 * Math.cos(37.34 * Math.PI / 180)) })
const sc = parseScene({ elements: [
  { type: "way", id: 1, tags: { building: "house", "building:levels": "2" }, geometry: [g(-5,-5), g(5,-5), g(5,5), g(-5,5), g(-5,-5)] },
  { type: "way", id: 2, tags: { building: "yes" }, geometry: [g(20,-5), g(30,-5), g(30,5), g(20,5), g(20,-5)] },
  { type: "way", id: 3, tags: { highway: "residential" }, geometry: [g(-60,-15), g(60,-15)] },
  { type: "node", id: 4, tags: { natural: "tree" }, ...g(-10, 8) },
] }, 37.34, -121.89)
assert.equal(sc.target.id, 1)
assert.equal(sc.target.h, 6); assert.equal(sc.target.recorded, true)
assert.ok(Math.abs(sc.target.area - 100) < 1)
assert.equal(sc.buildings[1].recorded, false)
assert.equal(sc.roads.length, 1); assert.equal(sc.trees.length, 1)
console.log("Sun and scene tests passed")
