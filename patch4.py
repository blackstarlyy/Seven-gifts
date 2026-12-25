import re,sys
p='apps/miniapp/src/App.tsx'; s=open(p).read(); orig=s
s=s.replace('useEffect(()=>{ if(phase==="ready") loadBonus(); },[phase,view]);',
 'useEffect(()=>{ if(phase==="ready"){ loadBonus(); if(!cases.length) fetch(API+"/cases").then(r=>r.json()).then(d=>setCases(d.cases??[])).catch(()=>{}); } },[phase,view]);')
home_cases = """<div className="secTitle"><h3>BOXES</h3><span>{cases.length} cases</span></div>
      <section className="caseGrid">
        {cases.map((c:any,ci:number)=>{ const top=[...c.items].sort((a:any,b:any)=>Number(b.floor_price_nano)-Number(a.floor_price_nano)).slice(0,3); return (
        <button key={c.id} className="caseCard" style={{animationDelay:(ci%8*0.05)+"s"}} onClick={()=>{setResult(null);setView("boxes");window.scrollTo(0,0);}}>
          <div className="caseCover" style={{background:"radial-gradient(circle at 50% 30%, hsl("+((ci*47)%360)+" 85% 45%), hsl("+((ci*47+40)%360)+" 80% 16%) 75%)"}}>
            {top[1] && <img src={top[1].image_url}/>}
            {top[0] && <img className="main" src={top[0].image_url}/>}
            {top[2] && <img src={top[2].image_url}/>}
          </div>
          <div className="caseInfo"><b>{c.name}</b><span>{Number(c.price_nano)/1e9} GRAM</span><small>{c.items.length} gifts inside</small></div>
        </button>);})}
      </section>
      <div className="secTitle"><h3>GAMES</h3></div>
      <section className="grid">"""
s=re.sub(r'<section className="grid">', lambda m: home_cases, s, count=1)
if s==orig or 'caseGrid' not in s: sys.exit('PATCH4 FAILED')
open(p,'w').write(s)
css=open('apps/miniapp/src/index.css').read(); add=open('/tmp/v4/append4.css').read()
if '/* v4' not in css: open('apps/miniapp/src/index.css','w').write(css+add)
print('PATCH4 OK')
