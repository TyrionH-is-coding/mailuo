import {clean} from './core.mjs';
import {icon} from './icons.js';

export const isPicture=f=>/^image\/(png|jpeg|webp|gif)$/.test(f?.mime);
export const isDiagram=f=>isPicture(f)&&f.role==='mechanism';
const fileURL=f=>'/api/files/'+encodeURIComponent(f.id);

export function diagrams(files){
  const items=files.filter(isDiagram);
  return items.map((f,i)=>{
    const label='机制图'+(items.length>1?' '+(i+1):'');
    const title=clean(f.figureTitle||f.name);
    return '<details class="mechanism" open><summary>'+icon('picture',16)+'<b>'+label+'</b><span title="'+title+'">'+title+'</span>'+icon('down',15)+'</summary>'+
      '<button type="button" class="figurePreview" data-do="viewFigure" data-val="'+clean(f.id)+'" aria-label="放大查看'+label+'">'+
      '<img src="'+fileURL(f)+'" alt="'+title+'" draggable="false"><span>'+icon('fit',15)+'放大查看</span></button>'+
      (f.figureCaption?'<p>'+clean(f.figureCaption)+'</p>':'')+'</details>';
  }).join('');
}

export function drawerRange(width,railWidth=0){
  // The narrow layout overlays the canvas. On desktop leave room for a
  // usable canvas and its controls even with the record list visible.
  const overlay=width<840;
  const max=Math.max(1,Math.floor(width-(overlay?14:railWidth+350)));
  const min=Math.min(max,overlay?285:307);
  const base=overlay?Math.min(378,width*.93):width<=1160?335:Math.min(408,Math.max(337,width*.27));
  return {min,max,base:Math.min(max,Math.max(min,Math.round(base))),key:overlay?'drawer.overlay':'drawer.width'};
}
export const drawerGrip='<div class="drawerGrip" role="separator" tabindex="0" aria-label="调整详情栏宽度" aria-controls="panelBody" aria-orientation="vertical" title="拖动调整宽度，双击恢复默认"></div>';
export function bindDrawer(aside,local,settle,embedded=false){
  const grip=aside.querySelector('.drawerGrip');
  const bounds=()=>{
    const range=drawerRange(innerWidth,embedded?0:document.getElementById('rail')?.offsetWidth||0);
    if(embedded)range.key='flow.'+range.key;
    return range;
  };
  let drag=null,current;
  function apply(w,range=bounds()){
    const {min,max,base}=range;
    current=Math.max(min,Math.min(max,Math.round(w)||base));
    aside.style.width=current+'px';
    grip.setAttribute('aria-valuemin',min);
    grip.setAttribute('aria-valuemax',max);
    grip.setAttribute('aria-valuenow',current);
    grip.setAttribute('aria-valuetext',current+' 像素');
  }
  const restore=()=>{
    const range=bounds();
    apply(Number(local(range.key)),range);
  };
  restore();
  grip.onpointerdown=ev=>{
    if(ev.button!==0||drag)return;
    ev.preventDefault();
    grip.focus({preventScroll:true});
    drag={x:ev.clientX,w:current,id:ev.pointerId,range:bounds()};
    grip.setPointerCapture(ev.pointerId);
    aside.classList.add('resizing');
  };
  grip.onpointermove=ev=>{
    if(drag&&ev.pointerId===drag.id)apply(drag.w+drag.x-ev.clientX,drag.range);
  };
  grip.onpointerup=grip.onpointercancel=grip.onlostpointercapture=ev=>{
    if(!drag||ev.pointerId!==drag.id)return;
    if(ev.type==='pointercancel')apply(drag.w,drag.range);
    else if(current!==drag.w)local(drag.range.key,String(current));
    drag=null;
    aside.classList.remove('resizing');
    settle();
  };
  function reset(){
    local(bounds().key,null);
    restore();
    settle();
  }
  grip.ondblclick=reset;
  grip.onkeydown=ev=>{
    const {min,max,key}=bounds(),step=ev.shiftKey?64:24;
    const sizes={ArrowLeft:current+step,ArrowRight:current-step,Home:min,End:max};
    if(ev.key==='Enter')reset();
    else if(Object.hasOwn(sizes,ev.key)){
      apply(sizes[ev.key]);local(key,String(current));settle();
    }else return;
    ev.preventDefault();ev.stopPropagation();
  };
  return restore;
}

