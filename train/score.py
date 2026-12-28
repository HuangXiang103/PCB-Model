"""Full-vocabulary answer likelihood. No greedy decoding score is inferred from this diagnostic."""
import os,sys
os.environ['PCB_FROZEN']='6'
os.environ.pop('PCB_CURRICULUM',None)
from env_local import ROOT,BASE,WORK
from features import features,CUT,prepare
from cases import PROF
import weights
from qwen import *
from fit import lm_head
def score(path,source):
    weights.BASE=path
    weights.reader.cache_clear()
    inputs=features(source)
    # Bucketed causal scoring, no use of future labels, identical masked positions across models.
    residuals=[cp.asarray(x) for x,y in inputs]
    for i in range(CUT,36):
        w=get_block(i)
        for j,(_,y) in enumerate(inputs):
            residuals[j]=run_block(residuals[j],y.shape[1],w)[0]
        del w
    cp.get_default_memory_pool().free_all_blocks()
    emb,norm=fetch('token_embd'),fetch('output_norm')
    n=0;metrics=cp.zeros(2,F)
    for x,(_,y) in zip(residuals,inputs):
        stat,num,_=lm_head(x,y,emb,norm,False)
        metrics+=stat;n+=num
    nll,top1=(metrics/n).get()
    print(path.name,source,'targets',n,'nll %.6f top1 %.6f'%(nll,top1))
if __name__=='__main__':
    split=sys.argv[1] if len(sys.argv)>1 else 'test'
    target=ROOT/'model'/PROF['file'] if len(sys.argv)<3 else WORK/sys.argv[2]
    assert split in ('valid','test')
    prepare([split])
    score(BASE,split)
    cp.get_default_memory_pool().free_all_blocks()
    score(target,split)
