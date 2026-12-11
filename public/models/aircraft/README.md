# Custom Aircraft `.glb` Models (GitHub Drop-In Guide)

This folder lets you add your own 3D `.glb` aircraft models when hosting on GitHub or Render.com.

## How to Add a `.glb` Model
1. Place your model file inside this directory (`public/models/aircraft/`), for example:
   - `public/models/aircraft/a320.glb`
   - `public/models/aircraft/b747.glb`
   - `public/models/aircraft/concorde.glb`
2. Open `public/models/aircraft/manifest.json` and set `"file"` for that aircraft:
   ```json
   "a320": { "file": "a320.glb", "scale": 1.0, "rotationYDeg": 0, "gearOffsetY": 0.0 }
   ```
3. You can also test any `.glb` directly inside the running app via **Hangar -> Load Custom .GLB** without rebuilding!

## Exact Landing Gear Ground Alignment
The simulator runs `alignAircraftGearToGround()` automatically on every loaded `.glb`:
- Scales the model to match the aircraft's real wingspan (`wingspanM`) or uses your custom `scale`.
- Measures the lowest bounding-box vertex of landing gear meshes (meshes named `gear`, `wheel`, `tire`, `bogie`, or the full aircraft bounding box minimum `min.y`).
- Shifts the model vertically by `-min.y + gearOffsetY` so the tires rest at **exact `y = 0.00m`** on the runway tarmac — never floating and never sunk underground.
- If your GLB nose points along `+Z` instead of `-Z`, set `"rotationYDeg": 180`.
