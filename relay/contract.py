"""Closed schemas for public-only mechanism qualification."""
import hashlib,json,re,datetime,os
from pathlib import Path
from source_observe import URL,CAP,Block,require
REPO='erickcremona/IntegraTech';REPO_ID=1443091622;OWNER_ID=59920435
BRANCH='dot/public-source-transport-proof-once';REF='refs/heads/'+BRANCH
WORKFLOW='.github/workflows/public-source-transport-proof-once.yml'
TRIGGER='relay/trigger.json';MANIFEST='relay/manifest.json'
FILES=frozenset({WORKFLOW,'relay/contract.py','relay/guard.py','relay/source_observe.py','relay/qualify.py','relay/seal.py','relay/test_source_observe.py','relay/test_contract.py'})
TOKEN_RE=re.compile(r'[a-f0-9]{64}\Z'); SHA1_RE=re.compile(r'[a-f0-9]{40}\Z')
UTC=datetime.timezone.utc
def sha(b):return hashlib.sha256(b).hexdigest()
def canonical(o):return (json.dumps(o,sort_keys=True,separators=(',',':'),ensure_ascii=True)+'\n').encode()
def reject_dup(pairs):
 out={}
 for k,v in pairs:
  require(k not in out,'duplicate_key');out[k]=v
 return out
def parse(data,limit=65536):
 require(isinstance(data,bytes) and 0<len(data)<=limit,'json_bound')
 try:return json.loads(data,object_pairs_hook=reject_dup,parse_constant=lambda _:(_ for _ in ()).throw(Block('nonfinite')))
 except (UnicodeError,ValueError,TypeError):raise Block('json_invalid') from None
def exact(o,keys):require(type(o) is dict and set(o)==set(keys),'shape')
def hex64(s):return isinstance(s,str) and TOKEN_RE.fullmatch(s) is not None
def sha1(s):return isinstance(s,str) and SHA1_RE.fullmatch(s) is not None
def utctime(s):
 require(isinstance(s,str) and re.fullmatch(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z',s),'time_shape')
 try:return datetime.datetime.fromisoformat(s[:-1]+'+00:00')
 except ValueError:raise Block('time_invalid') from None
def now():return datetime.datetime.now(UTC)
def stamp(t):return t.astimezone(UTC).isoformat(timespec='microseconds').replace('+00:00','Z')
def trigger(o,t):
 exact(o,{'schema','reservation','parent','manifest_sha256','source','collect_nonce','revalidation_nonce','issued_at','expires_at'})
 require(o['schema']=='public-source-transport-test-trigger-v1' and o['reservation']=='public-source-transport-proof-once','trigger_scope')
 require(sha1(o['parent']) and hex64(o['manifest_sha256']) and hex64(o['collect_nonce']) and hex64(o['revalidation_nonce']) and o['collect_nonce']!=o['revalidation_nonce'],'trigger_pin')
 exact(o['source'],{'id','url','allowed_final_urls','max_bytes'})
 require(o['source']=={'id':'public-guide','url':URL,'allowed_final_urls':[URL],'max_bytes':CAP},'source_scope')
 a,b=utctime(o['issued_at']),utctime(o['expires_at']);require(a<=t<=b and 0<(b-a).total_seconds()<=1800,'reservation_expired')
 return o
def check_receipt(r):
 exact(r,{'source_id','requested_url','final_url','content_sha256','bytes','transport','http_status'})
 require(r['source_id']=='public-guide' and r['requested_url']==URL and r['final_url']==URL and hex64(r['content_sha256']) and type(r['bytes']) is int and 0<r['bytes']<=CAP and r['transport']=='https_pinned_ip_tls_hostname_identity_encoding' and type(r['http_status']) is int and r['http_status']==200,'receipt_invalid')
 return r
def equal_receipts(a,b):
 require(check_receipt(a)==check_receipt(b),'source_changed')
def check_proxy_env(env):
 deny={'http_proxy','https_proxy','all_proxy','no_proxy','ftp_proxy','ssl_cert_file','ssl_cert_dir','openssl_conf','openssl_modules','curl_ca_bundle','requests_ca_bundle','git_ssl_cainfo','git_ssl_capath','git_ssl_no_verify','pythonhttpsverify','sslkeylogfile','node_extra_ca_certs','ld_preload','ld_library_path','pythonpath','pythonhome'}
 require(not any(k.lower() in deny and str(v).strip() for k,v in env.items()),'unqualified_proxy_or_tls_policy')
def make_observation(receipt,purpose,nonce,started,finished):
 check_receipt(receipt);require(purpose in ('collect','revalidate') and hex64(nonce) and started<=finished and 0<=(finished-started).total_seconds()<=25,'observation_invalid')
 return {'purpose':purpose,'nonce':nonce,'started_at':stamp(started),'finished_at':stamp(finished),**receipt}
def check_pair(a,b,tr):
 for item,purpose,nonce in [(a,'collect',tr['collect_nonce']),(b,'revalidate',tr['revalidation_nonce'])]:
  exact(item,{'purpose','nonce','started_at','finished_at','source_id','requested_url','final_url','content_sha256','bytes','transport','http_status'})
  require(item['purpose']==purpose and item['nonce']==nonce,'observation_binding')
  start,end=utctime(item['started_at']),utctime(item['finished_at'])
  require(utctime(tr['issued_at'])<=start<=end<=utctime(tr['expires_at']) and 0<=(end-start).total_seconds()<=25,'observation_time')
 require(utctime(a['finished_at'])<=utctime(b['started_at']),'observation_order')
 keys={'source_id','requested_url','final_url','content_sha256','bytes','transport','http_status'}
 equal_receipts({k:a[k] for k in keys},{k:b[k] for k in keys})
