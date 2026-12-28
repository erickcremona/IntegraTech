#!/usr/bin/env bash
set -euo pipefail
subject="$1"; out="$2"
mkdir -p "$out"
test -f "$subject"
test "$(sha256sum "$subject" | cut -d' ' -f1)" = "$EXPECTED_SUBJECT_SHA"
test "$GITHUB_REPOSITORY" = 'erickcremona/IntegraTech'
test "$GITHUB_REPOSITORY_ID" = '1443091622'
test "$GITHUB_REF" = 'refs/heads/dot/native-proof-route-r1'
[[ "$GITHUB_SHA" =~ ^[a-f0-9]{40}$ ]]
gh --version | head -1 > "$out/gh-version.txt"
gh attestation verify --help > "$out/gh-verify-help.txt"
for flag in '--signer-digest' '--source-digest' '--signer-workflow' '--deny-self-hosted-runners'; do grep -Fq -- "$flag" "$out/gh-verify-help.txt"; done
expected_workflow='erickcremona/IntegraTech/.github/workflows/native-proof-route-r1.yml'
verify(){
 local name="$1" file="$2" workflow="$3" signer="$4" source="$5" status=0
 gh attestation verify "$file" --repo "$GITHUB_REPOSITORY" --signer-workflow "$workflow" --signer-digest "$signer" --source-digest "$source" --source-ref "$GITHUB_REF" --deny-self-hosted-runners --predicate-type 'https://slsa.dev/provenance/v1' --format json > "$out/$name.json" 2> "$out/$name.stderr" || status=$?
 printf '%s\n' "$status" > "$out/$name.exit"
}
verify positive-before "$subject" "$expected_workflow" "$GITHUB_SHA" "$GITHUB_SHA"
test "$(cat "$out/positive-before.exit")" = 0
# Subject tamper may legitimately return no attestation; it must never pass.
cp "$subject" "$out/tampered.json"; printf '\n' >> "$out/tampered.json"
verify wrong-subject "$out/tampered.json" "$expected_workflow" "$GITHUB_SHA" "$GITHUB_SHA"
verify wrong-workflow "$subject" 'erickcremona/IntegraTech/.github/workflows/not-the-workflow.yml' "$GITHUB_SHA" "$GITHUB_SHA"
zero='0000000000000000000000000000000000000000'
verify wrong-signer "$subject" "$expected_workflow" "$zero" "$GITHUB_SHA"
verify wrong-source "$subject" "$expected_workflow" "$GITHUB_SHA" "$zero"
verify positive-after "$subject" "$expected_workflow" "$GITHUB_SHA" "$GITHUB_SHA"
test "$(cat "$out/positive-after.exit")" = 0
for name in wrong-subject wrong-workflow wrong-signer wrong-source; do test "$(cat "$out/$name.exit")" != 0; done
python - "$out" "$EXPECTED_SUBJECT_SHA" <<'PY'
import json,pathlib,sys
root=pathlib.Path(sys.argv[1]); digest=sys.argv[2]
for name in ('positive-before','positive-after'):
 d=json.loads((root/(name+'.json')).read_text())
 assert isinstance(d,list) and len(d)>=1
 assert any(any(x.get('digest',{}).get('sha256')==digest for x in item['verificationResult']['statement']['subject']) for item in d)
 # The signer/source policy is enforced by the verifier flags. Field
 # inventory is retained for further review, not treated as an assertion.
 cert=d[0]['verificationResult']['signature']['certificate']
 assert isinstance(cert,dict)
 (root/(name+'.certificate-fields.json')).write_text(json.dumps(sorted(cert))+'\n')
(root/'result.json').write_text(json.dumps({'status':'provenance_route_observed','product':'not_tested','native_ui':'not_tested','gate_effect':'none','negative_controls':4})+'\n')
PY
