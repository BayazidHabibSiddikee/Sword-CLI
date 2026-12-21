#!/usr/bin/env python3
"""Render a hybrid-video spec to MP4. Usage:
  python3 render.py spec.json -o out.mp4 [--audio voice.mp3] [--fps 24] [--workers 4] [--size 1920x1080]
Deterministic: each worker seeks engine.html to time t and screenshots. Frames are split across workers."""
import argparse, json, os, shutil, subprocess, sys, tempfile
from multiprocessing import Pool
from pathlib import Path

# Auto-reexec with virtualenv if playwright is missing
try:
    import playwright
except ImportError:
    venv_candidates = [
        "/home/bayazid/Documents/MediaFactory/voice_to_video/venv/bin/python",
        os.path.expanduser("~/Documents/MediaFactory/voice_to_video/venv/bin/python"),
    ]
    for cand in venv_candidates:
        if os.path.exists(cand) and cand != sys.executable:
            os.execv(cand, [cand] + sys.argv)
    print("Error: 'playwright' is not installed in the active Python environment.", file=sys.stderr)
    print("Install it with: pip install playwright && playwright install chromium", file=sys.stderr)
    sys.exit(1)

ENGINE = Path(__file__).with_name("engine.html").resolve()

def get_chromium_executable():
    env_path = os.environ.get("PLAYWRIGHT_CHROMIUM_EXECUTABLE")
    if env_path and os.path.exists(env_path):
        return env_path
    for p_cand in [
        "/usr/local/bin/chromium",
        "/usr/local/bin/chromium-browser",
        "/usr/bin/chromium",
        "/usr/bin/chromium-browser",
        "/usr/bin/google-chrome",
        shutil.which("chromium"),
        shutil.which("chromium-browser"),
        shutil.which("google-chrome"),
    ]:
        if p_cand and os.path.exists(p_cand):
            return p_cand
    return None

def work(a):
    spec, frames, fps, tmp, w, h = a
    from playwright.sync_api import sync_playwright
    exec_path = get_chromium_executable()
    launch_kwargs = {
        "args": ["--no-sandbox", "--disable-gpu", "--force-device-scale-factor=1"]
    }
    if exec_path:
        launch_kwargs["executable_path"] = exec_path

    with sync_playwright() as p:
        b = p.chromium.launch(**launch_kwargs)
        pg = b.new_page(viewport={"width": 1920, "height": 1080})
        pg.goto(ENGINE.as_uri())
        pg.wait_for_function("window.ready")
        pg.evaluate("s=>init(s)", spec)
        count = 0
        for i in frames:
            pg.evaluate("t=>seek(t)", i / fps)
            pg.screenshot(path=f"{tmp}/{i:06d}.jpg", type="jpeg", quality=90)
            count += 1
            if count % 200 == 0:
                print(f"Worker {frames[0] % len(frames)} progress: {count}/{len(frames)} frames", flush=True)
        b.close()

def resolve_spec_assets(spec, spec_dir, fps=24, tmp_dir=None):
    import base64, mimetypes
    def _to_data_uri(href):
        if not href or href.startswith(("data:", "http://", "https://", "file://")):
            return href
        p = Path(href)
        if not p.is_absolute():
            cand = spec_dir / p
            p = cand if cand.exists() else Path.cwd() / p
        if p.exists():
            mime, _ = mimetypes.guess_type(str(p))
            mime = mime or "image/png"
            b64 = base64.b64encode(p.read_bytes()).decode("ascii")
            return f"data:{mime};base64,{b64}"
        return href

    vid_idx = 0
    for sc in spec.get("scenes", []):
        lay = sc.get("layout")
        if isinstance(lay, dict):
            for key in ("media", "items"):
                for m in lay.get(key, []):
                    if isinstance(m, dict) and m.get("href"):
                        m["href"] = _to_data_uri(m["href"])
        for it in sc.get("items", []):
            if it.get("type") in ("image", "browser") and it.get("href"):
                it["href"] = _to_data_uri(it["href"])
            elif it.get("type") == "video" and it.get("href") and tmp_dir:
                href = it["href"]
                p = Path(href)
                if not p.is_absolute():
                    cand = spec_dir / p
                    p = cand if cand.exists() else Path.cwd() / p
                if p.exists():
                    vdir = Path(tmp_dir) / f"vid_{vid_idx}"
                    vdir.mkdir(parents=True, exist_ok=True)
                    vid_idx += 1
                    subprocess.run(
                        ["ffmpeg", "-y", "-i", str(p), "-vf", f"fps={fps}", "-q:v", "4", str(vdir / "%06d.jpg")],
                        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True
                    )
                    frames = sorted(vdir.glob("*.jpg"))
                    it["_frames"] = [f.resolve().as_uri() for f in frames]
                    it["_videoFps"] = fps

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("spec"); ap.add_argument("-o", "--out", required=True)
    ap.add_argument("--audio"); ap.add_argument("--fps", type=int, default=24)
    ap.add_argument("--workers", type=int, default=4); ap.add_argument("--size", default="1920x1080")
    ap.add_argument("--tmpdir", default=None, help="Custom directory for frames storage (avoids RAM tmpfs full)")
    ap.add_argument("--keep", action="store_true")
    a = ap.parse_args()
    spec_path = Path(a.spec).resolve()
    spec = json.load(open(spec_path))
    dur = max(s["start"] + s["dur"] for s in spec["scenes"])
    n = int(dur * a.fps) + 1
    tmp = tempfile.mkdtemp(prefix="hvd_", dir=a.tmpdir)
    resolve_spec_assets(spec, spec_path.parent, fps=a.fps, tmp_dir=tmp)
    chunks = [list(range(k, n, a.workers)) for k in range(a.workers)]
    w, h = a.size.split("x")
    with Pool(a.workers) as pool:
        pool.map(work, [(spec, c, a.fps, tmp, w, h) for c in chunks])
    cmd = ["ffmpeg", "-y", "-framerate", str(a.fps), "-i", f"{tmp}/%06d.jpg"]
    if a.audio: cmd += ["-i", a.audio]
    cmd += ["-vf", f"scale={w}:{h}", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18"]
    if a.audio: cmd += ["-c:a", "aac", "-b:a", "192k", "-shortest"]
    cmd += [a.out]
    subprocess.run(cmd, check=True)
    if not a.keep: shutil.rmtree(tmp)
    print(f"done: {a.out} ({dur:.1f}s, {n} frames)")

if __name__ == "__main__": main()
