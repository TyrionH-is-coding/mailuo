import {clean as e,cut} from './core.mjs';
import {flowMarkup,bounds,validFlow} from './flow-model.mjs';
import {relations,kinds,evidence} from './flow-legend.mjs';
import {icon} from './icons.js';
import {rounded} from './map-links.mjs';

// A case with a fork, two observations, a joint assessment and a possible
// explanation has two parallel paths. Put the return arrow between the
// observation and effect, outside the fork. Use topology only, never titles.
function caseSlots(all,canvas,narrow){
  const by=new Map(all.map(n=>[n.id,n]));
  const effect=by.get(canvas.explanation?.from),join=by.get(effect?.parents[0]);
  if(effect?.parents.length!==1||join?.parents.length!==2)return;
  const [first,second]=join.parents.map(id=>by.get(id));
  const branch=by.get(first?.parents[0]);
  if(!branch||second?.parents[0]!==branch.id||branch.parents[0]!==canvas.center)return;
  const kids=n=>n?all.filter(v=>v.parents.length===1&&v.parents[0]===n.id):[];
  const root=all[0],clinical=kids(root).find(n=>n!==branch);
  const follow=kids(effect);
  // Prefer the existing spine, so adding notes to a side branch never swaps it.
  const model=follow.find(n=>canvas.positions?.[n.id]?.[0]===0)||follow.find(n=>kids(n).length)||follow.at(-1);
  const question=follow.find(n=>n!==model),rescue=kids(model)[0],plan=kids(rescue)[0];
  const slots=new Map();
  function at(n,role,wide,phone){
    if(n)slots.set(n.id,{role,slot:narrow?phone:wide});
  }
  at(root,'case',[1,2],[0,0]);
  at(clinical,'clinical',[0,3],[1,0]);
  at(branch,'branch',[0,.5],[.5,1]);
  at(first,'first',[1,0],[0,2]);
  at(second,'second',[1,1],[1,2]);
  at(join,'join',[2,.5],[.5,3]);
  at(effect,'effect',[2,2],[.5,4]);
  at(question,'question',[3,.5],[0,5]);
  at(model,'model',[3,3],[1,5]);
  at(rescue,'rescue',[2,3],[1,6]);
  at(plan,'plan',[1,3],[0,6]);
  return slots;
}

// Positions are project data, not derived from the language of a note.
// New branches grow away from the centre. Reserve the chosen slots first.
export function centeredLayout(ns,canvas,compact=false,narrow=false,all=ns){
  if(canvas?.layout!=='center'||!ns.length||ns[0].id!==canvas.center)return null;
  const grid=new Map(),used=new Set(),placed=new Map(),edges=[];
  const bridge=caseSlots(all,canvas,narrow);
  const slots=narrow&&canvas.portrait||canvas.positions;
  const w=compact?202:224,h=narrow?100:compact?104:112;
  const stepX=narrow?w+30:bridge?w+(compact?58:76):w+108,stepY=narrow?h+38:h+(compact?42:50);
  const assign=(id,x,y)=>{grid.set(id,[x,y]);used.add(x+','+y)};
  if(bridge){
    for(const [id,preset] of bridge)assign(id,...preset.slot);
    // Keep the two shared fork rails free when a new branch is appended.
    if(!narrow){assign(Symbol(),0,2);assign(Symbol(),3,2)}
  }else assign(canvas.center,0,0);
  for(const n of ns){
    if(grid.has(n.id))continue;
    const slot=!bridge&&slots?.[n.id];
    if(Array.isArray(slot)&&slot.length===2&&slot.every(x=>Number.isFinite(x)&&Number.isInteger(x*2)&&Math.abs(x)<64)&&!used.has(slot.join(',')))assign(n.id,...slot);
  }
  const nodes=ns.map(n=>{
    const incoming=n.parents.map(id=>placed.get(id)).filter(Boolean);
    if(!grid.has(n.id)){
      const [x,y]=grid.get(n.parents[0])||[0,0];
      let dx=Math.sign(x),dy=dx?0:Math.sign(y);
      if(!dx&&!dy)dx=used.has('-1,0')?1:-1;
      if(bridge){dx=narrow?0:x<1.5?-1:1;dy=narrow?1:0;}
      let i=0;
      while(true){
        const shift=i%2?-(i+1)/2:i/2;
        const a=x+dx+(dy?shift:0),b=y+dy+(dx?shift:0);
        if(![...grid.values()].some(([u,v])=>Math.abs(u-a)<1&&Math.abs(v-b)<1)){assign(n.id,a,b);break}
        i++;
      }
    }
    const [col,row]=grid.get(n.id);
    const role=bridge?.get(n.id)?.role;
    // Give a central return label its own gap. Keep both flanks equally spaced.
    const offset=bridge&&!narrow&&col>=2?(compact?54:44):0;
    const card={...n,role,x:col*stepX+offset-w/2,y:row*stepY-h/2,w,h,col,row,
      depth:incoming.length?1+Math.max(...incoming.map(t=>t.depth)):0,
      foldSide:bridge?(narrow?(role==='rescue'?'left':'bottom'):({case:'left',effect:'right',branch:'right',first:'right',second:'right',model:'left',rescue:'left'})[role]||'bottom'):n.id===canvas.center?'top':col<0?'left':col>0?'right':row<0?'top':'bottom'};
    placed.set(n.id,card);
    for(const parent of incoming)edges.push({parent,child:card});
    return card;
  });
  const a=Math.max(...nodes.map(t=>Math.abs(t.col)))*stepX+w/2;
  const top=Math.min(bridge?-h/2:Infinity,...nodes.map(t=>t.y));
  const bottom=Math.max(bridge?(narrow?6:3)*stepY+h/2:-Infinity,...nodes.map(t=>t.y+t.h));
  const gutter=narrow?36:bridge?20:16;
  // Fixed frame during fold/unfold. Extra notes may grow beyond the template.
  const left=bridge?Math.min(-w/2,...nodes.map(n=>n.x)):-a;
  const right=bridge?Math.max((narrow?stepX:3*stepX+(compact?54:44))+w/2,...nodes.map(n=>n.x+w)):a;
  for(const n of nodes){n.x+=gutter-left;n.y+=16-top}
  // A proposed explanation points back at the observation. It must never
  // turn the note hierarchy (or keyboard/ancestor navigation) into a cycle.
  const source=placed.get(canvas.explanation?.from);
  const joinsBranches=source && (source.parents.length>1 || source.parents.some(id=>placed.get(id)?.parents.length>1));
  if(joinsBranches && (bridge||source.row>0 && source.col===0 && !nodes.some(n=>n.row===0&&n.col<0))){
    edges.push({parent:source,child:nodes[0],hypothesis:true,label:cut(canvas.explanation.label,12)});
  }
  return {nodes,edges,centered:true,bridge:!!bridge,width:right-left+2*gutter,height:bottom-top+32,compact,vertical:false,narrow};
}

