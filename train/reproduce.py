"""Re-run the chosen experiment locally, keeping caches and replica outputs in train/.work."""
from env_local import BASE,ROOT,WORK,SHA
import os,sys,hashlib,subprocess,json
from pathlib import Path
def run(*args):
    subprocess.run([sys.executable,'-u','-X','utf8',*args],check=True,cwd=ROOT/'train')
if __name__=='__main__':
    if not BASE.is_file():raise SystemExit('Set PCB_QWEN_BASE to the original Qwen3-4B-Q4_K_M.gguf')
    with BASE.open('rb') as f:assert hashlib.file_digest(f,'sha256').hexdigest()==SHA
    with (WORK/'tokenizer.json').open('rb') as f:assert hashlib.file_digest(f,'sha256').hexdigest()=='aeb13307a71acd8fe81861d94ad54ab689df773318809eed3cbe794b4492dae4'
    os.environ['PCB_FROZEN']='6'
    os.environ.pop('PCB_CURRICULUM',None)
    run('weights.py')
    run('verify.py')
    run('features.py')
    run('fit.py','--name','replica','--checkpoint','--rank','12','--targets','attn_q,attn_k,attn_v,attn_output,ffn_down','--epochs','3','--acc','5','--lr','0.000115','--memory','3990')
    best=min(json.loads((WORK/'replica'/'curve.json').read_text())[1:],key=lambda m:m['nll'])['epoch']
    os.environ['PCB_CURRICULUM']='contrast'
    run('features.py')
    run('fit.py','--name','replica-mentor','--resume',f'replica/epoch-{best}.safetensors','--checkpoint','--rank','12','--targets','attn_q,attn_k,attn_v,attn_output,ffn_down','--epochs','2','--acc','3','--lr','0.000085','--memory','4050')
    best=min(json.loads((WORK/'replica-mentor'/'curve.json').read_text())[1:],key=lambda m:m['nll'])['epoch']
    os.environ['PCB_CURRICULUM']='focus'
    run('features.py')
    run('fit.py','--name','replica-focus','--resume',f'replica-mentor/epoch-{best}.safetensors','--checkpoint','--rank','12','--targets','attn_q,attn_k,attn_v,attn_output,ffn_down','--epochs','1','--acc','3','--lr','0.000029','--memory','4050')
    best=min(json.loads((WORK/'replica-focus'/'curve.json').read_text())[1:],key=lambda m:m['nll'])['epoch']
    from export_model import export
    export(WORK/'replica-focus'/f'epoch-{best}.safetensors', WORK/'replica-focus'/'replica.gguf')
