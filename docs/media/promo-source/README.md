# SwordCLI product video source

The MP4 is built from `swordcli-promo-spec.json`, `voiceover.wav`, and the PNGs
in `images/` and `screenshots/`. The app screenshots were captured from the
SwordCLI client in a local browser against a temporary fixture API. Their sample
sessions contain synthetic text and no real credentials or live scans. The CLI
help screenshot displays output captured from `node bin/sword --help`.

Render with `python3 docs/media/promo-source/render_promo.py`. The renderer and
its HTML engine are bundled in `renderer/`; it needs Python Playwright, a
Playwright Chromium installation, and FFmpeg.
