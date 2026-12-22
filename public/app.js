import {openSH} from './sh-sync.mjs';
import {numberNotes,noteCode} from './discussion.mjs';
import {showDiscussion} from './discussion-ui.mjs';
import {decorate,worldMarkup,ancestry,exportDrawing} from './map-view.mjs';
import {icon as I} from './icons.js';
import {installGlossary,validEntry} from './glossary.mjs';
import {bindDrawer,drawerGrip,diagrams,isDiagram,isPicture,viewDiagram} from './inspector.mjs';
import {mountFlow,flowEntry} from './flow-editor.mjs';
import {validFlow} from './flow-model.mjs';
import {centeredLayout,extendScene,inspectFlow} from './case-map.mjs';
import {types,uid,now,clean as e,href,cut,infer,makeProject,makeNote,sample,active,contextNotes,canLink,fitLayout,graph,markdown,validBrief,briefMarkdown,overviewFolds,expandPath,noteBody} from './core.mjs';

const el=id=>document.getElementById(id), on=(id,event,fn)=>el(id)?.addEventListener(event,fn);
const box=el('popup'),desk=el('desk');
const B=(cmd,ic,label='',cls='',value='',tip='')=>`<button type="button" class="${cls}" data-do="${cmd}" data-val="${e(value)}" ${tip?'title="'+e(tip)+'" aria-label="'+e(tip)+'"':''}>${ic?I(ic):''}${label}</button>`;
const F=(cmd,ic,tip,value='')=>B(cmd,ic,'','square flat',value,tip);
const typeBadge=(type,label='')=>{const [icon,color]=Object.hasOwn(types,type)?types[type]:types['记录'];return `<span class="tag ${color}">${I(icon,14)}${e(label||type)}</span>`};
const option=(v,s,label=v)=>`<option value="${e(v)}" ${s===v?'selected':''}>${e(label)}</option>`;
const choices=(arr,s)=>arr.map(v=>option(v,s)).join('');
const date=(t,time=true)=>new Date(t).toLocaleString('zh-CN',{month:'numeric',day:'numeric',...(new Date(t).getFullYear()!==new Date().getFullYear()?{year:'numeric'}:{}),...(time?{hour:'2-digit',minute:'2-digit',hour12:false}:{})});
const platform=/Mac/i.test(navigator.platform)?'⌘':'Ctrl ';
const relations=['关联','引出','支持','相悖','限定','待查'];
let focusMode=false,returnStep='',lastStage=null;
let db,proj,mapId='',sel='',drawer='',tab='detail',filter='',typeFilter='',arch=false,showProof=false,collapsed=new Set(),rail=true;
let pan={x:0,y:0,z:1},scene,drag,saving=false,dirty=false,saveError='',undo=[],task=null,toastTimer,editing=null,draft,uploading=0;
const local=(k,v)=>{try{if(v===undefined)return localStorage.getItem('ml.'+k); if(v===null)localStorage.removeItem('ml.'+k);else localStorage.setItem('ml.'+k,v)}catch{}};
const byId=id=>proj?.notes.find(n=>n.id===id);
const currentMap=()=>proj?.maps.find(m=>m.id===mapId);
const step=()=>/^s[0-9]+$/.test(sel)?currentMap()?.steps?.[Number(sel.slice(1))]:undefined;
// Looking up a source changes the drawer, not the research diagram.
const canvasSelection=()=>byId(sel)&&returnStep?returnStep:sel;
const focusId=()=>byId(sel)?.id||step()?.refs.find(id=>byId(id)&&!byId(id).archived)||'';
function toast(t,action='',label='',delay=3500){
  clearTimeout(toastTimer);const bar=el('toast');bar.hidden=false;
  bar.innerHTML='<span>'+e(t)+'</span>'+(action?B(action,'',label):'');
  toastTimer=setTimeout(()=>bar.hidden=true,delay);
}

