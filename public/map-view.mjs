import {types,clean as escape,cut,layout} from './core.mjs';
import {icon} from './icons.js';
import {connector} from './map-links.mjs';
export {connector};
import {inlineDiagram,inlineSVG,inlineWire} from './case-map.mjs';

const colors={
  iris:  ['#6444cd','#f0ecff','#ac9be9'],
  ocean: ['#3666c6','#eaf2ff','#91b2ed'],
  pine:  ['#107f70','#e4f6f0','#72c5b1'],
  honey: ['#ab6314','#fff1dd','#e5b074'],
  rose:  ['#c2524a','#ffedeb','#e3958b'],
  sky:   ['#277eaa','#e5f4fb','#86bad9'],
  shadow:['#57637f','#ecf0f6','#a7b2c7']
};
const lanes=['ocean','pine','honey','iris','sky'];
const byType={jade:'pine',blue:'ocean',gold:'honey',plum:'iris',rust:'rose',slate:'shadow'};

// Preserve the color of a line of reasoning through type changes. A counterexample
// stays distinct even when it shares a parent with supporting observations.
export function decorate(scene,map){
  const records=new Map(map?.records?.map(r=>[r.id,r])||[]);
  const roots=scene.nodes.filter(n=>!n.parents.length);
  const lanesById=new Map();
  let next=0;
  for(const n of scene.nodes){
    const root=!n.parents.length&&roots.length===1;
    const merge=n.parents.length>1;
    const conflict=n.type==='反例'||n.relation==='相悖';
    const [symbol,tone]=types[n.type]||types['记录'];
    let lane=lanesById.get(n.parents[0]);
    if(!lane)lane=lanes[next++%lanes.length];
    if(root||merge){lane='iris';next=0}
    if(!root&&!merge)lanesById.set(n.id,lane);
    const style=conflict?'rose':root||merge?'iris':map?lane:byType[tone];
    const [ink,tint,line]=colors[style];
    const proof=n.refs?.map(id=>records.get(id)).find(Boolean);
    Object.assign(n,{root,merge,conflict,ink,tint,line,
      symbol:n.label==='线索'?'search':n.label==='待查'?'question':n.label==='判断'?'status':symbol,
      proof:proof?.source||proof?.text||map?.project?.question||''});
  }
  return scene;
}

export function ancestry(scene,id){
  const links=new Set(),nodes=new Set([id]);
  // Walk both ways independently: going up must not also select every sibling.
  const walk=down=>{
    const todo=[id],seen=new Set(todo);
    while(todo.length){
      const item=todo.pop();
      scene.edges.forEach(({parent,child,hypothesis},i)=>{
        if(hypothesis){if(parent.id===id||child.id===id)links.add(i);return}
        const [from,to]=down?[parent,child]:[child,parent];
        if(from.id!==item)return;
        links.add(i);
        if(!seen.has(to.id)){seen.add(to.id);nodes.add(to.id);todo.push(to.id)}
      });
    }
  };
  walk(true);walk(false);return {nodes,links};
}

