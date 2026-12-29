"""Copy only exact envelope and official action bundle, after independent byte check."""
import os,sys,stat,shutil
from pathlib import Path
from contract import *
from guard import regular,verify
def main():
 if len(sys.argv)!=1:raise Block('args')
 tr,meta=verify(os.environ)
 root=Path(os.environ['RUNNER_TEMP']).resolve(strict=True);owned=root/'public-source-transport-proof-once'
 require(owned.is_dir() and not owned.is_symlink(),'owned_root')
 data=regular(owned/'envelope.json',8192);expected=regular(owned/'envelope.sha256',65).decode().strip();require(sha(data)==expected,'envelope_changed')
 path=Path(os.environ['ATTEST_BUNDLE']);require(path.is_absolute() and not path.is_symlink() and path.resolve(strict=True).is_relative_to(root),'bundle_path')
 bundle=regular(path,2*1024*1024)
 # Bundle raw preserved for independent verification; do not trust its claims on runner.
 out=owned/'upload';out.mkdir(mode=0o700,exist_ok=False)
 for name,bytes_ in [('envelope.json',data),('bundle.json',bundle)]:
  with (out/name).open('xb') as f:f.write(bytes_)
 receipt={'schema':'public-source-transport-artifact-manifest-v1','envelope_sha256':sha(data),'bundle_sha256':sha(bundle),'envelope_bytes':len(data),'bundle_bytes':len(bundle),'trigger_sha256':meta['trigger_sha256'],'run_id':meta['run_id'],'head_sha':meta['head_sha'],'authority':'none'}
 with (out/'manifest.json').open('xb') as f:f.write(canonical(receipt))
if __name__=='__main__':
 try:main()
 except BaseException:print('public_source_seal_blocked',file=sys.stderr);sys.exit(2)
