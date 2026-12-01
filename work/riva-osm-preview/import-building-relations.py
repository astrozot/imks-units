"""Merge OSM building multipolygons from an existing small-area XML extract.
Usage: python3 import-building-relations.py INPUT.osm OUTPUT.json
Incomplete rings are rejected, never closed with invented edges.
"""
import json,sys,xml.etree.ElementTree as ET
from pathlib import Path
r=ET.parse(sys.argv[1]).getroot();out=Path(sys.argv[2]);data=json.loads(out.read_text())
nodes={n.get('id'):{'lat':float(n.get('lat')),'lon':float(n.get('lon'))} for n in r.findall('node')}
ways={w.get('id'):[n.get('ref') for n in w.findall('nd')] for w in r.findall('way')}
def stitch(chains):
 pending=[list(c) for c in chains];rings=[]
 while pending:
  ring=pending.pop(0)
  while ring[0]!=ring[-1]:
   for i,c in enumerate(pending):
    if ring[-1]==c[0]:ring+=c[1:];break
    if ring[-1]==c[-1]:ring+=c[-2::-1];break
    if ring[0]==c[-1]:ring=c[:-1]+ring;break
    if ring[0]==c[0]:ring=c[:0:-1]+ring;break
   else:raise ValueError('Incomplete building ring')
   pending.pop(i)
  if len(ring)<4:raise ValueError('Degenerate ring')
  rings.append([nodes[n] for n in ring])
 return rings
def inside(p,ring):
 hit=False
 for a,b in zip(ring,ring[1:]):
  if (a['lat']>p['lat'])!=(b['lat']>p['lat']) and p['lon']<(b['lon']-a['lon'])*(p['lat']-a['lat'])/(b['lat']-a['lat'])+a['lon']:hit=not hit
 return hit
entries=[];members=set()
for rel in r.findall('relation'):
 tags={t.get('k'):t.get('v') for t in rel.findall('tag')}
 if tags.get('type')!='multipolygon' or not ('building' in tags or 'building:part' in tags):continue
 ms=[m for m in rel.findall('member') if m.get('type')=='way']
 outer=stitch([ways[m.get('ref')] for m in ms if m.get('role') in ('outer','')]);inner=stitch([ways[m.get('ref')] for m in ms if m.get('role')=='inner'])
 for i,ring in enumerate(outer):
  entries.append({'id':rel.get('id'),'type':'relation','component':i,'tags':tags,'geometry':ring,'holes':[h for h in inner if inside(h[0],ring)]})
 members.update(m.get('ref') for m in ms if m.get('role') in ('outer',''))
data['elements']=[e for e in data['elements'] if e['type']!='relation' and not(e['type']=='way' and e['id'] in members)]+entries
out.write_text(json.dumps(data));print(f'Imported {len(entries)} building components from relations')
