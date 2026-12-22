import {clean as e} from './core.mjs';
import {icon} from './icons.js';
import {kinds,relations,validFlow,normalizedFlow,emptyFlow,addNode,addEdge,removeItem,fitFlow,flowMarkup,exportFlow,W,H} from './flow-model.mjs';
import {legendMarkup,bindLegend,evidence,frames} from './flow-legend.mjs';
import {bindDrawer,drawerGrip} from './inspector.mjs';

const tool=(action,label,symbol,cls='',text='')=>'<button type="button" data-flow="'+action+'" class="'+cls+'" aria-label="'+label+'" title="'+label+'">'+(symbol?icon(symbol,16):'')+text+'</button>';
const option=(value,title,selected)=>'<option value="'+e(value)+'"'+(selected===value?' selected':'')+'>'+e(title)+'</option>';
const input=(key,label,value,max=48)=>'<label>'+label+'<input data-field="'+key+'" maxlength="'+max+'" value="'+e(value)+'"></label>';
export function flowEntry(n,inline=false){
  const f=n.flow;
  if(!validFlow(f))return '';
  return '<button type="button" data-do="'+(inline?'revealFlow':'flow')+'" data-val="'+e(n.id)+'" class="flowEntry"><i>'+icon('map',20)+'</i><span><strong>'+e(f.title||'机制图')+'</strong><small>'+f.nodes.length+' 个节点 · '+f.edges.length+' 条连线</small></span><b>'+(inline?'主图展开':'展开')+' '+icon('right',14)+'</b></button>';
}