async function request(path,opts={}){
  const r=await fetch('/api/'+path,{cache:'no-store',...opts});
  const data=await r.json().catch(()=>null);
  if(!r.ok||!data)throw Error(r.status===409?'另一窗口已更新项目，请先备份本页再重新加载。':data?.error||'本地服务未响应，请重新启动。');
  return data;
}
const json=(path,data,method='POST',signal)=>request(path,{method,signal,headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
const dismissTerm=installGlossary({
  project:()=>proj,box,openNote:showNote,
  define:term=>json('ai',{mode:'term',term}),
  save:p=>{p.updatedAt=now();persist()}
});
function folderLink(folder,copy=false){
  if(!folder?.id||!folder.label)return '';
  return '<span class="folderLink">'+B('openFolder','folder',e(folder.label)+' ↗','flat',folder.id,'在 Finder 中打开'+folder.label)+
    (copy?B('copyFolder','','复制路径','flat',folder.id,'复制文件夹绝对路径'):'')+'</span>';
}
let flowEditor=null;
let expandedFlow='',restoreInlineRail=false;
function saveLabel(){
  flowEditor?.status(saveError?'保存失败':saving||dirty?'保存中…':'本地已保存');
  if(el('storage'))el('storage').innerHTML=saveError?B('retry','warn','保存失败','danger'):`<span class="muted row">${I(saving||dirty?'history':'status',15)}${saving||dirty?'保存中':'本地已保存'}</span>`;
}
async function persist(){
  dirty=true;saveError='';saveLabel();if(saving)return;
  saving=true;
  try{
    while(dirty){
      dirty=false;
      const res=await json('state',{revision:db.revision,projects:db.projects},'PUT');
      db.revision=res.revision;
    }
  }catch(err){saveError=err.message;dirty=true;toast('尚未写入本地。'+err.message,'retry','处理',14000)}
  finally{saving=false;saveLabel()}
}
window.addEventListener('beforeunload',ev=>{if(saving||dirty||uploading||task||editing||flowEditor?.pending()){ev.preventDefault();ev.returnValue=''}});
function remember(label){
  undo.push({label,p:structuredClone(proj)});if(undo.length>15)undo.shift();
}
function changed(update=true){
  numberNotes(proj);
  if(update)proj.version++;
  proj.updatedAt=now();persist();
}
const brand=`<div class="brand"><img src="/mark.svg" width="30" height="30" alt="">脉络</div>`;
function dialog(title,contents,wide=false){
  box.className=wide?'wide':'';
  box.innerHTML=`<div class="modal-title"><h2>${e(title)}</h2>${F('close','close','关闭')}</div><div class="modal-body">${contents}</div>`;
  if(!box.open)box.showModal();
  box.scrollTop=0;
}
function close(){if(box.inert)return;if(box.open)box.close();editing=null}
function projectForm(p){
  return `<form id="project-form" class="projectForm">
    <label>项目名称<input id="project-name" placeholder="例如，信号平滑对弱峰检出的影响" maxlength="90" value="${e(p?.name||'')}" required autocomplete="off"></label>
    <label>想研究的问题 <span class="muted">可选</span><textarea id="project-question" rows="3" maxlength="1200" placeholder="你想弄清楚什么？可以以后再补。">${e(p?.question||'')}</textarea></label>
    <button type="submit" class="primary large">${p?'保存修改':'创建项目'} ${I('arrow')}</button></form>`;
}
function projectEvents(target){
  on('project-form','submit',ev=>{
    ev.preventDefault();const name=el('project-name').value.trim(),question=el('project-question').value.trim();
    if(!name)return el('project-name').focus();
    close();
    if(target){remember('修改项目');Object.assign(proj,{name,question});changed();render();return}
    const p=makeProject(name,question);db.projects.unshift(p);persist();switchTo(p);el('entry')?.focus();
  });
  el('project-name').focus();
}
function home(){
  el('top').innerHTML=brand+'<div class="grow"></div>'+B('import','upload','导入备份','flat')+B('help','key','快捷键','flat');
  desk.className='welcome';
  desk.innerHTML=`<section class="paper">
    <div class="welcome-form"><div class="eyebrow">新建研究项目</div>
    <h1>从一个问题开始</h1>
    <p class="lead">把文献、实验和当时的想法记在一起。</p>
    ${projectForm()}
    ${B('sample','eye','先看看示例项目','flat example')}
    </div>
    <div class="drawing"><div class="sketch">
      <svg viewBox="0 0 400 358" fill="none" aria-hidden="true">
      <g stroke-width="1.65" stroke-linecap="round">
      <path d="M167 66C167 103 102 93 102 139M102 190C102 237 190 221 190 283" stroke="#8768eb"/>
      <path d="M167 66C167 113 295 91 295 139M295 190C295 242 190 212 190 283" stroke="#bb714b" stroke-dasharray="5 5"/>
      <path d="m97 132 5 7 5-7m183 0 5 7 5-7M185 275l5 8 5-8" stroke="#8768eb"/>
      </g></svg>
      <div class="sk q">${typeBadge('问题')}<strong>最初想验证什么？</strong></div>
      <div class="sk a">${typeBadge('结果','关键发现')}<i></i><i></i></div>
      <div class="sk b">${typeBadge('反例','意外结果')}<i></i><i></i></div>
      <div class="sk c">${typeBadge('决定','下一步')}<strong>为什么改变了思路？</strong></div>
    </div><span class="privacy">${I('lock',14)} 数据保存在本机，按需调用 AI</span></div>
  </section>`;
  projectEvents();
}
function switchTo(p,requestedMap){
  numberNotes(p);
  dismissTerm();
  if(proj)saveDraft();
  desk.replaceChildren();
  focusMode=false;returnStep='';proj=p; local('last',p.id);document.title=p.name+' · 脉络';undo=[];arch=false;filter='';typeFilter='';sel='';drawer='';tab='detail';collapsed=overviewFolds(p);showProof=false;
  mapId=p.maps.find(m=>m.id===requestedMap)?.id||p.mainId||p.maps.at(-1)?.id||'';rail=innerWidth>=840;
  expandedFlow=local('inline.'+p.id)||'';
  if(!expandedFlow||byId(expandedFlow)?.archived||!byId(expandedFlow)?.flow?.nodes?.length)expandedFlow='';
  restoreInlineRail=!!(expandedFlow&&!mapId&&rail);
  if(restoreInlineRail)rail=false;
  if(expandedFlow)expandPath(p,collapsed,expandedFlow);
  draft={text:'',type:'',source:'',why:'',files:[],parentId:'',relation:'关联',more:false};
  try{Object.assign(draft,JSON.parse(local('draft.'+p.id)||'{}'))}catch{}
  if(draft.parentId&&!byId(draft.parentId))draft.parentId='';
  render();
}
function saveDraft(){
  if(!draft)return;
  if(el('entry'))draft.text=el('entry').value;
  if(el('quick-source')){draft.source=el('quick-source').value;draft.why=el('quick-why').value}
  local('draft.'+proj.id,JSON.stringify(draft));
}
function render(keep=false){
  if(!proj)return home();
  saveDraft();
  el('top').className='workspace';
  el('top').innerHTML=`<div class="identity">${brand}<span class="slash">/</span>
    ${B('projects','','<span>'+e(cut(proj.name,26))+'</span>'+I('down',14),'flat project','',proj.name+' · 切换项目')}
    <span class="grow"></span>${F('rail','panel','展开或收起记录栏')}</div>
    <div class="actions"><div id="storage"></div>
    ${F('search','search','搜索项目记录 '+platform+'K')+F('help','key','快捷键和使用说明')+F('export','export','导出项目或导入备份')+F('settings','more','项目设置')}
    ${B('syncSH','','SH<span> 同步</span>','shEntry','','同步到 SH 课题图谱')}
    ${B('discuss','','<span>与 </span>GPT<span> 讨论</span><i aria-hidden="true">↗</i>','gptEntry','','与 GPT 讨论')}
    ${B('organize','ai',task?.mode==='map'?'整理中…':'整理主线','aiBtn')}</div>`;
  saveLabel();
  desk.className='work'+(rail?' hasRail':'')+(drawer?' hasDrawer':'')+(focusMode?' focusMode':'');
  desk.innerHTML=`<aside id="rail"></aside><section id="center">
    <div id="mapmeta"></div><div id="stage" class="canvas" role="region" aria-label="研究图谱"></div><div id="capture"></div>
  </section><aside id="drawer"></aside>`;
  renderRail();renderCapture();renderStage(keep);renderPanel();
  watchStage();
}
function noteTitle(n){return n?.text||n?.files[0]?.name||n?.source||'无标题'}
function shortTitle(n){return noteTitle(n).trim().split('\n')[0]}
function listRows(notes,sections=false){
  let wasPinned=null;
  return notes.map(n=>{
    const pinned=!!n.pinned;
    const label=sections&&pinned!==wasPinned&&(!arch||pinned)?'<div class="listLabel">'+(pinned?'置顶':'最近记录')+'</div>':'';
    wasPinned=pinned;
    const [symbol,color]=types[n.type]||types['记录'];
    return label+`<button data-do="note" data-val="${e(n.id)}" class="listitem ${sel===n.id?'selected':''}" title="${e(cut(noteTitle(n),120))}">
      <span class="listIcon ${color}">${I(symbol,16)}</span><span class="listText"><span class="rowTitle">${e(cut(shortTitle(n),48))}</span>
      <small>${e(n.type)}<i></i>${date(n.createdAt,false)}${n.files.length?' '+I('clip',12)+n.files.length:''}${n.archived?' · 已归档':''}</small></span>
      ${pinned?I('pin',13):''}</button>`;
  }).join('');
}
function filtered(q,all=false){
  const kw=q.toLowerCase().trim();
  return proj.notes.filter(n=>(all||!!n.archived===arch)&& (all||!typeFilter||typeFilter===n.type) && [n.text,n.source,n.why,n.type,...n.files.map(f=>f.name)].join(' ').toLowerCase().includes(kw)).reverse().sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned));
}
function renderRail(){
  el('rail').innerHTML=`<div class="railhead">
    <div class="row"><h3>${arch?'已归档':'研究记录'} <small>${proj.notes.filter(n=>!!n.archived===arch).length}</small></h3><span class="grow"></span>
    ${F('new','plus','新建记录 N')+B('rail','close','','square hideRail','','收起列表')}</div>
    <div class="row filterRow"><label class="find">${I('search',16)}<input id="quickfind" type="search" aria-label="搜索记录" placeholder="搜索记录" value="${e(filter)}"><kbd>${platform}K</kbd></label>
    <label class="typeFilter" title="按类型筛选">${I('filter',17)}<select aria-label="按类型筛选" id="filter">${option('',typeFilter,'所有类型')+choices(Object.keys(types),typeFilter)}</select></label></div>
    <div id="filterBadge"></div></div><div id="notes"></div>
    <div class="railfoot">${B('archive-view',arch?'back':'archive',arch?'返回记录':'归档','flat')+B('undo','undo','撤销','flat','','撤销最近一次修改')}</div>`;
  const show=()=>{
    el('filterBadge').innerHTML=typeFilter?B('clearFilter','',e(typeFilter)+' '+I('close',13),'subtle'):'';
    el('notes').innerHTML=listRows(filtered(filter),!filter&&!typeFilter)||`<div class="emptyRail">${filter||typeFilter?'没有匹配记录':arch?'没有归档记录':'按 <kbd>N</kbd> 记下第一条想法'}</div>`;
  };
  show();on('filter','change',ev=>{typeFilter=ev.target.value;show()});on('quickfind','input',ev=>{filter=ev.target.value;show()});
}
function selectedValue(){
  if(sel==='project')return proj.question||proj.name;
  return byId(sel)?noteTitle(byId(sel)):step()?.title||'';
}
function mapTitle(m){
  return m?.label||(m?.sample?'示例主线':'研究主线');
}
function renderMeta(m){
  const target=el('mapmeta');
  if(!m&&!active(proj).length){target.innerHTML='';return}
  const title=m?B('versions','',e(cut(mapTitle(m),28))+I('down',16),'mapTitle','','切换主线与查看历史'):'<h2 class="mapTitle">'+e(cut(proj.name,32))+'</h2>';
  const badge=m?'<span class="pill">'+(m.id===proj.mainId?'已采用':m.sample?'示例':'AI 草稿')+'</span>'+
    (m.version!==proj.version?'<span class="stale">记录已变化</span>':''):'';
  const actions=folderLink(proj.folder)+(m?(briefMap(m)?B('readBrief','note','阅读详稿','subtle'):'')+
    (m.id!==proj.mainId?B('adopt','check','采用','adopt','','设为默认主线'):'')+
    B('proof','book',showProof?'收起证据':'展开证据',showProof?'subtle':'flat'):'');
  const intro=m?m.summary:proj.question;
  target.innerHTML=`<div class="meta"><div class="row metaHeading">${title+badge}</div>
    <div class="metaTools">${actions}${B('chat','chat','问 AI','askAI','','与 AI 对话 · A')}</div>
    ${intro?'<p title="'+e(intro)+'">'+e(intro)+'</p>':''}</div>`;
}
function projectScene(ns,m,width,height,exporting=false){
  const compact=!exporting&&(width<855||!!expandedFlow);
  const centered=!m&&centeredLayout(ns,proj.canvas,compact,!exporting&&width<655,collapsed.size?graph(proj,null):ns);
  const result=decorate(centered||fitLayout(ns,width,height,!!m&&showProof),m);
  if(!m){
    for(const card of result.nodes)card.hasFlow=!!byId(card.id)?.flow?.nodes?.length;
    if(expandedFlow)extendScene(result,byId(expandedFlow),width,height);
  }
  return result;
}
function renderStage(keep=false){
  const stage=el('stage'),m=currentMap();
  const empty=!m&&!active(proj).length;
  if(focusMode&&empty){focusMode=false;desk.classList.remove('focusMode')}
  stage.onpointerdown=stage.onpointermove=stage.onpointerup=stage.onwheel=null;
  stage.onpointerover=stage.onpointerleave=null;
  renderMeta(m);
  if(empty){
    scene=null;
    stage.innerHTML=`<div class="start"><div class="startTitle">${typeBadge('问题','课题')}<h2>${e(proj.question||proj.name)}</h2></div>
    <span class="stem"></span>${B('new','plus','记下第一个线索 <kbd>N</kbd>','first')}
    <p>也可以粘贴文献链接，或拖入 PDF 和图片</p></div>`;
    return;
  }
  const canFold=!m&&overviewFolds(proj).size;
  const zoomControls=F('zoomout','minus','缩小')+'<button data-do="fit" id="percent" title="适合画布"></button>'+F('zoomin','plus','放大')+F('fit','fit','查看全图');
  stage.innerHTML=`<div id="world"></div><div class="mapControls">
    <div class="zoom row">${zoomControls}${canFold?B('branches',collapsed.size?'expand':'merge',collapsed.size?'展开全部':'收起分支','flat'):''}</div>
    ${B('focus',focusMode?'normal':'focus',focusMode?'退出专注':'专注','focusBtn','','切换专注模式 · F')}</div>`;
  const ns=graph(proj,m,collapsed);
  scene=projectScene(ns,m,stage.clientWidth,stage.clientHeight);
  const world=el('world');
  world.className=[scene.vertical?'vertical':'',scene.compact?'compact':'',scene.narrow?'narrow':'',m?'story':'raw',showProof&&m?'proofOpen':''].join(' ');
  world.innerHTML=worldMarkup(scene,m,canvasSelection(),collapsed,showProof);
  world.classList.toggle('centerMap',!!scene.centered);
  if(scene.inline){
    stage.querySelector('.mapControls').insertAdjacentHTML('beforeend','<div class="inlineTools">'+
      B('toCenter','focus','病历'===scene.nodes[0]?.type?'看病历':'看主图','flat')+
      B('zoomFlow','map','看机制','flat')+B('fit','fit','看全图','flat')+'</div>');
    for(const g of world.querySelectorAll('.inlineDrawing [data-fid]')){
      g.dataset.do='inspectFlow';g.dataset.val=g.dataset.fid;
    }
  }
  if(!keep)fit();else move();
  bindPan(stage);
  let hovering='';
  stage.onpointerover=ev=>{
    const id=ev.target.closest('.node')?.dataset.val||'';
    if(id!==hovering){hovering=id;highlight(id||canvasSelection())}
  };
  stage.onpointerleave=()=>{hovering='';highlight(canvasSelection())};
  highlight(canvasSelection());
}
function highlight(id){
  const world=el('world');if(!scene||!world)return;
  const active=scene.nodes.some(n=>n.id===id)&&scene.edges.length>0;
  const path=active?ancestry(scene,id):null;
  world.querySelectorAll('.nodebox').forEach(b=>b.classList.toggle('quiet',active&&!path.nodes.has(b.querySelector('.node').dataset.val)));
  world.querySelectorAll('[data-edge],[data-link]').forEach(b=>{
    const lit=active&&path.links.has(Number(b.dataset.edge??b.dataset.link));
    b.classList.toggle('quiet',active&&!lit);b.classList.toggle('lit',!!lit);
  });
}
function watchStage(){
  lastStage?.disconnect();
  if(!window.ResizeObserver)return;
  const target=el('stage');
  let w=target.clientWidth,h=target.clientHeight;
  lastStage=new ResizeObserver(()=>{
    if(flowEditor||!target.isConnected||!target.clientWidth||!target.clientHeight||el('drawer')?.classList.contains('resizing'))return;
    if(!scene){w=target.clientWidth;h=target.clientHeight;return}
    if(w===target.clientWidth&&h===target.clientHeight)return;
    w=target.clientWidth;h=target.clientHeight;
    const key=document.activeElement?.closest('.node')?.dataset.val;
    renderStage();
    if(key)Array.from(target.querySelectorAll('.node')).find(n=>n.dataset.val===key)?.focus({preventScroll:true});
  });
  lastStage.observe(target);
}
function fit(overview=false){
  if(!scene)return;
  const s=el('stage'),pad=s.clientWidth<540?22:54;
  const zoomToFit=Math.min(1.16,(s.clientWidth-pad)/scene.width,(s.clientHeight-60)/scene.height);
  const readable=scene.bridge&&!scene.inline?(s.clientWidth<655 ? .54 : .63):scene.inline?(s.clientWidth<620 ? .48 : .56):scene.centered ? .55 : currentMap()&&scene.nodes.length<=7 ? .67 : .78;
  pan.z=Math.max(overview ? .02 : readable,zoomToFit);
  pan.x=(s.clientWidth-scene.width*pan.z)/2;pan.y=(s.clientHeight-40-scene.height*pan.z)/2;
  if(pan.y<0||pan.x<0){
    if(scene.centered||scene.inline){
      if(scene.inline&&s.clientWidth<620&&!drawer)return zoomPart(false);
      reveal(canvasSelection()||scene.nodes[0]?.id);
    }else{pan.x=Math.max(12,pan.x);pan.y=Math.max(12,pan.y);reveal(canvasSelection()||scene.nodes[0]?.id)}
  }
  move();
}
function zoomPart(mechanism){
  if(!scene?.inline)return;
  const s=el('stage'),ns=scene.nodes;
  const left=Math.min(...ns.map(n=>n.x)),top=Math.min(...ns.map(n=>n.y));
  const {x,y,w,h}=mechanism?scene.inline:{x:left,y:top,
    w:Math.max(...ns.map(n=>n.x+n.w))-left,h:Math.max(...ns.map(n=>n.y+n.h))-top};
  const z=Math.max(.06,Math.min(mechanism?1.48:1.26,(s.clientWidth-36)/w,(s.clientHeight-68)/h));
  pan={x:s.clientWidth/2-(x+w/2)*z,y:(s.clientHeight-44)/2-(y+h/2)*z,z};
  move();
}
function toggleInline(id,open=expandedFlow!==id){
  const n=byId(id);
  if(!n||n.archived)return;
  if(!n.flow?.nodes?.length)return openFlow(n);
  if(open){
    if(currentMap()){mapId='';returnStep='';sel=n.id}
    expandPath(proj,collapsed,id);
    if(rail){rail=false;restoreInlineRail=true}
  }else if(restoreInlineRail){
    rail=innerWidth>=840;restoreInlineRail=false;
  }
  desk.classList.toggle('hasRail',rail);
  expandedFlow=open?id:'';
  local('inline.'+proj.id,expandedFlow||null);
  if(open&&drawer){drawer='';desk.classList.remove('hasDrawer');renderPanel()}
  if(open){sel='';returnStep='';renderRail()}
  renderStage();
  if(open&&scene?.inline&&el('stage').clientWidth<620)zoomPart(true);
}
function explainFlow(id){
  const info=scene?.inline&&inspectFlow(scene.inline.f,id);
  if(!info)return;
  const stage=el('stage');
  let hint=stage.querySelector('.inlineHint');
  const selected=hint?.dataset.item===id;
  hint?.remove();
  for(const t of stage.querySelectorAll('[data-fid]'))t.setAttribute('aria-pressed',String(!selected&&t.dataset.fid===id));
  if(selected)return;
  hint=document.createElement('section');hint.className='inlineHint';hint.dataset.item=id;
  hint.innerHTML='<div class="row"><b>'+e(info.title)+'</b><span class="grow"></span>'+F('dismissFlowHint','close','关闭说明')+'</div><small>'+e(info.status)+'</small>'+
    (info.body?'<p class="notebody">'+e(info.body)+'</p>':'');
  stage.append(hint);
}
function move(){
  if(!el('world'))return;
  el('world').classList.toggle('smallScale',pan.z<.88);
  el('world').style.transform=`translate(${pan.x}px,${pan.y}px) scale(${pan.z})`;
  el('percent').textContent=Math.round(pan.z*100)+'%';
}
function reveal(id){
  const n=scene?.nodes.find(n=>n.id===id);if(!n)return;
  const s=el('stage'),x=pan.x+n.x*pan.z,y=pan.y+n.y*pan.z;
  if(x<10||x+n.w*pan.z>s.clientWidth-10)pan.x=s.clientWidth/2-(n.x+n.w/2)*pan.z;
  if(y<10||y+n.h*pan.z>s.clientHeight-54)pan.y=(s.clientHeight-40)/2-(n.y+n.h/2)*pan.z;move();
}
function zoom(scale,x=el('stage').clientWidth/2,y=el('stage').clientHeight/2){
  const z=Math.max(.02,Math.min(2.4,pan.z*scale));
  pan={x:x-(x-pan.x)*z/pan.z,y:y-(y-pan.y)*z/pan.z,z};move();
}
function bindPan(s){
  s.onpointerdown=ev=>{if(ev.button!==0||ev.target.closest('button,.node,.startTitle,[data-fid],.inlineHint'))return;const hint=s.querySelector('.inlineHint');if(hint)explainFlow(hint.dataset.item);drag={x:ev.clientX-pan.x,y:ev.clientY-pan.y};s.setPointerCapture(ev.pointerId);s.classList.add('pan')};
  s.onpointermove=ev=>{if(!drag)return;pan.x=ev.clientX-drag.x;pan.y=ev.clientY-drag.y;move()};
  s.onpointerup=s.onpointercancel=()=>{drag=null;s.classList.remove('pan')};
  s.onwheel=ev=>{if(!scene||!el('world'))return;ev.preventDefault();const r=s.getBoundingClientRect();if(ev.ctrlKey||ev.metaKey||ev.deltaMode!==0||Math.abs(ev.deltaY)>=80)zoom(Math.exp(-ev.deltaY*.004),ev.clientX-r.left,ev.clientY-r.top);else{pan.x-=ev.deltaX;pan.y-=ev.deltaY;move()}};
}

