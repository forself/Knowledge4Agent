/*! Knowledge4Agent | MIT | no model, decoder or third-party code in this loader. */
(() => {
  'use strict';
  const pin = /* release pin */null;
  const name = 'Qwen2.5 0.5B Instruct · Q4_K_M';
  let active = null;
  const abort = () => new DOMException('已停止本機問答。','AbortError');
  function unload() {
    const job = active;
    active = null;
    if (!job) return;
    job.worker?.terminate();
    if (job.url) URL.revokeObjectURL(job.url);
    clearTimeout(job.timer);
    job.reject?.(abort());
  }
  const fail = (job,error) => {
    if (job !== active) return;
    const reject = job.reject;
    job.reject = null;
    unload();
    reject?.(error);
  };
  const check = job => { if (active !== job) throw abort(); };
  const hex = a => [...new Uint8Array(a)].map(b=>b.toString(16).padStart(2,'0')).join('');
  const invalid = '離線包不完整或版本不符。請選擇本版原始 Knowledge4Agent-Qwen.zip，不需解壓。';
  async function start(file, job, onProgress) {
    if (!(file instanceof Blob) || file.size !== pin.bytes) throw Error(invalid);
    if (!globalThis.crypto?.subtle || !globalThis.WebAssembly || !globalThis.Worker)
      throw Error('請在支援 WebAssembly 與 Web Crypto 的新版瀏覽器開啟。');
    const report = (phase,percent) => {check(job); onProgress?.({phase,percent});};
    report('核對離線包',0);
    // Each SHA-256 pin was computed over the corresponding consecutive archive
    // block at release time. Never execute a worker from an unverified archive.
    for(let i=0; i<pin.chunks.length; i++){
      check(job);
      const portion=await file.slice(i*pin.blockSize,(i+1)*pin.blockSize).arrayBuffer();
      const digest=await crypto.subtle.digest('SHA-256',portion);
      if (hex(digest)!==pin.chunks[i]) throw Error(invalid);
      report('核對離線包',Math.round(80*(i+1)/pin.chunks.length));
    }
    report('載入本機推論引擎',83);
    check(job);
    // Re-pin the small executable and wasm slices before creating the worker.
    const workerBytes=await file.slice(...pin.worker).arrayBuffer();
    const wasmBytes=await file.slice(...pin.wasm).arrayBuffer();
    for(const [bytes,digest] of [[workerBytes,pin.workerSHA],[wasmBytes,pin.wasmSHA]]){
      if(hex(await crypto.subtle.digest('SHA-256',bytes))!==digest)throw Error(invalid);
    }
    check(job);
    job.url=URL.createObjectURL(new Blob([workerBytes],{type:'text/javascript'}));
    const worker=job.worker=new Worker(job.url,{name:'Knowledge4Agent'});
    const failed=()=>fail(job,Error(job.ready?
      '本機回答失敗，請縮短問題或改查單一文件。':'無法啟動本機模型。請確認裝置記憶體及瀏覽器的 WebAssembly SIMD 支援。'));
    worker.onerror=failed;
    worker.onmessageerror=failed;
    worker.onmessage=event=>{
      if (job!==active) return;
      const {type,answer}=event.data;
      if(type==='error')return failed();
      if(type==='text'){
        job.onToken?.(answer);
        return;
      }
      if (type!=='ready' && type!=='done') return failed();
      clearTimeout(job.timer);
      const resolve=job.resolve;
      job.onToken=job.resolve=job.reject=null;
      if(type==='ready'){
        job.ready=true;
        report('模型已就緒',100);
      }
      resolve?.(answer);
    };
    report('初始化模型',91);
    check(job);
    worker.postMessage({type:'load',wasm:new Blob([wasmBytes],{type:'application/wasm'}),model:file.slice(...pin.weights)});
  }
  function wait(job) {
    job.timer=setTimeout(()=>fail(job,Error('本機推論逾時。請關閉其他分頁後再試。')),300000);
    return new Promise((resolve,reject)=>Object.assign(job,{resolve,reject}));
  }
  function load(file,{onProgress}={}){
    unload();
    const job=active={ready:false};
    const result=wait(job);
    start(file,job,onProgress).catch(error=>fail(job,error));
    return result;
  }
  async function generate({system,prompt},{onToken,onProgress}={}){
    const job=active;
    if(!job?.ready || job.reject)throw Error('模型尚未就緒。');
    if(typeof system!=='string'||typeof prompt!=='string'||!prompt.trim()||system.length+prompt.length>2500)
      throw Error('請縮短問題。');
    onProgress?.({phase:'根據原文生成回答',percent:0});
    check(job);
    job.onToken=onToken;
    const result=wait(job);
    try{ job.worker.postMessage({type:'generate',system,prompt}); }
    catch(error){ fail(job,error); }
    const output=await result;
    check(job);
    onProgress?.({phase:'回答完成',percent:100});
    return output;
  }
  addEventListener('pagehide',unload);
  globalThis.KnowledgeModel=Object.freeze({name,
    size:(pin.bytes/1048576).toFixed(1)+' MiB',url:pin.url,sha256:pin.sha256,
    get ready(){return !!active?.ready}, load,generate,unload});
})();