function shortCode(n){
  if(Number.isSafeInteger(n.discussionNo))return 'N'+String(n.discussionNo).padStart(2,'0');
  return /^N\d+$/.test(n.id)?n.id:'';
}
export function worldMarkup(scene,map,selected,folded,proof){
  const strokes=scene.edges.map((edge,i)=>connector(scene,edge,i));
  const paths='<svg class="paths" width="'+scene.width+'" height="'+scene.height+'" aria-hidden="true">'+strokes.map(e=>e.svg).join('')+(scene.inline?inlineWire(scene.inline):'')+'</svg>';
  const labels=strokes.map(({cx,cy,label,ink,implicit,verticalText},i)=>!label?'':'<span data-link="'+i+'" class="rel ml-relation'+(verticalText?' upright':'')+(implicit?' implicit':'')+'" style="left:'+cx+'px;top:'+cy+'px;color:'+ink+'">'+escape(label)+'</span>').join('');
  const nodes=scene.nodes.map(n=>{
    const id=escape(n.id),label=escape(n.label||n.type),pressed=n.id===selected;
    const style='left:'+n.x+'px;top:'+n.y+'px;width:'+n.w+'px;height:'+n.h+'px;--ink:'+n.ink+';--tint:'+n.tint+';--wire:'+n.line;
    const tag='<span class="nodeTag"><i>'+icon(n.symbol,15)+'</i>'+label+'</span>';
    const code=shortCode(n);
    const count=map?'<small>'+icon('stack',13)+n.refs.length+' 条依据</small>':n.pinned?icon('pin',14):code?'<span aria-hidden="true" class="nodeCode">'+code+'</span>':'';
    const source=map&&proof?'<span class="proof">'+icon('book',14)+'<span>'+escape(cut(n.proof,50))+'</span></span>':'';
    const closed=folded.has(n.id);
    const toggle=n.children?'<button class="fold" data-do="fold" data-val="'+id+'" aria-expanded="'+!closed+'" aria-label="'+(closed?'展开 '+n.children+' 个分支':'折叠分支')+'">'+icon(closed?'plus':'minus',12)+(closed?n.children:'')+'</button>':'';
    return '<div class="nodebox ml-card'+(n.w<212?' slim':'')+(n.h>=120?' tall':'')+(n.hasFlow?' has-flow':'')+(n.root?' root':'')+(n.merge?' merge':'')+(n.conflict?' conflict':'')+'" data-fold="'+(n.foldSide||'')+'" style="'+style+'">'+
      '<div role="button" tabindex="0" class="node'+(pressed?' chosen':'')+'" data-do="select" aria-pressed="'+pressed+'" data-val="'+id+'" title="'+escape(cut(n.title,120))+'">'+
      '<span class="nodeTop">'+tag+count+'</span><strong>'+escape(cut(n.title,64))+'</strong>'+source+'</div>'+toggle+
      (n.hasFlow?'<button class="flowBadge" data-do="inline" data-val="'+id+'" aria-label="'+(n.expanded?'收起机制图':'在主图中展开机制图')+'" aria-expanded="'+!!n.expanded+'">'+icon('map',14)+(n.expanded?' 收起 ':' 机制图 ')+icon(n.expanded?'minus':'plus',12)+'</button>':'')+'</div>';
  }).join('');
  return paths+labels+nodes+(scene.inline?inlineDiagram(scene.inline):'');
}

