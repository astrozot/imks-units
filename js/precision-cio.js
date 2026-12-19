// IAU 2006 CIO locator and equation of the origins, adapted from ERFA
// s06.c/eors.c, copyright 2013–2023 NumFOCUS Foundation (BSD 3-Clause).
// See ../data/precision/ERFA-LICENSE.txt. Far from J2000 (the weight of
// the long-term precession), s follows the integral along the long-term
// pole in precision-cio-longterm.js, with the periodic terms of s06.
import { CIO_FROM, CIO_STEP, CIO_S } from './precision-cio-longterm.js';
const AS=Math.PI/(180*3600),TAU=2*Math.PI;
const SP=[9.4e-05,0.00380865,-0.00012268,-0.07257411,2.798e-05,1.562e-05];
const SERIES=[[[0,0,0,0,1,0,0,0,-0.00264073,3.9e-07],[0,0,0,0,2,0,0,0,-6.353e-05,2e-08],[0,0,2,-2,3,0,0,0,-1.175e-05,-1e-08],[0,0,2,-2,1,0,0,0,-1.121e-05,-1e-08],[0,0,2,-2,2,0,0,0,4.57e-06,0.0],[0,0,2,0,3,0,0,0,-2.02e-06,0.0],[0,0,2,0,1,0,0,0,-1.98e-06,0.0],[0,0,0,0,3,0,0,0,1.72e-06,0.0],[0,1,0,0,1,0,0,0,1.41e-06,1e-08],[0,1,0,0,-1,0,0,0,1.26e-06,1e-08],[1,0,0,0,-1,0,0,0,6.3e-07,0.0],[1,0,0,0,1,0,0,0,6.3e-07,0.0],[0,1,2,-2,3,0,0,0,-4.6e-07,0.0],[0,1,2,-2,1,0,0,0,-4.5e-07,0.0],[0,0,4,-4,4,0,0,0,-3.6e-07,0.0],[0,0,1,-1,1,-8,12,0,2.4e-07,1.2e-07],[0,0,2,0,0,0,0,0,-3.2e-07,0.0],[0,0,2,0,2,0,0,0,-2.8e-07,0.0],[1,0,2,0,3,0,0,0,-2.7e-07,0.0],[1,0,2,0,1,0,0,0,-2.6e-07,0.0],[0,0,2,-2,0,0,0,0,2.1e-07,0.0],[0,1,-2,2,-3,0,0,0,-1.9e-07,0.0],[0,1,-2,2,-1,0,0,0,-1.8e-07,0.0],[0,0,0,0,0,8,-13,-1,1e-07,-5e-08],[0,0,0,2,0,0,0,0,-1.5e-07,0.0],[2,0,-2,0,-1,0,0,0,1.4e-07,0.0],[0,1,2,-2,2,0,0,0,1.4e-07,0.0],[1,0,0,-2,1,0,0,0,-1.4e-07,0.0],[1,0,0,-2,-1,0,0,0,-1.4e-07,0.0],[0,0,4,-2,4,0,0,0,-1.3e-07,0.0],[0,0,2,-2,4,0,0,0,1.1e-07,0.0],[1,0,-2,0,-3,0,0,0,-1.1e-07,0.0],[1,0,-2,0,-1,0,0,0,-1.1e-07,0.0]],[[0,0,0,0,2,0,0,0,-7e-08,3.57e-06],[0,0,0,0,1,0,0,0,1.73e-06,-3e-08],[0,0,2,-2,3,0,0,0,0.0,4.8e-07]],[[0,0,0,0,1,0,0,0,0.00074352,-1.7e-07],[0,0,2,-2,2,0,0,0,5.691e-05,6e-08],[0,0,2,0,2,0,0,0,9.84e-06,-1e-08],[0,0,0,0,2,0,0,0,-8.85e-06,1e-08],[0,1,0,0,0,0,0,0,-6.38e-06,-5e-08],[1,0,0,0,0,0,0,0,-3.07e-06,0.0],[0,1,2,-2,2,0,0,0,2.23e-06,0.0],[0,0,2,0,1,0,0,0,1.67e-06,0.0],[1,0,2,0,2,0,0,0,1.3e-06,0.0],[0,1,-2,2,-2,0,0,0,9.3e-07,0.0],[1,0,0,-2,0,0,0,0,6.8e-07,0.0],[0,0,2,-2,1,0,0,0,-5.5e-07,0.0],[1,0,-2,0,-2,0,0,0,5.3e-07,0.0],[0,0,0,2,0,0,0,0,-2.7e-07,0.0],[1,0,0,0,1,0,0,0,-2.7e-07,0.0],[1,0,-2,-2,-2,0,0,0,-2.6e-07,0.0],[1,0,0,0,-1,0,0,0,-2.5e-07,0.0],[1,0,2,0,1,0,0,0,2.2e-07,0.0],[2,0,0,-2,0,0,0,0,-2.1e-07,0.0],[2,0,-2,0,-1,0,0,0,2e-07,0.0],[0,0,2,2,2,0,0,0,1.7e-07,0.0],[2,0,2,0,2,0,0,0,1.3e-07,0.0],[2,0,0,0,0,0,0,0,-1.3e-07,0.0],[1,0,2,-2,2,0,0,0,-1.2e-07,0.0],[0,0,2,0,0,0,0,0,-1.1e-07,0.0]],[[0,0,0,0,1,0,0,0,3e-07,-2.342e-05],[0,0,2,-2,2,0,0,0,-3e-08,-1.46e-06],[0,0,2,0,2,0,0,0,-1e-08,-2.5e-07],[0,0,0,0,2,0,0,0,0.0,2.3e-07]],[[0,0,0,0,1,0,0,0,-2.6e-07,-1e-08]]];
// s (″) of the long-term table, by cubic interpolation
function longTermS(T){
 const x=(T-CIO_FROM)/CIO_STEP,i=Math.min(CIO_S.length-3,Math.max(1,Math.floor(x))),u=x-i;
 const a=CIO_S[i-1],b=CIO_S[i],c=CIO_S[i+1],d=CIO_S[i+2];
 return b+u*(c-a)/2+u*u*(a-2.5*b+2*c-d/2)+u**3*(1.5*(b-c)+(d-a)/2);
}
export function equationOrigins(T,arguments_,matrix,weight=0,mean=null){
 const fa=[...arguments_,(3.176146697+1021.3285546211*T)%TAU,(1.753470314+628.3075849991*T)%TAU,(.024381750+.00000538691*T)*T],w=[...SP];
 let periodic=0;
 for(let order=0;order<SERIES.length;order++)for(let i=SERIES[order].length-1;i>=0;i--){
  const term=SERIES[order][i];let a=0;for(let j=0;j<8;j++)a+=term[j]*fa[j];
  const v=term[8]*Math.sin(a)+term[9]*Math.cos(a);w[order]+=v;if(order===0)periodic+=v;
 }
 const x=matrix[2][0],y=matrix[2][1];
 let s=w.reduceRight((p,a)=>p*T+a,0)*AS-x*y/2;
 // The higher orders of s06 are cross terms of nutation with the IAU 2006
 // precession, fitted near the present. Far from it, s is the integral
 // along the precessing pole (with nutation's secular part), its own
 // periodic terms, and the first-order cross term of nutation (ξ, η)
 // with the pole of the mean frame (Xp, Yp): (Yp ξ − Xp η)/(1 + Zp). The
 // remainder, integrals of periodic terms times the slow precession, is
 // within 5 mas over ±4000 years and 50 mas over ±12000 years of a
 // numerical integration along the full CIP (IAU 2000B nutation).
 if(weight>0){
  const [xp,yp,zp]=mean[2],cross=(yp*(x-xp)-xp*(y-yp))/(1+zp);
  s+=weight*((longTermS(T)+periodic)*AS+cross-s);
 }
 const ax=x/(1+matrix[2][2]),v=[1-ax*x,-ax*y,-x];
 const p=matrix[0].reduce((sum,a,i)=>sum+a*v[i],0),q=matrix[1].reduce((sum,a,i)=>sum+a*v[i],0);
 return p||q?s-Math.atan2(q,p):s;
}
