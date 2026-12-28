#!/usr/bin/env bash
# PROPOSED trusted preparation container only. Network access to signed public
# Ubuntu snapshot requires separate explicit run authorization.
set -euo pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C DEBIAN_FRONTEND=noninteractive HOME=/tmp
[[ "$(id -u)" == 0 && "$(dpkg --print-architecture)" == amd64 ]]
[[ -f /etc/os-release && -f /usr/share/keyrings/ubuntu-archive-keyring.gpg ]]
grep -qx 'VERSION_ID="24.04"' /etc/os-release
[[ ! -e /r2-out ]]; mkdir -m 700 /r2-out /r2-out/debs /r2-out/stanzas
# Do not use distro/community floating sources. A temporary, exact source path
# and apt flags do not authorize changing trust or ignoring validity.
cat > /tmp/r2.sources <<'SRC'
Types: deb
URIs: https://snapshot.ubuntu.com/ubuntu/20261227T000000Z/
Suites: noble noble-updates noble-security
Components: main universe restricted multiverse
Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg
Architectures: amd64
SRC
cat > /tmp/r2.apt.conf <<'CONF'
Dir::Etc::sourcelist "/tmp/r2.sources";
Dir::Etc::sourceparts "-";
Acquire::AllowInsecureRepositories "false";
Acquire::AllowDowngradeToInsecureRepositories "false";
APT::Get::AllowUnauthenticated "false";
Acquire::Check-Valid-Until "true";
Acquire::Check-Date "true";
Acquire::https::Verify-Peer "true";
Acquire::https::Verify-Host "true";
Acquire::https::AllowRedirect "false";
Acquire::Retries "0";
Acquire::https::Timeout "30";
APT::Sandbox::User "_apt";
APT::Install-Recommends "false";
APT::Install-Suggests "false";
CONF
# Source/CA/keyring absence or expired/bad signatures are a hard stop.
if [[ -s /etc/ssl/certs/ca-certificates.crt ]]; then
 ca=/etc/ssl/certs/ca-certificates.crt; ca_source=base
else
 [[ -f /inputs/runner-ca.pem && -f /inputs/runner-ca.sha256 ]]
 (cd /inputs && sha256sum -c runner-ca.sha256)
 ca=/inputs/runner-ca.pem; ca_source=authorized_runner_public_bundle
