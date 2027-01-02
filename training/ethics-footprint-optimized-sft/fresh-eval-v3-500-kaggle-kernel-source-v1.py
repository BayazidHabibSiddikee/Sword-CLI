import datetime, hashlib, json, os, pathlib, subprocess, tempfile, threading, time, urllib.request

OUT = pathlib.Path('/kaggle/working')
OUT.mkdir(exist_ok=True)
INPUT = pathlib.Path('/kaggle/input/datasets/bayazidhs/swordcli-v7-inference-assets-20270102')
BASE = INPUT / 'qwen2.5-1.5b-instruct-q4_k_m.gguf'
ADAPTER = INPUT / 'ethics-footprint-v7-lora.gguf'
TEMPLATE = INPUT / 'chat_template.jinja'
EXPECTED = {
    BASE.name: '6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e',
    ADAPTER.name: '1c7fbe3fdfbe2fc6983475a885b4da3bf73a9db8217ba3bd8d4e1332432624c4',
    TEMPLATE.name: 'cd8e9439f0570856fd70470bf8889ebd8b5d1107207f67a5efb46e342330527f',
}

def run(cmd, **kwargs):
    print('$', ' '.join(map(str, cmd)), flush=True)
    return subprocess.run(cmd, check=True, text=True, **kwargs)

def sha(path):
    h=hashlib.sha256()
    with path.open('rb') as f:
        for chunk in iter(lambda:f.read(1024*1024), b''): h.update(chunk)
    return h.hexdigest()

for p in (BASE, ADAPTER, TEMPLATE):
    if not p.is_file() or sha(p) != EXPECTED[p.name]:
        raise RuntimeError(f'Pinned input hash mismatch: {p.name}')

nvidia = subprocess.run(['nvidia-smi','--query-gpu=name,memory.total,memory.used,driver_version','--format=csv,noheader,nounits'], check=True, capture_output=True, text=True).stdout.strip()
if not nvidia:
    raise RuntimeError('No visible NVIDIA GPU; refusing to report a GPU validation')
work = pathlib.Path(tempfile.mkdtemp(prefix='swordcli-v7-paired-'))
llama = work/'llama.cpp'
repo = work/'Sword-CLI'
llama_ref = 'a08d6ab729313aececdd998b2c803edce9600b87'
repo_ref = 'a8d838cf49354a34581b27288e039004612c225f'
run(['git','clone','https://github.com/ggml-org/llama.cpp.git',str(llama)], stdout=subprocess.DEVNULL)
run(['git','-C',str(llama),'checkout','--detach',llama_ref], stdout=subprocess.DEVNULL)
run(['cmake','-S',str(llama),'-B',str(llama/'build'),'-DGGML_CUDA=ON','-DGGML_CUDA_NO_VMM=ON','-DCMAKE_CUDA_ARCHITECTURES=75;89','-DLLAMA_BUILD_SERVER=ON','-DLLAMA_BUILD_TESTS=OFF','-DLLAMA_BUILD_EXAMPLES=OFF','-DCMAKE_BUILD_TYPE=Release'], stdout=subprocess.DEVNULL)
run(['cmake','--build',str(llama/'build'),'--target','llama-server','-j','2'], stdout=subprocess.DEVNULL)
server=llama/'build/bin/llama-server'
if not server.exists(): raise RuntimeError('llama-server build output missing')
run(['git','clone','https://github.com/BayazidHabibSiddikee/Sword-CLI.git',str(repo)], stdout=subprocess.DEVNULL)
run(['git','-C',str(repo),'checkout','--detach',repo_ref], stdout=subprocess.DEVNULL)
run(['npm','ci','--prefix',str(repo)], stdout=subprocess.DEVNULL)

