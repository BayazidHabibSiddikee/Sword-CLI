# SwordCLI Website

This directory contains the public SwordCLI product website and support page.

- Production domain: https://swordcli.swordhall.tech
- Product page: `index.html`
- Central support portal: https://swordhall.tech/support/
- Legacy `support.html` URL permanently redirects to the central portal.
- Assets and styles are self-contained in this directory.

## Vercel

Create a Git-connected Vercel project from this repository with the root directory set to `swordcli/website`. No build step is required; this is a static HTML/CSS/JS site.

The React companion dashboard is a separate local-first application in `swordcli/client` and is not this static site.
The product website publishes the 15 thinking personas and 16 execution specialists. The React companion UI exposes the same catalog at `/architecture`.

Support contact: `support@swordhall.tech`. Security reports: `security@swordhall.tech`. These are inbound Cloudflare Email Routing aliases.
