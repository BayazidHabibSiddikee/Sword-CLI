# Ethics Footprint reference library

This directory contains selected reference skills for SwordCLI. It does not
contain complete upstream applications, runtime dependencies, model weights,
or private case data.

## Sources

- [`Anthropic-Cybersecurity-Skills`](https://github.com/mukul975/Anthropic-Cybersecurity-Skills) —
  359 selected defensive references from source revision `54a79883`, licensed
  Apache-2.0.
- `apk-reverse` — one Android reverse-engineering reference from revision
  `7b6c693`, licensed MIT.
- `RuView` — three hardware, configuration, and verification references from
  revision `0df48df7`, licensed MIT.
- `strix` — one application-security planning reference from revision
  `910c1ea`, licensed Apache-2.0.
- SpiderFoot is represented by an original SwordCLI guide for authorized,
  privacy-conscious inventory and report review. No SpiderFoot code is copied.

License texts are in `licenses/`; machine-readable source details and skill
name mappings are in `SOURCE.json`. Imported files carry a short notice where
SwordCLI normalizes an upstream skill identifier. SwordCLI prepends its
defensive-use boundary every time it loads a third-party reference.

## Rebuild from the local source collection

```sh
node scripts/import-ethics-footprint-skills.mjs /path/to/ethics_footprint
```

The importer selects defensive analysis, detection, incident response,
hardening, remediation, and governance topics. It excludes clearly offensive
topics, all application/runtime code, generated outputs, and personal data.
