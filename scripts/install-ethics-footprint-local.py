#!/usr/bin/env python3
"""Install pinned Qwen GGUF and convert the verified V7 LoRA for llama.cpp."""
from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

BASE_MODEL = "Qwen/Qwen2.5-1.5B-Instruct"
BASE_REVISION = "989aa7980e4cf806f80c7fef2b1adb7bc71aa306"
GGUF_REPO = "Qwen/Qwen2.5-1.5B-Instruct-GGUF"
GGUF_REVISION = "91cad51170dc346986eccefdc2dd33a9da36ead9"
GGUF_FILE = "qwen2.5-1.5b-instruct-q4_k_m.gguf"
LLAMA_CPP_REVISION = "a08d6ab729313aececdd998b2c803edce9600b87"
ARCHIVE_SHA256 = "81d8346f7132d4b69e8f04f4fd59ec432419d1febd84ff12a79aef2a96cd1cc8"
WEIGHTS_SHA256 = "0798494b8781b7060e722910d0be678104d557e6e7176b08fddada685c6212fb"
TRAINING_ASSET_HASHES = {
    "tokenizer.json": "3fd169731d2cbde95e10bf356d66d5997fd885dd8dbb6fb4684da3f23b2585d8",
    "tokenizer_config.json": "1cc816812993bff176eb4f7495433b736f06fba9b6e7b05cac7b4a1780650c95",
    "chat_template.jinja": "cd8e9439f0570856fd70470bf8889ebd8b5d1107207f67a5efb46e342330527f",
}


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def run(*command: str, cwd: Path | None = None) -> None:
    subprocess.run(command, cwd=cwd, check=True)


def get_llama_source(destination: Path) -> Path:
    provided_source = __import__("os").environ.get("SWORD_LLAMA_CPP_SOURCE")
    root = Path(provided_source).expanduser().resolve() if provided_source else destination / "llama.cpp-converter"
    if not provided_source and not root.exists():
        run("git", "clone", "--filter=blob:none", "--no-checkout", "https://github.com/ggml-org/llama.cpp.git", str(root))
        run("git", "-C", str(root), "fetch", "--depth=1", "origin", LLAMA_CPP_REVISION)
        run("git", "-C", str(root), "sparse-checkout", "init", "--no-cone")
        run("git", "-C", str(root), "sparse-checkout", "set", "--no-cone", "/convert_lora_to_gguf.py", "/conversion/", "/gguf-py/")
        run("git", "-C", str(root), "checkout", "--detach", "FETCH_HEAD")
    if not (root / "convert_lora_to_gguf.py").is_file() or not (root / "gguf-py").is_dir():
        raise ValueError(f"Not a llama.cpp converter checkout: {root}")
    commit = subprocess.check_output(["git", "-C", str(root), "rev-parse", "HEAD"], text=True).strip()
    if commit != LLAMA_CPP_REVISION:
        raise ValueError(f"llama.cpp converter revision mismatch: expected {LLAMA_CPP_REVISION}, got {commit}")
    return root


