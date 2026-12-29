"""Offline cross-runtime oracle; no product body or network."""
import hashlib,json,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from source_observe import nonblank
def verify():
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
 print(json.dumps({'count':n,'sha256':h.hexdigest()},sort_keys=True,separators=(',',':')))
if __name__=='__main__':
 if len(sys.argv)!=1:sys.exit(2)
 verify()
