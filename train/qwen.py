"""Qwen3 forward and reverse for frozen GGUF weights and trainable low-rank updates.
Mixed precision GEMMs, fp32 residuals/normalization/softmax. Input is right-padded.
There is no dependency on a service, a desktop front end, or a PCB project.
"""
from weights import cp,np,fp,h,F,H,fetch,get_block,tokenizer
from functools import lru_cache
import time
D=2560
HEAD=128
K=8
R=4
SCALE=HEAD**-0.5
TARGETS=('attn_q','attn_k','attn_v','attn_output','ffn_gate','ffn_up','ffn_down')
ACT=cp.ElementwiseKernel('T x,T y','T z','float f=(float)x; z=(T)((f/(1.f+expf(-f)))*(float)y);','silu_mul_pcb')
ACT_GRAD=cp.ElementwiseKernel('T x, T y, T g','T dx,T dy','float a=(float)x,b=(float)y,t=(float)g,s=1.f/(1.f+expf(-a)); dx=(T)(t*b*s*(1.f+a*(1.f-s))); dy=(T)(t*a*s);','silu_grad_pcb')
def rms(x,w):
    v=fp(x)
    inv=1/cp.sqrt(cp.mean(v*v,axis=-1,keepdims=True)+1e-6)
    return (v*inv)*w
def rms_grad(x,w,dy):
    v=fp(x)
    inv=1/cp.sqrt(cp.mean(v*v,axis=-1,keepdims=True)+1e-6)
    u=v*inv
    dw=fp(dy)*w
    return (dw-u*cp.mean(u*dw,axis=-1,keepdims=True))*inv
@lru_cache(64)
def position(T):
    a=cp.arange(T,dtype=F).reshape(1,T,1,1)*cp.asarray(1e6**(-np.arange(64,dtype='f')/64))
    mask=cp.asarray(np.triu(np.full((T,T),-1.e9,'f'),1))
    return cp.cos(a),cp.sin(a),mask
def rotary(x,invert=False):
    c,s,_=position(x.shape[1])
    if invert:s=-s
    a,b=x[...,:64],x[...,64:]
    return cp.concatenate((a*c-b*s,a*s+b*c),axis=-1)
def to_heads(x,B,T,r):
    return cp.ascontiguousarray(x.reshape(B,T,K*r,HEAD).transpose(0,2,1,3)).reshape(B*K,r*T,HEAD)
def from_heads(x,B,T,r):
    return cp.ascontiguousarray(x.reshape(B,K*r,T,HEAD).transpose(0,2,1,3)).reshape(B*T,K*r*HEAD)
def sw(x):return x.swapaxes(-2,-1)
def prob(s):
    s-=cp.max(s,axis=-1,keepdims=True)
    cp.exp(s,out=s)
    s/=s.sum(axis=-1,keepdims=True)
    return s
def linear(x,w,l,name):
    y=x@w[name].T
    if name in l:
        a,b=l[name]
        y+=h(h(x@a)@b)
    return y
def grad_linear(x,g,w,l,gr,name):
    g=h(g)
    dx=fp(g@w[name])
    if name in l:
        a,b=l[name]
        ga=g@b.T
        gr[name]=(fp(x.T@ga),fp((x@a).T@g))
        dx+=fp(ga@a.T)
    return dx
def run_block(x,T,w,l={},cache=False):
    n=x.shape[0]
    B=n//T
    z=h(rms(x,w['attn_norm']))
    q=linear(z,w,l,'attn_q').reshape(B,T,K*R,HEAD)
    k=linear(z,w,l,'attn_k').reshape(B,T,K,HEAD)
    v=to_heads(linear(z,w,l,'attn_v'),B,T,1)
    qr=to_heads(h(rotary(rms(q,w['attn_q_norm']))),B,T,R)
    kr=to_heads(h(rotary(rms(k,w['attn_k_norm']))),B,T,1)
    scores=fp(qr@sw(kr)).reshape(-1,T,T)
    scores*=SCALE
    scores+=position(T)[2]
    p=h(prob(scores)).reshape(B*K,R*T,T)
    del scores
    context=from_heads(p@v,B,T,R)
    mid=x+fp(linear(context,w,l,'attn_output'))
    u=h(rms(mid,w['ffn_norm']))
    gate=linear(u,w,l,'ffn_gate')
    up=linear(u,w,l,'ffn_up')
    pre=ACT(gate,up)
    out=mid+fp(linear(pre,w,l,'ffn_down'))
    return out,(x,z,q,k,v,qr,kr,p,context,mid,u,gate,up,pre) if cache else None

def back_block(dy,T,w,l,c):
    x,z,q,k,v,qr,kr,p,context,mid,u,gate,up,pre=c
    B=x.shape[0]//T
    gr={}
    g=h(grad_linear(pre,dy,w,l,gr,'ffn_down'))
    gg,gu=ACT_GRAD(gate,up,g)
    du=grad_linear(u,gg,w,l,gr,'ffn_gate')+grad_linear(u,gu,w,l,gr,'ffn_up')
    dm=dy+rms_grad(mid,w['ffn_norm'],du)
    dc=to_heads(h(grad_linear(context,dm,w,l,gr,'attn_output')),B,T,R)
    dv=from_heads(sw(p)@dc,B,T,1)
    dp=fp(dc@sw(v))
    ds=h((dp-(dp*fp(p)).sum(axis=-1,keepdims=True))*fp(p)*SCALE)
    dq=rotary(fp(from_heads(ds@kr,B,T,R).reshape(q.shape)),True)
    dk=rotary(fp(from_heads(sw(ds)@qr,B,T,1).reshape(k.shape)),True)
    dq=h(rms_grad(q,w['attn_q_norm'],dq)).reshape(B*T,-1)
    dk=h(rms_grad(k,w['attn_k_norm'],dk)).reshape(B*T,-1)
    dz=grad_linear(z,dq,w,l,gr,'attn_q')+grad_linear(z,dk,w,l,gr,'attn_k')+grad_linear(z,dv,w,l,gr,'attn_v')
    return dm+rms_grad(x,w['attn_norm'],dz),gr

def check_forward(messages):
    ts=tokenizer()
    ids=[ts.encode(m).ids for m in messages]
    T=((max(map(len,ids))+7)//8)*8
    tokens=np.array([i+[151643]*(T-len(i)) for i in ids],dtype='i')
    start=time.perf_counter()
    x=fp(fetch("token_embd",tokens.flatten()))
    for i in range(36):
        w=get_block(i)
        x,_=run_block(x,T,w)
        del w
        if i in [0,8,16,24,32,35]:print(i,round(float(cp.abs(x).max()),3),round(time.perf_counter()-start,2))
    last=x[cp.asarray([i*T+len(row)-1 for i,row in enumerate(ids)])]
    logits=fp(h(rms(last,fetch('output_norm')))@fetch('token_embd').T)
    probs=prob(logits).get()
    for row in probs:
        print([(str(ts.decode([int(k)],skip_special_tokens=False)),int(k),round(float(row[k]),4)) for k in row.argsort()[-6:][::-1]])
if __name__=='__main__':
    check_forward(['<|im_start|>user\n中国的首都是哪座城市？ /no_think<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n',
    '<|im_start|>user\n地层切开会影响顶层时钟线的什么路径？ /no_think<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n',
    '北京是中国的首都，巴黎是法国的首都，东京是日本的'])