// The readable view and the editor share the exact same flow data.
export function extendScene(scene,note,width,height){
  const card=scene.nodes.find(n=>n.id===note?.id),f=note?.flow;
  if(!card||!f?.nodes?.length||!validFlow(f))return scene;
  const b=bounds(f);
  const factor=Math.min(1,Math.max(.68,Math.min(920/b.w,528/b.h)));
  const w=Math.max(540,Math.ceil(b.w*factor)+24),h=Math.ceil(b.h*factor)+86;
  const horizontal=width/Math.max(height,1)>1.48&&width>850;
  const gap=52,frame={id:note.id,f,b,w,h,horizontal};
  const dx=horizontal?0:Math.max(0,(w-scene.width)/2);
  const dy=horizontal?Math.max(0,(h-scene.height)/2):0;
  for(const node of scene.nodes){node.x+=dx;node.y+=dy}
  frame.x=horizontal?scene.width+gap:Math.max(0,(scene.width-w)/2);
  frame.y=horizontal?Math.max(0,(scene.height-h)/2):scene.height+gap;
  const x=card.x+card.w/2,y=card.y+card.h;
  // A follow-up can occupy the column below the diagram's source. Leave
  // the centre free for its branch and fold control, in both orientations.
  const blocked=scene.centered&&scene.nodes.some(n=>n.y>=y&&n.x<=x&&x<=n.x+n.w);
  const side=card.x+card.w,sy=y-24;
  if(scene.bridge&&card.role==='effect'){
    // The mechanism branches off below the effect, clear of the lateral fork.
    const lane=Math.max(...scene.nodes.map(n=>n.x+n.w))+16;
    const turn=y+Math.min(20,scene.narrow?14:18);
    if(horizontal){
      const fork=scene.nodes.find(n=>n.role==='model'||n.role==='question');
      const rail=fork?fork.x+fork.w/2:side;
      const end=Math.max(frame.y+25,Math.min(frame.y+h-25,card.y+card.h/2));
      frame.path=rounded([[rail,card.y+card.h/2],[frame.x-24,card.y+card.h/2],[frame.x-24,end],[frame.x,end]]);
      frame.joint=[rail,card.y+card.h/2];
      scene.width+=gap+w;scene.height=Math.max(scene.height,h);
    }else{
      const target=frame.x+w/2;
      const root=scene.nodes[0];
      const track=scene.narrow?lane:root.x-22;
      const start=scene.narrow?[[side,sy],[track,sy]]:[[x,y],[x,turn],[track,turn]];
      frame.path=rounded([...start,[track,frame.y-26],[target,frame.y-26],[target,frame.y]]);
      scene.width=Math.max(scene.width,w);scene.height+=gap+h;
    }
  }else if(horizontal&&blocked&&!scene.nodes.some(n=>n.x>=side&&n.y<=sy&&sy<=n.y+n.h)){
    const end=Math.max(frame.y+40,Math.min(sy,frame.y+h-40));
    const mid=(side+frame.x)/2;
    frame.path=`M${side} ${sy} C${mid} ${sy} ${mid} ${end} ${frame.x} ${end}`;
    scene.height=Math.max(scene.height,h);
    scene.width+=gap+w;
  }else if(horizontal){
    const lane=blocked?side+24:x;
    const lead=blocked?`M${side} ${sy} Q${lane} ${sy} ${lane} ${y}`:`M${x} ${y}`;
    const end=frame.y+h*.52,base=Math.max(scene.height+dy+10,end+42);
    frame.path=lead+' Q'+lane+' '+base+' '+(lane+28)+' '+base+' H'+(frame.x-43)+' Q'+(frame.x-25)+' '+base+' '+(frame.x-25)+' '+(base-18)+' V'+(end+20)+' Q'+(frame.x-25)+' '+end+' '+frame.x+' '+end;
    scene.height=Math.max(base+4,h);
    scene.width+=gap+w;
  }else{
    const lane=side+24;
    const mid=frame.x+w/2,bend=frame.y-gap/2;
    frame.path=blocked?`M${side} ${sy} Q${lane} ${sy} ${lane} ${y} V${bend-16} Q${lane} ${bend} ${lane-16} ${bend} H${mid+16} Q${mid} ${bend} ${mid} ${bend+16} V${frame.y}`:
      `M${x} ${y} V${bend} H${mid} V${frame.y}`;
    scene.width=Math.max(scene.width,w);
    scene.height+=gap+h;
  }
  card.expanded=true;scene.inline=frame;
  return scene;
}

