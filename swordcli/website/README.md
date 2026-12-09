# SwordCLI Website

This directory contains the public SwordCLI product website and the hosted native installer.

- Primary product domain: https://cli.swordhall.tech
- Installer endpoint: https://cli.swordhall.tech/install (plain-text shell script)
- Product page: `index.html`
- Styles: `styles.css`
- Central support portal: https://swordhall.tech/support/
- Legacy `support.html` URL permanently redirects to the central portal.

## Vercel

The Git-connected Vercel project must use `swordcli/website` as its root directory. No build step is required; this is a static HTML/CSS/JS site.

The extensionless `install` file is a mirror of `scripts/install.sh`. Keep both files in sync whenever the installer changes. `vercel.json` sets the install response content type to `text/plain` and a short cache lifetime so installer updates propagate quickly.

The previous `swordcli.swordhall.tech` hostname should remain attached until `cli.swordhall.tech` is verified and the new deployment is confirmed. Then configure the old hostname as a permanent redirect to `https://cli.swordhall.tech`.

The React companion dashboard is a separate local-first application in `swordcli/client` and is not this static site.

Support contact: `support@swordhall.tech`. Security reports: `security@swordhall.tech`. These are inbound Cloudflare Email Routing aliases.
