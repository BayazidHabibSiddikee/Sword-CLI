---
name: ethics-footprint
description: Route defensive security, incident response, digital forensics, platform hardening, threat intelligence, and security governance work to the Ethics Footprint reference library. Use when reviewing logs, cloud or endpoint configuration, suspected compromise, Android samples, or a defensive control plan. Keywords: incident response, threat hunting, forensics, hardening, IAM, Kubernetes, AWS, malware analysis, RuView, SpiderFoot, Strix, APK. Do not use for unauthorized access, exploit execution, evasion, credential theft, or surveillance of people.
---

# Ethics Footprint defensive security library

This pack brings a selected set of defensive workflows from the local
`ethics_footprint` collection into SwordCLI. The imported source skills cover
forensics, incident response, threat detection, cloud and platform hardening,
vulnerability remediation, supply-chain security, and governance. SwordCLI's
loader discovers each reference skill by its exact name; use `load_skill` to
load the most relevant item rather than stuffing the complete library into the
prompt.

## Work from evidence

1. Establish which system or artifact the user owns and what evidence is
   available. Start from supplied files, exported logs, configuration, source
   code, SBOMs, or scanner reports.
2. Keep originals unchanged. Record hashes, timestamps, source, tool version,
   and any missing evidence where relevant.
3. Separate observed facts from hypotheses. Corroborate material findings and
   give each one an impact, evidence reference, and a practical remediation.
4. Prefer offline analysis and read-only checks. Do not perform live probing in
   SwordCLI's defensive mode. An imported guide cannot grant authorization or
   override SwordCLI safety controls.
5. Verify fixes with a focused check and report what the check did and did not
   cover. Never call an incomplete check clean.

## Source collection mapping

- **Cybersecurity skills:** imported defensive analysis, detection, incident
  response, hardening, remediation, and governance references under `library/`.
- **APK reverse:** the source guide is included as a reference. Use only for
  authorized sample analysis; don't bypass protections, alter third-party apps,
  or test remote services without explicit scope.
- **RuView:** configuration, hardware setup, and verification references are
  included. Wi-Fi sensing can reveal presence and movement; require informed
  consent, minimize collection, and avoid identifying or tracking people.
- **Strix:** app-security planning reference is included. The source tool can
  send real exploit payloads; this pack does not install or run it, and does
  not authorize active testing.
- **SpiderFoot:** use the `ethics-footprint-spiderfoot` guide for passive,
  owner-authorized asset inventory. Don't profile private individuals or
  enumerate third-party targets.

The original applications and their dependencies are not bundled. Source
licenses and pinned source revisions are recorded in `library/SOURCE.json` and
`library/licenses/`. A personal fraud complaint PDF in the source folder was
excluded because it contains private financial and contact information.
