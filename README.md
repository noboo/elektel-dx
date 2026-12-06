# [ELEKI] ELEKTEL-DX

**Guitar Diagnostic Bench & Digital Storage Oscilloscope**  
Part of the **[ELEKI] ELEKTEL** browser-based guitar & acoustic instrument series (pure HTML5 / CSS3 / Vanilla JavaScript / Web Audio API, zero build dependencies, offline PWA ready).

## Features
- **3-Mode Main Visualizer (`SCOPE` / `STROBE` / `WHEEL`)**
  - `SCOPE`: 3-band real-time waveform oscilloscope with pot-scratch spike detection.
  - `STROBE`: 4-lane strobe bar (`LOW HUM` / `ROOM` / `MID / TONE` / `HIGH / TRANS`) for high-visibility pitch & octave tracking.
  - `WHEEL`: Triple concentric strobe wheel with center readout & saddle offset guidance.
- **High-Precision Pitch & Intonation Engine**
  - Parabolic-interpolated autocorrelation + median filter for stable pitch detection.
  - 12F harmonic lock (`SET REF`) to calculate exact saddle movement in **mm** and screw turns (`648mm ST` / `628mm LP` / `635mm PRS` / custom scale, M3 or Inch screw pitch, TOM reversal alert).
- **Right-Side Diagnostic Panel (`EVENT LOG` & `FRET & POT`)**
  - **Vertical 24-Fret Matrix (`AUTO-SWEEP`)**: Select a string and play up the neck to auto-track frets and mark `OK` / `BUZZ` / `CHOKE`.
  - **Pot Scratch Map (`0–10`)** & **Ground Attenuation (`GND Δ`)**.
  - **Event Log & Prescription Modal**: Tap any logged row to inspect its waveform snapshot and repair prescription. Export to **CSV** or **A4 Print / PDF Report**.
- **Color Theme Switch (`STD` / `CUD`)**
  - Toggle between classic oscilloscope green (`STD`) and Color Universal Design neon cyan × neon pink (`CUD`, green-free) inside `TOOLS`.

## Keyboard Shortcuts
- `Space`: Hold / Resume
- `Enter`: Record Log
- `1`–`6`: Select Target String (1E–6E)
- `G`: Set Reference (12F Harmonic Lock when pitched / Ground Noise Ref when idle)
