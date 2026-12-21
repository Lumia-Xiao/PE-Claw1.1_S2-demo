# S2 topology demo

This repository hosts the static S2 topology viewer. The first release covers
22 topologies and 27 representative cases. The computation repository and the
Python solver stay private. The demo serves precomputed circuit diagrams,
parameters, waveforms, stress results, and downloadable case data.

The [public site](https://lumia-xiao.github.io/PE-Claw1.1_S2-demo/) will be
announced in [Releases](https://github.com/Lumia-Xiao/PE-Claw1.1_S2-demo/releases)
after the first deployment is accepted. The site URL follows the current
deployment. Each published release preserves its matching offline ZIP and
SHA-256 checksum.

## Maintainer workflow

Run **Validate and deploy static S2 release** from Actions on `main` and select
the registered release ID. Leave **Deploy** off to validate without uploading a
Pages artifact. The job summary records the commit, run, archive and manifest
digests, and counts. The draft release must remain available to the workflow
until the first deployment is accepted.

Turning **Deploy** on uploads only the verified website directory and runs
the Pages deployment job. Set the Pages source to GitHub Actions and restrict
the `github-pages` environment to `main`. Normal pushes do not deploy.

Run `node --test tests/validate-release.test.mjs` to check the validator with
fixtures. To register a new release, review the exact asset IDs and digests
together and update the workflow and validator on `main`. Keep old assets
available for recovery.