export function pictureScale(mode,w,h,iw,ih){
  if(!iw||!ih)return 1;
  const fitWidth=Math.max(1,w)/iw;
  if(mode==='fit')return Math.min(1,fitWidth,Math.max(1,h)/ih);
  if(mode==='width')return fitWidth;
  return Math.min(5,Math.max(Math.min(.1,fitWidth,Math.max(1,h)/ih),mode));
}

export function viewDiagram(box,f){
  if(!isDiagram(f))return;
  const title=clean(f.figureTitle||f.name);
  const control=(key,label,content)=>'<button type="button" data-image="'+key+'" title="'+label+'" aria-label="'+label+'">'+content+'</button>';
  box.className='imageReader';
  box.setAttribute('aria-label','查看机制图');
  box.innerHTML='<div class="imageHead row"><strong>'+title+'</strong><span class="grow"></span>'+
    control('out','缩小',icon('minus'))+'<output aria-live="polite"></output>'+control('in','放大',icon('plus'))+
    control('fit','查看全图','全图')+control('width','适合宽度','适宽')+control('actual','原始尺寸','1:1')+
    control('close','关闭机制图',icon('close',19))+'</div>'+
    '<div class="imageScroll" tabindex="0" aria-label="可滚动或拖动，双击切换放大"><img draggable="false" alt="'+title+'"></div>';
  const area=box.querySelector('.imageScroll'),img=area.querySelector('img');
  let mode='fit',scale=1,drag;
  const events=new AbortController(),options={signal:events.signal};
  function draw(next,point){
    mode=next;
    const w=area.clientWidth,h=area.clientHeight,iw=img.naturalWidth,ih=img.naturalHeight;
    if(!iw||!ih||!w||!h)return;
    const x=point?.x??w/2,y=point?.y??h/2;
    const px=(area.scrollLeft+x-Math.max(0,(w-iw*scale)/2))/scale;
    const py=(area.scrollTop+y-Math.max(0,(h-ih*scale)/2))/scale;
    scale=pictureScale(mode,w,h,iw,ih);
    img.style.width=Math.max(1,Math.round(iw*scale))+'px';
    area.scrollLeft=next==='fit'?0:px*scale-x;
    area.scrollTop=next==='fit'||next==='width'?0:py*scale-y;
    area.classList.toggle('pannable',iw*scale>w+1||ih*scale>h+1);
    box.querySelector('output').textContent=Math.round(scale*100)+'%';
    for(const b of box.querySelectorAll('[data-image]')){
      const key=b.dataset.image;
      b.classList.toggle('chosen',key===mode||key==='actual'&&mode===1);
    }
  }
  function run(key){
    if(key==='close')return box.close();
    draw(({in:scale*1.3,out:scale/1.3,actual:1})[key]??key);
  }
  for(const b of box.querySelectorAll('[data-image]'))b.onclick=()=>run(b.dataset.image);
  box.addEventListener('keydown',ev=>{
    const key=({'+':'in','=':'in','-':'out','0':'fit','1':'actual'})[ev.key];
    if(!key||ev.ctrlKey||ev.metaKey||ev.altKey)return;
    ev.preventDefault();run(key);
  },options);
  const position=ev=>{
    const rect=area.getBoundingClientRect();
    return {x:ev.clientX-rect.left,y:ev.clientY-rect.top};
  };
  area.ondblclick=ev=>draw(mode==='fit'?Math.max(1,scale*2):'fit',position(ev));
  area.addEventListener('wheel',ev=>{
    if(!ev.ctrlKey&&!ev.metaKey)return;
    ev.preventDefault();draw(scale*Math.exp(-ev.deltaY*.007),position(ev));
  },{passive:false});
  area.onpointerdown=ev=>{
    if(ev.button!==0||ev.pointerType==='touch'||!area.classList.contains('pannable'))return;
    drag={x:ev.clientX+area.scrollLeft,y:ev.clientY+area.scrollTop};
    area.setPointerCapture(ev.pointerId);
    area.classList.add('dragging');
  };
  area.onpointermove=ev=>{
    if(!drag)return;
    area.scrollLeft=drag.x-ev.clientX;area.scrollTop=drag.y-ev.clientY;
  };
  area.onpointerup=area.onpointercancel=area.onlostpointercapture=()=>{drag=null;area.classList.remove('dragging')};
  window.addEventListener('resize',()=>draw(mode),options);
  box.addEventListener('close',()=>{
    events.abort();box.removeAttribute('aria-label');
    if(!box.open)box.replaceChildren();
  },{once:true});
  box.showModal();
  img.onload=()=>draw(mode);
  img.onerror=()=>{area.textContent='无法读取这张机制图，请检查本地附件。'};
  img.src=fileURL(f);
}
