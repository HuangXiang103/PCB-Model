"""Low-rank supervised fine-tuning on selected decoder blocks, full-vocabulary NLL."""
from features import features,CUT
from weights import WORK
from qwen import *
from compact import packed,expanded
import argparse,math,os,json,state
from collections import defaultdict
MiB=1048576
S=8.0 # fixed loss scale
def load_base():
    base={i:(packed(i) if CUT<20 else get_block(i)) for i in range(CUT,36)}
    emb=fetch('token_embd')
    norm=fetch('output_norm')
    return base,emb,norm
def new_lora(base,rank,rng,targets=TARGETS):
    p={}
    for i,w in base.items():
        for key in targets:
            out,inp=w[key].shape
            name=f'blk.{i}.{key}'
            a=cp.asarray(rng.uniform(-inp**-.5,inp**-.5,(inp,rank)),dtype=F)
            p[name+'.a']=a
            p[name+'.b']=cp.zeros((rank,out),dtype=F)
    return p
def load_params(file):
    return {k:cp.asarray(x) for k,x in state.read(file).items()}
def pack(p):
    m=defaultdict(dict)
    for key in p:
        _,i,name,side=key.split('.')
        if side=='a':m[int(i)][name]=(h(p[key]),h(p[key[:-1]+'b']))
    return m
def lm_head(x,labels,emb,norm,training):
    # Full 151936-way cross-entropy, in chunks to cap peak temporary memory.
    ixs=np.flatnonzero(labels.ravel()>=0)
    y=labels.ravel()[ixs]
    idx=cp.asarray(ixs)
    sub=x[idx]
    z=h(rms(sub,norm))
    dz=cp.empty_like(z)
    metric=cp.zeros(2,dtype=F)
    for i in range(0,len(ixs),64):
        yy=cp.asarray(y[i:i+64])
        rows=cp.arange(len(yy))
        raw=fp(z[i:i+64]@emb.T)
        pr=prob(raw)
        correct=pr[rows,yy]
        metric[0]-=cp.log(cp.maximum(correct,1e-30)).sum()
        metric[1]+=(pr.max(axis=-1)==correct).sum()
        if training:
            pr[rows,yy]-=1.
            pr*=S/len(ixs)
            dz[i:i+64]=h(pr)@emb
        del raw,pr
    if training:
        grad=cp.zeros_like(x)
        grad[idx]=rms_grad(sub,norm,dz)
    else:grad=None
    return metric,len(ixs),grad
def step(model,adapter,batch,train,checkpoint):
    base,emb,norm=model
    x_host,y=batch
    T=y.shape[1]
    x=cp.asarray(x_host)
    items=[]
    for i,w in base.items():
        inp=x
        x,c=run_block(x,T,expanded(w) if CUT<20 else w,adapter.get(i,{}),train and not checkpoint)
        if train:items.append(inp if checkpoint else c)
    metric,n,grad=lm_head(x,y,emb,norm,train)
    grads={}
    del c,inp,x
    if train:
        for i in reversed(base):
            c=items.pop()
            temp=expanded(base[i]) if CUT<20 else base[i]
            if checkpoint:_,c=run_block(c,T,temp,adapter[i],True)
            grad,g=back_block(grad,T,temp,adapter[i],c)
            del c,temp
            for name,(a,b) in g.items():
                grads[f'blk.{i}.{name}.a']=a
                grads[f'blk.{i}.{name}.b']=b
    return metric,n,grads
def assess(model,adapter,val):
    out=cp.zeros(2,F)
    n=0
    for batch in val:
        metric,count,_=step(model,adapter,batch,False,False)
        out+=metric
        n+=count
    a,b=(out/n).get().tolist()
    if not math.isfinite(a):raise RuntimeError('non-finite evaluation')
    return {'nll':round(a,6),'top1':round(b,6),'tokens':n}
class Adam:
    def __init__(self,p):
        self.p=p
        self.m={k:cp.zeros_like(v) for k,v in p.items()}
        self.v={k:cp.zeros_like(v) for k,v in p.items()}
        self.t=0
    def update(self,g,lr):
        assert set(g)==set(self.p)
        norm=math.sqrt(float(cp.stack([(v*v).sum() for v in g.values()]).sum()))
        if not math.isfinite(norm):raise ValueError('non-finite derivatives')
        factor=1/max(norm,S)
        self.t+=1
        b1,b2=.9,.99
        ca=lr/(1-b1**self.t)
        cv=1/(1-b2**self.t)
        for k,param in self.p.items():
            u,v=self.m[k],self.v[k]
            gg=g[k]*factor
            u*=b1
            u+=(1-b1)*gg
            v*=b2
            v+=(1-b2)*gg*gg
            param*=1-lr*.02
            param-=ca*u/(cp.sqrt(cv*v)+1.e-8)
        return norm/S