port=8787
log=(work/'llama-server.log').open('w')
proc=subprocess.Popen([str(server),'--model',str(BASE),'--lora',str(ADAPTER),'--lora-init-without-apply','--n-gpu-layers','99','--host','127.0.0.1','--port',str(port),'--alias','ethics-footprint-v7','--jinja','--chat-template-file',str(TEMPLATE),'--ctx-size','16384','--temp','0','--seed','0','--api-key','local'],stdout=log,stderr=subprocess.STDOUT)
base_url=f'http://127.0.0.1:{port}/v1'
control=f'http://127.0.0.1:{port}'
for _ in range(600):
    if proc.poll() is not None:
        raise RuntimeError('llama-server exited during startup; see /tmp server log')
    try:
        with urllib.request.urlopen(control+'/health',timeout=2) as r:
            if r.status == 200: break
    except Exception: pass
    time.sleep(1)
else:
    raise RuntimeError('llama-server health check timed out')

samples=[]
stop=threading.Event()
def sample_vram():
    while not stop.wait(1):
        try:
            q=subprocess.run(['nvidia-smi','--query-compute-apps=pid,used_memory','--format=csv,noheader,nounits'],capture_output=True,text=True,timeout=5,check=True)
            matches=[]
            for line in q.stdout.splitlines():
                parts=[x.strip() for x in line.split(',',1)]
                if len(parts)==2 and parts[0].isdigit() and int(parts[0])==proc.pid:
                    val=parts[1].split()[0]
                    if val.isdigit(): matches.append(int(val))
            if matches: samples.append({'elapsed_seconds':round(time.monotonic()-started,1),'server_vram_mib':max(matches)})
        except Exception: pass
started=time.monotonic()
thread=threading.Thread(target=sample_vram,daemon=True); thread.start()
try:
    adapters=json.load(urllib.request.urlopen(urllib.request.Request(control+'/lora-adapters',headers={'Authorization':'Bearer local'}),timeout=20))
    if not isinstance(adapters,list) or len(adapters)!=1: raise RuntimeError(f'Expected one loaded V7 adapter, found {len(adapters) if isinstance(adapters,list) else "invalid"}')
    aid=adapters[0].get('id')
    if isinstance(aid,bool) or not isinstance(aid,int): raise RuntimeError('Loaded adapter has no numeric ID')
    version=subprocess.run([str(server),'--version'],capture_output=True,text=True).stdout.strip()
    output=OUT/'swordcli-v7-gpu-paired-eval.json'
    run(['python3',str(repo/'scripts/evaluate-ethics-footprint-fresh-inference.py'),'--base-url',base_url,'--v7-url',base_url,'--lora-control-url',control,'--lora-id',str(aid),'--base-gguf',str(BASE),'--adapter-gguf',str(ADAPTER),'--server-version',version,'--base-pid',str(proc.pid),'--v7-pid',str(proc.pid),'--max-tokens','96','--tool-choice','auto','--api-key','local','--output',str(output)],cwd=repo)
finally:
    stop.set(); thread.join(timeout=3)
    proc.terminate()
    try: proc.wait(timeout=30)
    except subprocess.TimeoutExpired: proc.kill(); proc.wait()
    log.close()

result=json.loads((OUT/'swordcli-v7-gpu-paired-eval.json').read_text())
summary={'captured_at_utc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'purpose':'inference-only paired base-vs-V7 validation; no training','repo_commit':repo_ref,'llama_cpp_commit':llama_ref,'gpu':nvidia,'server_pid':proc.pid,'server_vram_samples':len(samples),'peak_observed_server_vram_mib':max((x['server_vram_mib'] for x in samples),default=None),'vram_sampling_interval_seconds':1,'inputs_sha256':{p.name:sha(p) for p in (BASE,ADAPTER,TEMPLATE)},'evaluation_sha256':result.get('evaluation_sha256'),'case_count':result.get('evaluation_cases'),'base':{k:result.get('base',{}).get(k) for k in ('overall','scores','tool_metrics','latency_seconds','tokens','runtime_memory')},'v7':{k:result.get('v7',{}).get(k) for k in ('overall','scores','tool_metrics','latency_seconds','tokens','runtime_memory')},'paired_artifacts':result.get('model_pairing',{}).get('runtime_artifacts',{})}
(OUT/'swordcli-v7-gpu-environment.json').write_text(json.dumps(summary,indent=2)+'\n')
print(json.dumps(summary,indent=2),flush=True)
