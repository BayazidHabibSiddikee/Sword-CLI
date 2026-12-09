# SwordCLI Website

This directory contains the public SwordCLI product website and the hosted native installer.

- Primary product domain: https://cli.swordhall.tech
- Installer endpoint: https://cli.swordhall.tech/install (plain-text shell script)
- Product page: `index.html`
- Styles: `styles.css`
- Central support portal: https://swordhall.tech/support/
- The legacy `swordcli.swordhall.tech` hostname permanently redirects to the new product domain, preserving paths.

## Vercel

The Git-connected Vercel project uses `swordcli/website` as its root directory. No build step is required; this is a static HTML/CSS/JS site.

The extensionless `install` file mirrors `scripts/install.sh`. Keep both files in sync whenever the installer changes. `vercel.json` serves the install response as `text/plain` with a short cache lifetime so installer updates propagate quickly.

The old hostname remains attached to the same Vercel project and is redirected at the edge to `https://cli.swordhall.tech` after the new domain is verified.

The React companion dashboard is a separate local-first application in `swordcli/client` and is not this static site.

Support contact: `support@swordhall.tech`. Security reports: `security@swordhall.tech`. These are inbound Cloudflare Email Routing aliases.


## Product capabilities and command reference

The public product page at https://cli.swordhall.tech documents the current bundled skill packs and interactive slash commands. Keep its security and engineering capability lists grounded in `cli/skills/` and `cli/flow.js`.

Some skills orchestrate optional local utilities or sidecars; they do not bundle every third-party program. Security testing workflows are restricted to owned systems, CTFs, isolated labs, or explicitly authorised engagements.

The product site's Builder's Fund link points to the existing Sword Hall donation section at https://swordhall.tech/#fund.
