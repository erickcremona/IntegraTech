#!/usr/bin/env bash
# Standalone proof of a possible backend, not a product validator or delivery receipt.
# Run on an authorized, fresh Linux Docker runner, not a personal machine.
set -euo pipefail
umask 077
repo="$(cd "${1:?pass repository source root}" && pwd -P)"
fixture="$repo/tools/IntegraTech.IA.Toolkit/fabrica/ui/react-vite"
stage="$(mktemp -d)"
id="integratech-ui-probe-$(basename "$stage" | tr '[:upper:]' '[:lower:]' | tr -cd 'a-z0-9')"
trap 'docker rm -f "$id" >/dev/null 2>&1 || true; docker image rm "$id" >/dev/null 2>&1 || true; rm -rf -- "$stage"' EXIT
# Only the official synthetic UI template; no checkout, user data or git metadata.
mkdir -p "$stage/input" "$stage/image"
cp -- "$fixture/package.json" "$fixture/package-lock.json" "$fixture/index.html" "$fixture/tsconfig.json" "$stage/input/"
cp -r -- "$fixture/src" "$fixture/tests" "$stage/input/"
# Replace template identity exactly as the reference generator does.
find "$stage/input" -type f -exec sed -i 's/__PROJECT_NAME__/IntegraTech UI Probe/g' {} +
printf '%s\n' 'synthetic host sentinel; must be inaccessible' > "$stage/host-sentinel"
cp -- "$stage/input/package.json" "$stage/input/package-lock.json" "$stage/image/"
cat > "$stage/image/Dockerfile" <<'DOCKER'
FROM node:24.24.0-bookworm
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/playwright
WORKDIR /deps
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund && node /deps/node_modules/playwright/cli.js install --with-deps chromium && chmod -R a+rX /deps /opt/playwright
DOCKER
# Explicit preparation of public, fixed lockfile packages in disposable image,
# separate from the subsequent offline candidate. No .npmrc/credentials/secrets.
docker build --pull --tag "$id" "$stage/image"
image="$(docker image inspect --format '{{.Id}}' "$id")"
hashes="$stage/input-sha256"
(cd "$stage/input"; find . -type f -print0 | sort -z | xargs -0 sha256sum) > "$hashes"
chmod -R a+rX "$stage/input"
cat > "$stage/input/.probe.mjs" <<'JS'
import assert from 'node:assert/strict';
import { readFile, writeFile, access } from 'node:fs/promises';
import { createServer, connect } from 'node:net';
assert.notEqual(process.getuid(),0);
await assert.rejects(writeFile('/candidate/package.json','invalid'),err=>['EROFS','EACCES','EPERM'].includes(err.code));
await assert.rejects(writeFile('/root/probe','invalid'));
await assert.rejects(access(process.argv[2]));
await assert.rejects(access('/var/run/docker.sock'));
assert.ok(!Object.keys(process.env).some(key=>/TOKEN|SECRET|CREDENTIAL|API_KEY|GITHUB_/i.test(key)));
const interfaces=(await readFile('/proc/net/dev','utf8')).split('\n').filter(line=>line.includes(':')).map(line=>line.split(':')[0].trim());
assert.deepEqual(interfaces,['lo']);
assert.ok(!(await readFile('/proc/net/route','utf8')).split('\n').slice(1).filter(Boolean).some(line=>line.split(/\s+/)[1]==='00000000'));
await new Promise((resolve,reject)=>{
 const socket=connect({host:'192.0.2.1',port:443});
 const timer=setTimeout(()=>{socket.destroy();reject(new Error('network probe inconclusive'));},3000);
 socket.on('connect',()=>{clearTimeout(timer);socket.destroy();reject(new Error('unexpected external network'));});
 socket.on('error',error=>{clearTimeout(timer);if(['ENETUNREACH','EHOSTUNREACH','EACCES','EPERM'].includes(error.code))resolve();else reject(error);});
});
const server=createServer(socket=>socket.end('loopback works'));
await new Promise((resolve,reject)=>server.listen(0,'127.0.0.1',resolve).once('error',reject));
try {
 await new Promise((resolve,reject)=>{
  const socket=connect({host:'127.0.0.1',port:server.address().port});
  let data='';socket.on('data',chunk=>data+=chunk);socket.on('end',()=>{assert.equal(data,'loopback works');resolve();});socket.on('error',reject);
 });
}finally{await new Promise(resolve=>server.close(resolve));}
console.log('Confinement probes passed; next neutral browser+axe fixture');
JS
# Probe itself is part of the immutable input, hashed after creation.
chmod a+r "$stage/input/.probe.mjs"
(cd "$stage/input"; find . -type f -print0 | sort -z | xargs -0 sha256sum) > "$hashes"
docker run --rm --name "$id" --network none --read-only --user 65532:65532 \
  --cap-drop ALL --security-opt no-new-privileges --pids-limit 256 --memory 3g --cpus 2 --shm-size 512m \
  --tmpfs /tmp:rw,nosuid,nodev,size=1024m,mode=1777 --mount "type=bind,source=$stage/input,target=/candidate,readonly" \
  --env HOME=/tmp/home --env PLAYWRIGHT_BROWSERS_PATH=/opt/playwright "$image" \
  sh -euc 'node /candidate/.probe.mjs "$1"; mkdir -p "$HOME" /tmp/frontend; cp -R /candidate/. /tmp/frontend; cd /tmp/frontend; ln -s /deps/node_modules node_modules; npm run build; npm run test:browser' probe "$stage/host-sentinel"
(cd "$stage/input"; sha256sum --check "$hashes")
printf 'Synthetic backend capability only. No product or formal gate validated. Image ID: %s\n' "$image"
