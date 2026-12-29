// Local cross-runtime predicate oracle. Only generated scalar/byte vectors.
import{createHash}from'node:crypto';
const h=createHash('sha256');let n=0;const bit=Buffer.alloc(1);
function add(b){bit[0]=b.toString('utf8').trim().length>0?1:0;h.update(bit);n++;}
for(let i=0;i<0x110000;i++)if(i<0xd800||i>0xdfff)add(Buffer.from(String.fromCodePoint(i)));
for(let a=0;a<256;a++)add(Buffer.from([a]));
for(let a=0;a<256;a++)for(let b=0;b<256;b++)add(Buffer.from([a,b]));
let seed=123456789;for(let i=0;i<8192;i++){const b=Buffer.alloc(1+i%64);for(let j=0;j<b.length;j++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;b[j]=seed>>>24;}add(b);}
console.log(JSON.stringify({count:n,sha256:h.digest('hex')}));