def install(archive_path: Path, destination: Path) -> dict:
    if sha256(archive_path) != ARCHIVE_SHA256:
        raise ValueError("V7 archive SHA-256 does not match the pinned baseline")
    if not shutil.which("llama-server") and not __import__("os").environ.get("LLAMA_SERVER_BIN"):
        raise RuntimeError("llama-server is required. Install llama.cpp and ensure llama-server is on PATH.")
    destination.mkdir(parents=True, exist_ok=True)
    adapter_dir = destination / "adapter"
    adapter_dir.mkdir(exist_ok=True)
    with zipfile.ZipFile(archive_path) as archive:
        for name in ("adapter_config.json", "adapter_model.safetensors"):
            names = [item for item in archive.namelist() if item.rsplit("/", 1)[-1] == name]
            roots = [item for item in names if "/" not in item]
            if len(roots) != 1:
                raise ValueError(f"Expected exactly one root {name}")
            with archive.open(roots[0]) as src, (adapter_dir / name).open("wb") as dst:
                shutil.copyfileobj(src, dst)
        training_assets = {}
        for name, expected_hash in TRAINING_ASSET_HASHES.items():
            if name not in archive.namelist():
                raise ValueError(f"V7 archive is missing its training tokenizer asset: {name}")
            data = archive.read(name)
            digest = hashlib.sha256(data).hexdigest()
            if digest != expected_hash:
                raise ValueError(f"V7 training tokenizer asset SHA-256 mismatch for {name}")
            (adapter_dir / name).write_bytes(data)
            training_assets[name] = digest
    if sha256(adapter_dir / "adapter_model.safetensors") != WEIGHTS_SHA256:
        raise ValueError("Extracted V7 adapter weights failed SHA-256 verification")
    config = json.loads((adapter_dir / "adapter_config.json").read_text())
    accepted = {BASE_MODEL, "Qwen2.5-1.5B-Instruct", "/kaggle/input/models/nguynvlun/qwen2-5-1-5b-instruct/pytorch/default/1"}
    if config.get("base_model_name_or_path") not in accepted or config.get("peft_type") != "LORA":
        raise ValueError("Adapter config does not identify the pinned Qwen2.5 V7 LoRA")

    try:
        from huggingface_hub import hf_hub_download
    except ImportError as exc:
        raise RuntimeError("Install huggingface_hub before model installation") from exc
    gguf_dir = destination / "base-q4"
    gguf_dir.mkdir(exist_ok=True)
    model_path = Path(hf_hub_download(repo_id=GGUF_REPO, filename=GGUF_FILE,
                                      revision=GGUF_REVISION, local_dir=str(gguf_dir)))
    config_dir = destination / "base-config"
    config_dir.mkdir(exist_ok=True)
    config_path = Path(hf_hub_download(repo_id=BASE_MODEL, filename="config.json",
                                       revision=BASE_REVISION, local_dir=str(config_dir)))
    model_config = json.loads(config_path.read_text())
    if model_config.get("model_type") != "qwen2" or "Qwen2ForCausalLM" not in model_config.get("architectures", []):
        raise ValueError("Downloaded base metadata is not Qwen2.5 causal language model")

    llama_source = get_llama_source(destination)
    run(sys.executable, "-m", "pip", "install", "--no-deps", "--no-build-isolation", "-e", str(llama_source / "gguf-py"))
    lora_gguf = adapter_dir / "ethics-footprint-v7-lora.gguf"
    run(sys.executable, str(llama_source / "convert_lora_to_gguf.py"), str(adapter_dir),
        "--base", str(config_dir), "--outtype", "f16", "--outfile", str(lora_gguf))
    metadata = {
        "base_model": BASE_MODEL, "base_revision": BASE_REVISION,
        "base_quantization": "Q4_K_M", "base_gguf_repository": GGUF_REPO,
        "base_gguf_revision": GGUF_REVISION, "base_gguf_file": str(model_path.resolve()),
        "base_gguf_sha256": sha256(model_path), "adapter_archive_sha256": ARCHIVE_SHA256,
        "adapter_weights_sha256": WEIGHTS_SHA256, "converted_lora_gguf": str(lora_gguf.resolve()),
        "converted_lora_sha256": sha256(lora_gguf), "llama_cpp_converter_revision": LLAMA_CPP_REVISION,
        "training_tokenizer_assets_sha256": training_assets,
        "offline_after_install": True,
    }
    (destination / "install-manifest.json").write_text(json.dumps(metadata, indent=2) + "\n")
    return metadata


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("archive", type=Path, help="verified ethics-footprint-skill-lora.zip")
    parser.add_argument("--destination", type=Path, default=Path.home() / ".sword/models/ethics-footprint-v7")
    args = parser.parse_args()
    print(json.dumps(install(args.archive, args.destination), indent=2))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as error:
        print(f"Installation failed: {type(error).__name__}: {error}", file=sys.stderr)
        sys.exit(1)
