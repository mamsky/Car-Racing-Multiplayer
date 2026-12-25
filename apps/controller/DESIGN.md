# TeRacer controller

## 0. Research Log
PRD 4.4-4.5 supplies the flow and landscape wireframe. No external images, concept generator or remote UI kit required. Keep assets local for LAN play.

## 1. Identity
Pit-board lettering, graphite instrument panel, stacked speed stripes. Driver-eye windshield shows the locally projected Arunika course, not a video. Wheel has a layered rubber rim, graphite spokes, and a lime centering mark.

## 2. Color
Asphalt #101416, panel #232b30, ink #f6faf9, muted #b9c5c8, throttle #c0ff52, brake #ff7666, focus white. Wheel and inset materials use blends of these colors. Windshield uses course colors for sky, grass, asphalt, kerbs, and barriers, with distance haze.

## 3. Type
Trebuchet MS / sans-serif, bold italic display, monospace numerals. 12-16px labels; 28-48px heading, speed and pedal labels.

## 4. Layout
4px spacing unit; 8-24px gaps. Setup scrolls with document at narrow heights. [Overlay stack](https://github.com/changeroa/StyleGallery/blob/main/patterns/overlay-exception/overlay-stack.md) layers non-scrolling instruments and controls above a full-bleed windshield. Safe landscape viewport positions brake left, gas right and the wheel centrally, retaining the optional handedness swap. Portrait rotates the pad when native orientation lock is unavailable.

## 5. Primitives
Action button: normal, keyboard focus, pressed, disabled. Four-digit numeric field. Live status text for pairing, permission, and missing telemetry. Pedals use text, color, tread and pressed depth. Native steering range and wheel drag both recenter on release. Instrument cluster shows speed and an explicitly estimated RPM bar; samples expire instead of showing fictitious motion.

## 6. Motion
Press moves 2px, instantly on reduced motion. Wheel tracks real input up to 105 degrees, with an 80ms transform for visual smoothing (none under reduced motion). Drag captures one pointer; cancel and release recenter. No idle animations.

## 7. Accessibility
44px minimum actions, 25% width / 50% height pedals, visible focus, names on all controls, manual touch alternative.

## 8. Verification
Use docs/verify/phase2.md. Physical handedness and OS permissions require device checks.
