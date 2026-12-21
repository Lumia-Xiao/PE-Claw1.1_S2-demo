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

The current first-publication candidate is `s2-all-topologies-v4`. It fixes the
viewer routes for the demo project and preserves the v3 case data. V3 is
retained as a historical draft. Select v4 for first-publication verification.

Run **Validate and deploy static S2 release** from Actions on `main` and select
the registered release ID. Leave **Deploy** off to validate without uploading a
Pages artifact. The job summary records the commit, run, archive and manifest
digests, and counts. The validation job retrieves four encrypted release
assets from a GitHub Container Registry package pinned by digest. It copies
the files without running the data image. The `s2-release-staging` environment
provides the decryption secret only on `main`. The corresponding release
stays in draft until site acceptance.

Turning **Deploy** on uploads only the verified website directory and runs
the Pages deployment job. Set the Pages source to GitHub Actions and restrict
the `github-pages` environment to `main`. Normal pushes do not deploy.

Run `node --test tests/validate-release.test.mjs` to check the validator with
fixtures. To register a new release, verify and encrypt the exact release
assets before staging. Register the staged package and asset digests on
`main`. Keep the matching assets available for recovery.
