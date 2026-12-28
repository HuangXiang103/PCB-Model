"""Read-only access to the official GGUF. Decode only the current transformer block."""
from env_local import BASE,WORK,SHA,np
import gguf, cupy as cp
import hashlib
from tokenizers import Tokenizer
from functools import lru_cache
F=cp.float32
H=cp.float16
def fp(x):return x.astype(F,copy=False)
def h(x):return x.astype(H,copy=False)
@lru_cache(None)
def tokenizer():
    t=Tokenizer.from_file(str(WORK/'tokenizer.json'))
    if hasattr(t,'compile'): t=t.compile()
    assert t.encode("<|im_end|>").ids==[151645]
    return t
@lru_cache(None)
def reader():
    r=gguf.GGUFReader(BASE,'r')
    assert (r.fields['qwen3.embedding_length'].contents(),r.fields['qwen3.block_count'].contents())==(2560,36)
    return {t.name:t for t in r.tensors}

# GGML 256-element K blocks. CUDA upcasts all scale products before the final half rounding.
_decode=cp.RawKernel(r'''
extern "C" __global__ void unpack(const unsigned char *base, unsigned short *out, int six) {
    int lane=threadIdx.x;
    const unsigned char *p=base+blockIdx.x*(six ? 210:144);
    float weight;
    if(six) {
        int lo=(p[(lane/128)*64+lane%64]>>((lane%128)/64*4)) & 15;
        int hi=(p[128+(lane/128)*32+lane%32]>>((lane%128)/32*2)) & 3;
        int sc=((const signed char *)(p+192))[lane/16];
        float d;
        unsigned short u=*(const unsigned short *)(p+208);
        asm("cvt.f32.f16 %0, %1;" : "=f"(d):"h"(u));
        weight=d*(float)(sc*(lo+16*hi-32));
    } else {
        float d,m;
        unsigned short u=*(const unsigned short *)p;
        unsigned short v=*(const unsigned short *)(p+2);
        asm("cvt.f32.f16 %0, %1;" : "=f"(d):"h"(u));
        asm("cvt.f32.f16 %0, %1;" : "=f"(m):"h"(v));
        int j=lane/32, k=j%4;
        int s=j<4?(p[4+k]&63):((p[12+k]&15)|((p[4+k]>>6)<<4));
        int minq=j<4?(p[8+k]&63):((p[12+k]>>4)|((p[8+k]>>6)<<4));
        int q=(p[16+(j/2)*32+lane%32]>>((j&1)*4))&15;
        weight=d*(float)(s*q)-m*(float)minq;
    }
    unsigned short r;
    asm("cvt.rn.f16.f32 %0, %1;" : "=h"(r):"f"(weight));
    out[blockIdx.x*256+lane]=r;
}''','unpack')
def fetch(name,rows=None):
    t=reader()[name+'.weight']
    raw=t.data if rows is None else t.data[rows]
    if t.tensor_type.name=="F32":return cp.asarray(raw)
    kind=t.tensor_type.name
    if kind not in {'Q4_K','Q6_K'}:return cp.asarray(gguf.dequantize(raw,t.tensor_type),dtype=H)
    result=cp.empty((*raw.shape[:-1],int(t.shape[0])),dtype=H)
    width=int(t.shape[0])//256
    for i in range(0,raw.shape[0],12288):
        chunk=cp.asarray(np.ascontiguousarray(raw[i:i+12288]))
        _decode((chunk.shape[0]*width,),(256,),(chunk,result[i:i+12288],np.int32(kind=='Q6_K')))
    return result
def get_block(i):
    return {k.split('.')[2]:fetch(k[:-7]) for k in reader() if k.startswith(f'blk.{i}.')}

if __name__=='__main__':
    print('CUDA available',cp.cuda.runtime.memGetInfo())
    for name in ['blk.0.attn_output','blk.15.ffn_down','token_embd','blk.33.attn_q']:
        t=reader()[name+'.weight']
        s=slice(0,128)
        cpu=gguf.dequantize(t.data[s],t.tensor_type).astype('f2')
        gpu=fetch(name,s).get()
        print(t.name,t.tensor_type.name,'unequal',int((cpu!=gpu).sum()),'absmax',np.max(abs(cpu-gpu)))
        np.testing.assert_array_equal(gpu,cpu)
    print('Tokenizer',tokenizer().encode('参考层要连续。<|im_end|>').ids)
    with BASE.open('rb') as f: assert hashlib.file_digest(f,'sha256').hexdigest()==SHA
    print('base digest ok')
