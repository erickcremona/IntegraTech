# P1B R2 — apt-only candidate, private unexecuted relay

Purpose: distinguish public dependency image build failure after blocked run
52361484976; exact artifact b023b8acdd116cd6c48e946b84b8dc4945204595e757e7330f26af10183ea7b0.
No SDK/JDK transfer, APK, emulator, KVM, product, publication or qualification.
No cost or ACL changes; previous authorization consumed, requires new approval.

Proposed exact push binding: public repo 1443091622; ref
refs/heads/dot/native-android-apt-r3; workflow .github/workflows/native-android-apt-r3.yml;
reservation .github/relay/native-android-apt-r3-reservation.json.
Schema p1b-r2-apt-only-push-reservation-v1: approved_scope=apt_only;
repository_id="1443091622"; ref; parent_sha=A; workflow_path; workflow_sha256
exact blob in A and B; nonce 32 lowercase hex; bundle_sha256 hash of SHA256SUMS;
preparation_reference_sha256 exact artifact above; runner=ubuntu-24.04-x64-standard;
zero_cost, no_acl_changes, allow_runner_ca_bundle true; approved_at UTC
YYYY-MM-DDTHH:MM:SSZ; source_reference_sha256 actual independently witnessed
approval hash. A adds reviewed recipe/workflow (no run); B adds only reservation.
External operator reserves exact B+nonce before push; controller verifies observed
push before/after and attempt1. No self-referential B SHA. No workflow created here.
Arguments: --approval <checkout absolute reservation> --approval-sha256 <sha>
--evidence "$RUNNER_TEMP/native-android-apt-r3-evidence".

Controls: pinned amd64 OCI and Ubuntu snapshot; independently measured public CA,
strict TLS and gpgv authenticated cleartext, exact signed Packages index and .deb
SHA/size/canonical pool path. Independent base inventory matched to acquisition.
Verified apt-lock, base inventory, checkpoint summary and separate manifest
retained BEFORE build. Exact context no extra file/symlink; fresh offline build
(no-cache, pull=false, network none). Normal APT solver local .deb paths only,
empty sources/dirs/cache, _apt read/traversal, no-download/no-remove; simulation
exact Inst+Conf actions/versions/arch/local-deb before install. No unauthenticated,
force, fix-broken or fallback. Complete independent post inventory compared with
base plus exact lock; dpkg audit/seed check. Unknown/incompatible format blocks.

Bounded captured output, closed diagnostic hints/markers only; no raw logs or
private data in evidence. Markers phase entry only. Timeout/size cutoff uncertain.
Success eight files: subject, final manifest, apt-lock, base-inventory,
apt-checkpoint, apt-checkpoint.sha256, installed-inventory, final-lock. Blocked
subset permitted; completed checkpoint retained even on build failure. SDK/JDK not
acquired, APK not built, emulator not run, gate none. Cleanup only owned containers,
private stage and runtime tag; base/build cache/layers retire with disposable
runner and are outside immediate cleanup claim. Uncertain cleanup blocks.

Parent reported separate actual local simulation-only Debian13 test with two
fictitious .debs and empty sources/status/lists/cache, A lexical-first Pre-Depends
on B: apt-get -s no-download/no-remove yielded Inst B, Conf B, Inst A, Conf A.
Here that exact output is exercised as parser fixture; reject foreign repository,
wrong version/arch, unlisted/missing/duplicate actions, removal. This supports
solver approach, not original cause or actual Ubuntu build. Unknown actual
Ubuntu APT syntax/local archive no-download behavior, snapshot expiry, package
closure, scripts and runner resource limitations; fail closed. No real installation,
Docker, network or remote execution here. A subsequent lab needs new approval.

R2 independent review hardening: apt lock seed/keyring/base raw digest binding
checked before checkpoint; canonical complete context inventory hash (relative
path, type, mode, bytes and file SHA) before and after build, tied to final lock.
Post-build mismatch blocks and retains known ID for precise cleanup. Runtime
inventory verified is not inferred from file existence: actual successful build
and independent inventory equality, atomic inventory/final-lock publication,
exact round-trip metadata, manifest and SHA checks are required. Unidentified
Docker create failure or malformed ID records uncertainty; cleanup may remove
known IDs only, never prune to hide uncertainty. Original candidate witness
remains unchanged; R2 has no new execution authorization.

R3 fixture-only: run 52367120071 stopped before controller/download because
umask 077 made the initial test file mode 0600, so the planned chmod 0600
was not a mutation. Fixture now sets/asserts 0644 explicitly before testing
change to 0600. Controller remains exactly byte-identical; validation passed
all fourteen local synthetic tests with umasks 077, 022 and 002. No actual
preparation, external run, or authorization implied.