// Standalone SVG for local use in slides. No remote fonts, document URLs,
// file paths, histories or hidden node bodies are embedded.
function lines(text,width,size,limit){
  const parts=String(text||'').trim().replace(/\s+/g,' ').match(/[A-Za-z0-9.\-]+|./gu)||[];
  const length=s=>Array.from(s).reduce((n,c)=>n+(!/^[\x00-\x7f]$/.test(c)?1.03:/[ .il]/.test(c) ? .32 : /[A-Z]/.test(c) ? .71 : .6)*size,0);
  // Fit short Chinese titles on two balanced lines. Prefer a word boundary
  // and keep closing punctuation with the preceding phrase.
  const str=parts.join('');
  if(limit>=2&&length(str)>width&&length(str)<=width*2&&typeof Intl.Segmenter==='function'){
    const breaks=new Intl.Segmenter('zh-CN',{granularity:'word'}).segment(str);
    let best=null;
    for(const {index} of breaks){
      const left=str.slice(0,index).trim(),right=str.slice(index).trim();
      if(!left||!right||/^[，。、？！：,.?）)]/.test(right)||/[（(]$/.test(left))continue;
      const a=length(left),b=length(right);
      if(a>width||b>width)continue;
      const score=Math.abs(a-b-size*.8)+(/[的从与和将把在能有为第]$/.test(left)?size:0);
      if(!best||score<best.score)best={score,result:[left,right]};
    }
    if(best)return best.result;
  }
  const words=parts.flatMap(s=>length(s)>width?Array.from(s):[s]),out=[''];
  for(const word of words){
    let i=out.length-1;
    if(length(out[i]+word)>width&&out[i]&&!/^[，。、？！：,.?]$/.test(word)){
      if(out.length===limit){out[i]=Array.from(out[i].trimEnd()).slice(0,-1).join('')+'…';break}
      out.push(word.trimStart());
    }else out[i]+=word;
  }
  return out;
}
export function exportDrawing(ns,map,name,caption,display=null){
  const doc=display||decorate(layout(ns,false,false),map);
  const margin=56,width=Math.max(760,doc.width+margin*2),x=(width-doc.width)/2;
  const subtitle=lines(caption,width-2*margin,16,3),dy=112+subtitle.length*24;
  const height=dy+doc.height+70;
  const txt=(x,y,s,size,color,weight=400,extra='')=>'<text x="'+x+'" y="'+y+'" font-size="'+size+'" font-weight="'+weight+'" fill="'+color+'" '+extra+'>'+escape(s)+'</text>';
  const wire=doc.edges.map((edge,i)=>connector(doc,edge,i));
  const label=wire.map(({label,cx,cy,ink,implicit,verticalText})=>{
    if(verticalText)return '<g transform="translate('+cx+' '+cy+') rotate(-90)"><rect x="-46" y="-10" width="92" height="20" rx="6" fill="#f8f9fd"/>'+txt(0,4,label,11,ink,500,'text-anchor="middle"')+'</g>';
    const w=Math.max(36,label.length*12+14);
    return label&&(!map||!implicit)?'<rect x="'+(cx-w/2)+'" y="'+(cy-10)+'" width="'+w+'" height="20" rx="6" fill="#f8f9fd"/>'+txt(cx,cy+4,label,11,ink,500,'text-anchor="middle"'):'';
  }).join('');
  const cards=doc.nodes.map(n=>{
    const color=n.root?'#ffffff':n.ink;
    const frame=n.root?'url(#ink)':n.merge?'#f5f2ff':'white';
    const title=lines(n.title,n.w-34,16,n.h>=120?3:2);
    const y=n.h>=120?title.length===3?65:72:64;
    const contour=n.root?'<g clip-path="url(#corner)" stroke="#eee8ff" opacity=".16" stroke-width=".9" fill="none">'+
      Array.from({length:10},(_,i)=>'<path d="M'+(n.w-104+10*i)+' '+n.h+' Q'+(n.w-70+7*i)+' '+(n.h-54+5*i)+' '+n.w+' '+(n.h-68+6*i)+'"/>').join('')+'</g>':'';
    const badge=icon(n.symbol,16).replace('currentColor',color).replace('<svg','<svg x="21" y="20"');
    const edge=n.root?'#674ada':n.merge?'#b8a8f5':'#dce0eb';
    return '<g transform="translate('+n.x+' '+n.y+')">'+
      '<rect width="'+n.w+'" height="'+n.h+'" rx="15" y="4" fill="#26214b" opacity=".05"/>'+
      '<rect width="'+n.w+'" height="'+n.h+'" rx="15" fill="'+frame+'" stroke="'+edge+'"/>'+
      contour+'<rect x="16" y="15" width="26" height="26" rx="8" fill="'+(n.root?'#876ffc':n.tint)+'"/>'+badge+
      txt(49,33,n.label||n.type,13,color,600)+
      (map?txt(n.w-16,32,n.refs.length+' 条依据',12,n.root?'#ede7ff':'#737992',400,'text-anchor="end"'):txt(n.w-16,32,shortCode(n),11,n.root?'#e5dcff':'#858ba1',500,'text-anchor="end"'))+
      title.map((t,i)=>txt(16,y+i*23,t,16,n.root?'white':'#232039',600)).join('')+'</g>';
  }).join('');
  return '<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'" viewBox="0 0 '+width+' '+height+'" font-family="PingFang SC, Microsoft YaHei, Heiti SC, sans-serif">'+
    '<title>'+escape(name)+'</title><defs><linearGradient id="ink" x2="1" y2="1"><stop stop-color="#8066fa"/><stop offset="1" stop-color="#5435c0"/></linearGradient>'+
    '<clipPath id="corner"><rect rx="15" width="210" height="'+(map?132:108)+'"/></clipPath><pattern id="grain" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r=".85" fill="#e0e2ef"/></pattern></defs>'+
    '<rect width="'+width+'" height="'+height+'" fill="#f8f9fd"/><rect y="'+(dy-40)+'" width="'+width+'" height="'+(height-dy+40)+'" fill="url(#grain)"/>'+
    txt(margin,51,lines(name,width-2*margin,26,1)[0],26,'#211e36',700)+
    subtitle.map((s,i)=>txt(margin,83+i*24,s,16,'#606581')).join('')+
    '<g transform="translate('+x+' '+dy+')">'+wire.map(w=>w.svg).join('')+label+cards+(doc.inline?inlineSVG(doc.inline):'')+'</g></svg>';
}
