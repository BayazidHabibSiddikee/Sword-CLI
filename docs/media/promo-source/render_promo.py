import json, subprocess, wave
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
WORK = Path(__file__).resolve().parent
OUT = ROOT / 'docs/media/swordcli-promo.mp4'
clips = [
    ('Engineering and defensive security, together in one command line.', 'engineering, security, one command line'),
    ('Meet SwordCLI: a local-first AI workspace with built-in tools, focused skills, shared sessions, and approval gates.', 'local-first AI workspace'),
    ('Build through practical workflows for embedded systems, robotics, electronics, and control.', 'build, test, make'),
    ('Review your environment with a searchable Kali command inventory and scoped, authorized security workflows.', 'secure what you own'),
    ('Choose engineering, defensive security, or both. Start building with SwordCLI today.', 'one CLI, your workflow'),
]

narration_files=[]
for i,(spoken,_) in enumerate(clips, 1):
    p=WORK/f'voice-{i}.wav'
    subprocess.run(['espeak-ng','-v','en-us+m3','-s','148','-p','42','-a','175','-w',str(p),spoken],check=True)
    narration_files.append(p)

# Concatenate PCM clips with short, intentional breaths between scenes.
voice=WORK/'narration.wav'
with wave.open(str(narration_files[0]),'rb') as first:
    params=first.getparams()
with wave.open(str(voice),'wb') as out:
    out.setparams(params)
    silence=b'\0' * int(params.framerate * 0.32) * params.nchannels * params.sampwidth
    for i,p in enumerate(narration_files):
        with wave.open(str(p),'rb') as clip:
            if (clip.getnchannels(), clip.getsampwidth(), clip.getframerate()) != (params.nchannels, params.sampwidth, params.framerate):
                raise RuntimeError(f'Unexpected narration format: {p}')
            out.writeframes(clip.readframes(clip.getnframes()))
        if i < len(narration_files)-1: out.writeframes(silence)

