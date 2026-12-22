# Melbourne Tram Simulator — Bourke St (Route 86/96)

**Phase 1** stylized low-poly 3D web simulator of Melbourne's iconic **Bourke St** corridor (**Stop 1 Southern Cross Station → Stop 10 Parliament Station**, 1.85 km) built with **Vite + TypeScript + Three.js**.

## Features
- **Real Bourke St 3D Corridor**: All 8 real Route 86/96 stops (#1 Southern Cross, #3 William St, #4 Queen St, #5 Bourke St Mall/Elizabeth St, #6 Swanston St, #7 Russell St, #9 Spring St, #10 Parliament Station), White "T" tram priority signals, Bourke St Mall 20 km/h zone, overhead poles & catenary wires, and 5 handcrafted low-poly Melbourne landmarks:
  1. Southern Cross Station wavy roof canopy
  2. GPO / Bourke St Mall heritage facade
  3. Myer / David Jones Art Deco frontage
  4. Chinatown / Russell St ceremonial archway
  5. Parliament House colonnade & steps
- **Offline OpenStreetMap Pipeline (`npm run fetch-osm`)**: Queries Overpass API for Bourke St CBD building footprints, projects them onto the local Bourke St spline axis, and outputs `src/data/bourkeBuildings.json` (with an automatic curated Hoddle Grid fallback if Overpass is rate-limited).
- **3 Selectable Low-Poly Melbourne Trams**: W8-Class Heritage, B2-Class Classic, and E-Class Articulated with headlights, brake lights, roof pantograph, and animated doors.
- **Live Ride-Along Mode (`L`)**: Smooth GPS/PTV-style autopilot obeying speed limits, signals, stops, doors, and diversions—with a one-tap **Take Over & Drive** button to assume manual control at your exact position and speed.
- **3 Dynamic Melbourne Chaos Events** (auto-triggered during a shift + quick-trigger HUD strip):
  - **Sudden Rain**: Overcast sky, 3D falling rain particles, animated wipers (`V`), and slippery rails (+40% braking distance + `WHEEL SLIP` warning).
  - **MCG / Marvel Crowd Surge**: PTV alert, scarf-wearing crowds at platforms, and `+$1.50`/passenger surge fare bonus.
  - **Track-Switch Diversion (`X`)**: Broken-down B2 tram blocking the main line between Swanston & Russell St—flip points (`X`) to divert onto the bypass spline for a `+$25` Dispatch Reroute Bonus.
- **Pure Web Audio API Sound Synthesizer**: Heritage/modern bell, dual-tone horn, door chime, cash chime, points clack, and wheel-slip clicks with zero external audio files.

## Quick Start

```bash
npm install
npm run dev
```

To refresh the Bourke St building dataset from OpenStreetMap Overpass API:

```bash
npm run fetch-osm
```

To build for production (`dist/`, configured with `base: './'` for GitHub Pages, Vercel, Cloudflare Pages, or Netlify):

```bash
npm run build
```

## Controls

| Key | Action |
| --- | --- |
| `W` / `S` or `↑` / `↓` | Throttle / Brake notches |
| `Space` | Emergency Brake |
| `1` / `2` / `3` / `4` | Speed Hold (10 / 20 / 30 / 40 km/h) |
| `0` | Coast |
| `O` / `D` | Open / Close Doors (at green Stop Zones) |
| `B` | Tram Bell (clear jaywalkers) |
| `H` | Tram Horn (clear hook-turn cars & vans) |
| `G` | Toggle Camera (1st-person Cab vs 3rd-person Chase) |
| `L` | Toggle Live Ride-Along Mode |
| `V` | Toggle Windshield Wipers |
| `X` | Flip Track Points (Swanston/Russell bypass) |
| `R` | Restart Shift |
| `C` / double-click canvas | Recenter look-around camera |
| Mouse / touch drag on canvas | 360° look around (orbit in Chase view, free-look in Cab view) |
| Scroll / pinch | Zoom Chase orbit (7–28 m) |

## Deploying
- **GitHub Pages**: Push to `main` and enable **Settings → Pages → Source: GitHub Actions** (the included `.github/workflows/deploy.yml` builds and publishes `dist/` automatically).
- **Vercel / Netlify / Cloudflare Pages**: Import this repo with build command `npm run build` and output directory `dist`.