export function inlineWire(g){
  return '<path d="'+g.path+'" stroke="#9683d6" stroke-width="1.9" stroke-linecap="round" fill="none"/>'+
    (g.joint?'<circle cx="'+g.joint[0]+'" cy="'+g.joint[1]+'" r="3.6" fill="#9683d6" stroke="#fff" stroke-width="1.4"/>':'');
}
export function inlineDiagram(g){
  const {id,f,b,x,y,w,h}=g;
  const button=(key,sym,label)=>'<button type="button" data-do="'+key+'" data-val="'+e(id)+'" title="'+label+'">'+icon(sym,15)+label+'</button>';
  return '<section class="inlineFlow" aria-label="主图中的机制图" style="left:'+x+'px;top:'+y+'px;width:'+w+'px;height:'+h+'px">'+
    '<div class="inlineHead"><strong>'+e(cut(f.title,34))+'</strong>'+
    button('zoomFlow','focus','放大')+button('flow','pencil','编辑')+button('inline','merge','收起')+'</div>'+
    '<svg class="inlineDrawing" viewBox="'+[b.x,b.y,b.w,b.h].join(' ')+'" aria-label="'+e(f.title)+'">'+flowMarkup(f)+'</svg>'+
    '<footer><span>实线 · 有直接证据</span><span>虚线 · 推测或待验证</span><span>绿色 ⊣ 抑制</span><span>红色 → 促进</span></footer></section>';
}
export function inlineSVG(g){
  const {f,b,x,y,w,h}=g;
  return inlineWire(g)+'<g transform="translate('+x+' '+y+')"><rect width="'+w+'" height="'+h+'" rx="20" fill="#fff" stroke="#dcddec"/>'+
    '<text x="22" y="32" font-weight="600" fill="#242438" font-size="18">'+e(cut(f.title,36))+'</text>'+
    '<svg x="12" y="44" width="'+(w-24)+'" height="'+(h-86)+'" viewBox="'+[b.x,b.y,b.w,b.h].join(' ')+'">'+flowMarkup(f,'',false)+'</svg>'+
    '<text x="24" y="'+(h-15)+'" font-size="14" fill="#5a5874">实线 · 有直接证据　　虚线 · 推测或待验证　　绿色 ⊣ 抑制　　红色 → 促进</text></g>';
}
export function inspectFlow(f,id){
  const n=f.nodes.find(n=>n.id===id),r=f.edges.find(r=>r.id===id);
  if(n)return {title:n.title,status:[kinds[n.kind]?.[0],n.core?'核心研究对象':'',n.candidate?'待验证':''].filter(Boolean).join(' · '),body:[n.sub,n.note].filter(Boolean).join('\n')};
  if(!r)return;
  const name=id=>f.nodes.find(t=>t.id===id)?.title;
  return {title:name(r.from)+' · '+relations[r.kind]+' · '+name(r.to),status:evidence[Number(r.dashed)],body:[r.label,r.note].filter(Boolean).join('\n')};
}
