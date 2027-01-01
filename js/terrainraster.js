import { atmosphericState, atmosphericExtinction } from './atmosphere.js';
// Transparent mountain overlay, composited at the sky's existing ground pass.
// The unchanged sky raster remains the fallback when WebGL is unavailable.
import { createTerrainRenderer } from './terrainrender.js';
import { nightLights, nightBuildings, streetGrids, windowShare } from './nightlights.js';
import { moonFlux } from './terrainmesh.js';
import { terrainExposure } from './terrainlighting.js';
import { terrainAppearance } from './skyterrain.js';
import { skyColours } from './skyraster.js';
import { lightVector } from './terrainmesh.js';
import { refractionCoefficient } from './refraction.js';
const renderers=new WeakMap();
// The towns' lights and streets: made from the land cover, so again with it.
const townsOf=(renderer,surface)=>{renderer.setLights(nightLights(surface),nightBuildings(surface));renderer.setStreets(streetGrids(surface));};
// Diagnostics (?perf): GPU-synchronised timings of the latest terrain frame.
export const terrainStats={profile:false,last:null};
export function releaseTerrainRaster(ctx){const entry=renderers.get(ctx);entry?.renderer?.destroy();renderers.delete(ctx);}
export function terrainRaster(ctx,surface,{W,H,radius,rotation,moving=false,sun,moon,lightingSunAlt=sun.alt,solarFlux=1,appearance=null,atmosphere=true,atmosphereSettings=null,snow=null,precipitation=null,clouds=null,wind=null,lakeIce=null,sea=null,sky=null,streetWet=0,hour=22,onRedraw=null}){
  if(!surface)return null;
  let entry=renderers.get(ctx);
  if(!entry){
    const canvas=document.createElement('canvas');
    try{entry={canvas,renderer:createTerrainRenderer(canvas),surface:null};}catch{return null;}
    renderers.set(ctx,entry);
    canvas.addEventListener('webglcontextlost',e=>e.preventDefault());
    canvas.addEventListener('webglcontextrestored',()=>{releaseTerrainRaster(ctx);onRedraw?.();});
  }
  if(entry.canvas.getContext('webgl2').isContextLost())return null;
  try{
    if(entry.surface!==surface){entry.renderer.setMeshes(surface.meshes);entry.surface=surface;entry.coverRevision=surface.coverRevision;entry.towns=false;}
    // Land cover that arrived after the meshes (skyterrain.js prepareTerrain).
    else if(entry.coverRevision!==surface.coverRevision){entry.renderer.setCover(surface.meshes.map(m=>m.cover??null));entry.coverRevision=surface.coverRevision;entry.towns=false;}
    const preferences=appearance||terrainAppearance(),night=sun.alt < -6;
    if(!entry.towns&&(preferences.townLights||preferences.streets)){entry.towns=true;try{townsOf(entry.renderer,surface);}catch(e){console.warn('Town lights:',e.message);}}

    const air=atmosphericState(atmosphereSettings,surface.eye||0);
    const flux=moon?moonFlux(moon.phase??180,moon.dist)*10**(-.4*(atmosphere?atmosphericExtinction(moon.alt,air):0)):0;
    const result=entry.renderer.draw({W,H,radius,rotation,moving,sun,lightingSunAlt,solarFlux,moon:moon||{az:0,alt:-90},flux,paper:preferences.style==='paper',waterColor:preferences.waterColor,landCover:preferences.style==='landcover',shadows:preferences.shadows,outlines:preferences.outlines,exposure:terrainExposure(preferences[night?'nightExposure':'exposure'],night),nearField:surface.metrics?.nearField??100,profile:terrainStats.profile,
      // Shadows catch up over a few frames (smooth playback), or are redrawn
      // whole whenever the light moves (in sync, slower).
      progressive:!preferences.shadowSync,atmosphere,atmosphereSettings,snow,precipitation,clouds,wind,lakeIce,sea,eyeElevation:surface.eye,
      // Never the buildings: near ones would hide the sky.
      lights:!!preferences.townLights,streets:preferences.streets?'always':'off',buildings:'off',streetWet,windows:windowShare(hour),
      // The air's refraction coefficient toward the view (refraction.js).
      refraction:atmosphere?refractionCoefficient(surface.eye||0,atmosphereSettings,Math.atan2(rotation[6],rotation[7])*180/Math.PI):0.13,
      // Ground-anchored noise: the place in metres, folded to keep precision.
      noiseOrigin:surface.place?[(surface.place[1]*111320*Math.cos(surface.place[0]*Math.PI/180))%100000,(surface.place[0]*110574)%100000]:[0,0],
      // The sky's own colours, so haze and sky light match the visible sky.
      sky:sky||skyColours({sun:{alt:sun.alt,vector:lightVector(sun.az,sun.alt),flux:solarFlux},moon:moon?{alt:moon.alt,vector:lightVector(moon.az,moon.alt),illum:(1+Math.cos((moon.phase??180)*Math.PI/180))/2}:null,atmosphere,atmosphereSettings,eyeElevation:surface.eye||0})});
    terrainStats.last=result;if(result)result.lamps=entry.renderer.litLamps;
    // Unfinished shadow bands need one more frame, unless the app draws anyway
    // (playback, gestures). Check after all of the next frame's callbacks have
    // run: the app's own may come after this one, and must not be doubled.
    // While someone else keeps drawing, keep watching: those draws do not
    // schedule their own request while this one waits.
    entry.frames=(entry.frames||0)+1;entry.pending=!!result?.shadowsPending;
    const watch=count=>{entry.waiting=true;requestAnimationFrame(()=>setTimeout(()=>{
      entry.waiting=false;
      if(!entry.pending||renderers.get(ctx)!==entry)return;
      if(entry.frames===count)onRedraw?.();else watch(entry.frames);
    },0));};
    if(entry.pending&&!entry.waiting)watch(entry.frames);
    return result;
  }catch(e){console.warn('Terrain surface fallback:',e.message);releaseTerrainRaster(ctx);return null;}
}
