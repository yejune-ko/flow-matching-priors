import { COLORS, FONT_FAMILY } from "./theme.js?v=asymmetric-targets-1";
import { scatter } from "./plots.js?v=asymmetric-targets-1";

// Independent Gaussian mixture interpolation on the experiment grid.
const contourCache = new WeakMap();
function densityGrid(axis,source,target,t){
  const a=1-t,b=t,components=[];
  source.weights.forEach((w,i)=>target.weights.forEach((q,j)=>{
    const m=source.means[i],n=target.means[j],s=source.covariances[i],r=target.covariances[j];
    const xx=a*a*s[0][0]+b*b*r[0][0],xy=a*a*s[0][1]+b*b*r[0][1],yy=a*a*s[1][1]+b*b*r[1][1],det=xx*yy-xy*xy;
    if(!(det>0))throw new Error("Invalid covariance");
    components.push({mx:a*m[0]+b*n[0],my:a*m[1]+b*n[1],xx:yy/det,xy:-xy/det,yy:xx/det,k:w*q/(2*Math.PI*Math.sqrt(det))});
  }));
  const out=new Float64Array(axis.length*axis.length);
  for(let j=0;j<axis.length;j++)for(let i=0;i<axis.length;i++){
    let p=0;
    for(const c of components){const x=axis[i]-c.mx,y=axis[j]-c.my;p+=c.k*Math.exp(-.5*(c.xx*x*x+2*c.xy*x*y+c.yy*y*y));}
    out[j*axis.length+i]=p;
  }
  return out;
}

function densityLimit(setup,index){
  const declared=Number(index.density_max);
  if(Number.isFinite(declared)&&declared>0)return Math.max(.1,Math.ceil(declared*10)/10);
  // Legacy datasets may not declare a global maximum. The sum of component
  // peaks is a fixed upper bound; it needs no per-time spatial grids.
  let peak=0;
  for(const t of index.times)for(const prior of ["gaussian","gmm"]){
    const source=setup.priors[prior],target=setup.target,a=1-t,b=t;
    let bound=0;
    source.weights.forEach((w,i)=>target.weights.forEach((q,j)=>{
      const s=source.covariances[i],r=target.covariances[j];
      const xx=a*a*s[0][0]+b*b*r[0][0],xy=a*a*s[0][1]+b*b*r[0][1],yy=a*a*s[1][1]+b*b*r[1][1];
      bound+=w*q/(2*Math.PI*Math.sqrt(xx*yy-xy*xy));
    }));
    peak=Math.max(peak,bound);
  }
  return Math.max(.1,Math.ceil(peak*10)/10);
}

function projectCamera(width,height,axis,zMax,camera){
  const lo=axis[0],hi=axis[axis.length-1],center=(lo+hi)/2,span=hi-lo;
  const ca=Math.cos(camera.az),sa=Math.sin(camera.az),ce=Math.cos(camera.el),se=Math.sin(camera.el),zScale=span*.57/zMax;
  function raw(x,y,z){x-=center;y-=center;const d=sa*x+ca*y,h=ca*x-sa*y,zz=z*zScale;return {x:h,y:-d*se-zz*ce,depth:-d*ce+zz*se};}
  const corners=[];
  for(const x of [lo,hi])for(const y of [lo,hi])for(const z of [0,zMax])corners.push(raw(x,y,z));
  const minX=Math.min(...corners.map(p=>p.x)),maxX=Math.max(...corners.map(p=>p.x)),minY=Math.min(...corners.map(p=>p.y)),maxY=Math.max(...corners.map(p=>p.y));
  const pad=width<360?{l:47,r:25,t:25,b:37}:{l:52,r:35,t:28,b:40};
  const scale=Math.max(1,Math.min((width-pad.l-pad.r)/(maxX-minX),(height-pad.t-pad.b)/(maxY-minY)));
  const cx=pad.l+(width-pad.l-pad.r)/2-(minX+maxX)/2*scale,cy=pad.t+(height-pad.t-pad.b)/2-(minY+maxY)/2*scale;
  return (x,y,z)=>{const p=raw(x,y,z);return {x:cx+p.x*scale,y:cy+p.y*scale,depth:p.depth};};
}

