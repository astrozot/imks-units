"""Extract mapped surface polygons from OSM XML; requires shapely.
Usage: python3 import-surfaces.py SMALL_AREA.osm LAKE_FULL.osm OUTPUT.json
"""
import sys,json,xml.etree.ElementTree as E
from pathlib import Path
sys.path.insert(0,'/tmp/riva-preview-deps')
from shapely.geometry import Polygon,LineString,box
from shapely.ops import unary_union
LAT,LON=45.88495,10.84195;XS,YS=77491.,111195.
def xy(p):return ((p['lon']-LON)*XS,(p['lat']-LAT)*YS)
def ll(p):return {'lon':p[0]/XS+LON,'lat':p[1]/YS+LAT}
def document(file):
 r=E.parse(file).getroot();ns={e.get('id'):{'lat':float(e.get('lat')),'lon':float(e.get('lon'))} for e in r.findall('node')};ws={e.get('id'):e for e in r.findall('way')};return r,ns,ws
def tags(e):return {x.get('k'):x.get('v') for x in e.findall('tag')}
def assemble(chains):
 pending=[list(c) for c in chains];rings=[]
 while pending:
  ring=pending.pop(0)
  while ring[0]!=ring[-1]:
   for i,c in enumerate(pending):
    if ring[-1]==c[0]:ring+=c[1:];break
    if ring[-1]==c[-1]:ring+=c[-2::-1];break
    if ring[0]==c[-1]:ring=c[:-1]+ring;break
    if ring[0]==c[0]:ring=c[:0:-1]+ring;break
   else:raise ValueError('Incomplete relation')
   pending.pop(i)
  rings.append(ring)
 return rings
def relation(rel,ns,ws):
 groups={role:assemble([[n.get('ref') for n in ws[m.get('ref')].findall('nd')] for m in rel.findall('member') if m.get('type')=='way' and m.get('role')==role]) for role in ['outer','inner']}
 outer=[Polygon([xy(ns[n]) for n in ring]) for ring in groups['outer']];inner=[Polygon([xy(ns[n]) for n in ring]) for ring in groups['inner']]
 return unary_union(outer).difference(unary_union(inner)).buffer(0)
def features(poly,kind,id,props):
 if poly.is_empty:return []
 if poly.geom_type!='Polygon':return sum([features(p,kind,id,props) for p in poly.geoms if p.geom_type in ['Polygon','MultiPolygon']],[])
 poly=poly.simplify(.35,preserve_topology=True)
 return [{'kind':kind,'id':id,'tags':props,'geometry':[ll(p) for p in poly.exterior.coords],'holes':[[ll(p) for p in ring.coords] for ring in poly.interiors]}]
r,ns,ws=document(sys.argv[1]);out=[];bounds=box(-1500,-1500,1500,1500)
for w in ws.values():
 t=tags(w);refs=[n.get('ref') for n in w.findall('nd')];points=[xy(ns[n]) for n in refs]
 if len(points)<2:continue
 closed=refs[0]==refs[-1]
 if closed and (t.get('landuse')=='grass' or t.get('leisure')=='garden'):out+=features(Polygon(points).buffer(0).intersection(bounds),'grass',w.get('id'),t)
 elif closed and t.get('natural')=='water':out+=features(Polygon(points).buffer(0).intersection(bounds),'water',w.get('id'),t)
 elif t.get('highway') in ['pedestrian','footway','path','cycleway','residential','service','living_street','tertiary','secondary','primary','unclassified'] and t.get('layer','0')=='0' and t.get('tunnel')!='yes':
  kind='paving' if t.get('highway') in ['pedestrian','footway','path'] else 'road';width=float(t.get('width','0').split(' ')[0]) if t.get('width','0').split(' ')[0].replace('.','',1).isdigit() else 0
  p=Polygon(points) if closed and t.get('area')=='yes' else LineString(points).buffer((width or (3 if kind=='paving' else 5.5))/2,join_style=2)
  out+=features(p.buffer(0).intersection(bounds),kind,w.get('id'),t)
for rel in r.findall('relation'):
 t=tags(rel)
 if t.get('area')=='yes' and t.get('highway')=='pedestrian' and t.get('type')=='multipolygon':out+=features(relation(rel,ns,ws).intersection(bounds),'paving',rel.get('id'),t)
r,ns,ws=document(sys.argv[2]);lake=next(e for e in r.findall('relation') if e.get('id')=='8569');out+=features(relation(lake,ns,ws),'lake','8569',tags(lake))
Path(sys.argv[3]).write_text(json.dumps({'source':'OpenStreetMap small-area extract plus relation/8569/full','retrieved':'2026-11-25','features':out}))
from collections import Counter
print(Counter(f['kind'] for f in out))
