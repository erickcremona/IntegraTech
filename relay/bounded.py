"""POSIX child capture, closed errors, hard per-stream bound; scope is owned child only."""
from dataclasses import dataclass
import math,os,selectors,signal,subprocess,time
class BoundedFailure(Exception): pass
@dataclass(frozen=True)
class Result:
 returncode:int
 stdout:bytes
 stderr:bytes
def run_bounded(argv,*,timeout,cap,env=None,cwd=None):
 if type(cap) is not int or not 1<=cap<=65536 or type(timeout) not in (int,float) or not math.isfinite(timeout) or not 0<timeout<=60:raise BoundedFailure('input_bound')
 if type(argv) is not list or not argv or any(type(v) is not str or not v or '\0' in v for v in argv):raise BoundedFailure('input_bound')
 p=None;complete=False;buf=[bytearray(),bytearray()];deadline=time.monotonic()+timeout
 try:
  p=subprocess.Popen(argv,env=env,cwd=cwd,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,start_new_session=True,shell=False)
  with selectors.DefaultSelector() as sel:
   for i,stream in enumerate((p.stdout,p.stderr)):
    os.set_blocking(stream.fileno(),False);sel.register(stream,selectors.EVENT_READ,i)
   while sel.get_map():
    left=deadline-time.monotonic()
    if left<=0:raise BoundedFailure('deadline')
    for key,_ in sel.select(left):
     i=key.data
     try:b=os.read(key.fd,min(8192,cap-len(buf[i])+1))
     except BlockingIOError:continue
     if not b:sel.unregister(key.fileobj);key.fileobj.close();continue
     if len(buf[i])+len(b)>cap:raise BoundedFailure('output_bound')
     buf[i].extend(b)
  left=deadline-time.monotonic()
  if left<=0:raise BoundedFailure('deadline')
  try:code=p.wait(timeout=left)
  except subprocess.TimeoutExpired:raise BoundedFailure('deadline') from None
  complete=True
  return Result(code,bytes(buf[0]),bytes(buf[1]))
 except BoundedFailure:raise
 except (OSError,ValueError):raise BoundedFailure('process_failed') from None
 finally:
  if p is not None:
   if not complete:
    # Own isolated process group only; before wait/reap.
    try:os.killpg(p.pid,signal.SIGKILL)
    except ProcessLookupError:pass
    try:p.wait(timeout=3)
    except subprocess.TimeoutExpired:raise BoundedFailure('cleanup_unconfirmed') from None
   for stream in (p.stdout,p.stderr):
    if stream and not stream.closed:stream.close()
