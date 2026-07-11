# AR Catcher — Web Version (Lenovo Legion × Esports World Cup)

Browser port of `face_catch.py`, skinned for the Lenovo Legion EWC 2026 PH
activation (per `Lenovo_Legion_EWC_Activation.pptx`). Catch falling coins with
your face, tracked through the webcam. Runs fully offline — the face-detection
library (MediaPipe Tasks Vision), model, fonts, and brand assets are all
bundled locally.

## How to run

Browsers only allow camera access on a secure origin, so open the game via a
local web server (not by double-clicking `index.html`):

```powershell
cd web
python -m http.server 8000
```

Then open http://localhost:8000 in Chrome or Edge and click **Start Game**.

## Controls

| Input | Action |
|---|---|
| Move your head | Move the catcher |
| `SPACE` or `R` | Restart |
| `F` | Toggle fullscreen |
| Restart button (footer) | Restart |

## No camera?

Click **Play with Mouse (no camera)** on the start screen, or open
http://localhost:8000/?debug=mouse — the catcher follows the mouse/touch
instead of your face.

## Files

- `index.html`, `style.css`, `game.js` — the game
- `lib/` — MediaPipe Tasks Vision bundle + WebAssembly (offline)
- `models/blaze_face_short_range.tflite` — BlazeFace face-detection model
- `fonts/montserrat-var.woff2` — Montserrat variable font (OFL), bundled for offline
- `assets/` — Legion×EWC brand art extracted from the activation deck
  (`ewc_keyart.jpg`, `ewc_emblem.png`, `legion_ewc_lockup.png`, `wpgaming_logo.png`),
  generated neon coins (`coin_x1/x2/x5/x10.png`), and the target crosshair
