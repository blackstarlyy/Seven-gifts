
import re
p='apps/miniapp/src/App.tsx'; s=open(p).read()
# strip emojis everywhere (keep ◆ ✕ ⌂ ▣ ✦ arrows)
s=re.sub(r'[\U0001F000-\U0001FAFF☀-➿️]','',s)
s=re.sub(r'  +',' ',s)
open(p,'w').write(s)
css=open('apps/miniapp/src/index.css').read(); add=open('/tmp/v3/append3.css').read()
if '/* v3' not in css: open('apps/miniapp/src/index.css','w').write(css+add)
print('PATCH3 OK')
