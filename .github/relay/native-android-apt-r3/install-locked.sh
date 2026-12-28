#!/usr/bin/env bash
# Offline trusted package preparation only, no invocation outside Dockerfile.
set -euo pipefail
umask 022
export PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C DEBIAN_FRONTEND=noninteractive
[[ "$(id -u)" == 0 && "$(dpkg --print-architecture)" == amd64 ]]
echo R2_PREP_STAGE:verify_debs
cd /opt/r2-debs
sha256sum -c /opt/r2-recipe/debs.sha256
shopt -s nullglob
debs=(/opt/r2-debs/*.deb)
[[ ${#debs[@]} -gt 0 && ${#debs[@]} -le 256 ]]
[[ "$(wc -l </opt/r2-recipe/debs.sha256)" == "${#debs[@]}" ]]
: >/tmp/r2-expected.tsv
for f in "${debs[@]}"; do
 [[ -f "$f" && ! -L "$f" ]]
 pkg=$(dpkg-deb -f "$f" Package);ver=$(dpkg-deb -f "$f" Version);arch=$(dpkg-deb -f "$f" Architecture)
 [[ "$pkg" =~ ^[a-z0-9][a-z0-9+.-]{0,127}$ && "$ver" =~ ^[0-9a-zA-Z.+:~_-]{1,128}$ && "$arch" =~ ^(amd64|all)$ ]]
 printf '%s\t%s\t%s\n' "$pkg" "$ver" "$arch" >>/tmp/r2-expected.tsv
 runuser -u _apt -- test -r "$f"
done
mkdir -m 755 /tmp/r2-offline-lists /tmp/r2-offline-archives /tmp/r2-empty-sourceparts
: >/tmp/r2-empty-sources.list
install -d -m 700 -o _apt -g root /tmp/r2-offline-lists/partial /tmp/r2-offline-archives/partial
runuser -u _apt -- test -w /tmp/r2-offline-archives/partial
runuser -u _apt -- test -w /tmp/r2-offline-lists/partial
opts=(-o Dir::Etc::sourcelist=/tmp/r2-empty-sources.list -o Dir::Etc::sourceparts=/tmp/r2-empty-sourceparts -o Dir::State::lists=/tmp/r2-offline-lists -o Dir::Cache::archives=/tmp/r2-offline-archives -o Dir::Cache::pkgcache= -o Dir::Cache::srcpkgcache= -o APT::Sandbox::User=_apt -o APT::Get::AllowUnauthenticated=false -o Acquire::AllowInsecureRepositories=false)
# No other archive/cache, no package updates/downloads, no removals or force.
echo R2_PREP_STAGE:offline_apt_simulation
set +e
apt-get "${opts[@]}" --simulate --no-download --no-remove --no-install-recommends install "${debs[@]}" >/tmp/r2-simulation.log 2>&1
code=$?
set -e
[[ "$(stat -c %s /tmp/r2-simulation.log)" -le 98304 ]]
# Only bounded public synthetic prep logs are captured by host; never printed
# to evidence. Error categories are interpreted as hints, not proof.
cat /tmp/r2-simulation.log
[[ "$code" == 0 ]]
! grep -Ei 'unsandboxed|sandbox.*(root|disabled)|as root|permission denied' /tmp/r2-simulation.log
awk -f /opt/r2-recipe/verify-simulation.awk /tmp/r2-expected.tsv /tmp/r2-simulation.log
echo R2_PREP_STAGE:offline_apt_install
set +e
apt-get "${opts[@]}" --no-download --no-remove --no-install-recommends -y install "${debs[@]}" >/tmp/r2-install.log 2>&1
code=$?
set -e
[[ "$(stat -c %s /tmp/r2-install.log)" -le 98304 ]]
cat /tmp/r2-install.log
[[ "$code" == 0 ]]
! grep -Ei 'unsandboxed|sandbox.*(root|disabled)|as root|permission denied' /tmp/r2-install.log
echo R2_PREP_STAGE:dpkg_audit
dpkg --audit >/tmp/r2-audit
[[ ! -s /tmp/r2-audit ]]
echo R2_PREP_STAGE:seed_inventory
while IFS= read -r p; do
 [[ "$p" =~ ^[a-z0-9][a-z0-9+.-]{0,127}$ ]]
 dpkg-query -W -f='${Status}\n' "$p" | grep -qx 'install ok installed'
done </opt/r2-recipe/apt-seeds.txt
echo R2_PREP_STAGE:final_inventory
dpkg-query -W -f='${Package}\t${Version}\t${Architecture}\t${Status}\n' | LC_ALL=C sort >/opt/r2-installed-packages.tsv
rm -rf /opt/r2-debs /tmp/r2-offline-lists /tmp/r2-offline-archives /tmp/r2-install.log /tmp/r2-simulation.log /tmp/r2-audit /tmp/r2-expected.tsv
