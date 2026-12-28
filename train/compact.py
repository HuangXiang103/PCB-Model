"""Stream dequantized layers from device-resident K blocks for a larger training span."""
from weights import cp,np,reader,_decode,F,H,fetch
from collections import namedtuple
Quant=namedtuple('Quant',['buf','shape','six'])
def packed(i):
    ans={}
    for name,t in reader().items():
        if not name.startswith(f'blk.{i}.'):continue
        key=name.split('.')[2]
        if t.tensor_type.name=='F32':
            ans[key]=cp.asarray(t.data)
        else:
            assert t.tensor_type.name in ('Q4_K','Q6_K')
            ans[key]=Quant(cp.asarray(t.data),tuple(map(int,t.shape[::-1])),t.tensor_type.name=='Q6_K')
    return ans
def expanded(data):
    out={}
    for k,raw in data.items():
        if type(raw)!=Quant:out[k]=raw;continue
        dest=cp.empty(raw.shape,H)
        _decode((dest.size//256,),(256,),(raw.buf,dest,np.int32(raw.six)))
        out[k]=dest
    return out
