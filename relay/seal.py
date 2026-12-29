"""Copy only exact envelope and official action bundle, after independent byte check."""
import os,sys,stat,shutil
from pathlib import Path
from contract import *
from guard import regular,verify
def main():
 if len(sys.argv)!=1:raise Block('args')
 tr,meta=verify(os.environ)
 root=Path(os.environ['RUNNER_TEMP']).resolve(strict=True);owned=root/'public-source-remaining-proof-once'
 require(owned.is_dir() and not owned.is_symlink(),'owned_root')
 data=regular(owned/'envelope.json',32768);expected=regular(owned/'envelope.sha256',65).decode().strip();require(sha(data)==expected,'envelope_changed')
 env=parse(data,32768);exact(env,{'schema','scope','status',*meta.keys(),'trim_oracle','observations','observation_sha256','authority','approval','execution_authorized','business_authorized','gate_effect','retry_allowed'});require(canonical(env)==data and all(env[k]==v for k,v in meta.items()),'envelope_identity')
 require(env['schema']=='public-source-remaining-qualification-v1' and env['scope']=='public_only_mechanism_not_project' and env['status']=='observed_pending_independent_verification' and env['authority']=='none' and env['gate_effect']=='none' and all(env[k] is False for k in ('approval','execution_authorized','business_authorized','retry_allowed')),'envelope_scope')
 trim=env['trim_oracle'];exact(trim,{'count','sha256','node_version','node_binary_sha256'});require(trim['count']==1186048 and trim['sha256']=='25308e3b570821c3eb91bf00e0ec86795c357697ff09ca09818050148da28c8e' and re.fullmatch(r'v(?:22|24)\.\d+\.\d+',trim['node_version']) and hex64(trim['node_binary_sha256']),'trim_oracle')
 check_observations(env['observations'],tr);require(env['observation_sha256']==[sha(canonical(x)) for x in env['observations']],'observation_hash')
 path=Path(os.environ['ATTEST_BUNDLE']);require(path.is_absolute() and not path.is_symlink() and path.resolve(strict=True).is_relative_to(root),'bundle_path')
 bundle=regular(path,2*1024*1024)
 # Bundle raw preserved for independent verification; do not trust its claims on runner.
 out=owned/'upload';out.mkdir(mode=0o700,exist_ok=False)
 for name,bytes_ in [('envelope.json',data),('bundle.json',bundle)]:
  with (out/name).open('xb') as f:f.write(bytes_)
 receipt={'schema':'public-source-remaining-qualification-artifact-v1','envelope_sha256':sha(data),'bundle_sha256':sha(bundle),'envelope_bytes':len(data),'bundle_bytes':len(bundle),'trigger_sha256':meta['trigger_sha256'],'run_id':meta['run_id'],'head_sha':meta['head_sha'],'authority':'none'}
 with (out/'manifest.json').open('xb') as f:f.write(canonical(receipt))
if __name__=='__main__':
 try:main()
 except BaseException:print('public_source_seal_blocked',file=sys.stderr);sys.exit(2)
