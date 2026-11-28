# Falla si una dependencia fijada (==) en requirements.txt no coincide con requirements.lock.txt.
# Uso: python scripts/verificar_lock.py backend/requirements.txt backend/requirements.lock.txt
import re,sys
def norm(n): return re.sub(r'[-_.]+','-',n).lower()
req={}
for l in open(sys.argv[1]):
    l=l.split('#')[0].strip()
    m=re.match(r'^([A-Za-z0-9_.-]+)==(\S+)$',l)
    if m: req[norm(m[1])]=m[2]
lock={}
for l in open(sys.argv[2]):
    m=re.match(r'^([A-Za-z0-9_.-]+)==(\S+) \\$',l)
    if m: lock[norm(m[1])]=m[2]
bad=[(k,v,lock.get(k)) for k,v in req.items() if lock.get(k)!=v]
print("directas:",len(req),"lock:",len(lock),"discrepancias:",bad)
sys.exit(1 if bad else 0)