function contourSegments(axis,values,level){
  const n=axis.length,out=[];
  for(let j=0;j<n-1;j++)for(let i=0;i<n-1;i++){
    const pts=[[axis[i],axis[j],values[j*n+i]],[axis[i+1],axis[j],values[j*n+i+1]],[axis[i+1],axis[j+1],values[(j+1)*n+i+1]],[axis[i],axis[j+1],values[(j+1)*n+i]]],hits=[];
    for(let k=0;k<4;k++){
      const a=pts[k],b=pts[(k+1)%4];if((a[2]>=level)===(b[2]>=level))continue;
      const t=(level-a[2])/(b[2]-a[2]);hits.push([a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])]);
    }
    if(hits.length===2)out.push(hits);
    else if(hits.length===4){
      const [a,b,c,d]=pts.map(p=>p[2]-level);
      if(a*c-b*d>=0)out.push([hits[0],hits[1]],[hits[2],hits[3]]);
      else out.push([hits[0],hits[3]],[hits[1],hits[2]]);
    }
  }
  return out;
}

function getContours(axis,values,zMax){
  let cached=contourCache.get(values);
  if(!cached||cached.zMax!==zMax){
    cached={zMax,contours:Array.from({length:5},(_,i)=>{const level=zMax*(i+1)/6;return {level,segments:contourSegments(axis,values,level)};})};
    contourCache.set(values,cached);
  }
  return cached.contours;
}

function drawDensity(canvas,axis,values,zMax,color,camera,contours,dpr=1){
  const {width,height}=canvas.getBoundingClientRect();if(width<8||height<8)return;
  const w=Math.round(width*dpr),h=Math.round(height*dpr);
  if(canvas.width!==w)canvas.width=w;if(canvas.height!==h)canvas.height=h;
  const ctx=canvas.getContext("2d");ctx.setTransform(w/width,0,0,h/height,0,0);ctx.clearRect(0,0,width,height);
  const P=projectCamera(width,height,axis,zMax,camera),lo=axis[0],hi=axis[axis.length-1],n=axis.length,top=camera.el>1.54;
  const rgb=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16));
  function stroke(a,b,c,width=1){ctx.strokeStyle=c;ctx.lineWidth=width;ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();}
  function polygon(ps,fill,line){ctx.beginPath();ps.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.closePath();if(fill){ctx.fillStyle=fill;ctx.fill();}if(line){ctx.strokeStyle=line;ctx.lineWidth=.55;ctx.stroke();}}
  function label(s,p,dx=0,dy=0,align="center"){ctx.fillStyle="#52606d";ctx.textAlign=align;ctx.textBaseline="middle";ctx.fillText(s,p.x+dx,p.y+dy);}
  const floor=[[lo,lo],[hi,lo],[hi,hi],[lo,hi]].map(([x,y])=>P(x,y,0));polygon(floor,"#f6f7f9","#c3cbd3");
  for(let k=0;k<=4;k++){const q=lo+(hi-lo)*k/4;stroke(P(q,lo,0),P(q,hi,0),"#e0e5eb",.65);stroke(P(lo,q,0),P(hi,q,0),"#e0e5eb",.65);}
  function drawContours(onTop){
    for(const {level,segments} of getContours(axis,values,zMax)){
      ctx.beginPath();
      for(const [a,b] of segments){const u=P(a[0],a[1],onTop?level:0),v=P(b[0],b[1],onTop?level:0);ctx.moveTo(u.x,u.y);ctx.lineTo(v.x,v.y);}
      if(onTop){ctx.strokeStyle="#ffffff";ctx.lineWidth=1.25;ctx.stroke();}
      else{ctx.strokeStyle=color;ctx.globalAlpha=.72;ctx.lineWidth=1;ctx.stroke();ctx.globalAlpha=1;}
    }
  }
  if(contours&&!top)drawContours(false);
  const cells=[],stride=2;
  for(let j=0;j<n-1;j+=stride)for(let i=0;i<n-1;i+=stride){
    const i1=Math.min(i+stride,n-1),j1=Math.min(j+stride,n-1);
    const zs=[values[j*n+i],values[j*n+i1],values[j1*n+i1],values[j1*n+i]],z=zs.reduce((s,v)=>s+v,0)/4;
    if(Math.max(...zs)<zMax*.0008)continue;
    const ps=[P(axis[i],axis[j],zs[0]),P(axis[i1],axis[j],zs[1]),P(axis[i1],axis[j1],zs[2]),P(axis[i],axis[j1],zs[3])];
    const dx=(zs[1]+zs[2]-zs[0]-zs[3])/2/(axis[i1]-axis[i]),dy=(zs[2]+zs[3]-zs[0]-zs[1])/2/(axis[j1]-axis[j]),zScale=(hi-lo)*.57/zMax;
    const normal=[-dx*zScale,-dy*zScale,1],norm=Math.hypot(...normal),shade=(normal[0]*-.44+normal[1]*-.55+normal[2]*.71)/norm;
    const mix=Math.min(.98,Math.max(.025,.06+.89*Math.sqrt(z/zMax)-(top?0:.10*shade)));
    const fill="rgb("+rgb.map(c=>Math.round(248+(c-248)*mix)).join(",")+")";
    const depth=ps.reduce((s,p)=>s+p.depth,0)/4;cells.push({ps,fill,depth,mesh:i%8===0||j%8===0});
  }
  cells.sort((a,b)=>a.depth-b.depth);
  for(const cell of cells){
    polygon(cell.ps,cell.fill,cell.fill);
    if(cell.mesh&&!top){ctx.globalAlpha=.12;stroke(cell.ps[0],cell.ps[1],color,.5);stroke(cell.ps[0],cell.ps[3],color,.5);ctx.globalAlpha=1;}
  }
  if(contours&&top)drawContours(true);
  ctx.font=`500 14px ${FONT_FAMILY}`;
  const candidates=[[lo,lo],[lo,hi],[hi,lo],[hi,hi]].map(([x,y])=>({x,y,p:P(x,y,0)}));
  const front=candidates.reduce((a,b)=>a.p.y>b.p.y?a:b),xEdgeY=front.y,yEdgeX=front.x;
  const xa=P(lo,xEdgeY,0),xb=P(hi,xEdgeY,0),ya=P(yEdgeX,lo,0),yb=P(yEdgeX,hi,0);
  stroke(xa,xb,"#9aa5b1",.9);stroke(ya,yb,"#9aa5b1",.9);
  const center=P((lo+hi)/2,(lo+hi)/2,0);
  function outward(a,b){const vx=(a.x+b.x)/2-center.x,vy=(a.y+b.y)/2-center.y,len=Math.hypot(vx,vy)||1;return [vx/len,vy/len];}
  const xd=outward(xa,xb),yd=outward(ya,yb);
  for(const q of [lo,(lo+hi)/2,hi]){
    // Keep one label at the shared front corner, as in the variance maps.
    if(q!==front.x)label(String(q),P(q,xEdgeY,0),xd[0]*12,xd[1]*12);
    label(String(q),P(yEdgeX,q,0),yd[0]*12,yd[1]*12);
  }
  label("x₁",P((lo+hi)/2,xEdgeY,0),xd[0]*28,xd[1]*28);
  label("x₂",P(yEdgeX,(lo+hi)/2,0),yd[0]*28,yd[1]*28);
  if(!top){
    const left=candidates.reduce((a,b)=>a.p.x<b.p.x?a:b),base=P(left.x,left.y,0),end=P(left.x,left.y,zMax);
    stroke(base,end,"#9aa5b1",.9);
    for(const z of [0,zMax/2,zMax]){const p=P(left.x,left.y,z);stroke({x:p.x-4,y:p.y},p,"#9aa5b1",.9);label(z===0?"0":z.toFixed(2),p,-7,z===0?-11:0,"right");}
    label("밀도",end,-3,-14,"left");
  }
}

