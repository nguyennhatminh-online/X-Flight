# AeroGlobal 3D Flight Simulator (Global Multiplayer Web Edition)

A full-featured 3D browser flight simulator with real-time WebSocket multiplayer, 11 commercial aircraft, an interactive 3D cockpit (clickable/draggable 3D stick/yoke, 3D throttle quadrant, 6 physical 3D analog gauges + live PFD/ND glass displays), free 2D satellite scenery (Esri World Imagery), 12 global airports with AIRAC 2026 runways, live online weather (Open-Meteo METAR), ATC commands, Flight Plan (FLPN), AI traffic, TCAS II advisories, shattering crash physics, and drop-in `.glb` aircraft support.

## Supported Global Regions & 2026 Airports
- **Vietnam**: `VVNB` (Hanoi), `VVTS` (Ho Chi Minh City), `VVDN` (Da Nang), `VVVH` (Vinh)
- **Thailand**: `VTBS` (Bangkok Suvarnabhumi — 2026 3-runway `01L/01R/02L` AIRAC), `VTBD` (Don Mueang)
- **Japan**: `RJTT` (Tokyo Haneda), `RJAA` (Tokyo Narita)
- **United Kingdom**: `EGLL` (London Heathrow), `EGKK` (London Gatwick)
- **United States**: `KSFO` (San Francisco), `KLAX` (Los Angeles)

## Supported Fleet (11 Aircraft)
`A320`, `A321`, `B737`, `Concorde`, `B747`, `B767`, `B777`, `B787`, `A330`, `A340`, `A380`

## Adding Custom `.glb` Aircraft Models on GitHub
1. Copy your `.glb` file into `public/models/aircraft/` (e.g. `public/models/aircraft/a320.glb`).
2. Edit `public/models/aircraft/manifest.json` and set `"file": "a320.glb"` (and optional `scale`, `rotationYDeg`, `gearOffsetY`).
3. The simulator automatically runs `alignAircraftGearToGround()` so the lowest landing gear tires always rest at exact `y = 0.00m` on the runway.

## Deploying to Render.com (GitHub or ZIP)
1. Push this repository to GitHub (or export the Render ZIP right inside the app via **Hangar -> Export Render.com ZIP**).
2. In Render.com, click **New + -> Blueprint** (uses `render.yaml`) or **New Web Service**:
   - **Build Command**: `npm install && npm run build`
   - **Start Command**: `npm start`
3. WebSockets (`/ws`), Live Weather (`/api/weather`), and Esri Satellite Tile Proxy (`/api/tiles/:z/:y/:x`) all run automatically on the same port.
