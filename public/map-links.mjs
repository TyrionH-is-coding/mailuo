// A connection is a list of orthogonal segments. Only the corners are rounded.
// Clamp each radius to both neighbours, including on very short mobile runs.
function corners(points){
  const path=[];
  for(const p of points){
    const b=path.at(-1),a=path.at(-2);
    if(b&&p[0]===b[0]&&p[1]===b[1])continue;
    if(a&&((a[0]===b[0]&&b[0]===p[0])||(a[1]===b[1]&&b[1]===p[1])))path.pop();
    path.push(p);
  }
  return path;
}
export function rounded(points,radius=14){
  const path=corners(points);
  let d='M'+path[0].join(' ');
  for(let i=1;i<path.length-1;i++){
    const [x,y]=path[i],a=path[i-1],b=path[i+1];
    const r=Math.min(radius,Math.hypot(a[0]-x,a[1]-y)/2,Math.hypot(b[0]-x,b[1]-y)/2);
    const towards=q=>[x+Math.sign(q[0]-x)*r,y+Math.sign(q[1]-y)*r].join(' ');
    d+=' L'+towards(a)+' Q'+x+' '+y+' '+towards(b);
  }
  return d+' L'+path.at(-1).join(' ');
}

function step(x,y,u,v,vertical){
  const h=(y+v)/2,k=(x+u)/2;
  return vertical?[[x,y],[x,h],[u,h],[u,v]]:[[x,y],[k,y],[k,v],[u,v]];
}
const mid=n=>[n.x+n.w/2,n.y+n.h/2];
function route(s,e){
  const a=e.parent,b=e.child,[ax,ay]=mid(a),[bx,by]=mid(b);
  const sx=Math.sign(bx-ax),sy=Math.sign(by-ay);
  const x=ax+sx*a.w/2,u=bx-sx*b.w/2,y=ay+sy*a.h/2,v=by-sy*b.h/2;
  if(e.hypothesis){
    if(s.bridge&&!s.narrow)return [[x,ay],[u,by]];
    const left=s.narrow&&s.bridge?b.x-24:Math.min(a.x,b.x)-(s.narrow?56:60);
    return [[a.x,ay],[left,ay],[left,by],[b.x,by]];
  }
  if(!s.centered){
    // Long links pass above (or beside) all intervening ranks.
    if(b.depth>a.depth+1){
      const lane=-16;
      return s.vertical?[[ax,y],[ax,y+16],[lane,y+16],[lane,v-16],[bx,v-16],[bx,v]]:
        [[x,ay],[x+18,ay],[x+18,lane],[u-18,lane],[u-18,by],[u,by]];
    }
    return s.vertical?step(ax,y,bx,v,true):step(x,ay,u,by,false);
  }
  if(!sx)return [[ax,y],[bx,v]];
  if(!sy)return [[x,ay],[u,by]];
  if(s.bridge){
    if(!a.role||!b.role){
      return Math.abs(bx-ax)>a.w+24?step(x,ay,u,by,false):step(ax,y,bx,v,true);
    }
    if(s.narrow)return step(ax,y,bx,v,true);
    // The two outer forks share a rail. Fan-out and fan-in use the
    // same midpoint between columns, independent of insertion order.
    if(a.role==='case'||a.role==='effect')return [[x,ay],[bx,ay],[bx,v]];
    if(a.role==='branch'||b.role==='join')return step(x,ay,u,by,false);
    if(Math.abs(by-ay)<a.h)return step(x,ay,u,by,false);
    return step(ax,y,bx,v,true);
  }
  if(b.merge&&Math.abs(b.row-a.row)>1){
    const outer=ax-sx*(a.w/2+32);
    return [[ax,y],[ax,y+sy*18],[outer,y+sy*18],[outer,by],[u,by]];
  }
  if(a.col===0&&!s.narrow&&Math.abs(by-ay)>=a.h)return [[x,ay],[bx,ay],[bx,v]];
  const vert=Math.abs(b.row-a.row)>Math.abs(b.col-a.col)||Math.abs(bx-ax)<a.w+24;
  return vert?step(ax,y,bx,v,true):step(x,ay,u,by,false);
}

export function connector(scene,edge,index){
  const {parent:a,child:b,hypothesis}=edge;
  const points=corners(route(scene,edge));
  const [u,v]=points.at(-1),[x,y]=points.at(-2)||points[0];
  const angle=Math.atan2(v-y,u-x)*180/Math.PI;
  const pending=hypothesis||b.relation==='待查'&&!b.merge;
  const dashed=pending||b.conflict;
  const stroke=hypothesis?'#9275d4':b.conflict?'#d88176':pending?'#aa95d8':b.merge||a.merge?'#a394cf':'#9cacc8';
  const skip=!scene.centered&&b.depth>a.depth+1;
  const label=hypothesis?edge.label:pending||skip||['引出','起点','关联','待查'].includes(b.relation)?'':b.relation;
  const verticalText=!!(hypothesis&&scene.bridge&&scene.narrow);
  const segments=points.slice(1).map(([p,q],i)=>{
    const [l,t]=points[i];
    return {cx:(p+l)/2,cy:(q+t)/2,length:Math.hypot(p-l,q-t)};
  });
  const middle=segments.reduce((a,b)=>a.length>b.length?a:b);
  const svg='<g data-edge="'+index+'" stroke="'+stroke+'" fill="none" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">'+
    '<path d="'+rounded(points)+'"'+(dashed?' stroke-dasharray="5 5"':'')+'/>'+
    '<path transform="translate('+u+' '+v+') rotate('+angle+')" d="M-8 -4L-2 0L-8 4"/></g>';
  return {svg,points,cx:middle.cx,cy:middle.cy,label,verticalText,implicit:!hypothesis&&label===b.label,ink:pending?'#7755b7':b.ink};
}
