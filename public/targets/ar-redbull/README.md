# Red Bull 250ml Cylinder Target Asset Placeholder

## Current Target
- File: `redbull-250ml-cylinder.json` (`type: "CYLINDER"`)
- Source: Front label image (`img-target-label.jpg`, 560x640, cropped 480x640)
- Measured Physical Dimensions:
  - Diameter: `66 mm` (`radius = 33 mm`)
  - Circumference: `207.35 mm`
  - Height (`cylinderSideLength`): `105 mm`
  - Covered Front Arc Width (`targetCircumferenceTop`): `92 mm` (`arcAngle = 160°`)

## Missing Input for Full 360° Tracking
- Full 360-degree unwrapped can artwork (`207.35 mm x 105 mm`) is **not** currently present in the workspace.
- Missing side/back artwork was intentionally **not** fabricated.
- Because only the front `160°` arc is covered, tracking is limited to the front hemisphere until a complete unwrapped 360° label image is supplied and re-processed with `npx @8thwall/image-target-cli@latest` (`arcAngle: 360`, `targetCircumferenceTop: 207.35`).