fi
printf 'Acquire::https::CaInfo "%s";\n' "$ca" >> /tmp/r2.apt.conf
printf '%s %s\n' "$ca_source" "$(sha256sum "$ca" | awk '{print $1}')" > /r2-out/ca-binding.txt
sha256sum /usr/share/keyrings/ubuntu-archive-keyring.gpg | awk '{print $1}' > /r2-out/keyring.sha256
# Fresh lists in disposable container; not any host directory.
getent passwd _apt >/dev/null
mkdir -m 755 /tmp/r2-lists /tmp/r2-archives
install -d -m 700 -o _apt -g root /tmp/r2-lists/partial /tmp/r2-archives/partial
[[ "$(stat -c '%U:%G:%a' /tmp/r2-lists/partial)" == _apt:root:700 ]]
[[ "$(stat -c '%U:%G:%a' /tmp/r2-archives/partial)" == _apt:root:700 ]]
# Verify the actual acquisition UID can traverse the parents, write to only
# its partial directories, and read the selected public CA.
runuser -u _apt -- test -x /tmp/r2-lists
runuser -u _apt -- test -x /tmp/r2-archives
runuser -u _apt -- test -w /tmp/r2-lists/partial
runuser -u _apt -- test -w /tmp/r2-archives/partial
runuser -u _apt -- test -r "$ca"
apt-config -c /tmp/r2.apt.conf dump | grep -Fx 'APT::Sandbox::User "_apt";'
check_acquisition_log() {
 local path=$1 size rc
 [[ -f "$path" && ! -L "$path" ]] || return 2
 if ! size=$(stat -c %s -- "$path" 2>/dev/null); then return 2; fi
 [[ "$size" =~ ^[0-9]+$ && "$size" -le 1048576 ]] || return 2
 if grep -Eiq 'unsandboxed|sandbox.*(root|disabled)|as root|permission denied' "$path"; then
  return 2
 else
  rc=$?
  # grep 1 is absence of a match; 0 and every error fail closed.
  if [[ "$rc" == 1 ]]; then return 0; fi
  return 2
 fi
}
opts=(-c /tmp/r2.apt.conf -o Dir::State::lists=/tmp/r2-lists -o Dir::Cache::archives=/tmp/r2-archives)
apt-get "${opts[@]}" update --error-on=any >/tmp/r2-update.log 2>&1
check_acquisition_log /tmp/r2-update.log || exit 2
# One official snapshot only. Capture signed InRelease bytes locally to
# validate provenance; exact acquired .deb is additionally checked against
# the verified Packages stanza by the outer controller.
mkdir /r2-out/inrelease
find /tmp/r2-lists -maxdepth 1 -type f -name '*_InRelease' -exec cp -- '{}' /r2-out/inrelease/ \;
[[ "$(find /r2-out/inrelease -type f | wc -l)" == 3 ]]
# Retain the actual compressed Packages indexes for independent host
# decompression, signature-chain hash comparison, and stanza lookup.
mkdir /r2-out/indexes
apt-get "${opts[@]}" indextargets --format '$(FILENAME)|$(METAKEY)|$(SUITE)' 'Identifier: Packages' > /tmp/r2-indextargets
: > /r2-out/indexes.tsv
while IFS='|' read -r file meta suite; do
 [[ "$suite" =~ ^(noble|noble-updates|noble-security)$ ]]
 [[ "$meta" =~ ^(main|universe|restricted|multiverse)/binary-amd64/Packages$ ]]
 [[ "$file" == /tmp/r2-lists/* && -f "$file" && ! -L "$file" ]]
 component=${meta%%/*}
 # Apt may retain a supported compressed or plain Packages file. Preserve
 # its actual format; host apt-helper independently decodes it.
 case "$file" in *.lz4) ext=lz4;; *.gz) ext=gz;; *.xz) ext=xz;; *_Packages) ext=plain;; *) exit 2;; esac
 destination="$suite.$component.Packages.$ext"
 [[ ! -e "/r2-out/indexes/$destination" ]]
 cp -- "$file" "/r2-out/indexes/$destination"
 printf '%s\t%s\t%s\n' "$suite" "$meta" "$destination" >> /r2-out/indexes.tsv
done < /tmp/r2-indextargets
[[ "$(wc -l < /r2-out/indexes.tsv)" == 12 ]]

mapfile -t seeds </inputs/apt-seeds.txt
[[ ${#seeds[@]} -gt 0 && ${#seeds[@]} -le 64 ]]
for p in "${seeds[@]}"; do [[ "$p" =~ ^[a-z0-9][a-z0-9+.-]{0,63}$ ]]; done
apt-get "${opts[@]}" --download-only --no-install-recommends -y install "${seeds[@]}" >/tmp/r2-download.log 2>&1
check_acquisition_log /tmp/r2-download.log || exit 2
shopt -s nullglob
debs=(/tmp/r2-archives/*.deb)
[[ ${#debs[@]} -gt 0 && ${#debs[@]} -le 256 ]]
for deb in "${debs[@]}"; do
 name=$(basename -- "$deb"); [[ "$name" =~ ^[a-zA-Z0-9_+.%~-]+\.deb$ ]]
 pkg=$(dpkg-deb -f "$deb" Package); ver=$(dpkg-deb -f "$deb" Version); arch=$(dpkg-deb -f "$deb" Architecture)
 [[ "$pkg" =~ ^[a-z0-9][a-z0-9+.-]{0,63}$ && "$arch" =~ ^(amd64|all)$ && "$ver" =~ ^[0-9a-zA-Z.+:~_-]{1,128}$ ]]
 apt-cache "${opts[@]}" show "${pkg}=${ver}" > "/r2-out/stanzas/$name.txt"
 cp -- "$deb" "/r2-out/debs/$name"
done
cp /inputs/apt-seeds.txt /r2-out/apt-seeds.txt
dpkg-query -W -f='${Package}\t${Version}\t${Architecture}\t${Status}\n' > /r2-out/base-packages.tsv
# Copy exact original keyring for independent verification of InRelease
# outside container; the pinned OCI digest is the trust anchor.
cp /usr/share/keyrings/ubuntu-archive-keyring.gpg /r2-out/ubuntu-keyring.gpg
printf '%s\n' 'apt_update_signed_and_download_only_sandbox_verified' > /r2-out/preparation-stage.txt
