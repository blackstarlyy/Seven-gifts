
import re,sys
p='apps/miniapp/src/App.tsx'; s=open(p).read(); orig=s
# emojis out
for e in ['🚀 ','⚔️ ','🎮 ','🔥 ','❄️ ','🔥','🎁']:
    s=s.replace(e,'')
s=s.replace('<i>🎁</i>','')
s=s.replace('className="banner" onClick={()=>{setRkMsg("")','className="banner rocketBanner" onClick={()=>{setRkMsg("")')
s=s.replace('<img className="bg" src="/img/rocket.webp"/>','<img className="bg" src="/img/rocket.webp"/><span className="stars"/><span className="flame"/>')
# pvp cards replace solo box
s=re.sub(r'<div className="solo">.*?</div>',
 '<div className="pvpCards"><div className="soloCard"><div className="avatars"><img src="/img/cap.webp"/><img className="main" src="/img/frog.webp"/><img src="/img/peach.webp"/></div><b>22.6%</b><small>SOLO</small></div><div className="teamCard"><div className="vsTxt">VS</div><b>Team Battle</b><small>TEAM</small></div></div>',s,count=1,flags=re.S)
# play hub mini cards
s=s.replace('<span className="plinkoball"/>',
 '<div className="playCards"><div className="mini up"><div className="wheel"/><small>Upgrade</small></div><div className="mini pl"><div className="pegs"/><span className="ball2"/><small>Plinko</small></div><div className="mini mi"><div className="mgrid"><i/><i/><i/><i/><i/><i/><i/><i/><i/></div><small>Mines</small></div></div>')
# mode tiles: image + label instead of 7
s=s.replace('<span className="seven">7</span>{m}',
 '<img src={"/img/"+({Boxes:"ring",Rocket:"rocket",PvP:"pvp",Upgrade:"gem",Mines:"cap",Spins:"peach",Plinko:"playhub",Dice:"frog",Crafts:"gem"} as any)[m]+".webp"}/><span className="lbl">{m}</span>')
if s==orig: sys.exit('PATCH2 FAILED')
open(p,'w').write(s)
css=open('apps/miniapp/src/index.css').read()
add=open('/tmp/v3/append.css').read()
if '/* v2 */' not in css:
    open('apps/miniapp/src/index.css','w').write(css+add)
print('PATCH2 OK')
