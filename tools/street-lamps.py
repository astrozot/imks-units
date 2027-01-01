"""How street lamps stand along the streets, where OpenStreetMap has them: the
numbers in js/nightlights.js LAMPS and ONE_ROW.

python tools/street-lamps.py <directory>   keeps the downloads there

Three kilometres square of 13 cities with many lamps mapped, read from
Overpass one after another. A lamp belongs to the nearest street within 14 m
(a path: 6 m). Streets count with three lamps or more and at least one per 90 m:
the others are unlit or not mapped, which the map does not tell apart.
Data: OpenStreetMap contributors, ODbL.
"""
import collections, json, math, pathlib, statistics as st, sys, time, urllib.parse, urllib.request
D = pathlib.Path(sys.argv[1])
CITIES = dict(Grenoble=(45.187,5.727),Krakow=(50.061,19.937),Trento=(46.067,11.121),Berlin=(52.50,13.42),Madrid=(40.418,-3.70),Lyon=(45.757,4.84),Karlsruhe=(49.009,8.404),Ljubljana=(46.051,14.506),Dresden=(51.05,13.74),Rennes=(48.112,-1.68),Annecy=(45.90,6.125),Praha=(50.083,14.43),Bolzano=(46.497,11.345))
def elements(n):
    f = D / f'{n}.json'
    if not f.exists():
        a, o = CITIES[n]; dy = 1500/110574; dx = dy/math.cos(math.radians(a)); b = f'({a-dy:.5f},{o-dx:.5f},{a+dy:.5f},{o+dx:.5f})'
        q = f'[out:json][timeout:60];node[highway=street_lamp]{b};out;way[highway~"^(trunk|primary|secondary|tertiary|unclassified|residential|living_street|road|service|pedestrian|footway|cycleway|path)$"]{b};out tags geom;'
        f.write_bytes(urllib.request.urlopen(urllib.request.Request('https://overpass-api.de/api/interpreter', urllib.parse.urlencode({'data': q}).encode(), {'User-Agent': 'lamp-spacing-study'}), timeout=90).read()); time.sleep(3)
    return json.loads(f.read_text())['elements']
CL={'trunk':'trunk','primary':'primary','secondary':'secondary','tertiary':'tertiary','unclassified':'minor','residential':'minor','living_street':'minor','road':'minor','service':'service','pedestrian':'pedestrian','footway':'foot','path':'foot','cycleway':'foot'}
tot=collections.defaultdict(list); hs=collections.defaultdict(list); side=collections.defaultdict(list); alt=collections.defaultdict(lambda:[0,0]);types=collections.defaultdict(collections.Counter)
for n in CITIES:
    E=elements(n); L=[e for e in E if e['type']=='node' and e.get('tags',{}).get('highway')=='street_lamp']; W=[e for e in E if e['type']=='way' and e.get('geometry')]
    a0=L[0]['lat']; o0=L[0]['lon']; kx=111320*math.cos(math.radians(a0)); xy=lambda p:((p['lon']-o0)*kx,(p['lat']-a0)*110574)
    grid=collections.defaultdict(list); ways=[]
    for w in W:
        t=w['tags']
        if t.get('tunnel') in('yes','building_passage') or t.get('area')=='yes' or t.get('service') in('parking_aisle','driveway'): continue
        P=[xy(p) for p in w['geometry']]; c=CL[t['highway']]; i=len(ways); s=0; 
        for k in range(len(P)-1):
            (x,y),(u,v)=P[k],P[k+1]; l=math.hypot(u-x,v-y)
            m=max(1,int(l/20))
            for q in {(int((x+(u-x)*r/m)//40),int((y+(v-y)*r/m)//40)) for r in range(m+1)}: grid[q].append((i,k,x,y,u,v,l,s))
            s+=l
        ways.append(dict(c=c,len=s,name=t.get('name'),lamps=[],lit=t.get('lit')))
    for e in L:
        x,y=xy(e); best=None; foot=None
        for i in range(-1,2):
            for j in range(-1,2):
                for (w,k,a,b,u,v,l,s) in grid.get((int(x//40)+i,int(y//40)+j),()):
                    if l<.01: continue
                    t=max(0,min(1,((x-a)*(u-a)+(y-b)*(v-b))/l/l)); d=math.hypot(a+t*(u-a)-x,b+t*(v-b)-y); cr=((u-a)*(y-b)-(v-b)*(x-a))/l
                    r=(d,w,s+t*l,cr)
                    if ways[w]['c']=='foot': foot=min(foot or r,r)
                    else: best=min(best or r,r)
        c=best if best and best[0]<14 else foot if foot and foot[0]<6 else None
        if not c: continue
        w=ways[c[1]]; w['lamps'].append((c[2],c[3])); T=e['tags']; side[w['c']].append(c[0]); 
        try: hs[w['c']].append(float(T['height'].replace('m','').strip()))
        except Exception: pass
        types[n][T.get('lamp_type') or T.get('light:method') or T.get('light_source') or '-']+=1; 
        if T.get('light:colour'): types[n]['colour '+T['light:colour']]+=1
    G=collections.defaultdict(lambda:[0,[],[]])
    for i,w in enumerate(ways):
        g=G[(w['c'],w['name'] or i)]; g[0]+=w['len']; g[1].append(w)
    out={}
    for c in 'trunk primary secondary tertiary minor service pedestrian foot'.split():
        ln=cnt=all_=0; gaps=[]
        for (cc,_),(l,ws,_) in G.items():
            if cc!=c: continue
            all_+=l; N=sum(len(w['lamps']) for w in ws)
            if N>=3 and l/N<90:
                ln+=l; cnt+=N
                for w in ws:
                    q=sorted(w['lamps']); 
                    for (p,a),(r,b) in zip(q,q[1:]):
                        if r-p>4: gaps.append(r-p); alt[c][(a>0)==(b>0)]+=1
        if cnt>=40: out[c]=(ln/cnt,cnt,st.median(gaps) if gaps else 0,ln/all_); tot[c].append((n,ln/cnt,cnt,st.median(gaps) if gaps else 0))
    print(n,len(L),' '.join(f'{c}:{v[0]:.0f}m/{v[2]:.0f}gap n{v[1]} {v[3]:.0%}' for c,v in out.items()))
print()
for c,v in tot.items():
    d=sorted(x[1] for x in v); g=sorted(x[3] for x in v)
    print(c,'cities',len(v),'length per lamp: median %.0f'%st.median(d),'range %.0f–%.0f'%(d[0],d[-1]),'| gap median %.0f'%st.median(g),'| off centreline %.1f m'%st.median(side[c]),'| height',f'{st.median(hs[c]):.1f} (n{len(hs[c])})' if hs[c] else '-','| same side %.0f%%'%(100*alt[c][1]/max(1,sum(alt[c]))))
for n,c in types.items(): print(n,c.most_common(8))
print('quartiles off centreline'); 
for c,v in side.items(): v.sort(); print(c,[round(v[int(len(v)*q)],1) for q in(.1,.25,.5,.75,.9)],len(v))