def duration(p):
    return float(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0',str(p)]))

scenes=[]; words=[]; start=0.0
for i,((spoken,caption),p) in enumerate(zip(clips,narration_files)):
    d=duration(p); scene_dur=d+0.32 if i<len(clips)-1 else d
    # Captions are word-timed to the generated narration at an approximate spoken cadence.
    token_list=spoken.split()
    usable=max(0.9,d-0.2)
    for j,token in enumerate(token_list):
        a=start+0.12+usable*j/len(token_list)
        b=start+0.12+usable*(j+0.88)/len(token_list)
        words.append({'w':token,'s':round(a,3),'e':round(min(start+d,b),3)})
    if i==0:
        items=[
          {'type':'text','at':0.1,'dur':0.8,'x':960,'y':195,'size':76,'anchor':'middle','text':'ONE COMMAND LINE'},
          {'type':'stickman','at':0.5,'dur':0.6,'x':480,'y':780,'h':360,'pose':'point','facing':'right','emo':'happy','ambient':'sway'},
          {'type':'terminal','at':0.6,'dur':1.2,'x':760,'y':380,'w':800,'h':370,'lines':['$ sword --mode engineering','$ sword --mode defensive','$ sword --mode combined'],'size':32,'ambient':'pulse'},
          {'type':'ellipse','at':d-0.7,'dur':0.5,'cx':1160,'cy':575,'rx':470,'ry':260,'color':'#36e6b4','width':7},
        ]
    elif i==1:
        items=[
          {'type':'text','at':0.1,'dur':0.7,'x':960,'y':140,'size':68,'anchor':'middle','text':'SWORDCLI'},
          {'type':'rect','at':0.4,'dur':0.7,'x':220,'y':260,'w':1480,'h':465,'fill':'#14263b'},
          {'type':'terminal','at':0.6,'dur':1.4,'x':300,'y':300,'w':1320,'h':360,'lines':['models  /  tools  /  skills','sessions  /  approvals  /  workflows','your terminal. your choices.'],'size':38},
          {'type':'flow','at':1.2,'dur':1.1,'d':'M300 760 C 600 820 1200 700 1620 770','count':8,'color':'#ffb44d','speed':0.7},
        ]
    elif i==2:
        items=[
          {'type':'text','at':0.1,'dur':0.7,'x':960,'y':145,'size':62,'anchor':'middle','text':'ENGINEERING, IN MOTION'},
          {'type':'card','at':0.3,'dur':0.8,'x':120,'y':300,'w':500,'h':360,'title':'EMBEDDED','lines':['Firmware','Sensors','Interfaces'],'size':32,'ambient':'bob','color':'#52b8ff'},
          {'type':'card','at':0.7,'dur':0.8,'x':710,'y':300,'w':500,'h':360,'title':'ROBOTICS','lines':['Kinematics','Control','Simulation'],'size':32,'ambient':'pulse','color':'#36e6b4'},
          {'type':'card','at':1.1,'dur':0.8,'x':1300,'y':300,'w':500,'h':360,'title':'ELECTRONICS','lines':['Circuit design','Power','Calculation'],'size':32,'ambient':'wiggle','color':'#ffb44d'},
          {'type':'arrow','at':d-1.0,'dur':0.55,'x1':360,'y1':760,'x2':1550,'y2':760,'color':'#52b8ff','width':8},
        ]
    elif i==3:
        items=[
          {'type':'text','at':0.1,'dur':0.7,'x':960,'y':145,'size':58,'anchor':'middle','text':'DEFEND WITH CONTEXT'},
          {'type':'terminal','at':0.4,'dur':1.3,'x':160,'y':280,'w':920,'h':450,'lines':['Kali tool inventory','Search packages and commands','Map findings to safe next steps'],'size':31},
          {'type':'card','at':0.8,'dur':0.8,'x':1180,'y':305,'w':570,'h':360,'title':'AUTHORIZED SCOPE','lines':['Owned environment','Clear boundaries','Evidence + review'],'size':31,'color':'#36e6b4'},
          {'type':'check','at':d-0.85,'dur':0.55,'x':1450,'y':760,'size':78,'color':'#36e6b4','width':9},
          {'type':'flow','at':1.3,'dur':1.0,'d':'M180 800 C 500 730 780 870 1080 800 S 1500 750 1750 820','count':9,'color':'#52b8ff','speed':0.55},
        ]
    else:
        items=[
          {'type':'text','at':0.1,'dur':0.7,'x':960,'y':150,'size':70,'anchor':'middle','text':'ONE CLI. YOUR WORKFLOW.'},
          {'type':'card','at':0.4,'dur':0.7,'x':140,'y':320,'w':500,'h':290,'title':'ENGINEERING','lines':['Design • build • learn'],'size':31,'color':'#52b8ff','textColor':'#f3f6ff','ambient':'pulse'},
          {'type':'card','at':0.8,'dur':0.7,'x':710,'y':320,'w':500,'h':290,'title':'DEFENSIVE SECURITY','lines':['Review • protect • report'],'size':31,'color':'#36e6b4','textColor':'#f3f6ff','ambient':'pulse'},
          {'type':'card','at':1.2,'dur':0.7,'x':1300,'y':320,'w':500,'h':290,'title':'COMBINED','lines':['Choose what you need'],'size':31,'color':'#ffb44d','textColor':'#f3f6ff','ambient':'pulse'},
          {'type':'text','at':d-2.0,'dur':0.8,'x':960,'y':790,'size':52,'anchor':'middle','text':'BUILD WITH SWORDCLI'},
          {'type':'ellipse','at':d-1.2,'dur':0.55,'cx':960,'cy':765,'rx':620,'ry':95,'color':'#36e6b4','width':7},
        ]
    for item in items:
        if item['type']=='text': item['color']='#f3f6ff'
        if item['type']=='card': item.setdefault('textColor','#f3f6ff')
    sc={'start':round(start,3),'dur':round(scene_dur,3),'items':items,
        'camera':[{'t':0,'x':960,'y':540,'z':1},{'t':round(scene_dur,3),'x':960+(35 if i%2==0 else -35),'y':525,'z':1.045}]}
    scenes.append(sc); start+=scene_dur
spec={'paper':'#07111e','words':words,'scenes':scenes}
spec_path=WORK/'swordcli-promo-spec.json'
spec_path.write_text(json.dumps(spec,indent=2)+'\n')
OUT.parent.mkdir(parents=True,exist_ok=True)
subprocess.run(['python3','/home/bayazid/.agents/skills/hybrid-video-director/scripts/render.py',str(spec_path),'-o',str(OUT),'--audio',str(voice),'--fps','24','--workers','4'],check=True)
print(f'Wrote {OUT} ({start:.1f}s)')
