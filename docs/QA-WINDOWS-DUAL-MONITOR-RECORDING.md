# Snapvere — physical recording acceptance gate

Status: NOT EXECUTED. Do not mark accepted from browser, native encoder fixture, or virtual display results.

Use the actual v1.0.10 candidate installer (record exact commit, SHA-256 and package), Windows 10/11, two physical extended displays, preferably different DPI. Use non-private test patterns with distinct screen labels and moving objects, not personal applications.

1. Open Snapvere after a clean install and after a data-preserving update. Confirm actual displayed version.
2. With the pointer on screen 1 choose screen 2, record at least 10 seconds at 30 FPS, stop from HUD and play the saved MP4 to completion. Confirm screen 2 marker only.
3. Reverse displays, select screen 1 while pointer is on screen 2, and repeat. Move the pointer across the boundary during recording; selected screen must not switch.
4. Repeat with a negative desktop origin and mixed DPI; verify toolbar placement and region crop against the physical displays.
5. Enable 2× cursor-follow zoom and repeat on both screens. Move from center to edges and outside the selected area; observe the actual saved video, including return to unzoomed view when outside. Confirm privacy masks remain effective and no outside-region pixels appear.
6. Trigger an actual supported startup failure (for example temporarily unavailable selected display or unwritable configured output directory, without modifying personal files). Confirm readable error, return to controls and successful retry. Restore original configuration.
7. For each file verify codec, dimensions, duration, decoded frames, no decode errors and SHA-256 with an independent local player/decoder. Record actual observed result, not selected FPS.
8. Check existing gallery, settings and captures survive update. Do not upload private recordings or logs automatically.

Record Windows build, GPU/driver, display geometry/DPI/refresh rates, exact package digest, requested/observed FPS, pass/fail for each case and sanitized evidence. Both displays and actual zoomed output must pass before the requested release gate is satisfied.
