"""Offline cross-runtime oracle; no product body or network."""
import hashlib,json,subprocess,sys
from pathlib import Path
from source_observe import nonblank
def verify(node):
 h=hashlib.sha256();n=0
 def add(b):
  nonlocal n
  h.update(bytes([int(nonblank(b))]));n+=1
 for i in range(0x110000):
  if i<0xd800 or i>0xdfff:add(chr(i).encode('utf-8'))
 for a in range(256):add(bytes([a]))
 for a in range(256):
  for b in range(256):add(bytes([a,b]))
 seed=123456789
 for i in range(8192):
  b=bytearray()
  for j in range(1+i%64):
   seed=(seed*1664525+1013904223)&0xffffffff;b.append(seed>>24)
  add(bytes(b))
 proc=subprocess.run([node,str(Path(__file__).with_name('trim-vectors.mjs'))],timeout=20,check=True,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
 out=json.loads(proc.stdout);wanted={'count':n,'sha256':h.hexdigest()}
 if out!=wanted:raise RuntimeError('predicate_mismatch')
 print(json.dumps(wanted,sort_keys=True,separators=(',',':')))
if __name__=='__main__':
 if len(sys.argv)!=2:sys.exit(2)
 verify(sys.argv[1])
