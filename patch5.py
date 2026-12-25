import re,sys
p='apps/miniapp/src/App.tsx'; s=open(p).read(); orig=s
# hub state
s=s.replace('const [cases, setCases] = useState<any[]>([]);',
 'const [cases, setCases] = useState<any[]>([]); const [hub,setHub]=useState(false);',1)
# Play Hub banner opens sheet (only the banner with playhub bg)
s=s.replace('<button className="banner" onClick={loadCases}>\n <img className="bg" src="/img/playhub.webp"/>',
 '<button className="banner" onClick={()=>setHub(true)}>\n <img className="bg" src="/img/playhub.webp"/>')
# GAMES section becomes hub sheet
s=s.replace('<div className="secTitle"><h3>GAMES</h3></div>',
 '{hub && <div className="hubSheet"><button className="hubClose" onClick={()=>setHub(false)}>✕</button><h3>PLAY HUB</h3>')
s=re.sub(r'(\{MODES\.map\(.*?)(</section>)', r'\1</section></div>}', s, count=1, flags=re.S)
# mode click closes sheet
s=s.replace('onClick={()=>{ if(m==="Boxes")','onClick={()=>{ setHub(false); if(m==="Boxes")',1)
# rocket chips near rocket
s=s.replace('style={{right:"8%",top:52','style={{right:"36%",top:16')
s=s.replace('style={{right:"28%",bottom:16','style={{right:"54%",bottom:14')
if s==orig or 'hubSheet' not in s or 'setHub(true)' not in s: sys.exit('PATCH5 FAILED')
open(p,'w').write(s)
css=open('apps/miniapp/src/index.css').read(); add=open('/tmp/v5/append5.css').read()
if '/* v5' not in css: open('apps/miniapp/src/index.css','w').write(css+add)
print('PATCH5 OK')
