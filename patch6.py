import re,sys
p='apps/miniapp/src/App.tsx'; s=open(p).read(); orig=s
# tick
s=s.replace('const [hub,setHub]=useState(false);',
 'const [hub,setHub]=useState(false); const [tick,setTick]=useState(0); useEffect(()=>{const t=setInterval(()=>setTick(x=>x+1),850);return ()=>clearInterval(t);},[]);',1)
# live: real gifts
s=re.sub(r'\{\[\["ring".*?\]\]\.map\(\(\[im,v\],i\)=>\s*<div className="drop" key=\{i\}><img src=\{"/img/"\+im\+"\.webp"\}/><small>◆ \{v\}</small></div>\)\}',
 '{[...cases.flatMap((c:any)=>c.items)].sort((a:any,b:any)=>Number(b.floor_price_nano)-Number(a.floor_price_nano)).filter((v:any,i:number,a:any[])=>a.findIndex(x=>x.gift_id===v.gift_id)===i).slice(0,10).concat([...cases.flatMap((c:any)=>c.items)].sort((a:any,b:any)=>Number(b.floor_price_nano)-Number(a.floor_price_nano)).filter((v:any,i:number,a:any[])=>a.findIndex(x=>x.gift_id===v.gift_id)===i).slice(0,10)).map((g:any,i:number)=><div className="drop" key={i}><img src={g.image_url}/><small>◆ {Number(g.floor_price_nano)/1e9}</small></div>)}',
 s,count=1,flags=re.S)
# rocket scene
s=re.sub(r'<button className="banner rocketBanner".*?</button>',
 '''<button className="banner rocketScene" onClick={()=>{setRkMsg("");setView("rocket");}}>
 <span className="stars"/><span className="trail"/><img className="rocketImg" src="/img/rocket.png"/>
 <span className="chip" style={{right:"34%",top:14}}>x{(1+((tick*137)%720)/100).toFixed(2)}</span>
 <span className="chip" style={{right:"8%",top:44,animationDelay:".6s"}}>x{(1+((tick*89+210)%540)/100).toFixed(2)}</span>
 <span className="chip" style={{right:"40%",bottom:12,animationDelay:"1.1s"}}>x{(1+((tick*53+90)%260)/100).toFixed(2)}</span>
 <div className="in"><span className="badge">HOT</span><h2>ROCKET</h2></div>
 </button>''',s,count=1,flags=re.S)
# pvp scene
s=re.sub(r'<button className="banner" onClick=\{\(\)=>\{setPvMsg\(""\);setView\("pvp"\);\}\}>.*?</button>',
 '''<button className="banner pvpScene" onClick={()=>{setPvMsg("");setView("pvp");}}>
 <span className="snow"/><span className="embers"/>
 <div className="pvpCards"><div className="soloCard"><div className="avatars">{[0,1,2].map(k=>{const items=cases.flatMap((c:any)=>c.items);const g=items.length?items[(tick+k*7)%items.length]:null;return g?<img key={k} className={k===1?"main":""} src={g.image_url}/>:null;})}</div><b>{(8+((tick*37)%290)/10).toFixed(1)}%</b><small>SOLO</small></div><div className="teamCard"><div className="vsTxt">VS</div><b>Ice vs Fire</b><small>TEAM</small></div></div>
 <div className="in"><span className="badge">VS</span><h2>PVP HUB</h2></div>
 </button>''',s,count=1,flags=re.S)
# play scene: keep cards, change class + upgrade pct
s=s.replace('<button className="banner" onClick={()=>setHub(true)}>','<button className="banner playScene" onClick={()=>setHub(true)}>',1)
if s==orig or 'rocketScene' not in s or 'pvpScene' not in s: sys.exit('PATCH6 FAILED')
open(p,'w').write(s)
css=open('apps/miniapp/src/index.css').read(); add=open('/tmp/v6/append6.css').read()
if '/* v6' not in css: open('apps/miniapp/src/index.css','w').write(css+add)
print('PATCH6 OK')