export function createPriorView(host,controls={}){
  const $=s=>host.querySelector(s),canvases=["gaussian","gmm"].map(prior=>({prior,canvas:$("#scatter-"+prior)}));
  const presets={iso:{az:-.78,el:.58},top:{az:0,el:Math.PI/2},side:{az:-.78,el:.16}};
  let mode="density",view="iso",camera={...presets.iso},lastSetup=null,lastIndex=null,lastDensityMax=null,zMax=1,drag=null,current=null,frame=0,lastKey="",lastDensity=null;
  const fallbackFrames=new Map();
  function schedule(){cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{if(current)render(current);});}
  function sync(){
    host.dataset.priorMode=mode;
    for(const b of host.querySelectorAll("[data-prior-view]"))b.setAttribute("aria-pressed",String(b.dataset.priorView===mode));
    for(const b of host.querySelectorAll("[data-camera]"))b.setAttribute("aria-pressed",String(b.dataset.camera===view));
    $("#prior-camera").hidden=mode!=="density";
    $("#prior-axis-note").textContent=mode==="density"?"같은 축척":"같은 목표 표본";
    $("#prior-contour-label").textContent=mode==="density"?"등고선":"밀도 등고선";
    for(const {canvas} of canvases)canvas.tabIndex=mode==="density"?0:-1;
  }
  for(const b of host.querySelectorAll("[data-prior-view]"))b.addEventListener("click",()=>{mode=b.dataset.priorView;sync();schedule();});
  for(const b of host.querySelectorAll("[data-camera]"))b.addEventListener("click",()=>{view=b.dataset.camera;camera={...presets[view]};sync();schedule();});
  $("#contours").addEventListener("change",schedule);
  function rotate(dx,dy){view="custom";camera={az:(camera.az+dx*.009)%(2*Math.PI),el:Math.max(.12,Math.min(1.48,camera.el+dy*.006))};sync();schedule();}
  for(const {canvas} of canvases){
    canvas.addEventListener("pointerdown",e=>{if(mode!=="density"||e.button!==0)return;drag={id:e.pointerId,x:e.clientX,y:e.clientY};canvas.setPointerCapture(e.pointerId);});
    canvas.addEventListener("pointermove",e=>{if(!drag||drag.id!==e.pointerId)return;const dx=e.clientX-drag.x,dy=e.clientY-drag.y;if(dx||dy){drag.x=e.clientX;drag.y=e.clientY;rotate(dx,dy);}});
    for(const event of ["pointerup","pointercancel","lostpointercapture"])canvas.addEventListener(event,e=>{if(drag?.id===e.pointerId)drag=null;});
    canvas.addEventListener("keydown",e=>{if(mode!=="density")return;const moves={ArrowLeft:[-12,0],ArrowRight:[12,0],ArrowUp:[0,12],ArrowDown:[0,-12]};if(moves[e.key]){e.preventDefault();rotate(...moves[e.key]);}else if(e.key==="Home"){e.preventDefault();view="iso";camera={...presets.iso};sync();schedule();}});
  }
  sync();
  if(document.fonts?.ready)document.fonts.ready.then(()=>{lastKey="";schedule();});
  function render(state){
    current=state;
    if(controls.isVisible&&!controls.isVisible("priors"))return;
    if(!state.setup||!state.localIndex)return;
    if(lastSetup!==state.setup||lastIndex!==state.localIndex||!Object.is(lastDensityMax,state.localIndex.density_max)){
      // Target switches clear both analytic fallback frames and draw keys.
      // A catalog-wide bound may also arrive on the existing index object.
      zMax=densityLimit(state.setup,state.localIndex);lastSetup=state.setup;lastIndex=state.localIndex;lastDensityMax=state.localIndex.density_max;
      fallbackFrames.clear();lastKey="";lastDensity=null;
    }
    const axis=state.localIndex.axis,contours=$("#contours").checked,dpr=Math.min(window.devicePixelRatio||1,2),source=state.fieldFrame;
    const matches=source&&(!Number.isFinite(source.time_index)||source.time_index===state.timeIndex)
      &&(!Number.isFinite(source.t)||Math.abs(source.t-state.time)<1e-7)
      &&["gaussian","gmm"].every(prior=>source[prior]?.density?.length===axis.length**2);
    let density;
    if(matches)density=source;
    else{
      density=fallbackFrames.get(state.timeIndex);
      if(!density){
        density=Object.fromEntries(["gaussian","gmm"].map(prior=>[prior,{density:densityGrid(axis,state.setup.priors[prior],state.setup.target,state.time)}]));
        if(fallbackFrames.size>=4)fallbackFrames.delete(fallbackFrames.keys().next().value);
        fallbackFrames.set(state.timeIndex,density);
      }
    }
    const key=[mode,state.timeIndex,contours,camera.az,camera.el,dpr,...canvases.flatMap(({canvas})=>{const r=canvas.getBoundingClientRect();return [r.width,r.height];})].join("/");
    if(key===lastKey&&density===lastDensity)return;lastKey=key;lastDensity=density;
    for(const {prior,canvas} of canvases){
      const name=prior==="gaussian"?"Gaussian":"GMM",values=density[prior].density;
      const label=mode==="density"?name+" 확률 밀도, t="+state.time.toFixed(4)+". 드래그 또는 방향키로 두 그래프 회전":name+" 선형 보간 표본, t="+state.time.toFixed(4);
      if(canvas.getAttribute("aria-label")!==label)canvas.setAttribute("aria-label",label);
      if(mode==="density")drawDensity(canvas,axis,values,zMax,COLORS[prior],camera,contours,dpr);
      else scatter(canvas,axis,state.setup.samples[prior],state.time,COLORS[prior],{density:contours?values:null});
    }
    const range=mode==="density"?"z: 0–"+zMax.toFixed(2):"",rangeNode=$("#prior-z-range");
    if(rangeNode.textContent!==range)rangeNode.textContent=range;
  }
  return {render};
}
