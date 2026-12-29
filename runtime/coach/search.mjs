import {spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {createInterface} from 'node:readline'
import {builtins,corpus} from './corpus.mjs'

const root=fileURLToPath(new URL('.',import.meta.url))
const python=fileURLToPath(new URL('.local/python/python.exe',import.meta.url))

// Exactly one outstanding JSON line per worker. Reuse the matrix for subsequent questions.
class Encoder {
 #worker
 #pending
 #closed=false
 #queue=Promise.resolve()
 #start(){
  const env=Object.fromEntries(['SystemRoot','WINDIR','TEMP','TMP','LOCALAPPDATA','USERPROFILE','SystemDrive']
    .filter(k=>process.env[k]).map(k=>[k,process.env[k]]))
  const child=spawn(python,['-I','-B','-X','utf8','encoder.py'],{
    cwd:root,env,windowsHide:true,stdio:['pipe','pipe','pipe']
  })
  this.#worker=child
  const fail=()=>{
   if(this.#worker===child)this.#stop(Error('本地编码器启动或计算失败，请运行 setup.cmd --coach-only。'))
  }
  child.once('error',fail)
  child.once('exit',fail)
  child.stdin.on('error',fail)
  child.stderr.resume()
  const out=createInterface({input:child.stdout})
  out.on('line',line=>{
   if(this.#worker!==child)return
   try{
    const res=JSON.parse(line)
    if(!Array.isArray(res.scores)||res.scores.some(x=>!Number.isFinite(x))||res.denied!==0)throw Error()
    this.#pending?.resolve(res)
    this.#pending=null
   }catch{fail()}
  })
 }
 #stop(error){
  const old=this.#worker
  this.#worker=undefined
  this.#pending?.reject(error)
  this.#pending=null
  if(old){old.stdin.destroy();old.kill()}
 }
 run(query,docs,signal){
  const execute=async()=>{
   if(this.#closed)throw Error('本地编码器已关闭。')
   signal?.throwIfAborted()
   if(!this.#worker)this.#start()
   const onAbort=()=>this.#stop(signal.reason)
   const timer=setTimeout(()=>this.#stop(Error('本地检索超时。')),90000)
   signal?.addEventListener('abort',onAbort,{once:true})
   try{
    return await new Promise((resolve,reject)=>{
     this.#pending={resolve,reject}
     this.#worker.stdin.write(JSON.stringify({query,docs})+'\n','utf8')
    })
   }finally{
    clearTimeout(timer)
    signal?.removeEventListener('abort',onAbort)
   }
  }
  const pending=this.#queue.then(execute)
  this.#queue=pending.catch(()=>{})
  return pending
 }
 close(){this.#closed=true;this.#stop(Error('本地编码器已关闭。'))}
}

// Han bigrams retain short technical phrases. Keep identifiers like RGMII and USB_DP intact.
function terms(s){
 const map=new Map()
 const add=key=>map.set(key,(map.get(key)||0)+1)
 const normalized=s.normalize('NFKC').toLowerCase().replace(/\bpci[\s-]*(?:express|e)\b/g,'pcie')
  .replace(/\biic\b/g,'i2c').replace(/\b(?:ground|gnd)\b/g,'地平面')
  .replace(/(?:飞行时间|传播时延)/g,'传播延迟').replace(/(?:层叠|叠构|层序)/g,'叠层')
 for(const part of normalized.match(/[a-z0-9][a-z0-9_.+-]*|\p{Script=Han}+/gu)||[]){
  if(/^[a-z0-9]/.test(part))add(part.replace(/[.+-]+$/,''))
  else for(let i=0;i<part.length-1;i++)add(part.slice(i,i+2))
 }
 return map
}
function bm25(query,docs){
 const keys=Array.from(terms(query).keys())
 const corpus=docs.map(d=>terms(d.vectorText))
 const lengths=corpus.map(m=>Array.from(m.values()).reduce((a,b)=>a+b,0))
 const avg=lengths.reduce((a,b)=>a+b,0)/docs.length||1
 const weights=keys.map(k=>{
  const df=corpus.filter(d=>d.has(k)).length
  return df?Math.log(1+(docs.length-df+.5)/(df+.5)):0
 })
 return corpus.map((doc,i)=>keys.reduce((total,key,k)=>{
  const freq=doc.get(key)||0
  return total+weights[k]*freq*2.2/(freq+1.2*(.25+.75*lengths[i]/avg))
 },0))
}

export function rank(query,docs,dense,limit){
 if(docs.length!==dense.length)throw Error('本地向量库与文档数量不同。')
 const sparse=bm25(query,docs)
 const rounded=x=>Math.round(x*10000)/10000
 return docs.map(({vectorText,...doc},i)=>{
  const similarity=dense[i],lexical=sparse[i]
  const score=.74*similarity+.26*(1-Math.exp(-lexical/6))
  return {...doc,score:rounded(score),similarity:rounded(similarity),lexical:rounded(lexical)}
 }).sort((a,b)=>b.score-a.score).slice(0,limit)
}

export function localIndex(options={}){
 const encoder=new Encoder()
 return {
  // Only bundled reference text is read at startup. Private notes are read on a search.
  async warmup(){await encoder.run('参考平面',builtins.map(d=>d.vectorText))},
  async search(query,limit=4,signal,privateOnly=false){
   const {docs,skipped}=await corpus(options)
   const {scores,...stats}=await encoder.run(query,docs.map(d=>d.vectorText),signal)
   // Apply the scope before top-k so multiple built-in passages cannot crowd out a note.
   const ordered=rank(query,docs,scores,docs.length)
   const hits=(privateOnly?ordered.filter(d=>d.origin==='private'):ordered).slice(0,limit)
   return {hits,stats:{...stats,total:docs.length,skipped}}
  },
  close(){encoder.close()}
 }
}
