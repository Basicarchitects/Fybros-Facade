// ---- Chennai solar + gain model (shared with page) ----
const M = (() => {
  const LAT = 13.08, LON = 80.27, D2R = Math.PI/180;
  // plate (glass line) local: X south->north 0..9.435, Z west->east 0..25.915
  const PX = 9.435, PZ = 25.915, H = 3.35, CAV = 0.6, PANEL_T = 0.05, SHGC = 0.5;
  // monthly climate: clearness (beam scale), diffuse W/m2 peak, Tmax, Tmin  (Chennai, typical-year approx.)
  const CLIM = [
    [0.68,110,29.3,20.4],[0.80,105,31.0,21.5],[0.80,110,33.0,23.4],[0.78,120,35.1,26.0],
    [0.72,135,37.8,27.8],[0.60,150,37.0,27.4],[0.57,155,35.3,26.2],[0.59,150,34.7,25.8],
    [0.62,145,34.0,25.4],[0.52,140,31.8,24.4],[0.45,130,29.4,22.6],[0.50,115,28.6,21.2]];
  const RH = [[85,60],[85,55],[83,58],[80,62],[72,52],[66,48],[70,52],[75,55],[80,60],[85,68],[87,72],[86,68]];
  const DAYS = [31,28,31,30,31,30,31,31,30,31,30,31];
  function sun(month, day, hour){ // hour = IST clock
    const n = DAYS.slice(0,month).reduce((a,b)=>a+b,0)+day;
    const B = 2*Math.PI*(n-81)/364;
    const eot = 9.87*Math.sin(2*B)-7.53*Math.cos(B)-1.5*Math.sin(B);
    const dec = 23.45*Math.sin(2*Math.PI*(284+n)/365)*D2R;
    const st = hour + (4*(LON-82.5)+eot)/60;
    const w = 15*(st-12)*D2R, p = LAT*D2R;
    const sa = Math.sin(p)*Math.sin(dec)+Math.cos(p)*Math.cos(dec)*Math.cos(w);
    const alt = Math.asin(sa);
    let az = Math.atan2(Math.sin(w), Math.cos(w)*Math.sin(p)-Math.tan(dec)*Math.cos(p)) + Math.PI;
    return { alt, az, x: Math.cos(alt)*Math.cos(az), z: Math.cos(alt)*Math.sin(az), y: Math.sin(alt) };
  }
  function temp(month, hour){ const [, , tx, tn] = CLIM[month];
    // diurnal: min ~6:00, max ~15:00
    const f = hour<6||hour>21 ? 0 : hour<=15 ? Math.sin(Math.PI/2*(hour-6)/9) : (1+Math.cos(Math.PI*(hour-15)/9))/2;
    return tn + (tx-tn)*Math.max(0,f); }
  function diurnal(hour){ return hour<6||hour>21 ? 0 : hour<=15 ? Math.sin(Math.PI/2*(hour-6)/9) : (1+Math.cos(Math.PI*(hour-15)/9))/2; }
  function rh(month, hour){ const [hi,lo]=RH[month]; return hi-(hi-lo)*Math.max(0,diurnal(hour)); }
  function heatIndex(T, R){ // Rothfusz (deg C in/out)
    const F=T*9/5+32; if (F<80) return T;
    const hi=-42.379+2.04901523*F+10.14333127*R-.22475541*F*R-.00683783*F*F-.05481717*R*R+.00122874*F*F*R+.00085282*F*R*R-.00000199*F*F*R*R;
    return (hi-32)*5/9; }
  function feels(month,hour){ return heatIndex(temp(month,hour), rh(month,hour)); }
  function irr(month, s){ if (s.y <= 0.02) return {dni:0,dhi:0};
    const k = CLIM[month][0];
    const dni = 1080*Math.exp(-0.19/s.y)*k; const dhi = CLIM[month][1]*Math.sqrt(s.y)*(1.25-k)*1.6;
    return {dni, dhi}; }
  // cooling weight: solar heat that lands when it's hot counts fully; cool hours count little
  const weight = HI => Math.min(1.4, Math.max(0.04, (HI-31)/12));
  // faces: id, outward normal (x,z)
  const FACES = { N:[1,0], S:[-1,0], E:[0,1], W:[0,-1] };
  const OPEN = { uniform:{N:.31,S:.31,E:.31,W:.31}, f4:{N:.31,S:.30,E:.085,W:.084} };
  const DIAM = { uniform:{N:.95,S:.95,E:.95,W:.95}, f4:{N:.80,S:.775,E:.425,W:.40} };
  // fraction of a hole's area seen at incidence: thick panel + small hole -> narrower aperture
  const angleFactor = (cosInc, d) => { const tan = Math.sqrt(Math.max(0,1-cosInc*cosInc))/Math.max(cosInc,1e-3); return Math.max(0, 1 - PANEL_T*tan/d); };
  // beam test from floor point (x,z) toward sun s: returns face or null
  function beamFace(x, z, s){
    let best=null, tb=Infinity;
    if (s.x>1e-6){ const t=(PX-x)/s.x; if(t<tb){tb=t;best='N';} }
    if (s.x<-1e-6){ const t=-x/s.x; if(t<tb){tb=t;best='S';} }
    if (s.z>1e-6){ const t=(PZ-z)/s.z; if(t<tb){tb=t;best='E';} }
    if (s.z<-1e-6){ const t=-z/s.z; if(t<tb){tb=t;best='W';} }
    if (!best) return null;
    const n = FACES[best]; const cn = s.x*n[0]+s.z*n[1];
    const tSkin = tb + CAV/cn;                // ray continues through cavity to skin + slab edge
    if (tSkin*s.y > H) return null;           // blocked by slab above / overhang
    return { face: best, cosInc: cn };        // cosInc on the vertical plane (s is unit)
  }
  // distance from nearest glass for diffuse
  function nearest(x,z){ const d={N:PX-x,S:x,E:PZ-z,W:z}; let f='N'; for(const k in d) if(d[k]<d[f]) f=k; return [f,d[f]]; }
  const STEP=0.25, NX=Math.round(PX/STEP), NZ=Math.round(PZ/STEP);
  // per-cell annual cooling-weighted gain kWh/m2
  function heatmap(scn, months){ months = months || [0,1,2,3,4,5,6,7,8,9,10,11];
    const out = new Float32Array(NX*NZ), byFace={N:0,S:0,E:0,W:0};
    const op=OPEN[scn], dm=DIAM[scn];
    const suns=[];
    for(const m of months) for(const d of [8,22]) for(let h=6;h<=18.5;h+=0.5){
      const s=sun(m,d,h+0.25); if(s.y<=0.02) continue; const r=irr(m,s); const w=weight(feels(m,h+0.25));
      suns.push({s,r,w,scale:DAYS[m]/2*0.5/1000});
    }
    for(let i=0;i<NX;i++) for(let j=0;j<NZ;j++){
      const x=(i+.5)*STEP, z=(j+.5)*STEP; let acc=0;
      const [nf, nd] = nearest(x,z); const dfac = Math.exp(-nd/1.4);
      for(const u of suns){
        const b=beamFace(x,z,u.s);
        if(b){ const g=u.r.dni*u.s.y*op[b.face]*angleFactor(b.cosInc,dm[b.face])*SHGC*u.w*u.scale; acc+=g; byFace[b.face]+=g*STEP*STEP; }
        const gd=u.r.dhi*op[nf]*0.4*SHGC*dfac*u.w*u.scale; acc+=gd; byFace[nf]+=gd*STEP*STEP;
      }
      out[i*NZ+j]=acc;
    }
    return {out,byFace};
  }
  function verticalIncident(m){ // kWh/m2/day by face, clear-ish
    const r={N:0,S:0,E:0,W:0};
    for(let h=5.5;h<=19;h+=0.25){ const s=sun(m,15,h); if(s.y<=0.02) continue; const q=irr(m,s);
      for(const f in FACES){ const n=FACES[f]; const c=s.x*n[0]+s.z*n[1]; r[f]+= (Math.max(0,c)*q.dni + q.dhi*0.5)*0.25/1000; } }
    return r; }
  return {sun,temp,feels,rh,heatIndex,irr,weight,beamFace,heatmap,verticalIncident,OPEN,DIAM,FACES,PX,PZ,H,CAV,NX,NZ,STEP,CLIM,DAYS,LAT,LON,angleFactor,SHGC};
})();
if (typeof module!=='undefined') module.exports=M;
