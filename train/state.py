"""Little-endian F32 safetensors checkpoints for local adapters."""
import json,struct
import numpy as np
def save(path,tensors):
    meta={}
    offset=0
    for k,a in tensors.items():
        assert a.dtype==np.dtype('<f4')
        meta[k]={'dtype':'F32','shape':list(a.shape),'data_offsets':[offset,offset+a.nbytes]}
        offset+=a.nbytes
    header=json.dumps(meta,separators=(',',':')).encode()
    header+=b' '*(-len(header)%8)
    with path.open('wb') as f:
        f.write(struct.pack('<Q',len(header)))
        f.write(header)
        for a in tensors.values():a.tofile(f)
def read(path):
    with path.open('rb') as f:
        size=struct.unpack('<Q',f.read(8))[0]
        assert 0<size<1_000_000
        meta=json.loads(f.read(size))
        out={}
        for k,s in meta.items():
            assert s['dtype']=='F32'
            begin,end=s['data_offsets']
            assert begin==f.tell()-8-size and end>begin and (end-begin)%4==0
            out[k]=np.fromfile(f,'<f4',(end-begin)//4).reshape(s['shape'])
        assert not f.read(1)
        return out
