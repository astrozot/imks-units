// RGB light through stacked clouds: a sunlit deck supplies nearly neutral
// diffuse light to lower clouds, rather than amplified clear-sky blue.
import assert from 'node:assert/strict';
import { physicalSky, sourceTransmission } from '../js/scattering.js';
import { cloudUniforms, cloudShade } from '../js/cloudlayer.js';
import { CLOUD_KINDS } from '../js/weather.js';
const rad=Math.PI/180,physical=physicalSky(null,1510,{alt:19,vector:[0,-Math.cos(19*rad),Math.sin(19*rad)],flux:1},null);
const layers=[{kind:'stratus',base:1100,top:1700,cover:.56},{kind:'altocumulus',base:3500,top:4500,cover:.85},{kind:'cirrus',base:8000,top:9000,cover:.15}];
const list=cloudUniforms(layers,{physical,eye:1510,origin:[46.22671,10.82582]}),blue=physical.irradiance[2]/physical.irradiance[0],low=list[0].skyX;
assert.ok(blue>2,'The clear-sky illumination is blue in this fixture');
assert.ok(low[2]/low[0]<1.2,'Sunlight scattered by upper clouds must reach the low layer');
assert.ok(list[0].skyX[1]>list[2].skyX[1],'Sunlit upper clouds add diffuse illumination below');
// Per-colour downward energy never exceeds the incident direct+diffuse light.
const T=[0,0,0];sourceTransmission(physical.medium,0,physical.sun[2],true,T);
let direct=T.map(v=>v*physical.solarFlux*Math.max(physical.sun[2],0)),diffuse=[...physical.irradiance];
const mu=Math.max(physical.sun[2],.02),initialDirect=direct[1],initialDiffuse=diffuse[1];
for(const layer of cloudShade(layers,physical)){
 const l=layers.find(l=>l.base===layer.base),through=Math.exp(-CLOUD_KINDS[l.kind].tau/mu),nextDirect=direct.map(v=>v*(1-l.cover*(1-through)));
 for(let k=0;k<3;k++){assert.ok(layer.irradiance[k]>=0);assert.ok(nextDirect[k]+layer.irradiance[k]<=direct[k]+diffuse[k]+1e-12);}
 assert.ok(Math.abs(layer.diffuse-layer.irradiance[1]/initialDiffuse)<1e-12);
 assert.ok(Math.abs(layer.direct-nextDirect[1]/initialDirect)<1e-12);
 direct=nextDirect;diffuse=layer.irradiance;
}
const clear=cloudUniforms([layers[0]],{physical,eye:1510,origin:[46.22671,10.82582]})[0];
assert.ok(Math.abs(clear.skyX[2]/clear.skyX[0]-blue)<1e-12,'Preserve genuinely blue sky illumination without upper clouds');
console.log('Cloud lighting: spectral redistribution, downward energy, clear-sky tint and scalar/RGB consistency passed');
