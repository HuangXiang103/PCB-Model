"""Project-private CUDA package discovery. No registry or system PATH changes."""
import sys,os
from pathlib import Path
ROOT=Path(__file__).resolve().parent.parent
WORK=ROOT/'train'/'.work'
# Original read-only Qwen3 weights are used exclusively by the training and baseline tests.
_DEFAULT=ROOT.parent/'pcb-coach'/'走线课'/'resources'/'models'/'Qwen3-4B-Q4_K_M.gguf'
_LOCAL=ROOT/'train'/'base'/'Qwen3-4B-Q4_K_M.gguf'
BASE=Path(os.environ.get('PCB_QWEN_BASE',_LOCAL if _LOCAL.is_file() else _DEFAULT))
SHA="7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5"
os.environ.update(CUPY_CACHE_DIR=str(WORK/'cuda-cache'),CUDA_CACHE_PATH=str(WORK/'cuda-cache'),
    TMP=str(WORK),TEMP=str(WORK),OPENBLAS_NUM_THREADS='2',OMP_NUM_THREADS='2')
(WORK/'cuda-cache').mkdir(exist_ok=True,parents=True)
dirs=[p for p in (Path(sys.prefix)/'Lib/site-packages/nvidia').glob('*/bin')]
if os.name=='nt':
    handles=[os.add_dll_directory(str(p)) for p in dirs]
    os.environ['PATH']=os.pathsep.join(map(str,dirs))+os.pathsep+os.environ['PATH']
import numpy as np
if __name__=='__main__':
    import gguf,tokenizers
    r=gguf.GGUFReader(BASE)
    for k,v in r.fields.items():
        if k.startswith(('general.','qwen3.')): print(k,str(v.contents())[:90])
    for t in r.tensors:
        if t.name.startswith(('blk.0.','blk.35.','output','token_embd')): print(t.name, t.tensor_type.name,t.data.shape,t.shape,t.data_offset)
    print('Qwen',tokenizers.Tokenizer.from_file(str(WORK/'tokenizer.json')).compile().encode("参考层要连续。<|im_end|>").ids)
    import cupy as cp
    print('cupy',cp.__version__,cp.cuda.runtime.memGetInfo())
    a=cp.ones((768,2560),cp.float16)
    b=cp.full((2560,9728),.5,cp.float16)
    y=a@b
    print('gemm',y.shape,float(y.mean()),cp.cuda.runtime.memGetInfo())
