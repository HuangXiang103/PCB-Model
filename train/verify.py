"""Directional derivative check for every target family before any training."""
from qwen import *
def normal(s,dtype=None):return cp.asarray(rng.standard_normal(s,dtype=np.float32))
rng=np.random.default_rng(41)
def run():
    T=16
    w=get_block(31)
    x=normal((T*2,D),dtype=F)
    dy=normal(x.shape,dtype=F)*.04
    l={}
    for name in TARGETS:
        rows,cols=w[name].shape
        l[name]=(h(normal((cols,8),dtype=F)*.011),
                 h(normal((8,rows),dtype=F)*.012))
    y,c=run_block(x,T,w,l,True)
    dx,gr=back_block(dy,T,w,l,c)
    for name in TARGETS+('input',):
        g=dx if name=='input' else gr[name][1]
        d=g/cp.linalg.norm(g)
        ref=float((g*d).sum())
        eps=.10 if name=='input' else .016
        def cost(delta):
            alt=l.copy()
            xx=x
            if name=='input':xx=x+delta*d
            else:alt[name]=(l[name][0],h(fp(l[name][1])+delta*d))
            out,_=run_block(xx,T,w,alt)
            return float(((out-y)*dy).sum())
        slope=(cost(eps)-cost(-eps))/(2*eps)
        rel=abs(slope-ref)/max(abs(ref),1e-7)
        print(name, 'analytic %.6f finite-diff %.6f error %.3f'%(ref,slope,rel))
        assert np.isfinite(rel) and rel<.12
if __name__=='__main__':run()
