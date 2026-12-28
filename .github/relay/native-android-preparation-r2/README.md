# Private P1B R2 — preparation-only relay
This is an unexecuted derivative of the fuller design. Scope is ONE authorized
public, standard Ubuntu 24.04 x64 runner preparation: six previously measured
official Android archives and pinned JDK, exact OCI base, signed snapshot apt
indexes/packages, offline fresh runtime image and two synthetic signed APKs
compiled in a readonly, non-root, network-none container. No KVM, emulator,
native interaction, device attachment, product, actual P1B qualification,
privilege/ACL adjustment, or paid fallback. The native fixture and its future
oracles are unchanged; their positive/negative controls are not run here.
 
## Immutable push reservation
An independently authenticated operator records an authorization ledger entry
before updating the exact relay ref. First commit A contains the reviewed
workflow and preparation bundle (no invocation); B has A as its ONLY parent,
adds ONLY the following reservation. The operator binds A, exact B and the
nonce in the external ledger before pushing B. This is one invocation on a
public standard free runner, not a general standing permission. The workflow
must use checkout fetch-depth sufficient for both commits, no persisted creds,
no secrets, no schedule/retry, and skip A where reservation is absent. No rerun
on attempt>1. Controller accepts actual event before/after and observed
checkout B; it never puts the future B SHA inside B's reservation, or
pretends the reservation itself authentically proves owner approval.

Path: `.github/relay/native-android-preparation-r2-reservation.json`.
Exact schema `p1b-r2-prep-push-reservation-v1`; required keys (no extra):
- approved_scope: prepare_only; repository_id: string 1443091622;
  ref: refs/heads/dot/native-android-preparation-r2; parent_sha: exact A;
  workflow_path: .github/workflows/native-android-preparation-r2.yml;
  workflow_sha256: SHA256 of workflow blob bytes in A and B; nonce: 32 hex
- bundle_sha256: SHA256 of this bundle's SHA256SUMS;
  archive_lock_sha256: exact partial lock; fixture_manifest_sha256:
  exact fixture/SHA256SUMS; runner: ubuntu-24.04-x64-standard
- zero_cost, no_acl_changes, allow_runner_ca_bundle: true booleans;
  approved_at: UTC ISO timestamp YYYY-MM-DDTHH:MM:SSZ;
  source_reference_sha256: exact independently retained approval witness

Controller arguments:
`--approval <checkout absolute reservation path> --approval-sha256 <actual reservation SHA> --evidence "$RUNNER_TEMP/native-android-preparation-r2-evidence"`.
Resolution checks manifest and exact inventory; no arbitrary mode. No raw
logs, archive bytes, APKs, keys or runner environment uploaded. Success
evidence is four files (subject, final-lock, apt-lock, SHA256SUMS); blocked
runs may contain only subject+manifest, or partial locks, and never qualify.
The external operator must verify source, run, attempt and artifact bytes.

## Trusted preparation and residual checks
Approved network use is official public sources only; no routing workaround
when a controlled proxy is required. Pinned archive bytes checked before safe
extraction. Ubuntu pinned OCI base keyring is read independently; the signed
snapshot InRelease envelope cannot have unsigned suffix, and only cleartext
emitted by gpgv is parsed. Date no later than snapshot, validity, exact Origin,
codename, suite, architecture/components and actual signed Packages index hashes
must match. Exact .deb bytes correspond to signed stanzas, not merely apt-cache.
Apt runs in disposable acquisition container only. Its _apt user has traversable
root-owned parents, private partial dirs, readable public CA and log check for
unexpected root acquisition. No host chmod/ACL; no TLS/signature/expiry relaxation.
CA is separately verified against hash from pinned base or authorized public
root-owned runner bundle. No proxy fallback. Runtime build is no-cache,
network-none and verified image/package identity. Build fixtures offline in
non-root restricted container; distinct disposable test signer identities, no
release keys. Compilation is not installation or test execution.

Evidence lock includes digests/identities, not runnable media or APKs. Cleanup
covers only exact owned containers, inputstage, private files incl. APKs and
test keys and created runtime tag; no broad prune. Pulled base, Docker build
cache and immutable layer remnants are explicitly OUTSIDE immediate cleanup
claim and retire with disposable runner. Another separately authorized lab
requires a new live preparation lock, new exact run and signers, independent
observers and security checks. No reuse of evidence as proof on a new host.

Feasibility not established: snapshot apt index filename layout/expiry,
acquisition sandbox warnings/permissions, actual gpgv output on runner, SDK/JDK
archive layout, runtime dependencies, build/sign outputs, and runner quotas.
No fallback should hide a blocked condition. Stage is PREPARATION only.
