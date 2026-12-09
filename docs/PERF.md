# Performance measurements

## Baseline

# ForgeAI A1 performance audit

Commit: 816d153f8cfd9fbaa415fdf83790af4a2779efe3
Fixture: forge-perf-v3; 5 fresh contexts per language; CPU throttle 4x; Chromium 159.0.8154.6; linux/x64.

| Metric (median across runs) | English | Persian | Target |
|---|---:|---:|---|
| firstContentfulPaintMs | 2300 | 2264 | < 1500 ms |
| composerReadyMs | 2618.4 | 2688.4 | record |
| inputToNextPaintP95Ms | 29.5 | 29.3 | < 50 ms |
| streamFps | 59.12 | 58.82 | 60 fps target |
| streamFrameGapP95Ms | 16.8 | 16.7 | record |
| jsHeapUsedBytes | 26505564 | 26506308 | record |
| initialJsTransferBytes | 758538 | 758538 | record |

All built JS: 761167 bytes raw; 230139 bytes gzip.

Synthetic local response only. FPS is rAF cadence, not proof of compositor FPS. JS heap is not total process RSS. Physical Android metrics remain unverified.

## A1 candidate

# ForgeAI A1 performance audit

Commit: 816d153f8cfd9fbaa415fdf83790af4a2779efe3
Fixture: forge-perf-v3; 5 fresh contexts per language; CPU throttle 4x; Chromium 159.0.8154.6; linux/x64.

| Metric (median across runs) | English | Persian | Target |
|---|---:|---:|---|
| firstContentfulPaintMs | 416 | 420 | < 1500 ms |
| composerReadyMs | 547.6 | 555.1 | record |
| inputToNextPaintP95Ms | 32.9 | 32.7 | < 50 ms |
| streamFps | 60.01 | 60.22 | 60 fps target |
| streamFrameGapP95Ms | 16.7 | 16.8 | record |
| jsHeapUsedBytes | 7367712 | 7522684 | record |
| initialJsTransferBytes | 488903 | 488903 | record |

All built JS: 719941 bytes raw; 229287 bytes gzip.

Synthetic local response only. FPS is rAF cadence, not proof of compositor FPS. JS heap is not total process RSS. Physical Android metrics remain unverified.
