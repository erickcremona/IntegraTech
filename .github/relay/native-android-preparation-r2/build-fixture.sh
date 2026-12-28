#!/usr/bin/env bash
# Called later only inside approved nonroot, read-only, network-none container.
set -euo pipefail
umask 077
export PATH=/opt/jdk/bin:/opt/sdk/build-tools/35.0.0:/usr/bin:/bin LC_ALL=C HOME=/work/home
[[ "$(id -u)" != 0 ]]
awk '$5=="/work" && $6 ~ /(^|,)rw(,|$)/ && $6 ~ /(^|,)nosuid(,|$)/ && $6 ~ /(^|,)nodev(,|$)/ && $6 ~ /(^|,)noexec(,|$)/ && $0 ~ / - tmpfs / {ok=1} END{exit !ok}' /proc/self/mountinfo
[[ "$(awk '/^CapEff:/ {print $2}' /proc/self/status)" == 0000000000000000 ]]
[[ "$(awk '/^NoNewPrivs:/ {print $2}' /proc/self/status)" == 1 ]]
[[ "$(awk '/^Seccomp:/ {print $2}' /proc/self/status)" == 2 ]]
mkdir -m 700 /work/home /work/build /work/apks
(cd /fixture && sha256sum -c SHA256SUMS)
sdk=/opt/sdk; bt="$sdk/build-tools/35.0.0"; jar="$sdk/platforms/android-35/android.jar"
[[ -f "$jar" && -x "$bt/aapt" && -x "$bt/d8" && -x "$bt/apksigner" && -x /opt/jdk/bin/javac ]]
for kind in target observer; do
  if [[ "$kind" == target ]]; then
   pkg=org.integratech.qa.counter.r2
   src=/fixture/target/src/org/integratech/qa/counter/r2/CounterActivity.java
  else
   pkg=org.integratech.qa.observer.r2
   src=/fixture/observer/src/org/integratech/qa/observer/r2/CounterObserver.java
  fi
  work=/work/build/"$kind"; mkdir -m700 "$work" "$work/classes" "$work/dex"
  /opt/jdk/bin/javac -encoding UTF-8 -source 17 -target 17 -cp "$jar" -d "$work/classes" "$src"
  /opt/jdk/bin/jar cf "$work/classes.jar" -C "$work/classes" .
  "$bt/d8" --min-api 26 --lib "$jar" --output "$work/dex" "$work/classes.jar"
  [[ -f "$work/dex/classes.dex" && ! -e "$work/dex/classes2.dex" ]]
  "$bt/aapt" package -f -M "/fixture/$kind/AndroidManifest.xml" -I "$jar" -F "$work/unsigned.apk"
  (cd "$work/dex" && "$bt/aapt" add "$work/unsigned.apk" classes.dex)
  "$bt/zipalign" -f 4 "$work/unsigned.apk" "$work/aligned.apk"
  # Independent ephemeral signers; no fixed password, release key or host data.
  /usr/bin/python3 -c 'import secrets;print(secrets.token_hex(24))' > "$work/pass"
  /opt/jdk/bin/keytool -genkeypair -keystore "$work/fixture.jks" -storepass:file "$work/pass" -keypass:file "$work/pass" -alias fixture -keyalg RSA -keysize 2048 -validity 365 -dname "CN=Disposable R2 $kind" >/dev/null 2>&1
  "$bt/apksigner" sign --v4-signing-enabled false --ks "$work/fixture.jks" --ks-pass "file:$work/pass" --key-pass "file:$work/pass" --ks-key-alias fixture --out "/work/apks/$kind.apk" "$work/aligned.apk"
  "$bt/apksigner" verify --verbose --print-certs "/work/apks/$kind.apk" > "$work/signers.txt"
  "$bt/aapt" dump badging "/work/apks/$kind.apk" > "$work/badging.txt"
  grep -q "package: name='$pkg' versionCode='1' versionName='1.0'" "$work/badging.txt"
  ! grep -Eq 'application-debuggable|android.permission.INTERNET' "$work/badging.txt"
  [[ "$(grep -Ec '^Signer #[0-9]+ certificate SHA-256 digest: [0-9a-f]{64}$' "$work/signers.txt")" == 1 ]]
  sed -nE 's/^Signer #[0-9]+ certificate SHA-256 digest: ([0-9a-f]{64})$/\1/p' "$work/signers.txt" > "/work/apks/$kind.cert.sha256"
  rm -- "$work/pass" "$work/fixture.jks"
done
! cmp -s /work/apks/target.cert.sha256 /work/apks/observer.cert.sha256
(cd /work/apks && sha256sum target.apk observer.apk target.cert.sha256 observer.cert.sha256 > SHA256SUMS)
# Controller copies only these five files from private tmpfs while the
# container is alive, validates their hashes and destroys the container.
