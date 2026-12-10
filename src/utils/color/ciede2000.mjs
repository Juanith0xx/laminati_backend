// CIEDE2000, kL=kC=kH=1. Angles in degrees, trig in radians.
const rad = x => x * Math.PI / 180;
const cos = x => Math.cos(rad(x));
const sin = x => Math.sin(rad(x));
const hue = (a,b) => a === 0 && b === 0 ? 0 : (Math.atan2(b,a)*180/Math.PI+360)%360;
const ratio = c => c**7/(c**7+25**7);
export function normalizeHex(value) {
  if(typeof value !== 'string' || !/^#?[0-9a-f]{6}$/i.test(value.trim())) throw new Error('HEX inválido: utiliza seis dígitos');
  return '#'+value.trim().replace(/^#/,'').toUpperCase();
}
export function hexToLab(value) {
  const hex=normalizeHex(value);
  const [r,g,b]=[1,3,5].map(i=>{const v=parseInt(hex.slice(i,i+2),16)/255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;});
  const [x,y,z]=[(.4124564*r+.3575761*g+.1804375*b)/.95047,.2126729*r+.7151522*g+.0721750*b,(.0193339*r+.1191920*g+.9503041*b)/1.08883].map(t=>t>(6/29)**3?Math.cbrt(t):t/(3*(6/29)**2)+4/29);
  return [Math.max(0,Math.min(100,116*y-16)),500*(x-y),200*(y-z)];
}
export function ciede2000(lab1,lab2) {
  for(const v of [lab1,lab2]) if(!Array.isArray(v)||v.length!==3||!v.every(Number.isFinite)||v[0]<0||v[0]>100) throw new Error('CIELAB inválido');
  const [l1,a1,b1]=lab1,[l2,a2,b2]=lab2;
  const g=.5*(1-Math.sqrt(ratio((Math.hypot(a1,b1)+Math.hypot(a2,b2))/2)));
  const ap1=(1+g)*a1, ap2=(1+g)*a2;
  const c1=Math.hypot(ap1,b1),c2=Math.hypot(ap2,b2),h1=hue(ap1,b1),h2=hue(ap2,b2);
  const dl=l2-l1,dc=c2-c1;
  let dh=h2-h1;
  if(c1*c2===0) dh=0; else if(dh>180) dh-=360; else if(dh < -180) dh+=360;
  const dH=2*Math.sqrt(c1*c2)*sin(dh/2);
  const L=(l1+l2)/2,C=(c1+c2)/2;
  let H;
  if(c1*c2===0) H=h1+h2;
  else if(Math.abs(h1-h2)<=180) H=(h1+h2)/2;
  else H=(h1+h2+(h1+h2<360?360:-360))/2;
  const T=1-.17*cos(H-30)+.24*cos(2*H)+.32*cos(3*H+6)-.20*cos(4*H-63);
  const SL=1+.015*(L-50)**2/Math.sqrt(20+(L-50)**2);
  const SC=1+.045*C, SH=1+.015*C*T;
  const RT=-2*Math.sqrt(ratio(C))*sin(60*Math.exp(-(((H-275)/25)**2)));
  const x=dl/SL,y=dc/SC,z=dH/SH;
  return Math.sqrt(Math.max(0,x*x+y*y+z*z+RT*y*z));
}
