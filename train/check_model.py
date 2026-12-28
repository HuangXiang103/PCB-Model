"""Check that the released GGUF contains the learned deltas, not just a changed template."""
import os,sys,hashlib,json
from pathlib import Path
from env_local import ROOT,BASE,WORK,SHA,np
from cases import PROF,current,enhanced
import state,gguf
from evalset import valid,test
def digest(p):
    with p.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def rows_hash(rows):return hashlib.sha256(json.dumps(rows,ensure_ascii=False,sort_keys=True).encode()).hexdigest()
def check(path):
    result=gguf.GGUFReader(path)
    val=lambda k:result.fields[k].contents()
    assert digest(BASE)==SHA==val('pcb.base_sha256')
    orig=gguf.GGUFReader(BASE)
    loc=(WORK/(val('pcb.checkpoint')+'.safetensors')).resolve()
    assert loc.is_relative_to(WORK.resolve())
    assert digest(loc)==val('pcb.adapter_sha256')
    params=state.read(loc)
    assert sum(x.size for x in params.values())==val('pcb.lora_parameters')
    if 'pcb.initial_data_sha256' in result.fields:
        os.environ['PCB_CURRICULUM']='focus' if 'pcb.focus_examples' in result.fields else 'workshop' if 'pcb.workshop_examples' in result.fields else 'contrast'
        assert rows_hash(list(enhanced()))==val('pcb.initial_data_sha256')
    records=current()
    assert rows_hash(records)==val('pcb.training_data_sha256')
    fitted=records+list(enhanced())
    if 'pcb.focus_examples' in result.fields:
        from focus import references
        assert references()==json.loads((ROOT/'runtime'/'reference.json').read_text('utf8'))
    if 'pcb.workshop_examples' in result.fields or 'pcb.focus_examples' in result.fields:
        from drills import syllabus
        from workshop import cardset
        first_refine=list(syllabus())
        assert rows_hash(first_refine)==val('pcb.refinement_data_sha256')
        fitted+=first_refine
        assert cardset()==json.loads((ROOT/'runtime'/'notes.json').read_text('utf8'))
    assert len({(x['system'],x['q'],x['board'],str(x['history'])) for x in fitted})==val('pcb.distinct_prompts')
    held=list(valid())+list(test())
    for k in ['q','a']:
        assert not ({x[k] for x in fitted}&{x[k] for x in held})
    n=0
    assert len(orig.tensors)==len(result.tensors)
    for a,b in zip(orig.tensors,result.tensors):
        assert a.name==b.name
        key=a.name.removesuffix('.weight')
        if key+'.a' not in params:
            assert np.array_equal(a.data,b.data)
            continue
        x,y=params[key+'.a'],params[key+'.b']
        assert np.isfinite(x).all() and np.isfinite(y).all() and (y!=0).any()
        begin=(a.data.shape[0]//2)//512*512
        s=slice(begin,begin+512)
        base=gguf.dequantize(a.data[s],a.tensor_type)
        raw=base+y[:,s].T@x.T
        assert np.array_equal(gguf.quantize(raw,b.tensor_type),b.data[s]),key
        assert not np.array_equal(gguf.quantize(base,b.tensor_type),b.data[s]),key
        n+=1
    assert n==val('pcb.adapted_tensors')
    (WORK/'template.jinja').write_text(val('tokenizer.chat_template'),encoding='utf8')
    print('PASS',val('pcb.checkpoint'),val('pcb.lora_parameters'),'trained parameters',n,'adapted tensors each sampled at 512 rows')
    print('distinct prompts',val('pcb.distinct_prompts'),'zero exact heldout question/answer overlap')
    print('GGUF',path.stat().st_size,digest(path))
if __name__=='__main__':
    check(WORK/(sys.argv[1]+'.gguf') if len(sys.argv)>1 else ROOT/'model'/PROF['file'])