def stats():
    pool=cp.get_default_memory_pool()
    return '%d/%d MiB'%(pool.used_bytes()//MiB,pool.total_bytes()//MiB)
def fit(args):
    pool=cp.get_default_memory_pool()
    pool.set_limit(size=args.memory*MiB)
    run=WORK/args.name
    run.mkdir(exist_ok=True)
    rng=np.random.default_rng(args.seed)
    t=time.perf_counter()
    def log(*items):
        s=' '.join(map(str,items))
        print(s,flush=True)
        with open(run/'fit.log','a',encoding='utf8') as f:f.write(s+'\n')
    data=features('train')
    val=features('valid')
    model=load_base()
    p=load_params(WORK/args.resume) if args.resume else new_lora(model[0],args.rank,rng,tuple(args.targets.split(',')))
    log(vars(args),'blocks',list(model[0]),'params',sum(x.size for x in p.values()),'loaded',stats())
    opt=Adam(p)
    pool.free_all_blocks()
    score=assess(model,pack(p) if args.resume else {},val)
    curve=[score]
    best=score['nll']
    log('base valid',score,stats(),'sec',int(time.perf_counter()-t))
    total=args.epochs*math.ceil(len(data)/args.acc)
    warmup=max(3,int(total*.08))
    for epoch in range(args.epochs):
        ids=rng.permutation(len(data))
        train_stat=cp.zeros(2,F)
        seen=0
        for pos in range(0,len(ids),args.acc):
            gsum=None
            adapter=pack(p)
            denom=0
            for j in ids[pos:pos+args.acc]:
                metric,n,grads=step(model,adapter,data[j],True,args.checkpoint)
                train_stat+=metric
                seen+=n
                if gsum is None:gsum={k:v*n for k,v in grads.items()}
                else:
                    for key,v in grads.items():gsum[key]+=v*n
                denom+=n
                del grads
            for k in gsum:gsum[k]/=denom
            frac=max(0,opt.t-warmup)/max(1,total-warmup)
            lr=args.lr*min(1,(opt.t+1)/warmup)*(.15+.85*(1+math.cos(math.pi*frac))/2)
            gradnorm=opt.update(gsum,lr)
            del adapter,gsum
            if opt.t%8==0 or pos==0:
                loss,acc=(train_stat/seen).get()
                log('epoch',epoch+1,'step',opt.t,'/',total,'loss %.4f acc %.4f norm %.3f lr %.7f'%(loss,acc,gradnorm,lr),stats(),'sec',round(time.perf_counter()-t,1))
            if args.smoke and opt.t>=2:return
        v=assess(model,pack(p),val)
        v['epoch']=epoch+1
        v['train_nll']=float(train_stat[0]/seen)
        curve.append(v)
        log('valid',v,'time',int(time.perf_counter()-t))
        if v['nll']<best:
            best=v['nll']
            v['best']=True
        state.save(run/f'epoch-{epoch+1}.safetensors',{k:tensor.get() for k,tensor in p.items()})
        (run/'curve.json').write_text(json.dumps(curve,indent=2))
        if epoch>=2 and v['nll']>best*1.10:break
    log('complete. lowest valid nll',best)
if __name__=='__main__':
    pa=argparse.ArgumentParser()
    pa.add_argument('--resume',default='')
    pa.add_argument('--rank',default=16,type=int)
    pa.add_argument('--seed',default=782,type=int)
    pa.add_argument('--lr',default=.00022,type=float)
    pa.add_argument('--acc',default=3,type=int)
    pa.add_argument('--epochs',default=4,type=int)
    pa.add_argument('--memory',default=3920,type=int)
    pa.add_argument('--targets',default=','.join(TARGETS))
    pa.add_argument('--name',default='first')
    pa.add_argument('--smoke',action='store_true')
    pa.add_argument('--checkpoint',action='store_true')
    fit(pa.parse_args())
