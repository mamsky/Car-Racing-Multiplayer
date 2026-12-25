# TeRacer desktop

## 0. Research Log
PRD 4.1 and apps/controller/DESIGN.md define the lobby and palette. No remote assets: the live course forms the backdrop. External design services unavailable.

## 1. Identity
Alpine race poster. Slanted pit-board wordmark, speed stripes, open view of the starting straight. Controls leave the car visible when driving.

## 2. Color
Graphite #101416, panel #232b30, ink #f6faf9, secondary #b9c5c8, throttle #c0ff52. White QR quiet zone.

## 3. Type
Trebuchet MS bold italic display, 32-120px. Monospace for four digits, 16px body.

## 4. Layout
Full bleed canvas, left overlay, 8px rhythm. Stack pairing on narrow screens. Only the overlay scrolls.

## 5. Primitives
Primary throttle button, secondary graphite action, text status, QR link. Controls remain at least 44px tall.
Race: graphite timing boards at the top, map and speed in opposite lower corners, center reserved for the countdown and steering marker. Monospace split times, lime for faster and salmon #ff9485 for slower, always signed. Results keep the left overlay with aligned lap times.
LAN extends the same left overlay with a six-digit monospace room code and aligned roster/results rows. Start uses the throttle treatment and remains visibly disabled until at least two drivers are present. When both create and join are available, the entered code determines the primary action.
LAN race keeps the lap and time at the top, speed at the upper trailing edge, and a compact live roster under the top boards. On touch devices, directional and pedal groups anchor to opposite bottom corners, with graphite 48px keys, lime gas, and ink on graphite for secondary controls. Each held key inverts its treatment without motion. Leave sits apart from the controls. Keep the center clear for the scene and countdown.
LAN measurements reuse 8px, 16px, and 24px spacing, 48px control height, 8px corners, and the existing primary, ink, secondary, graphite, inset highlight and salmon error colors. The interface stays graphite under both system themes.
LAN telemetry sits below speed in the right column, opposite the roster. Use board styling, secondary monospace captions (14px, 12px on compact screens), tabular values and 8px gaps. Stack readings on narrow screens, pair them on short landscape screens. Refresh once per second, show a dash for unavailable readings and show HP only while driving by phone.

## 6. Motion
Pressed depth 2px, no idle animation, remove translations for reduced motion.

## 7. Accessibility
White focus ring, named controls, keyboard alternative and manual room code. WebGL 2 required.

## 8. Verification
See docs/verify/phase3.md. Phone camera and network hardware require physical checks.
