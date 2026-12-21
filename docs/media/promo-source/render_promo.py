#!/usr/bin/env python3
"""Render the checked-in SwordCLI product spot from its spec and audio."""
from pathlib import Path
import subprocess, sys

ROOT = Path(__file__).resolve().parents[3]
SOURCE = Path(__file__).resolve().parent
RENDERER = SOURCE / 'renderer/render.py'
if not RENDERER.exists():
    raise SystemExit('Promo renderer missing. Restore docs/media/promo-source/renderer/render.py.')
subprocess.run([
    sys.executable, str(RENDERER), str(SOURCE / 'swordcli-promo-spec.json'),
    '-o', str(ROOT / 'docs/media/swordcli-promo.mp4'),
    '--audio', str(SOURCE / 'voiceover.wav'), '--fps', '24', '--workers', '4'
], check=True)
