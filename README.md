# [ELEKI] ELEKTEL-DX

A browser-based Guitar Diagnostic Bench, Digital Storage Oscilloscope (DSO), and repair setup assistant.  
Live Demo: https://noboo.github.io/elektel-dx/

[English](#english-eleki-elektel-dx) | [日本語](#日本語エレキ-エレキテル-dx)

---

## English ([ELEKI] ELEKTEL-DX)

**ELEKTEL-DX** is a browser-based Guitar Diagnostic Bench and Digital Storage Oscilloscope built purely with HTML, CSS, JavaScript, and the Web Audio API.

Built alongside [`ELEKTEL-TU`](https://noboo.github.io/elektel-tu/) and [`ELEKTEL-RT`](https://noboo.github.io/elektel-rt/), this is a personal hobby project exploring how far browser-only audio analysis can go for guitar maintenance and diagnostics—calculating intonation saddle offsets in millimeters, detecting pot scratchiness, tracking fret buzz across a 24-fret neck, and generating printable A4 diagnostic reports. Since features are still being tested on real instruments, specs and thresholds are subject to frequent tuning.

### Implemented Features

#### 1. Three Visual Modes (`SCOPE` / `STROBE` / `WHEEL`)
- **SCOPE:** Coaxial 3-band oscilloscope (`LOW` / `MID` / `HIGH`) with `TIME 1x/2x/4x` and `GAIN 1x/2x/4x` controls, plus visual spike flashes when pot scratchiness occurs.
- **STROBE:** 4-lane vertical strobe bar (`LOW HUM` / `ROOM` / `MID / TONE` / `HIGH / TRANS`) for tracking pitch stability and intonation drift.
- **WHEEL:** 3-ring concentric strobe wheel with center note and frequency readout.
- *Tip:* Tap `LOW`, `MID`, or `HIGH` in the top meter to mute/unmute individual bands on the display, or tap `HOLD` (`Space`) to freeze the waveform on the spot.

#### 2. Intonation & Saddle Offset Calculator (`SET REF`)
- **Parabolic-Interpolated Pitch Engine:** Combines autocorrelation with parabolic interpolation and a median filter for stable readout.
- **12F Harmonic Reference Lock (`SET REF` / `G`):** Play the 12th-fret harmonic and press `SET REF` to lock the reference frequency, then fret the 12th fret to calculate exact saddle adjustment distance in **millimeters (`mm`)** and **screw turns**.
- **Scale & Bridge Presets (`TOOLS`):** Supports `648mm (ST)`, `628mm (LP)`, `635mm (PRS)`, or custom scale lengths, M3 (`0.5mm`) / Inch `#4-40` (`0.635mm`) screw pitches, and Tune-O-Matic (`TOM`) saddle reversal alerts.

#### 3. Vertical 24-Fret Matrix (`AUTO-SWEEP`) & Pot Scratch Map
- **Vertical 24-Fret Neck (`FRET & POT` Tab):** Displays all 6 strings (`6E`–`1E`) from open (`O`) to `24F`. Select a string (`1`–`6`) and play up the neck with `AUTO-SWEEP: ON` to automatically track fret positions and flag `OK` (`◆`), `BUZZ` (`▲`), or `CHOKE` (`✕`).
- **Pot Scratch Map (`0–10`) & Ground Check:** Tracks high-frequency transient spikes across pot rotation positions (`0–10`) and measures noise floor drop (`GND ΔdB`) when touching the strings after locking the idle noise reference (`SET REF`).

#### 4. Diagnostic Event Log, Snapshots & A4 Report (`EVENT LOG`)
- **Waveform Snapshot & Repair Prescription:** Press `LOG RECORD` (`Enter`) to save measurements locally. **Tap any row** to inspect the frozen 3-band waveform snapshot alongside an automated repair prescription in Japanese.
- **CSV & A4 Print / PDF Export (`TOOLS`):** Copy or download logs as CSV, or print a clean A4 diagnostic certificate including guitar model/serial info.
- **Color Theme Switch (`STD` / `CUD`):** Toggle between classic oscilloscope green (`STD`) and Color Universal Design neon cyan × neon pink (`CUD`, green-free) inside `TOOLS`.

### Technical Notes
- **Raw Audio Capture:** Explicitly disables browser audio processing (`echoCancellation: false`, `noiseSuppression: false`, `autoGainControl: false`) so AGC doesn't compress decay or filter out low-end hum.
- **Keyboard Shortcuts:** `Space` (Hold), `Enter` (Log Record), `1`–`6` (Select String), `G` (Set Reference).
- **Zero Dependencies & Offline PWA:** Plain HTML, CSS, and Vanilla JS with `manifest.json` and `sw.js` for offline workbench use.

### Status
Still refining detection thresholds, buzz/choke classification, and real-instrument workflow. Breaking changes and rewrites are expected.

---

## 日本語（[エレキ] エレキテル-DX）

**ELEKTEL-DX（エレキテル-DX）** は、HTML・CSS・JavaScript と Web Audio API だけで組んだ、ブラウザ動作のギター診断ベンチ＆デジタルストレージオシロスコープです。

[`ELEKTEL-TU`](https://noboo.github.io/elektel-tu/) や [`ELEKTEL-RT`](https://noboo.github.io/elektel-rt/) と並ぶ個人的な実験ツールとして、オクターブ調整のサドル移動量（mm・ビス回転数）計算、ポットのガリ位置特定、24フレット指板のビビり・音詰まり追跡、A4診断シート出力までをブラウザ単体でどこまで実用化できるか試しています。実機で検証しながら調整している段階のため、しきい値やUIは今後も作り直す予定です。

### 実装した機能

#### 1. 3つの表示モード（`SCOPE` / `STROBE` / `WHEEL`）
- **SCOPE：** 同軸3帯域オシロスコープ（`LOW` / `MID` / `HIGH`）。`TIME 1x/2x/4x`・`GAIN 1x/2x/4x` の表示倍率切替に加え、ポットのガリ検知時には画面がスパイク発光します。
- **STROBE：** 4レーン縦ストロボ（`LOW HUM` / `ROOM` / `MID / TONE` / `HIGH / TRANS`）。ピッチの揺れやオクターブのズレを視覚的に追い込めます。
- **WHEEL：** 3重同心ストロボホイール。中央に音名と周波数を大きく表示します。
- ※ 上部メーターの `LOW` / `MID` / `HIGH` をタップすると各帯域の表示を個別にオン・オフでき、`HOLD`（`Space`キー）で波形をその場に一時停止できます。

#### 2. オクターブ調整 & サドル移動mm計算（`SET REF`）
- **パラボラ補間ピッチ検出：** 自己相関にパラボラ補間とメディアンフィルタを組み合わせ、安定したピッチ計測を行います。
- **12Fハーモニクス基準ロック（`SET REF` / `G`キー）：** 12Fハーモニクスを鳴らして `SET REF` を押すと基準周波数をロック。続けて12F実音を押さえて弾くと、ブリッジサドルを前後に何ミリ動かすべきか（**`mm` とビス回転数**）を自動計算します。
- **スケール & ブリッジ設定（`TOOLS`）：** `648mm (ST)` / `628mm (LP)` / `635mm (PRS)` および任意スケール、M3（`0.5mm`）/ インチ `#4-40`（`0.635mm`）のビスピッチ、TOMブリッジのサドル反転推奨アラートに対応しています。

#### 3. 縦型24フレット指板（`AUTO-SWEEP`） & ポットガリマップ
- **縦型24フレット指板（`FRET & POT` タブ）：** `6E`〜`1E` の開放（`O`）〜`24F` を縦型マトリクスで表示。対象弦（`1`〜`6`キー）を選んで弾いていくと、`AUTO-SWEEP: ON` により鳴らしたフレット位置を自動追跡し、`OK`（`◆`）・`BUZZ`（`▲`）・`CHOKE`（`✕`）を記録します。
- **ポットガリ位置マップ（`0–10`） & 弦アース診断：** ガリ（急峻な高域スパイク）が発生した目盛り位置（`0–10`）を赤くマーキング。また、無音状態で `SET REF` を押して基準ノイズをロックしてから弦に触れると、アースによるノイズ減衰量（`GND ΔdB`）を確認できます。

#### 4. 診断ログ・波形スナップショット & A4診断書出力（`EVENT LOG`）
- **波形スナップショット & リペア処方箋：** `LOG RECORD`（`Enter`キー）で計測結果をブラウザに自動保存。**行をタップすると、当時の3帯域波形スナップショットとリペア処方箋**をモーダルで確認できます。
- **CSV & A4 PDF印刷出力（`TOOLS`）：** ログのCSVコピー・ダウンロードに加え、機種名やシリアル番号を入れたA4サイズの診断レポートをそのまま印刷／PDF保存できます。
- **配色テーマ切替（`STD` / `CUD`）：** `TOOLS` 内の切替ボタンで、オシロスコープ調のグリーン配色（`STD`）と、緑を使わないネオンシアン × ネオンピンクのカラーユニバーサルデザイン配色（`CUD`）を切り替えられます。

### 技術メモ
- **生オーディオ入力：** ブラウザの自動補正（`echoCancellation: false`, `noiseSuppression: false`, `autoGainControl: false`）をオフにし、減衰カーブや低域ノイズが潰れないようにしています。
- **キーボードショートカット：** `Space`（HOLD）、`Enter`（LOG記録）、`1`〜`6`（弦選択）、`G`（SET REF）。
- **ゼロ依存 & オフラインPWA対応：** 外部ライブラリなしの純粋な HTML / CSS / Vanilla JS 構成。`manifest.json` と `sw.js` によりホーム画面へ追加してオフラインでも起動できます。

### 今後の予定
実機でのテストを通じ、フレットバズ・音詰まりの判定しきい値やガリ検知の感度などをさらに詰めていく予定です。

---

## License

MIT License
