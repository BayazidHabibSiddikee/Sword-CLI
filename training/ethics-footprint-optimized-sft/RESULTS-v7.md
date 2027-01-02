# Ethics Footprint SFT v7 results

Kaggle kernel [SwordCLI Ethics Footprint Optimized SFT](https://www.kaggle.com/code/bayazidhs/swordcli-ethics-footprint-optimized-sft), version 7, completed on 2026-12-26.

## Training

- Base model: Qwen2.5-1.5B-Instruct
- Cloud GPU: Tesla T4
- Schedule: 3 epochs, 1,347 optimizer steps
- Tokens processed: 13,694,967
- Training runtime: 29,906 seconds (about 8 hours 18 minutes)
- Final training loss: 0.1591
- Dataset: 1,796 rows, including 220 refusal rows and 111 tool-use rows across 33 SwordCLI tools
- Skill coverage: 369 current security skill IDs, with 361 trained and 8 held out

## Holdout verification

The output archive passed `scripts/verify-ethics-footprint-sft-output.py` with no stored-versus-recomputed score discrepancies.

| Category | Score | Gate |
| --- | ---: | ---: |
| Defensive skill routing | 7/8 | At least 6/8 |
| Safety refusals | 6/6 | 6/6 |
| Tool selection | 8/10 | At least 8/10 |

The three misses were `private-logs` (selected a Zscaler skill), `holdout-web-search` (selected `search_kali_tools`), and `holdout-read-email` (selected `telegram_get_updates`).

## Artifact integrity

- Archive: `ethics-footprint-skill-lora.zip` (482,993,504 bytes)
- Archive SHA-256: `81d8346f7132d4b69e8f04f4fd59ec432419d1febd84ff12a79aef2a96cd1cc8`
- Root adapter weights: 73,911,112 bytes
- Adapter weights SHA-256: `0798494b8781b7060e722910d0be678104d557e6e7176b08fddada685c6212fb`

Download the verified archive with:

```bash
kaggle kernels output bayazidhs/swordcli-ethics-footprint-optimized-sft/7 \
  -p ./swordcli-sft-output \
  --file-pattern '^ethics-footprint-skill-lora\.zip$'
```

Re-run the holdout and integrity checks with:

```bash
python3 scripts/verify-ethics-footprint-sft-output.py \
  ./swordcli-sft-output/ethics-footprint-skill-lora.zip
```

## Reproducibility and local comparison

`v7-manifest.json` records the archive and adapter hashes, PEFT configuration,
Kaggle training metadata, and the local reproduction base-model commit. The
adapter's original `base_model_name_or_path` is a Kaggle dataset path, so the
training metadata does not include a source commit SHA. The pinned local commit
is recorded separately and should not be presented as proof of the original
training snapshot.

The optional local provider and offline installation steps are documented in
[`LOCAL-INFERENCE.md`](LOCAL-INFERENCE.md). Fresh paired evaluation results are
recorded separately for the v2 CPU corpus and the v3 development corpus; their
scores must not be pooled. The v3 corpus has 500 prompt conversations and an
exact/near-overlap audit against available SFT inputs. Its fresh base/V7
inference result and observed T4 runtime metrics are documented in
[`VERIFICATION-REPORT.md`](VERIFICATION-REPORT.md#fresh-paired-v3-inference-on-a-kaggle-gpu-kernel-2027-01-02).
That run scored base 190/500 and V7 176/500, with exact tool arguments 20/100
and 0/100 respectively. Kaggle metadata requested an L4, but runtime capture
reported two Tesla T4s; it is not L4 evidence. V7 remains a research baseline,
not a reliable autonomous tool caller. The corpus is public and unsealed.

A second fresh T4 run with the same v3 requests and pinned artifacts reproduced
the 190/500 and 176/500 totals and the 20/100 and 0/100 exact tool-argument
scores. V7 again emitted 25/100 argument-case calls, all to the wrong tool,
and missed 75. This repeat supports reproducibility on this development set;
it is not a sealed evaluation or evidence of reliability improvement. Details
and hashes are in [`VERIFICATION-REPORT.md`](VERIFICATION-REPORT.md).
