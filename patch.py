import re,sys
p='apps/miniapp/src/App.tsx'
s=open(p).read()
orig=s

header='''<div className="topbar"><button className="pill" onClick={()=>setView("home")}>✕ Kapat</button><div className="logo"><i>🎁</i>Seven Gifts</div><button className="dots">⌄ ···</button></div>
      <header className="balrow">
        <div className="profile">
          {user?.avatar_url ? <img src={user.avatar_url}/> : <div className="ava">7</div>}
          <div><small>Your balance</small><div className="balance"><b>◆</b> {balance}</div></div>
        </div>
        <button className="deposit" onClick={()=>{setResult(null);setView("topup");loadTon();}}>▣ Deposit</button>
      </header>'''
s=re.sub(r'<header>.*?</header>',header,s,count=1,flags=re.S)

home='''{view==="home" && <>
      <div className="livewrap"><div className="livelabel">Live</div><div className="livetrack">
        {[["ring","12.4"],["gem","8.1"],["frog","50"],["peach","15"],["cap","25"],["ring","3.2"],["gem","21"],["frog","7.7"],["peach","9.9"],["cap","40"],["ring","12.4"],["gem","8.1"],["frog","50"],["peach","15"],["cap","25"],["ring","3.2"],["gem","21"],["frog","7.7"],["peach","9.9"],["cap","40"]].map(([im,v],i)=>
          <div className="drop" key={i}><img src={"/img/"+im+".webp"}/><small>◆ {v}</small></div>)}
      </div></div>
      <button className="banner" onClick={()=>{setRkMsg("");setView("rocket");}}>
        <img className="bg" src="/img/rocket.webp"/>
        <span className="mult" style={{right:"34%",top:18}}>x2.87</span>
        <span className="mult" style={{right:"8%",top:52,animationDelay:".5s"}}>x4.37</span>
        <span className="mult" style={{right:"28%",bottom:16,animationDelay:"1s"}}>x1.99</span>
        <div className="in"><span className="badge">🔥 HOT</span><h2>🚀 ROCKET</h2></div>
      </button>
      <button className="banner" onClick={()=>{setPvMsg("");setView("pvp");}}>
        <img className="bg" src="/img/pvp.webp"/><span className="snow"/><span className="embers"/>
        <div className="solo"><b>22.6%</b><small>SOLO</small></div>
        <div className="in"><span className="badge">❄️ VS 🔥</span><h2>⚔️ PVP HUB</h2></div>
      </button>
      <button className="banner" onClick={loadCases}>
        <img className="bg" src="/img/playhub.webp"/><span className="plinkoball"/>
        <div className="in"><span className="badge new">✦ NEW</span><h2>🎮 PLAY HUB</h2></div>
      </button>
      <div className="freeRow">
        <button className="freeCard" disabled={busy||!bonus?.available} onClick={claimBonus}>
          <img src="/img/ring.webp"/><span>FREE<b>24</b></span>
          <em>{bonus?.available?"Claim!":bonus?"Next "+new Date(bonus.next_at).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"}):"Daily"}</em>
        </button>
        <button className="freeCard" onClick={loadCases}>
          <img src="/img/frog.webp"/><span>FREE</span><em>Boxes →</em>
        </button>
      </div>
      {bonusMsg && <div className="hero">{bonusMsg}</div>}
      <section className="grid">
        {MODES.map(m => <button key={m} className="mode" onClick={()=>{ if(m==="Boxes") loadCases(); if(m==="Dice"){ setDiceRes(null); setView("dice"); } if(m==="Mines"){ setMines(null); setView("mines"); } if(m==="Upgrade") loadUpgrade(); if(m==="Plinko"){ setPlRes(null); setPlStep(-1); setView("plinko"); } if(m==="Spins") loadSpins(); if(m==="Crafts") loadCrafts(); if(m==="Rocket"){ setRkMsg(""); setView("rocket"); } if(m==="PvP"){ setPvMsg(""); setView("pvp"); } }}><span className="seven">7</span>{m}</button>)}
      </section>
      </>}'''
s=re.sub(r'\{view==="home" && <>.*?</>\}',home,s,count=1,flags=re.S)

nav='''<nav>
        <button className={view==="inventory"?"on":""} onClick={loadInv}><i>▣</i>Backpack</button>
        <button className={view==="friends"?"on":""} onClick={loadRef}><i>👥</i>Invite</button>
        <button className={view==="home"?"on":""} onClick={()=>setView("home")}><i>⌂</i>Home</button>
        <button className={view==="leaderboard"?"on":""} onClick={loadLb}><i>🏆</i>Leaderboard</button>
        <button className={view==="profile"?"on":""} onClick={loadProfile}><i>✦</i>Earn</button>
      </nav>'''
s=re.sub(r'<nav>.*?</nav>',nav,s,count=1,flags=re.S)

if s==orig: sys.exit('PATCH FAILED: nothing changed')
for needle in ['topbar','livetrack','banner','freeRow','Backpack']:
    if needle not in s: sys.exit('PATCH FAILED missing '+needle)
open(p,'w').write(s)
print('PATCH OK')
