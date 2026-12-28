"""Cache frozen block outputs once. Only assistant text is a prediction target."""
from env_local import WORK, SHA, ROOT
from qwen import *
from cases import current
from evalset import valid,test
import hashlib,json,os
CUT=int(os.environ.get("PCB_FROZEN","23"))
PROFILE=os.environ.get('PCB_CURRICULUM','')
BATCH=824 if PROFILE in ('contrast','workshop','focus') else 480
DIR=WORK/f'cut{CUT}{PROFILE}'
def prompt(a):
    def m(role,x):return f'<|im_start|>{role}\n{x}<|im_end|>\n'
    text=m('system',a['system']) if a['system'] else ''
    for q,r in a['history']:text+=m('user',q+' /no_think')+m('assistant',r)
    msg=('板上读数\n'+a['board']+'\n问题\n' if a['board'] else '')+a['q']
    return text+m('user',msg+' /no_think')+'<|im_start|>assistant\n<think>\n\n</think>\n\n'
def encode(a):
    t=tokenizer()
    before=t.encode(prompt(a)).ids
    ans=t.encode(a['a']+'<|im_end|>').ids
    assert t.decode(ans[:-1],skip_special_tokens=False)==a['a']
    return np.array(before+ans[:-1],np.int32),np.array([-1]*(len(before)-1)+ans,np.int32)
def splits():
    return dict(train=current(),valid=list(valid()),test=list(test()))
def batches(samples,max_batch=BATCH):
    seq=[encode(s) for s in samples]
    seq.sort(key=lambda z:len(z[0]))
    pos=0
    while pos<len(seq):
        b=1
        while pos+b<len(seq) and (b+1)*round8(len(seq[pos+b][0]))<=max_batch:b+=1
        T=round8(len(seq[pos+b-1][0]))
        tokens=np.full((b,T),151643,'i')
        labels=np.full((b,T),-1,'i')
        for i,(ids,y) in enumerate(seq[pos:pos+b]):
            tokens[i,:len(ids)]=ids
            labels[i,:len(y)]=y
        yield tokens,labels
        pos+=b
def round8(t):return (t+7)//8*8
def checksum(s):
    return hashlib.sha256(json.dumps(s,ensure_ascii=False,sort_keys=True).encode()+SHA.encode()+f'-{CUT}-v1'.encode()).hexdigest()
def prepare(selected=None):
    cp.get_default_memory_pool().set_limit(size=3750*1024**2)
    DIR.mkdir(exist_ok=True)
    start=time.perf_counter()
    ss=splits()
    assert not ({a['q'] for a in ss['train']} & {a['q'] for a in ss['test']+ss['valid']})
    todo=[];sigs={}
    for name,s in ss.items():
        if selected and name not in selected:continue
        chunks=list(batches(s))
        cnt=sum(int((y>=0).sum()) for _,y in chunks)
        print(name,len(s),len(chunks),'tokens',sum(x.size for x,_ in chunks),'supervised',cnt,'Tmax',max(x.shape[1] for x,_ in chunks))
        si=checksum(s)
        fp0=DIR/(name+'.sha')
        if fp0.exists() and fp0.read_text()==si and all((DIR/(name+str(i)+'.npy')).is_file() for i in range(len(chunks))):continue
        sigs[fp0]=si
        for i,(x,y) in enumerate(chunks):
            path=DIR/(name+str(i)+'.npy')
            todo.append((x.shape[1],path,x))
    if not todo:return
    # Bound working set by keeping residuals in host arrays. No left padding.
    cache=[fp(fetch('token_embd',x.flatten())).get() for T,path,x in todo]
    cp.get_default_memory_pool().free_all_blocks()
    print('embedded in %.1fs'%(time.perf_counter()-start))
    for i in range(CUT):
        w=get_block(i)
        top=0.
        for j,(T,_,_) in enumerate(todo):
            inp=cp.asarray(cache[j])
            out,_=run_block(inp,T,w)
            cache[j]=out.get()
            if not np.isfinite(cache[j]).all(): raise RuntimeError((i,j,'overflow'))
            top=max(top,float(np.abs(cache[j]).max()))
            del inp,out
        del w
        if i%3==0 or i==CUT-1:print('frozen',i+1,round(time.perf_counter()-start,2),'s',round(top,2),'peak reserved',cp.get_default_memory_pool().total_bytes()//1048576)
    for j,(T,path,x) in enumerate(todo):np.save(path,cache[j])
    for name,si in sigs.items():name.write_text(si)
    print('frozen features ready in %.1fs'%(time.perf_counter()-start))
def features(name):
    s=splits()[name]
    assert (DIR/(name+'.sha')).read_text()==checksum(s)
    return [(np.load(DIR/(name+str(i)+'.npy'),mmap_mode='r'),y) for i,(_,y) in enumerate(batches(s))]
if __name__=='__main__':prepare()