function parentOptions(parentId,id){
  return option('',parentId,'课题下的独立记录')+active(proj).slice().reverse().filter(n=>!id||canLink(proj,id,n.id)).map(n=>option(n.id,parentId,n.type+' · '+cut(noteTitle(n),30))).join('');
}
const typeMenu=(type,auto=true)=>`<select aria-label="记录类型" id="${auto?'kind':'edit-kind'}">${auto?option('',type,'自动分类'):''}${choices(Object.keys(types),type)}</select>`;
function predict(){
  return infer([draft.text,draft.source,...draft.files.map(f=>f.name)].join(' ').trim());
}
function fileChips(arr){
  return arr.map((f,i)=>{
    const toggle=isPicture(f)?B('toggleDiagram','',isDiagram(f)?'参考图 ✓':'设为参考图','figureType',i,isDiagram(f)?'改为普通附件':'作为机制图的原始参考'):'';
    return `<span class="filetag">${I(isPicture(f)?'picture':'file',14)}<span>${e(cut(f.name,24))}</span>${toggle}${F('unfile','close','移除附件',i)}</span>`;
  }).join('');
}
function renderCapture(){
  const par=byId(draft.parentId);
  el('capture').innerHTML=`<div class="composer">
   ${par?`<div class="row attached">${I('branch',14)}${e(cut(noteTitle(par),28))} ${F('detach','close','取消关联')}</div>`:''}
   <div class="entryRow">${I('pencil',18)}<textarea aria-label="快速记录" id="entry" rows="1" placeholder="记下想法、实验结果或文献链接…" maxlength="60000">${e(draft.text)}</textarea><kbd>N</kbd></div>
   <div id="filelist" class="row">${fileChips(draft.files)}</div>
   ${draft.more?`<div class="fields">
     <input id="quick-source" value="${e(draft.source)}" placeholder="出处 · DOI、网址、页码或实验编号" aria-label="出处">
     <input id="quick-why" value="${e(draft.why)}" placeholder="当时的理由 · 为什么值得记？" aria-label="当时的理由">
     <div class="row"><select aria-label="关联到" id="parent" class="grow">${parentOptions(draft.parentId)}</select>
     <select aria-label="关联关系" id="relation" ${par?'':'disabled'}>${choices(relations,draft.relation)}</select></div></div>`:''}
   <div class="row composeActions">${typeMenu(draft.type)}${F('attach','clip','添加附件或粘贴图片')+B('more','link',draft.more?'收起':'出处与关联','flat')}
   <span class="grow"></span><small class="deskOnly">${uploading?'上传中…':'↵ 保存'}</small>${B('save','send','记录','primary')}</div>
  </div>`;
  function refresh(){
    saveDraft();
    el('kind').options[0].textContent=draft.text||draft.files.length||draft.source?'建议 · '+predict():'自动分类';
    const t=el('entry');t.style.height='auto';t.style.height=Math.min(143,Math.max(35,t.scrollHeight))+'px';
  }
  refresh();on('entry','input',refresh);
  on('entry','keydown',ev=>{
    if(ev.key==='Enter'&&!ev.isComposing&&ev.keyCode!==229&&!ev.shiftKey&&!ev.repeat){ev.preventDefault();saveNote()}
    if(ev.key==='Escape'&&!ev.isComposing){ev.stopPropagation();el('entry').blur()}
  });
  on('kind','change',ev=>{draft.type=ev.target.value;saveDraft()});
  on('parent','change',ev=>{draft.parentId=ev.target.value;saveDraft();renderCapture()});
  on('relation','change',ev=>{draft.relation=ev.target.value;saveDraft()});
  on('quick-why','input',refresh);on('quick-source','input',refresh);
  for(const id of ['quick-source','quick-why'])on(id,'keydown',ev=>{if(ev.key==='Enter'&&!ev.isComposing&&ev.keyCode!==229){ev.preventDefault();saveNote()}});
}
function write(parent='',force=false){
  if(focusMode){focusMode=false;desk.classList.remove('focusMode');renderStage()}
  saveDraft();
  const occupied=draft.text.trim()||draft.source||draft.why||draft.files.length;
  if(!occupied||force){draft.parentId=parent;draft.relation='关联';saveDraft()}
  else if(draft.parentId!==parent)toast('已有草稿，保留原关联。可以在「出处与关联」中修改。');
  if(innerWidth<840){rail=false;desk.classList.remove('hasRail')}
  if(innerWidth<1000&&drawer)hidePanel();
  renderCapture();el('entry').focus();
}
function saveNote(){
  if(uploading)return toast('附件仍在保存，请稍候');
  saveDraft();
  const text=draft.text.trim(),source=draft.source.trim()||href(text);
  if(!text&&!source&&!draft.files.length)return el('entry').focus();
  remember('添加记录');
  const parentId=byId(draft.parentId)&&!byId(draft.parentId).archived?draft.parentId:'';
  const n=makeNote({type:draft.type||predict(),text,source,why:draft.why.trim(),parentId,relation:parentId?draft.relation:'关联',files:draft.files});
  proj.notes.push(n);changed();
  draft={text:'',type:'',source:'',why:'',files:[],parentId:'',relation:'关联',more:false};
  local('draft.'+proj.id,null);arch=false;filter='';typeFilter='';
  const m=currentMap();
  if(!m){
    sel=n.id;drawer='';desk.classList.remove('hasDrawer');renderPanel();
    expandPath(proj,collapsed,n.id);
  }
  renderRail();renderCapture();
  if(m)renderMeta(m);
  else {renderStage();reveal(n.id)}
  el('entry').focus();toast('已记为「'+n.type+'」'+(parentId?' · 已关联':'')+(m?' · 原主线未改动':''),'undo','撤销');
}
async function uploadFile(f){
  if(f.size>64*1024**2)throw Error('单个附件上限 64 MB');
  return request('files',{method:'POST',headers:{'X-Filename':encodeURIComponent(f.name),'Content-Type':'application/octet-stream'},body:f});
}
async function attachFiles(files){
  if(!proj||!files.length||(box.open&&!editing))return;
  const target=editing||draft;
  uploading++;
  try{
    for(const f of files){target.files.push(await uploadFile(f))}
  }catch(err){toast(err.message)}
  finally{
    uploading--;
    if(target===editing)el('edit-files').innerHTML=fileChips(target.files);
    else if(target===draft){saveDraft();renderCapture();el('entry').focus()}
  }
}
on('upload','change',ev=>{attachFiles([...ev.target.files]);ev.target.value=''});
function addDiagram(n){
  if(!n||n.archived||uploading)return;
  const target=proj;
  const picker=document.createElement('input');
  picker.type='file';picker.accept='image/png,image/jpeg,image/webp,image/gif';
  picker.onchange=async()=>{
    const file=picker.files[0];
    if(!file||target!==proj||byId(n.id)!==n)return;
    uploading++;
    try{
      const f=await uploadFile(file);
      if(!isPicture(f))throw Error('请选择 PNG、JPEG、WebP 或 GIF 图片。');
      if(target!==proj||byId(n.id)!==n||n.archived)throw Error('记录已变化，请重新选择。');
      remember('添加参考图');
      const {history,...snapshot}=n;
      history.push({...snapshot,replacedAt:now()});
      n.files=[...n.files,{...f,role:'mechanism'}];n.updatedAt=now();
      changed();renderRail();
      if(drawer&&tab==='detail'&&sel===n.id)renderPanel();
      toast('已添加参考图','undo','撤销');
    }catch(err){toast(err.message)}
    finally{uploading--}
  };
  picker.click();
}
document.addEventListener('paste',ev=>{
  if(flowEditor||!proj||box.open&&!editing)return;
  const fs=[...ev.clipboardData.files];
  if(fs.length){ev.preventDefault();attachFiles(fs);return}
  if(!ev.target.closest('textarea,input,select')&&!box.open){
    const t=ev.clipboardData.getData('text/plain');
    if(!t||getSelection().toString())return;
    ev.preventDefault();write(focusId());const input=el('entry');input.value+=(input.value?'\n':'')+t;input.dispatchEvent(new Event('input'));
  }
});
document.addEventListener('dragover',ev=>{
  if(!ev.dataTransfer.types.includes('Files'))return;
  if(flowEditor){ev.preventDefault();return}
  ev.preventDefault();if(proj&&!box.open)el('drop').hidden=false;
});
document.addEventListener('dragleave',ev=>{if(!ev.relatedTarget)el('drop').hidden=true});
document.addEventListener('drop',ev=>{
  ev.preventDefault();el('drop').hidden=true;
  if(flowEditor)return;
  if(proj)attachFiles([...ev.dataTransfer.files]);else toast('请先创建项目');
});
function editNote(n){
  editing=structuredClone(n);
  dialog('编辑记录',`<form id="editform" class="fields">
   <div class="row">${typeMenu(n.type,false)}<span class="grow"></span>${B('revisions','history','修改历史 ('+n.history.length+')','flat',n.id)}</div>
   <label>原始内容<textarea id="edit-body" rows="5" maxlength="60000">${e(n.text)}</textarea></label>
   <label>出处<input id="edit-source" value="${e(n.source)}" placeholder="文献链接、页码或实验记录编号"></label>
   <label>当时的理由<textarea id="edit-why" rows="2">${e(n.why)}</textarea></label>
   <label>上游记录<select id="edit-parent">${parentOptions(n.parentId,n.id)}</select></label>
   <label>相对上游的关系<select id="edit-relation">${choices(relations,n.relation)}</select></label>
   <div id="edit-files" class="row">${fileChips(n.files)}</div>
   <div class="row">${B('attach','clip','添加附件','flat')}<span class="grow"></span><button class="primary">保存修改</button></div>
  </form>`);
  on('editform','submit',ev=>{
    ev.preventDefault();
    if(uploading)return toast('请等待附件完成');
    const text=el('edit-body').value.trim(),source=el('edit-source').value.trim(),parentId=el('edit-parent').value;
    if(!text&&!source&&!editing.files.length)return toast('请保留至少一项内容');
    if(!canLink(proj,n.id,parentId))return toast('关联会造成循环');
    remember('编辑记录');const {history,...snapshot}=n;
    history.push({...snapshot,replacedAt:now()});
    Object.assign(n,{type:el('edit-kind').value,text,source,parentId,relation:parentId?el('edit-relation').value:'关联',why:el('edit-why').value.trim(),files:editing.files,updatedAt:now()});
    close();changed();render();toast('已保存，原文保留在修改历史中','undo','撤销');
  });
}
const noteLink=(id,prefix='')=>{
  const n=byId(id);if(!n)return '';
  return B('note','',typeBadge(n.type)+`<span>${e(prefix+cut(shortTitle(n),65))}</span>${I('right',14)}`,'ref',n.id);
};
function sources(n,inlineDiagrams=false){
  const url=href(n.source||n.text);
  const folders=Array.isArray(n.folders)?n.folders:[];
  const page=n.source?.match(/(?:第\s*|p[. ]*|#page=)(\d+)/i)?.[1];
  return `${n.why?'<div class="reason"><small>当时的理由</small><p>'+e(n.why)+'</p></div>':''}
  ${folders.length?'<div class="block localSources"><h4>本地资料</h4>'+folders.map(f=>folderLink(f,true)).join('')+'</div>':''}
  ${n.source||url?`<div class="block"><h4>出处</h4>${url?`<a class="source" target="_blank" rel="noreferrer" href="${e(url)}">${I('link',15)} ${e(n.source||url)} ↗</a>`:e(n.source)}</div>`:''}
  ${n.files.filter(f=>!inlineDiagrams||!isDiagram(f)).map(f=>{const path='/api/files/'+encodeURIComponent(f.id)+(page&&f.mime==='application/pdf'?'#page='+page:'');
    return `<a href="${e(path)}" class="filelink" rel="noreferrer" target="_blank">${f.mime.startsWith('image/')?'<img src="'+e(path)+'" alt="图片预览">':''}<span>${I('file',15)} ${e(f.name)} ↗</span></a>`}).join('')}`;
}
function hidePanel(){
  drawer='';desk.classList.remove('hasDrawer');el('drawer').replaceChildren();if(scene)renderStage();
}
function openNode(id,chat=false){
  if(!byId(id))returnStep='';
  sel=id;drawer='view';tab=chat?'chat':'detail';
  if(innerWidth<840)rail=false;
  desk.classList.toggle('hasRail',rail);desk.classList.add('hasDrawer');
  const selected=canvasSelection();
  document.querySelectorAll('.node').forEach(b=>{b.classList.toggle('chosen',b.dataset.val===selected);b.setAttribute('aria-pressed',String(b.dataset.val===selected))});
  document.querySelectorAll('.listitem').forEach(b=>b.classList.toggle('selected',b.dataset.val===id));
  renderPanel();highlight(selected);if(scene)reveal(selected);
}
function showNote(id){
  const note=byId(id);if(!note)return;
  close();
  if(!currentMap()&&!note.archived){
    expandPath(proj,collapsed,id);
    renderStage();
  }
  const origin=step()?sel:returnStep;
  returnStep=origin&&currentMap()?.steps[Number(origin.slice(1))]?.refs.includes(id)?origin:'';
  openNode(id);
}
function evidenceCard(m,id,open=false,linked=false){
  const r=m.records.find(t=>t.id===id);
  if(id==='project')return '<div class="snapshot">课题 · '+e(m.project.question)+'</div>';
  if(!r)return '';
  const text=r.text.replace(/\n引用记录 ID：[^\n]+$/,'');
  const [title,...rest]=text.split('\n');
  const note=byId(id);
  const pdf=note?.files.find(f=>f.mime==='application/pdf'&&(r.source.includes(f.name)||note.files.length===1&&r.source.includes('DOI')&&href(r.source)===href(note.source)));
  const page=(r.source.match(/第\s*(\d+)\s*页/)||note?.source?.match(/第\s*(\d+)\s*页/))?.[1];
  const url=linked?href(r.source):'';
  const direct=pdf?'<a class="directPdf" href="/api/files/'+encodeURIComponent(pdf.id)+(page?'#page='+page:'')+'" target="_blank" rel="noreferrer">'+I('book',14)+' PDF'+(page?' · 第 '+page+' 页':'')+' ↗</a>':'';
  return `<details class="snapshot" ${open?'open':''}><summary><span class="row">${typeBadge(r.type)}<small>${date(r.createdAt,false)}</small>${I('down',14)}</span><strong>${e(title)}</strong></summary>
    ${rest.length?'<p>'+e(rest.join('\n'))+'</p>':''}<small>${url?'<a href="'+e(url)+'" target="_blank" rel="noreferrer">'+e(r.source)+' ↗</a>':e(r.source)}</small>
    <div class="row">${B('note','arrow','查看原记录','flat',id)+direct}</div></details>`;
}
function detail(){
  const n=byId(sel),m=currentMap(),s=step();
  if(n){
    // Match the arrows on the canvas, including conclusions shared by two branches.
    const next=new Set(graph(proj,null).filter(t=>t.parents.includes(n.id)).map(t=>t.id));
    const children=active(proj).filter(t=>next.has(t.id));
    return `${returnStep?B('backstep','back','返回节点','flat backstep'):''}<div class="row">${typeBadge(n.type)}<small>${noteCode(n)} · ${n.documentDate?'资料日期 · '+date(n.createdAt,false):date(n.createdAt)}</small><span class="grow"></span>${F('pin','pin',n.pinned?'取消置顶':'置顶记录')+F('edit','edit','编辑记录')}</div>
    ${n.archived?'<p class="reason">此记录已归档，不参与新的 AI 整理。</p>':''}
    ${n.text.includes('\n')?'<h2 class="steptitle">'+e(shortTitle(n))+'</h2>':''}
    ${flowEntry(n,!m&&!!n.flow?.nodes?.length)||diagrams(n.files)}${noteBody(n.text.includes('\n')?n.text.trim().split('\n').slice(1).join('\n'):n.text)}${sources(n,true)}
    ${n.ai?'<p class="ai-sign">AI 生成 · 请核对原始记录</p>':''}
    ${n.refs?.length?'<div class="block"><h4>引用记录</h4>'+n.refs.map(id=>noteLink(id)).join('')+'</div>':''}
    ${n.parentId?'<div class="block"><h4>上游记录 · '+e(n.relation)+'</h4>'+noteLink(n.parentId)+'</div>':''}
    ${children.length?'<div class="block"><h4>后续记录</h4>'+children.map(t=>noteLink(t.id)).join('')+'</div>':''}
    <div class="block row">${!n.archived?B('branch','branch','加分支','subtle')+B('why','history','我为什么做这个？','subtle')+B('addDiagram','picture','添加参考图','flat'):''}
    ${n.history.length?B('revisions','history','修改历史','flat',n.id):''}${B('archive','archive',n.archived?'恢复记录':'归档','flat')}</div>`;
  }
  if(m&&s)return `<div class="row">${typeBadge(s.kind==='发现'?'结果':s.kind,s.kind)}<small>${m.sample?'示例':'AI 生成'} · ${date(m.createdAt)}</small></div>
   <h2 class="steptitle">${e(s.title)}</h2><p class="notebody">${e(s.detail)}</p>
   <h4>整理时的依据 · ${s.refs.length}</h4>
   ${s.refs.map((id,index)=>evidenceCard(m,id,index===0)).join('')}
   <div class="row">${B('branch','branch','沿用首条依据追记','subtle')+B('why','history','追溯依据','subtle')}</div>`;
  return `<h2>${e(proj.name)}</h2><p class="notebody">${e(proj.question||'还没有填写研究问题。')}</p>${B('settings','edit','编辑项目','subtle')+B('why','history','回溯项目','subtle')}`;
}
let restoreDrawer;
function renderPanel(){
  restoreDrawer=null;
  const aside=el('drawer');if(!drawer){aside.replaceChildren();return}
  const note=byId(sel);
  const add=tab==='detail'&&note&&!note.archived?B('flow','map',note.flow?'编辑机制图':'机制图','flat addDiagram',note.id,note.flow?'编辑机制图':'新建可编辑机制图'):'';
  aside.innerHTML=`${drawerGrip}<div class="panelHead row">${B('detail','note','详情',tab==='detail'?'active':'flat')+B('chat','chat','问 AI',tab==='chat'?'active':'flat')}<span class="grow"></span>${add}${F('hide','close','关闭详情')}</div>
   <div id="panelBody">${tab==='chat'?chatHTML():detail()}</div>${tab==='chat'?`<div class="chatEntry"><textarea rows="2" id="question" aria-label="询问 AI" placeholder="围绕项目提问，回车发送…"></textarea><div class="row">${B('why','history','追溯思路','flat')}<span class="grow"></span>${B('ask','send','发送','primary')}</div></div>`:''}`;
  restoreDrawer=bindDrawer(aside,local,()=>{if(scene)renderStage()});
  if(tab==='chat'){
    el('panelBody').scrollTop=el('panelBody').scrollHeight;
    el('question').value=local('chat.'+proj.id+'.'+sel)||'';
    on('question','input',ev=>local('chat.'+proj.id+'.'+sel,ev.target.value));
    on('question','keydown',ev=>{if(ev.key==='Enter'&&!ev.shiftKey&&!ev.isComposing&&ev.keyCode!==229){ev.preventDefault();ask('ask')}});
  }
}

function conversation(){
  const key=step()?mapId+':'+sel:sel||'project';
  return {key,items:proj.chats.filter(c=>c.key===key)};
}
function chatHTML(){
  const {key,items}=conversation();
  return `<div class="context">${I('branch',14)} ${e(cut(selectedValue()||proj.name,60))}</div><p class="muted micro">使用本项目未归档记录和最近对话。回答可能有误，请核对引用。</p>
  ${items.map(c=>`<div class="bubble me">${e(c.question)}</div><div class="bubble bot"><span class="ai-sign">${I('ai',14)} AI · ${date(c.createdAt)}</span>
   <p>${e(c.answer)}</p>${c.refs.map(id=>noteLink(id)).join('')}${B('keep','plus',proj.notes.some(n=>n.chatId===c.id)?'已存入记录':'收为 AI 记录','flat',c.id)}</div>`).join('')}
  ${task&&task.key===key&&task.proj===proj?'<div class="busy">正在核对原始记录… '+B('cancelAI','','取消','flat')+'</div>':''}`;
}
let permissionNext=null;
function authorizeAI(next){
  if(!db.aiAvailable){dialog('AI 暂时不可用','<p>本地服务未检测到 Codex 登录。请在终端运行 <code>codex login</code>，登录后重新启动本地服务。原始记录和手动关联仍可使用。</p>');return}
  if(local('consent.'+proj.id)==='yes')return next();
  permissionNext=next;
  dialog('使用 Codex 分析这个项目？',`<p>将通过本机登录的 Codex 发送项目名称、研究问题、未归档记录的文字、来源和附件名。追问还会包含当前问题和最近的对话。会使用你的 Codex 额度。</p>
    <p>附件正文不发送。请先移除敏感信息，确认这些材料可以用于云端分析。仅在你主动整理或提问时发送。</p>
    <div class="row end">${B('close','','暂不使用','flat')+B('allow','ai','同意并继续','aiBtn')}</div>`);
}
function organize(){
  if(task)return running();
  if(!active(proj).length){write();return toast('先记一条内容，再整理主线')}
  authorizeAI(()=>perform('map'));
}
function ask(kind){
  if(task)return running();
  const question=kind==='why'?'我当初为什么做这个？请根据原始记录追溯研究依据和决定。':el('question')?.value.trim();
  if(!question)return el('question')?.focus();
  authorizeAI(()=>{if(tab!=='chat'||!drawer)openNode(sel||'project',true);perform(kind,question)});
}
function running(){toast(task.mode==='map'?'正在整理主线，可继续记笔记':'正在生成回答','cancelAI','停止',7000)}
async function perform(kind,question=''){
  const p=proj,m=kind==='map',version=p.version,{items,key}=conversation();
  const project={name:p.name,question:p.question},notes=contextNotes(p);
  const controller=new AbortController(),current=sel;
  const send={mode:kind,project,notes};
  if(!m){
    send.focusId=focusId();send.question=(step()?'当前正在核查 AI 草稿中的“'+step().title+'”，不能将草稿当作证据。':'')+question;
    send.history=items.slice(-4).flatMap(t=>[{role:'user',content:t.question},{role:'assistant',content:t.answer}]);
  }
  task={mode:kind,controller,proj:p,key:m?'':key};
  if(m){el('storage').innerHTML='<span class="ai-sign">AI 整理中…</span>';el('top').querySelector('[data-do="organize"]').innerHTML=I('ai')+'整理中…';running()}
  else renderPanel();
  try{
    const result=await json('ai',send,'POST',controller.signal);
    if(m){
      const map={...result,project,records:notes,id:uid(),createdAt:now(),version};
      p.maps.push(map);
      if(p===proj){
        undo=[];returnStep='';mapId=map.id;sel='';drawer='';showProof=false;render();
        toast('已生成新草稿，点节点可核对原始证据。','versions','查看历史',6000);
      }
    }else{
      p.chats.push({id:uid(),key,question,answer:result.answer,refs:result.refs,createdAt:now()});
      if(p===proj){
        undo=[];
        const k='chat.'+p.id+'.'+current;
        if(kind==='ask'&&local(k)?.trim()===question)local(k,null);
        if(!drawer||tab!=='chat'||current!==sel)toast('AI 已回答，回到原节点可查看');
      }
    }
    persist();
  }catch(err){
    const txt=controller.signal.aborted?'已停止本次分析。':err.message;
    toast(txt,'','',10000);
  }finally{
    task=null;saveLabel();
    if(el('top').querySelector('[data-do="organize"]'))el('top').querySelector('[data-do="organize"]').innerHTML=I('ai')+'整理主线';
    if(p===proj&&drawer&&tab==='chat')renderPanel();
  }
}
function chooseMap(id){
  close();returnStep='';mapId=id;drawer='';sel='';render();
}
function projectList(){
  dialog('切换项目',`<div class="column">${db.projects.map(p=>B('switch','folder',`<span>${e(p.name)}</span><small>${active(p).length} 条</small>${p===proj?I('check'):''}`,'projectRow',p.id)).join('')}</div><div class="row foot">
   ${B('create','plus','新建项目','primary')+B('import','upload','导入备份','flat')+B('sample','eye','示例项目','flat')}</div>`);
}
function showSearch(){
  dialog('查找项目记录','<input id="searchText" type="search" placeholder="搜索正文、理由、出处或文件名" aria-label="搜索项目记录"><div id="matches"></div>');
  const run=()=>{el('matches').innerHTML=listRows(filtered(el('searchText').value,true))||'<p>没有找到相应记录</p>'};
  run();on('searchText','input',run);el('searchText').focus();
  on('searchText','keydown',ev=>{if(ev.key==='Enter'&&!ev.isComposing)el('matches').querySelector('button')?.click()});
}
function help(){
  const keys=[['N','快速记录，跟随所选节点'],['Enter','保存，或新建同级记录'],['Shift + Enter','输入换行'],['Tab','画布节点下新建分支'],['A','围绕当前节点问 AI'],['F','进入或退出专注模式'],['空格','展开或收起详情'],['← →','依次选中节点'],[platform+'K','搜索项目记录'],[platform+'Z','撤销最近修改'],['Esc','退出输入或收起详情']];
  dialog('操作指南',`<p>选中一条记录后，按 N 追加关联记录。来源和当时的想法可在「出处与关联」里补充。空白处拖动画布，触控板双指平移或捏合缩放。</p>
    <p>拖选图谱或详情中的术语，点击「AI 解释」。仅选中的文字会发送给 Codex。解释保存在当前项目中，点击带点线的词即可重看。</p>
    <div class="shortcuts">${keys.map(([key,t])=>'<span>'+t+'</span><kbd>'+key+'</kbd>').join('')}</div>
    <p class="muted micro">单键在文字输入框外生效。可直接粘贴链接和图片，或拖入附件。PDF 页码可在出处写「第 4 页」。单个附件上限 64 MB。附件内容不会自动转成 AI 的依据，请补充原文摘录。</p>`);
}
function briefMap(m){
  const full=m?.briefId?proj.maps.find(t=>t.id===m.briefId):m;
  return validBrief(full?.brief,full?.records)?full:null;
}
function showBrief(m){
  const full=briefMap(m);
  if(!full)return;
  const b=full.brief;
  const maps=[full,...proj.maps.filter(t=>t.briefId===full.id)];
  const nav=maps.map(t=>B('version','path',e(mapTitle(t)),t.id===m.id?'subtle':'flat',t.id)).join('');
  const toc=b.sections.map((s,i)=>B('readSection','',e(s.key),'flat',i)).join('');
  const row=(cells,tag,head)=>'<tr>'+cells.map((c,i)=>'<'+tag+(head?' data-heading="'+e(head[i])+'"':' scope="col"')+'>'+e(c)+'</'+tag+'>').join('')+'</tr>';
  const sections=b.sections.map((s,i)=>{
    const table=s.table?'<div class="briefTable" tabindex="0" role="region" aria-label="'+e(s.title)+'"><table><thead>'+
      row(s.table[0],'th')+'</thead><tbody>'+s.table.slice(1).map(r=>row(r,'td',s.table[0])).join('')+'</tbody></table></div>':'';
    return `<section id="read-${i}" tabindex="-1">
      <h3><span>${String(i+1).padStart(2,'0')}</span>${e(s.title)}</h3>
      ${s.body.map(p=>'<p>'+e(p)+'</p>').join('')}${table}
      ${s.after?'<p>'+e(s.after)+'</p>':''}
      <details class="citations"><summary>查看依据 · ${s.refs.length} 条</summary>
      ${s.refs.map(id=>evidenceCard(full,id,false,true)).join('')}</details>
    </section>`;
  }).join('');
  dialog('研究详稿',`<article class="brief">
    <div class="briefHead" id="read-top" tabindex="-1"><small>${e(b.subtitle)}</small><h2>${e(b.title)}</h2>
    <p>${e(b.lead)}</p><p class="briefState"><b>当前进展</b>${e(b.status)}</p>
    <small>${e(b.provenance)}</small></div>
    <nav aria-label="切换图谱">${nav}</nav><nav class="briefToc" aria-label="章节目录">${toc}</nav>
    ${sections}</article>`,true);
  box.classList.add('reader');
  box.querySelector('.modal-title h2').insertAdjacentHTML('afterend','<div class="grow"></div>'+B('readSection','','回到目录','flat','toc')+B('briefMD','note','导出详稿','subtle'));
}
function exportBrief(m){
  const full=briefMap(m);
  if(!full)return;
  const refs=full.records.filter(r=>full.brief.sections.some(s=>s.refs.includes(r.id)));
  const cite=id=>'['+(refs.findIndex(r=>r.id===id)+1)+']';
  const list=refs.map((r,i)=>(i+1)+'. '+r.text.split('\n')[0]+'　'+r.source).join('\n');
  download(briefMarkdown(full.brief,cite)+'\n\n## 资料索引\n\n'+list+'\n','md');
}
function showVersions(){
  dialog('主线历史',proj.maps.slice().reverse().map(m=>B('version','history',`<span><b>${e(mapTitle(m))}${m.id===mapId?' · 当前':''}</b><br>${e(m.summary)}<small>${date(m.createdAt)} · ${m.steps.length} 个节点 · ${m.id===proj.mainId?'已采用':m.sample?'示例':'AI 草稿'}</small></span>${I('right')}`,'projectRow',m.id)).join(''));
}
async function saveDiscussion(updates){
  if(task||uploading||saving||dirty||saveError)throw Error('请等待当前操作保存完成后再写入。');
  if(updates.some(n=>n.text.length>60000))throw Error('追加后记录超过 6 万字，请缩短建议。');
  const changes=new Map(updates.map(n=>[n.id,n]));
  const next={...proj,version:proj.version+1,updatedAt:now(),notes:proj.notes.map(n=>changes.get(n.id)||n)};
  const projects=db.projects.map(p=>p===proj?next:p);
  // Do not mutate the local view or undo stack until the revision check succeeds.
  saving=true;box.inert=true;saveLabel();
  try{
    const result=await json('state',{revision:db.revision,projects},'PUT');
    remember('带回 GPT 讨论');
    Object.assign(proj,next);db.revision=result.revision;
  }finally{saving=false;box.inert=false;saveLabel()}
  close();render(true);showNote(updates[0].id);
  toast('已追加到 '+updates.length+' 个节点，原文保留在修改历史','undo','撤销',7000);
}
function backupDialog(){
  dialog('项目导出',`<div class="column">
  ${B('syncSH','upload','同步到 SH 课题图谱','projectRow')+B('discuss','chat','与 GPT 讨论 ↗','projectRow')+(scene?B('svg','picture','导出当前图谱 · SVG','projectRow'):'')+B('markdown','note','导出 Markdown 研究笔记','projectRow')+B('backup','save','完整备份 · 包括附件与历史','projectRow')+B('import','upload','从备份导入新项目','projectRow')}</div>
  <p class="muted micro">Markdown 包含当前或已采用的主线以及全部记录。完整备份是未加密的 JSON 文件，请妥善保管。</p>`);
}
function download(body,ext){
  const a=document.createElement('a');const url=URL.createObjectURL(new Blob([body],{type:ext==='svg'?'image/svg+xml;charset=utf-8':ext==='md'?'text/markdown':'application/json'}));
  a.href=url;a.download=proj.name.replace(/[\\/:*?"<>|]/g,'_')+'-'+now().slice(0,10)+'.'+ext;
  a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
function allFiles(p){return p.notes.flatMap(n=>[...n.files,...n.history.flatMap(h=>h.files)])}
async function backup(){
  const p=structuredClone(proj),blobs={};toast('准备项目备份…');
  for(const f of allFiles(p)){
    if(Object.hasOwn(blobs,f.id))continue;
    const r=await fetch('/api/files/'+encodeURIComponent(f.id));if(!r.ok)throw Error('读取附件失败，备份未完成');
    const b=await r.blob();
    blobs[f.id]=await new Promise((resolve,reject)=>{const rd=new FileReader();rd.onload=()=>resolve(rd.result.split(',')[1]);rd.onerror=reject;rd.readAsDataURL(b)});
  }
  download(JSON.stringify({format:'mailuo-1',project:p,blobs}),'json');toast('已生成完整备份');
}
function validateProject(p){
  const bad=()=>{throw Error('备份格式不正确，未导入')};
  const string=x=>typeof x==='string';
  if(!p||!string(p.name)||!string(p.question)||!Number.isInteger(p.version)||![p.notes,p.chats,p.maps].every(Array.isArray))bad();
  const safe=id=>string(id)&&/^[a-z0-9-]{1,64}$/i.test(id);
  if(p.glossary&&(!Array.isArray(p.glossary)||!p.glossary.every(validEntry)))bad();
  const validNote=n=>safe(n.id)&&[n.text,n.source,n.why,n.parentId,n.type,n.relation].every(string)&&Object.hasOwn(types,n.type)&&Array.isArray(n.files)&&(!n.refs||Array.isArray(n.refs))&&(!n.flow||validFlow(n.flow));
  if(new Set(p.notes.map(n=>n.id)).size!==p.notes.length)bad();
  for(const n of p.notes)if(!validNote(n)||!Array.isArray(n.history)||!n.history.every(validNote)||!canLink(p,n.id,n.parentId))bad();
  for(const m of p.maps)if(!safe(m.id)||!Array.isArray(m.steps)||!Array.isArray(m.records)||!string(m.summary)||!m.project||m.steps.some(s=>!Array.isArray(s.refs)||!Array.isArray(s.parents)||!string(s.title)||!string(s.kind)||!Object.hasOwn(types,s.kind)&&!['发现','判断','线索'].includes(s.kind)))bad();
  for(const m of p.maps)if(m.brief&&!validBrief(m.brief,m.records))bad();
  for(const c of p.chats)if(!safe(c.id)||!Array.isArray(c.refs)||!string(c.question)||!string(c.answer))bad();
  if(!allFiles(p).every(f=>safe(f.id)&&string(f.name)&&string(f.mime)))bad();
}
on('import','change',async ev=>{
  const f=ev.target.files[0];ev.target.value='';if(!f)return;
  try{
    const {format,project:p,blobs}=JSON.parse(await f.text());
    if(format!=='mailuo-1')throw Error('请选择脉络导出的完整 JSON 备份');
    validateProject(p);
    const restored=new Map();toast('正在恢复记录和附件…');
    for(const file of allFiles(p)){
      if(!restored.has(file.id)){
        if(!Object.hasOwn(blobs,file.id))throw Error('备份中缺少附件');
        const data=Uint8Array.fromBase64?Uint8Array.fromBase64(blobs[file.id]):Uint8Array.from(atob(blobs[file.id]),c=>c.charCodeAt(0));
        restored.set(file.id,await uploadFile(new File([data],file.name)));
      }
      Object.assign(file,restored.get(file.id));
    }
    p.id=uid();p.name+='（导入）';db.projects.unshift(p);persist();close();switchTo(p);toast('已导入项目副本');
  }catch(err){toast('导入失败。'+err.message)}
});
function undoLast(){
  if(task)return toast('请先等待 AI 完成或取消分析');
  const old=undo.pop();if(!old)return toast('没有可撤销的操作');
  // A deliberate undo of content is a new edition. It must remain syncable
  // after an earlier edition was already accepted on the dashboard.
  if(old.p.version!==proj.version){
    const restored=old.p.version;
    old.p.version=proj.version+1;
    for(const m of old.p.maps)if(m.version===restored)m.version=old.p.version;
  }
  Object.assign(proj,old.p,{glossary:proj.glossary});sel='';returnStep='';drawer='';collapsed.clear();
  if(!currentMap())mapId=proj.mainId||proj.maps.at(-1)?.id||'';
  if(!byId(draft.parentId))draft.parentId='';
  persist();render();toast('已撤销'+old.label);
}

function openFlow(n){
  if(flowEditor||!n||n.archived)return;
  if(task||uploading)return toast('请在当前任务完成后打开机制图');
  saveDraft();dismissTerm();
  const original=n.files.find(isDiagram);
  let modified=false;
  flowEditor=mountFlow({
    desk,n,local,download,
    reference:original?()=>viewDiagram(box,original):null,
    save:data=>{
      if(!modified){
        remember('编辑机制图');
        const {history,...snapshot}=n;
        history.push({...structuredClone(snapshot),replacedAt:now()});
        modified=true;
      }
      n.flow=structuredClone(data);n.updatedAt=now();changed();
    },
    exit:()=>{
      flowEditor=null;
      if(modified){
        renderRail();renderStage(true);
        if(drawer&&tab==='detail')renderPanel();
      }
      if(drawer)restoreDrawer?.();
    }
  });
  saveLabel();
}
async function action(cmd,val){
  if(uploading&&['project','projects','switch','import','create','close','sample','undo','revisions'].includes(cmd))return toast('附件保存中，请稍候');
  const n=byId(sel);
  switch(cmd){
    case 'openFolder':await json('folder',{id:val,action:'open'});break;
    case 'copyFolder':{
      const {path}=await json('folder',{id:val,action:'path'});
      try{await navigator.clipboard.writeText(path);toast('已复制文件夹路径')}
      catch{dialog('本地文件夹','<input id="absolutePath" readonly value="'+e(path)+'">');el('absolutePath').select()}
      break;
    }
    case 'close':close();break;
    case 'retry':dialog('尚未保存',`<p>${e(saveError)}</p><div class="row">${B('retry-save','save','重试','primary')+B('backup','export','备份当前项目','flat')+B('reload','history','重新加载已保存版本','flat')}</div>`);break;
    case 'retry-save':close();persist();break;
    case 'reload':location.reload();break;
    case 'sample':{
      close();let p=db.projects.find(p=>p.sample);
      if(!p){p=sample();db.projects.push(p);persist()}
      switchTo(p);break;
    }
    case 'create':dialog('新建项目',projectForm());projectEvents();break;
    case 'switch':close();switchTo(db.projects.find(p=>p.id===val));break;
    case 'projects':projectList();break;
    case 'settings':dialog('项目设置',projectForm(proj)+`<div class="foot row"><small>${db.aiAvailable?'Codex 已登录':'未检测到 Codex 登录'}</small>${local('consent.'+proj.id)==='yes'?B('revoke','lock','撤回项目 AI 授权','flat'):''}</div>`);projectEvents(proj);break;
    case 'revoke':local('consent.'+proj.id,null);if(task?.proj===proj)task.controller.abort();close();toast('下次调用将重新确认');break;
    case 'import':el('import').click();break;
    case 'export':backupDialog();break;
    case 'syncSH':{
      dismissTerm();
      const revision=db.revision;
      openSH({proj,box,dialog,local,initial:val,check:async()=>{
        if(dirty||saving||saveError||uploading||revision!==db.revision)throw Error('本地记录正在变化，请保存后重新打开同步。');
        if((await request('state')).revision!==revision)throw Error('其他窗口已更新课题，请刷新脉络后再同步。');
      }});
      break;
    }
    case 'discuss':{
      dismissTerm();
      showDiscussion({project:proj,focus:focusId(),dialog,box,commit:saveDiscussion});
      break;
    }
    case 'backup':close();await backup();break;
    case 'svg':{
      const m=currentMap();close();
      const ns=graph(proj,m,collapsed);
      const label=proj.name+'  /  '+(m?mapTitle(m):'研究图谱');
      const displayed=!m&&(scene?.centered||scene?.inline)?projectScene(ns,m,1500,760,true):null;
      download(exportDrawing(ns,m,label,m?m.summary:proj.question,displayed),'svg');break;
    }
    case 'markdown':close();download(markdown(proj,currentMap()||proj.maps.find(m=>m.id===proj.mainId)||proj.maps.at(-1)),'md');break;
    case 'search':showSearch();break;
    case 'help':help();break;
    case 'undo':undoLast();break;
    case 'focus':focusMode=!focusMode;drawer='';if(focusMode&&innerWidth<840)rail=false;render();break;
    case 'rail':{
      restoreInlineRail=false;
      if(focusMode||drawer&&innerWidth<1161){focusMode=false;rail=true;drawer=''}else rail=!rail;
      render();break;
    }
    case 'clearFilter':typeFilter='';renderRail();break;
    case 'archive-view':arch=!arch;filter='';typeFilter='';renderRail();break;
    case 'proof':showProof=!showProof;renderStage();break;
    case 'fit':fit(true);break;
    case 'zoomin':zoom(1.2);break;
    case 'zoomout':zoom(1/1.2);break;
    case 'fold':collapsed.has(val)?collapsed.delete(val):collapsed.add(val);renderStage();reveal(val);break;
    case 'branches':{
      collapsed=collapsed.size?new Set():overviewFolds(proj);
      if(sel&&!graph(proj,null,collapsed).some(node=>node.id===sel)){sel='';drawer=''}
      render();if(!collapsed.size)fit(true);break;
    }
    case 'select':openNode(val);break;
    case 'note':showNote(val);break;
    case 'backstep':if(returnStep)openNode(returnStep);break;
    case 'new':write(focusId());break;
    case 'branch':write(focusId(),true);break;
    case 'more':saveDraft();draft.more=!draft.more;renderCapture();(el('quick-source')||el('entry')).focus();break;
    case 'detach':saveDraft();draft.parentId='';draft.relation='关联';renderCapture();el('entry').focus();break;
    case 'save':saveNote();break;
    case 'attach':el('upload').click();break;
    case 'addDiagram':addDiagram(n);break;
    case 'flow':openFlow(byId(val));break;
    case 'inline':toggleInline(val);break;
    case 'revealFlow':toggleInline(val,true);break;
    case 'zoomFlow':zoomPart(true);break;
    case 'toCenter':zoomPart(false);break;
    case 'inspectFlow':explainFlow(val);break;
    case 'dismissFlowHint':{const h=el('stage').querySelector('.inlineHint');if(h)explainFlow(h.dataset.item);break}
    case 'viewFigure':if(n)viewDiagram(box,n.files.find(f=>f.id===val));break;
    case 'toggleDiagram':{
      const f=(editing||draft).files[Number(val)];
      if(!isPicture(f))break;
      if(isDiagram(f))delete f.role;else f.role='mechanism';
      if(editing)el('edit-files').innerHTML=fileChips(editing.files);
      else {saveDraft();renderCapture()}
      break;
    }
    case 'unfile':(editing||draft).files.splice(Number(val),1);if(editing)el('edit-files').innerHTML=fileChips(editing.files);else renderCapture();break;
    case 'edit':editNote(n);break;
    case 'revisions':{
      const note=byId(val);editing=null;
      dialog('修改历史',note.history.slice().reverse().map(h=>`<div class="snapshot"><small>${date(h.replacedAt)} 前</small><p>${e(h.text)}</p>${sources(h)}</div>`).join('')||'<p>尚无修改历史</p>');break;
    }
    case 'archive':
      remember(n.archived?'恢复记录':'归档记录');n.archived=!n.archived;if(n.archived&&draft.parentId===n.id)draft.parentId='';
      sel='';drawer='';changed();render();toast(n.archived?'已归档，后续记录保留':'已恢复','undo','撤销');break;
    case 'pin':remember('置顶修改');n.pinned=!n.pinned;changed(false);render(true);toast(n.pinned?'记录已置顶':'已取消置顶');break;
    case 'hide':hidePanel();break;
    case 'detail':tab='detail';renderPanel();break;
    case 'chat':openNode(sel||'project',true);el('question').focus();break;
    case 'organize':organize();break;
    case 'allow':close();local('consent.'+proj.id,'yes');permissionNext?.();permissionNext=null;break;
    case 'cancelAI':task?.controller.abort();break;
    case 'ask':case 'why':ask(cmd);break;
    case 'keep':{
      const c=proj.chats.find(c=>c.id===val);
      const exists=proj.notes.find(t=>t.chatId===val);if(exists){showNote(exists.id);return}
      remember('收录回答');proj.notes.push(makeNote({text:c.question+'\n\n'+c.answer,type:'AI 对话',ai:true,chatId:c.id,refs:c.refs,parentId:focusId(),source:'Codex · '+date(c.createdAt)}));
      changed();render();toast('已保存为 AI 对话，保留引用','undo','撤销');break;
    }
    case 'readBrief':showBrief(currentMap());break;
    case 'briefMD':exportBrief(currentMap());break;
    case 'readSection':{
      const dest=val==='toc'?box.querySelector('.briefToc button'):el('read-'+val);
      dest?.focus({preventScroll:true});dest?.scrollIntoView({block:'start'});break;
    }
    case 'versions':showVersions();break;
    case 'version':chooseMap(val);break;
    case 'adopt':remember('采用主线');proj.mainId=mapId;changed(false);render(true);toast('已设为默认主线，历史版本仍可查看','undo','撤销');break;
  }
}
document.addEventListener('click',ev=>{
  const b=ev.target.closest('[data-do]');
  if(flowEditor&&!b?.closest('#toast,#popup'))return;
  if(proj&&rail&&innerWidth<840&&!ev.target.closest('#rail')&&b?.dataset.do!=='rail'){rail=false;desk.classList.remove('hasRail')}
  if(b){action(b.dataset.do,b.dataset.val).catch(err=>{console.error(err);toast(err.message)});return}
  if(ev.target===box){const r=box.getBoundingClientRect();if(ev.clientX<r.left||ev.clientX>r.right||ev.clientY<r.top||ev.clientY>r.bottom)close()}
});
box.addEventListener('cancel',ev=>{ev.preventDefault();if(!uploading)close()});
document.addEventListener('keydown',ev=>{
  if(flowEditor||ev.defaultPrevented||ev.isComposing||ev.keyCode===229||box.open||ev.altKey||!proj)return;
  const input=ev.target.closest('textarea,input,select,[contenteditable]'),k=ev.key.toLowerCase();
  if(ev.target.closest('[data-fid]')&&(k==='enter'||k===' ')){ev.preventDefault();explainFlow(ev.target.closest('[data-fid]').dataset.fid);return}
  if((ev.ctrlKey||ev.metaKey)&&k==='k'){ev.preventDefault();showSearch();return}
  if(k==='escape'){
    const hint=el('stage')?.querySelector('.inlineHint');if(hint){ev.preventDefault();explainFlow(hint.dataset.item);return}
    if(input)ev.target.blur();
    else if(drawer)hidePanel();
    else if(focusMode)action('focus');
    else if(innerWidth<840&&rail){rail=false;render()}
    else {sel='';render(true)}
    return;
  }
  if(input)return;
  if(ev.ctrlKey||ev.metaKey){if(k==='z'&&!ev.shiftKey){ev.preventDefault();undoLast()}return}
  if(ev.repeat&&!k.startsWith('arrow'))return;
  if(k==='f'&&scene){ev.preventDefault();action('focus');return}
  if(k==='n'){ev.preventDefault();write(focusId());return}
  if(k==='a'){ev.preventDefault();action('chat');return}
  if(ev.target.matches('.node')&&ev.target.dataset.val!==sel&&(k==='enter'||k===' ')){
    ev.preventDefault();openNode(ev.target.dataset.val);return;
  }
  if(k==='?'){ev.preventDefault();help();return}
  if(k==='tab'&&!ev.shiftKey&&ev.target.closest('.node')&&sel===ev.target.dataset.val){ev.preventDefault();write(focusId());return}
  if(k==='enter'&&(!ev.target.closest('button,a')||ev.target.closest('.node')&&sel===ev.target.dataset.val)){ev.preventDefault();write(byId(sel)?.parentId||'');return}
  if(k===' '&&sel&&(!ev.target.closest('button,a')||ev.target.closest('.node'))){ev.preventDefault();if(drawer)hidePanel();else openNode(sel);return}
  if(['arrowleft','arrowright'].includes(k)&&scene?.nodes.length){
    ev.preventDefault();const ns=scene.nodes;let i=ns.findIndex(n=>n.id===canvasSelection());i=(i+(k==='arrowright'?1:-1)+ns.length)%ns.length;openNode(ns[i].id);
    document.querySelector('.node.chosen')?.focus({preventScroll:true});
  }
});
let resizeTimer;
function resizeView(){
  if(!proj||flowEditor)return;
  if(innerWidth<840&&rail){rail=false;desk.classList.remove('hasRail')}
  if(drawer)restoreDrawer?.();
  if(!lastStage)renderStage();
}
window.addEventListener('resize',()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(resizeView,100)});
async function start(){
  try{
    db=await request('state');
    const params=new URLSearchParams(location.search);
    const p=db.projects.find(p=>p.id===params.get('project'))||db.projects.find(p=>p.id===local('last'))||db.projects.find(p=>!p.sample)||db.projects[0];
    if(p)switchTo(p,params.get('map'));else home();
    if(p&&params.has('note')){
      const note=params.get('note');
      if(byId(note)&&(!params.has('project')||params.get('project')===p.id)){
        if(params.get('flow')==='inline'&&byId(note).flow?.nodes?.length)toggleInline(note,true);
        else {
          showNote(note);
          if(params.get('flow')==='1')openFlow(byId(note));
        }
      }
      else toast('找不到这条记录，请在当前项目中查找。');
    }else if(p&&params.get('read')==='1')showBrief(currentMap());
    if(p&&params.get('project')===p.id&&/^[1-9]\d{0,8}$/.test(params.get('sh')||''))action('syncSH',params.get('sh'));
    if(['project','map','read','note'].some(key=>params.has(key)))history.replaceState(null,'',location.pathname);
  }catch(err){
    console.error(err);desk.innerHTML='<div class="center">'+e(err.message)+' '+B('reload','history','重新连接','primary')+'</div>';
  }
}
start();