export function mountFlow({desk,n,local,save,exit,download,reference}){
  let f=validFlow(n.flow)?normalizedFlow(n.flow):emptyFlow((n.text.split('\n')[0]||'研究')+' · 机制图');
  let selected='',linking=false,source='',pan={x:0,y:0,z:1},drag=null,editing=null,timer=null,refreshSize,autoFit=true;
  const past=[],future=[],previous=document.activeElement;
  const root=document.createElement('section');
  root.className='flowSurface';
  root.setAttribute('aria-label','可编辑机制图');
  root.innerHTML='<header class="flowHead">'+tool('exit','收起机制图','back','flat','收起机制图')+
    '<span class="flDivider"></span><span class="flowParent">'+e(n.text.split('\n')[0])+'</span><span class="flowCrumb">/</span>'+
    '<button data-flow="settings" class="flowName" title="编辑图名"></button>'+legendMarkup()+'<span class="grow"></span><small class="flowSave"></small>'+
    (reference?tool('reference','查看原图','picture','flat','原图'):'')+tool('export','导出机制图 SVG','export','flat','导出')+'</header>'+
    '<div class="flowMain"><div class="flCanvas">'+
    '<div class="flowTools">'+tool('add','新建节点 · N','plus','primary','节点')+tool('link','依次点击起点和终点','branch','flat','连线')+'<span class="flDivider"></span>'+
    tool('undo','撤销','undo','flat')+tool('redo','重做','undo','flat flRedo')+'</div>'+
    '<div class="flSpace" tabindex="0" aria-label="机制图画布"><svg xmlns="http://www.w3.org/2000/svg" class="flScene" width="100%" height="100%"><g class="flWorld"></g></svg></div>'+
    '<div class="flEmpty"><h2>从一个节点开始</h2><p>双击空白处新建节点，或按 N。</p>'+tool('add','添加第一个节点','plus','primary','添加节点')+'</div>'+
    '<div class="flTip" role="status"></div>'+
    '<div class="flowBottom"><div class="flZoom">'+tool('out','缩小','minus')+tool('fit','适应画布','','flPercent','100%')+tool('in','放大','plus')+tool('fit','查看全图','fit')+'</div>'+
    '</div></div>'+
    '<aside class="flEditor" hidden></aside></div>';
  const $=s=>root.querySelector(s);
  const area=$('.flSpace'),svg=$('.flScene'),world=$('.flWorld'),side=$('.flEditor'),tip=$('.flTip');
  const getNode=id=>f.nodes.find(t=>t.id===id);
  const getEdge=id=>f.edges.find(t=>t.id===id);
  const target=()=>getNode(selected)||getEdge(selected);
  const keyFrom=ev=>ev.target.closest('[data-fid]')?.dataset.fid||'';
  const button=k=>$('[data-flow="'+k+'"]');
  for(const child of desk.children)child.inert=true;
  document.getElementById('top').hidden=true;
  desk.classList.add('flowActive');desk.append(root);
  const events=new AbortController();
  const opt={signal:events.signal};
  bindLegend(root,events.signal);
  function message(text){
    clearTimeout(timer);tip.textContent=text;
    if(text&&!linking)timer=setTimeout(()=>tip.textContent='',2700);
  }
  function controls(){
    button('settings').textContent=f.title||'未命名机制图';
    button('undo').disabled=!past.length&&!editing;
    button('redo').disabled=!future.length;
    button('link').setAttribute('aria-pressed',String(linking));
    button('link').classList.toggle('subtle',linking);
    $('.flEmpty').hidden=!!f.nodes.length;
    button('export').disabled=!f.nodes.length;
  }
  function place(){
    world.setAttribute('transform','translate('+pan.x+' '+pan.y+') scale('+pan.z+')');
    $('.flPercent').textContent=Math.round(pan.z*100)+'%';
  }
  function paint(){
    world.innerHTML=flowMarkup(f,linking?source:selected);
    controls();place();
  }
  function fit(){
    autoFit=true;pan=fitFlow(f,area.clientWidth,area.clientHeight);place();
  }
  function zoom(factor,x=area.clientWidth/2,y=area.clientHeight/2){
    autoFit=false;
    const z=Math.max(.025,Math.min(4,pan.z*factor)),ratio=z/pan.z;
    pan={z,x:x-(x-pan.x)*ratio,y:y-(y-pan.y)*ratio};place();
  }
  function commit(old){
    if(JSON.stringify(old)===JSON.stringify(f))return;
    past.push(old);if(past.length>80)past.shift();future.length=0;
    save(f);controls();
  }
  function flush(){
    if(!editing)return;
    const old=editing.before;
    clearTimeout(editing.timer);editing=null;
    commit(old);
  }
  function closePanel(){
    flush();selected='';side.hidden=true;side.replaceChildren();refreshSize=null;
  }
  function cancelLink(){
    linking=false;source='';area.classList.remove('connecting');message('');
  }
  function reveal(t){
    if(autoFit){fit();return}
    if(!t||t.x==null)return;
    const w=area.clientWidth,h=area.clientHeight,x=t.x*pan.z+pan.x,y=t.y*pan.z+pan.y;
    if(x<W*pan.z/2||x>w-W*pan.z/2)pan.x=w/2-t.x*pan.z;
    if(y<H*pan.z/2||y>h-H*pan.z/2)pan.y=h/2-t.y*pan.z;
    place();
  }
  function inspect(id,focus=false){
    flush();selected=id;
    const node=getNode(id),edge=getEdge(id),obj=node||edge;
    if(!obj&&id!=='settings'){closePanel();paint();if(autoFit)fit();return}
    let body='';
    if(node){
      body=input('title','节点名称',node.title)+input('sub','图中副标题',node.sub,72)+
        '<label>节点类别<select data-field="kind">'+Object.entries(kinds).map(([v,[k]])=>option(v,k,node.kind)).join('')+'</select></label>'+
        '<fieldset class="flFrameOptions"><legend>边框标记</legend>'+
        '<label class="flCheck"><input type="checkbox" data-field="core"'+(node.core?' checked':'')+'>粗框 · '+frames.core+'</label>'+
        '<label class="flCheck"><input type="checkbox" data-field="candidate"'+(node.candidate?' checked':'')+'>虚框 · '+frames.candidate+'</label></fieldset>';
    }else if(edge){
      const endpoint=(key,label)=>'<label>'+label+'<select data-field="'+key+'">'+f.nodes.filter(n=>n.id!==edge[key==='from'?'to':'from']).map(n=>option(n.id,n.title,edge[key])).join('')+'</select></label>';
      body=endpoint('from','起点')+endpoint('to','终点')+tool('reverse','交换起点和终点','normal','subtle','反转方向')+
        '<label>作用关系<select data-field="kind">'+Object.entries(relations).map(([v,k])=>option(v,k,edge.kind)).join('')+'</select></label>'+
        input('label','连线文字',edge.label,12)+
        '<label>证据状态<select data-field="dashed">'+option('false','实线 · '+evidence[0],String(edge.dashed))+option('true','虚线 · '+evidence[1],String(edge.dashed))+'</select></label>';
    }else body=input('title','机制图名称',f.title,90);
    const actions=node?'<div class="row">'+tool('branch','添加下游节点 · Tab','plus','subtle','下游节点')+tool('link','从此节点连线','branch','flat','从此连线')+'</div>':'';
    side.innerHTML=drawerGrip+'<div class="panelHead row"><strong>'+(node?'编辑节点':edge?'编辑连线':'机制图设置')+'</strong><span class="grow"></span>'+tool('close','收起编辑栏','close','square flat')+'</div>'+
      '<div id="flFields" class="fields">'+body+(obj?'<label>说明与依据<textarea rows="5" data-field="note" maxlength="6000" placeholder="记录适用范围、来源或疑问">'+e(obj.note)+'</textarea></label>':'')+
      actions+(obj?tool('delete',node?'删除节点及相连的线':'删除连线','close','flDelete flat',node?'删除节点':'删除连线'):'')+'</div>';
    side.hidden=false;
    refreshSize=bindDrawer(side,local,()=>reveal(node),true);
    side.querySelector('.drawerGrip').setAttribute('aria-controls','flFields');
    paint();reveal(node);
    if(focus){const field=side.querySelector('input:not([type=checkbox])');field?.focus();field?.select()}
  }
  function startLink(id){
    closePanel();linking=true;source=id||'';
    area.classList.add('connecting');message(source?'点击终点 · Esc 取消':'先点起点，再点终点 · Esc 取消');
    paint();if(autoFit)fit();
  }
  function choose(id,focus=false){
    if(!linking){inspect(id,focus);return}
    if(!id){cancelLink();inspect('');return}
    if(!getNode(id))return;
    if(!source){startLink(id);return}
    if(id===source){message('请选择另一个节点作为终点');return}
    const old=structuredClone(f),edge=addEdge(f,source,id);
    if(!edge){message('这两个节点已经有同向连线');return}
    cancelLink();commit(old);inspect(edge.id);
  }
  function create(x,y,parent){
    flush();cancelLink();
    const old=structuredClone(f);
    const t=addNode(f,x??(area.clientWidth/2-pan.x)/pan.z,y??(area.clientHeight/2-pan.y)/pan.z);
    if(parent)addEdge(f,parent.id,t.id);
    commit(old);inspect(t.id,true);
  }
  function undo(redo){
    flush();cancelLink();
    const from=redo?future:past,to=redo?past:future;
    if(!from.length)return;
    to.push(f);f=from.pop();save(f);inspect(target()?selected:'');if(autoFit)fit();
  }
  function run(cmd){
    flush();
    const node=getNode(selected),edge=getEdge(selected);
    switch(cmd){
      case 'exit':
        cancelLink();events.abort();observer?.disconnect();root.remove();
        for(const child of desk.children)child.inert=false;
        desk.classList.remove('flowActive');document.getElementById('top').hidden=false;
        exit();previous?.isConnected&&previous.focus?.({preventScroll:true});break;
      case 'settings':cancelLink();inspect('settings',true);break;
      case 'add':create();break;
      case 'branch':if(node)create(node.x+W+74,node.y,node);break;
      case 'link':if(linking){cancelLink();paint()}else startLink(node?.id);break;
      case 'close':inspect('');break;
      case 'reverse':if(edge){
        if(f.edges.some(t=>t.from===edge.to&&t.to===edge.from))return message('已存在反向连线');
        const old=structuredClone(f);[edge.from,edge.to]=[edge.to,edge.from];commit(old);inspect(edge.id);
      }break;
      case 'delete':if(node||edge){
        const old=structuredClone(f);removeItem(f,selected);commit(old);inspect('');message('已删除，可撤销');
      }break;
      case 'undo':undo(false);break;
      case 'redo':undo(true);break;
      case 'fit':fit();break;
      case 'in':zoom(1.2);break;
      case 'out':zoom(1/1.2);break;
      case 'export':download(exportFlow(f),'svg');break;
      case 'reference':reference?.();break;
    }
  }
  root.addEventListener('click',ev=>{
    const cmd=ev.target.closest('[data-flow]')?.dataset.flow;
    if(cmd){ev.preventDefault();run(cmd)}
  });
  side.addEventListener('input',ev=>{
    const field=ev.target,key=field.dataset.field;if(!key)return;
    const obj=target()||f;
    if(!Object.hasOwn(obj,key))return;
    if((key==='from'||key==='to')&&f.edges.some(t=>t!==obj&&t.from===(key==='from'?field.value:obj.from)&&t.to===(key==='to'?field.value:obj.to))){
      field.value=obj[key];message('已存在相同连线');return;
    }
    if(!editing)editing={before:structuredClone(f)};
    obj[key]=field.type==='checkbox'?field.checked:key==='dashed'?field.value==='true':field.value;
    clearTimeout(editing.timer);editing.timer=setTimeout(flush,550);
    $('.flowSave').textContent='编辑中…';paint();
    if(field.tagName==='SELECT'||field.type==='checkbox'){flush();if(key==='from'||key==='to')inspect(obj.id)}
  });
  side.addEventListener('focusout',flush);
  const point=ev=>{const r=area.getBoundingClientRect();return {x:ev.clientX-r.left,y:ev.clientY-r.top}};
  area.onpointerdown=ev=>{
    if(ev.button!==0||drag)return;
    flush();
    const id=keyFrom(ev),node=linking?null:getNode(id);
    drag={id,pointer:ev.pointerId,moved:false,node,x:ev.clientX,y:ev.clientY,ox:node?.x??pan.x,oy:node?.y??pan.y};
    area.setPointerCapture(ev.pointerId);
  };
  area.onpointermove=ev=>{
    if(!drag||drag.pointer!==ev.pointerId)return;
    const dx=ev.clientX-drag.x,dy=ev.clientY-drag.y;
    if(!drag.moved&&Math.hypot(dx,dy)<4)return;
    if(!drag.moved&&drag.node)drag.before=structuredClone(f);
    drag.moved=true;autoFit=false;area.classList.add('grabbing');
    if(drag.node){
      drag.node.x=Math.round(drag.ox+dx/pan.z);drag.node.y=Math.round(drag.oy+dy/pan.z);paint();
    }else{pan.x=drag.ox+dx;pan.y=drag.oy+dy;place()}
  };
  area.onpointerup=area.onpointercancel=area.onlostpointercapture=ev=>{
    if(!drag||drag.pointer!==ev.pointerId)return;
    const d=drag;drag=null;area.classList.remove('grabbing');
    if(d.moved){
      if(d.before)commit(d.before);
      return;
    }
    if(ev.type!=='pointerup')return;
    choose(d.id);
  };
  area.onclick=ev=>{
    // Keyboard and assistive technology may dispatch a click without a pointer.
    if(!ev.detail&&keyFrom(ev))choose(keyFrom(ev));
  };
  area.ondblclick=ev=>{
    if(linking||ev.defaultPrevented)return;
    const id=keyFrom(ev)||selected;
    if(id&&id!=='settings')inspect(id,true);
    else{const pt=point(ev);create((pt.x-pan.x)/pan.z,(pt.y-pan.y)/pan.z)}
  };
  area.addEventListener('wheel',ev=>{
    ev.preventDefault();const pt=point(ev);
    if(ev.ctrlKey||ev.metaKey||ev.deltaMode||Math.abs(ev.deltaY)>=70)zoom(Math.exp(-ev.deltaY*.004),pt.x,pt.y);
    else{autoFit=false;pan.x-=ev.deltaX;pan.y-=ev.deltaY;place()}
  },{passive:false});
  document.addEventListener('keydown',ev=>{
    if(ev.defaultPrevented||ev.isComposing||document.querySelector('dialog[open]'))return;
    const input=ev.target.closest('input,textarea,select'),key=ev.key.toLowerCase();
    if(input){
      if(key==='escape'||(key==='enter'&&input.tagName==='INPUT')){
        ev.preventDefault();input.blur();area.focus();
      }
      return;
    }
    const cmd=(ev.ctrlKey||ev.metaKey)?(key==='z'?ev.shiftKey?'redo':'undo':null):
      key==='escape'?(linking?'link':selected?'close':'exit'):
      key==='tab'&&getNode(selected)&&!ev.shiftKey&&(ev.target===area||keyFrom(ev))?'branch':
      ({n:'add',l:'link',delete:'delete',backspace:'delete','+':'in','=':'in','-':'out','0':'fit'})[key];
    if(keyFrom(ev)&&(key==='enter'||key===' ')){ev.preventDefault();choose(keyFrom(ev),true);return}
    if(cmd){ev.preventDefault();run(cmd)}
  },opt);
  function resize(){
    if(!root.isConnected||side.classList.contains('resizing'))return;
    reveal(getNode(selected));
  }
  const observer=window.ResizeObserver?new window.ResizeObserver(resize):null;
  observer?.observe(area);
  window.addEventListener('resize',()=>{refreshSize?.();resize()},opt);
  paint();fit();area.focus({preventScroll:true});
  return {
    pending:()=>!!editing||!!drag?.before,
    status:label=>{if(!editing){
      $('.flowSave').textContent=label;
      $('.flowSave').classList.toggle('failed',label==='保存失败');
    }}
  };
}
