# Performance measurements

## Baseline

# ForgeAI A1 performance audit

Commit: 816d153f8cfd9fbaa415fdf83790af4a2779efe3
Fixture: forge-perf-v3; 5 fresh contexts per language; CPU throttle 4x; Chromium 159.0.8154.6; linux/x64.

| Metric (median across runs) | English | Persian | Target |
|---|---:|---:|---|
| firstContentfulPaintMs | 2080 | 2084 | < 1500 ms |
| composerReadyMs | 2361.8 | 2435.8 | record |
| inputToNextPaintP95Ms | 29 | 31.8 | < 50 ms |
| streamFps | 59.16 | 59.13 | 60 fps target |
| streamFrameGapP95Ms | 16.8 | 16.8 | record |
| jsHeapUsedBytes | 26480392 | 26519524 | record |
| initialJsTransferBytes | 758538 | 758538 | record |

All built JS: 761167 bytes raw; 230139 bytes gzip.

Synthetic local response only. FPS is rAF cadence, not proof of compositor FPS. JS heap is not total process RSS. Physical Android metrics remain unverified.

## A1 candidate

# ForgeAI A1 performance audit

Commit: 816d153f8cfd9fbaa415fdf83790af4a2779efe3
Fixture: forge-perf-v3; 5 fresh contexts per language; CPU throttle 4x; Chromium 159.0.8154.6; linux/x64.

| Metric (median across runs) | English | Persian | Target |
|---|---:|---:|---|
| firstContentfulPaintMs | 396 | 396 | < 1500 ms |
| composerReadyMs | 512.9 | 537.6 | record |
| inputToNextPaintP95Ms | 32.5 | 31.5 | < 50 ms |
| streamFps | 59.82 | 59.79 | 60 fps target |
| streamFrameGapP95Ms | 16.8 | 16.7 | record |
| jsHeapUsedBytes | 7383860 | 7435624 | record |
| initialJsTransferBytes | 488903 | 488903 | record |

All built JS: 719941 bytes raw; 229287 bytes gzip.

Synthetic local response only. FPS is rAF cadence, not proof of compositor FPS. JS heap is not total process RSS. Physical Android metrics remain unverified.

## Final A4 candidate

# ForgeAI A1 performance audit

Commit: 4ea50db7f0c139034408a6d931a72bc0b1e27657
Fixture: forge-perf-v3; 5 fresh contexts per language; CPU throttle 4x; Chromium 159.0.8154.6; linux/x64.

| Metric (median across runs) | English | Persian | Target |
|---|---:|---:|---|
| firstContentfulPaintMs | 396 | 396 | < 1500 ms |
| composerReadyMs | 547.2 | 545.4 | record |
| inputToNextPaintP95Ms | 31.1 | 31.9 | < 50 ms |
| streamFps | 59.96 | 59.96 | 60 fps target |
| streamFrameGapP95Ms | 16.8 | 16.7 | record |
| jsHeapUsedBytes | 8269524 | 8091784 | record |
| initialJsTransferBytes | 515573 | 515573 | record |

All built JS: 1297777 bytes raw; 407768 bytes gzip.

Synthetic local response only. FPS is rAF cadence, not proof of compositor FPS. JS heap is not total process RSS. Physical Android metrics remain unverified.
