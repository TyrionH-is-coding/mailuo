import {clean as e,uid} from './core.mjs';

import {kinds,relations,edgeColors,frame,legendSVG} from './flow-legend.mjs';
export {kinds,relations};
// Old backups stored a node's role as its colour. Upgrade a copy only.
export function normalizedFlow(flow){
  const copy=structuredClone(flow);
  for(const n of copy.nodes){
    n.core??=n.kind==='focus';
    n.candidate??=false;
    if(n.kind==='focus')n.kind='enzyme';
    if(n.kind==='protect')n.kind='molecule';
  }
  return copy;
}
export const W=192,H=84;
export function validFlow(f){
  if(!f||typeof f.title!=='string'||!Array.isArray(f.nodes)||!Array.isArray(f.edges))return false;
  const seen=new Set();
  function valid(r){
    if(!r||typeof r.id!=='string'||!/^[a-zA-Z0-9-]{1,64}$/.test(r.id)||seen.has(r.id))return false;
    seen.add(r.id);
    return typeof r.note==='string';
  }
  if(!f.nodes.every(n=>valid(n)&&typeof n.title==='string'&&typeof n.sub==='string'&&
    (Object.hasOwn(kinds,n.kind)||n.kind==='focus'||n.kind==='protect')&&
    [n.core,n.candidate].every(v=>v===undefined||typeof v==='boolean')&&
    [n.x,n.y].every(x=>Number.isFinite(x)&&Math.abs(x)<1e7)))return false;
  const nodes=new Set(seen);
  return f.edges.every(r=>valid(r)&&nodes.has(r.from)&&nodes.has(r.to)&&r.from!==r.to&&
    typeof r.label==='string'&&Object.hasOwn(relations,r.kind)&&typeof r.dashed==='boolean');
}
export function emptyFlow(title){return {title,nodes:[],edges:[]}}
export function addNode(f,x,y){
  const n={id:uid(),x:Math.round(x),y:Math.round(y),kind:'molecule',core:false,candidate:false,title:'新节点',sub:'',note:''};
  while(f.nodes.some(t=>Math.abs(t.x-n.x)<W+12&&Math.abs(t.y-n.y)<H+14))n.y+=H+45;
  f.nodes.push(n);return n;
}
export function addEdge(f,from,to){
  if(from===to||![from,to].every(id=>f.nodes.some(n=>n.id===id)))return;
  if(f.edges.some(t=>t.from===from&&t.to===to))return;
  const link={id:uid(),from,to,kind:'arrow',dashed:true,label:'',note:''};
  f.edges.push(link);return link;
}
export function removeItem(f,id){
  f.nodes=f.nodes.filter(n=>n.id!==id);
  f.edges=f.edges.filter(r=>r.id!==id&&r.from!==id&&r.to!==id);
}
export function bounds(f){
  if(!f.nodes.length)return {x:0,y:0,w:800,h:500};
  const xs=f.nodes.map(n=>n.x),ys=f.nodes.map(n=>n.y);
  return {x:Math.min(...xs)-W/2-24,y:Math.min(...ys)-H/2-24,
    w:Math.max(...xs)-Math.min(...xs)+W+48,h:Math.max(...ys)-Math.min(...ys)+H+48};
}
export function fitFlow(f,w,h){
  const b=bounds(f),z=Math.max(.025,Math.min(1.35,Math.max(100,w)/b.w,Math.max(100,h)/b.h));
  return {x:(w-b.w*z)/2-b.x*z,y:(h-b.h*z)/2-b.y*z,z};
}
function units(s){return Array.from(s).reduce((t,c)=>t+(c.charCodeAt(0)>255?1.03:/[il .,]/.test(c)?.32:.64),0)}
function line(s,y,size,fill,weight=500){
  let shown=s;
  if(units(s)>14){
    shown='';for(const c of s){if(units(shown+c)>13)break;shown+=c}shown+='…';
  }
  const px=Math.min(size,164/Math.max(1,units(shown)));
  return '<text x="0" y="'+y+'" fill="'+fill+'" font-size="'+px+'" font-weight="'+weight+'" text-anchor="middle">'+e(shown)+'</text>';
}
// Endpoints attach to the facing sides of each card, including after dragging.
export function route(a,b){
  const dx=b.x-a.x,dy=b.y-a.y;
  const vertical=Math.abs(dy)>H+28&&Math.abs(dy)>.58*Math.abs(dx)||Math.abs(dx)<W+8&&Math.abs(dy)>Math.abs(dx)*.42;
  const sign=Math.sign(vertical?dy:dx)||1;
  const offset=vertical?Math.sign(dx)*Math.min(43,Math.abs(dx)*.35):Math.sign(dy)*Math.min(16,Math.abs(dy)*.32);
  const tx=vertical?0:sign,ty=vertical?sign:0;
  const x=a.x+(vertical?offset:sign*W/2),y=a.y+(vertical?sign*H/2:offset);
  const u=b.x-(vertical?offset:sign*(W/2+3)),v=b.y-(vertical?sign*(H/2+3):offset);
  const dist=Math.max(18,Math.abs(vertical?v-y:u-x)*.55);
  return {path:'M'+x+','+y+' C'+[x+tx*dist,y+ty*dist,u-tx*dist,v-ty*dist,u,v].join(' '),
    x:(x+u)/2,y:(y+v)/2,tx,ty,u,v};
}
function wire(r,lookup,selected,interactive){
  const a=lookup.get(r.from),b=lookup.get(r.to);
  const {path,x,y,u,v,tx,ty}=route(a,b);
  const color=edgeColors[r.kind];
  const marker=r.kind==='associate'?'':r.kind==='inhibit'?'M0 -8V8':'M-10 -5L0 0L-10 5Z';
  const lbl=r.label.length>12?Array.from(r.label).slice(0,11).join('')+'…':r.label;
  const sw=2+(selected?1.5:0),bw=Math.ceil(units(lbl)*12)+14;
  const attr=interactive?' data-fid="'+r.id+'" tabindex="0" role="button" aria-label="'+e(a.title+' '+relations[r.kind]+' '+b.title)+'"':'';
  return '<g class="flWire"'+attr+'><title>'+e(a.title+' · '+relations[r.kind]+' · '+b.title)+'</title>'+
    (interactive?'<path d="'+path+'" fill="none" stroke="transparent" stroke-width="19" pointer-events="stroke"/>':'')+
    (selected?'<path d="'+path+'" fill="none" stroke="#ded7ff" stroke-width="10"/>':'')+
    '<path class="flStroke" d="'+path+'" fill="none" stroke="'+color+'" stroke-width="'+sw+'" stroke-linecap="round"'+(r.dashed?' stroke-dasharray="6 5"':'')+'/>'+
    (marker?'<path transform="translate('+u+' '+v+') rotate('+Math.atan2(ty,tx)*180/Math.PI+')" d="'+marker+'" stroke="'+color+'" stroke-width="'+(r.kind==='inhibit'?3:1)+'" fill="'+color+'" stroke-linecap="round"/>':'')+
    (lbl?'<g transform="translate('+x+' '+y+')"><rect x="'+(-bw/2)+'" y="-10" width="'+bw+'" height="20" rx="6" fill="#f8f9fd"/><text text-anchor="middle" y="4" font-size="12" fill="'+color+'">'+e(lbl)+'</text></g>':'')+'</g>';
}
export function flowMarkup(f,selected='',interactive=true){
  if(f.nodes.some(n=>!Object.hasOwn(kinds,n.kind)))f=normalizedFlow(f);
  const nodes=new Map(f.nodes.map(n=>[n.id,n]));
  return '<g font-family="PingFang SC, Microsoft YaHei, sans-serif">'+
    f.edges.map(r=>wire(r,nodes,r.id===selected,interactive)).join('')+f.nodes.map(n=>{
      const [kind,ink]=kinds[n.kind],chosen=n.id===selected;
      const info=[n.title,kind,n.core?'核心研究对象':'',n.candidate?'待验证':''].filter(Boolean).join(' · ');
      const attr=interactive?' data-fid="'+n.id+'" tabindex="0" role="button" aria-label="'+e(info)+'" aria-pressed="'+chosen+'"':'';
      return '<g class="flNode"'+attr+' transform="translate('+n.x+' '+n.y+')"><title>'+e(n.title+(n.sub?' · '+n.sub:''))+'</title>'+
        (chosen?'<rect x="-101" y="-47" width="202" height="94" fill="none" stroke="#dfd7ff" stroke-width="5" rx="19"/>':'')+
        '<rect class="flCard" x="-96" y="-42" width="192" height="84" rx="15" '+frame(n.kind,n.core,n.candidate)+'/>'+
        line(n.title||'新节点',n.sub?-3:7,20,ink,650)+(n.sub?line(n.sub,22,14,'#414b63'):'')+'</g>';
    }).join('')+'</g>';
}
export function exportFlow(f){
  const b=bounds(f);
  if(b.w<550){b.x-=(550-b.w)/2;b.w=550}
  const legend=legendSVG(b.w-50),height=b.h+legend.height+92;
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="'+[b.x,b.y-62,b.w,height].join(' ')+'" width="'+b.w+'" height="'+height+'">'+
    '<rect x="'+b.x+'" y="'+(b.y-62)+'" width="'+b.w+'" height="'+height+'" fill="#f8f9fd"/>'+
    '<g font-family="PingFang SC, Microsoft YaHei, sans-serif"><text x="'+(b.x+25)+'" y="'+(b.y-14)+'" font-weight="600" font-size="24" fill="#22253d">'+e(f.title)+'</text>'+
    '<g transform="translate('+(b.x+25)+' '+(b.y+b.h+15)+')"><path d="M0 -14h'+(b.w-50)+'" stroke="#dce0eb"/>'+legend.html+'</g></g>'+flowMarkup(f,'',false)+'</svg>';
}
