import {active,graph,clean,cut} from './core.mjs';
import {numberNotes,noteCode} from './discussion.mjs';
import {privateFilter} from './discussion-privacy.mjs';
import {normalizedFlow,validFlow} from './flow-model.mjs';

export const dashboard='https://shsciencegroup.online';
export function projectNumber(input){
  const raw=String(input||'').trim();
  const id=raw.match(/^(?:https:\/\/shsciencegroup\.online\/dashboard\/projects\/)?([1-9]\d{0,8})\/?(?:[?#][^\s]*)?$/)?.[1];
  if(!id)throw Error('请填写 SH 的课题编号，或粘贴完整的 SH 课题网址。');
  return Number(id);
}

// Project an allowlist, never a backup. Only renderable records and diagram fields travel.
export function shSnapshot(project,extra=''){
  const p={...project,notes:project.notes.map(n=>({...n}))};
  numberNotes(p);
  const notes=active(p), by=new Map(notes.map(n=>[n.id,n]));
  if(!notes.length)throw Error('没有可以同步的研究记录。');
  const codes=new Map(notes.map(n=>[n.id,noteCode(n)]));
  codes.set('project','project');
  const code=id=>codes.get(id);
  const text=privateFilter([p.name,p.question,...notes.flatMap(n=>[n.text,n.source,n.why,n.nodeLabel,n.flow?.title,
    ...[...n.flow?.nodes||[],...n.flow?.edges||[]].flatMap(t=>[t.title,t.sub,t.note,t.label])])].join('\n'),extra);
  function flow(src){
    if(!validFlow(src))throw Error('机制图尚未保存完整，请检查节点和连线。');
    const f=normalizedFlow(src);
    return {title:text(f.title),
      nodes:f.nodes.map(n=>({id:n.id,title:text(n.title),sub:text(n.sub),note:text(n.note),x:n.x,y:n.y,kind:n.kind,core:n.core,candidate:n.candidate})),
      edges:f.edges.map(r=>({id:r.id,from:r.from,to:r.to,kind:r.kind,dashed:r.dashed,label:text(r.label),note:text(r.note)}))};
  }
  const nodes=graph(p,null).map(g=>{
    const n=by.get(g.id);
    const body=n?text(n.text):text(p.question||p.name);
    return {id:code(g.id),type:g.type,label:text(g.label),relation:text(g.relation),parents:g.parents.map(code),
      refs:(n?.refs||[]).map(code).filter(id=>id&&!g.parents.map(code).includes(id)),
      title:cut(body.split('\n')[0]||g.type,180),text:body,source:text(n?.source),why:text(n?.why),
      ...(n?.flow?.nodes?.length?{flow:flow(n.flow)}:{})};
  });
  const canvas=p.canvas;
  const slots=o=>Object.fromEntries(Object.entries(o||{}).filter(([key,v])=>by.has(key)&&Array.isArray(v)&&v.length===2&&v.every(Number.isFinite)).map(([key,v])=>[code(key),v]));
  const centered=canvas?.layout==='center'&&code(canvas.center)===nodes[0].id;
  const snapshot={format:'mailuo-sh-1',source:p.id,version:p.version,name:text(p.name),question:text(p.question),nodes,
    ...(centered?{canvas:{layout:'center',center:code(canvas.center),positions:slots(canvas.positions),portrait:slots(canvas.portrait||canvas.positions),
      ...(by.has(canvas.explanation?.from)?{explanation:{from:code(canvas.explanation.from),label:text(canvas.explanation.label)}}:{})}}:{})};
  if(nodes.length>500||new TextEncoder().encode(JSON.stringify(snapshot)).length>1024*1024)throw Error('图谱超过 500 个节点或 1 MB，请先精简要同步的记录。');
  return snapshot;
}

export function openSH({proj,box,dialog,local,initial,check}){
  const key='sh.'+proj.id;
  const target=initial||local(key)||proj.dashboardProject||'';
  const last=local(key+'.sent');
  dialog('同步到 SH 课题图谱','<div class="syncForm"><label>SH 课题编号或链接<input id="shTarget" autocomplete="off" placeholder="粘贴课题链接或输入编号" value="'+clean(target)+'"></label>'+
    '<div class="shSummary"></div><p class="muted">点击「在 SH 确认同步」会把预览内容发送到 '+dashboard+'。在网站确认后才会更新课题成员可见的图谱。附件、文件夹、修改历史和对话留在本机。自动遮盖可能遗漏，请检查正文中的身份信息。</p>'+
    '<details><summary>预览发送内容和补充遮盖词</summary><input aria-label="补充遮盖词" placeholder="需额外隐藏的词，用逗号分开" id="shMask"><pre></pre></details>'+
    '<div class="row"><button type="button" class="primary" id="shSend">在 SH 确认同步 ↗</button><button type="button" class="flat" id="shSave">下载同步文件</button></div>'+
    '<div role="status" id="shMsg"></div><small>'+(last?'上次同步至 '+clean(last)+'。':'')+'若浏览器阻止新窗口，可在网站的「课题图谱」导入同步文件。</small></div>');
  const $=sel=>box.querySelector(sel);
  let snapshot;
  function preview(){
    snapshot=null;
    try{
      snapshot=shSnapshot(proj,$('#shMask').value);
      $('.shSummary').textContent=snapshot.name+' · '+snapshot.nodes.filter(n=>n.id!=='project').length+' 条记录 · '+snapshot.nodes.filter(n=>n.flow).length+' 张机制图';
      $('pre').textContent=snapshot.question+'\n\n'+snapshot.nodes.map(n=>[n.id+' · '+n.label,n.text,n.source,n.why,n.flow?JSON.stringify(n.flow,null,2):''].filter(Boolean).join('\n')).join('\n\n');
    }catch(e){$('.shSummary').textContent=e.message;$('pre').textContent=''}
    $('#shSend').disabled=$('#shSave').disabled=!snapshot;
  }
  $('#shMask').oninput=preview;preview();
  const status=$('#shMsg');
  let stop=()=>{};
  box.addEventListener('close',()=>stop(),{once:true});
  const send=async asFile=>{
    stop();
    let win;
    try{
      const pid=projectNumber($('#shTarget').value);
      const data={pid,snapshot};
      if(!asFile){
        win=window.open('about:blank','_blank');
        if(!win)throw Error('浏览器阻止了新窗口，请允许弹窗或下载同步文件。');
      }
      await check();
      if(!status.isConnected||!box.open){win?.close();return}
      if(asFile){
        const a=document.createElement('a');
        a.href=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));
        a.download='SH-'+pid+'-v'+data.snapshot.version+'.mailuo.json';a.click();
        setTimeout(()=>URL.revokeObjectURL(a.href),30000);
        status.textContent='已下载。请在 SH 课题 '+pid+' 的「课题图谱」中选择「导入脉络」。';return;
      }
      const token=crypto.randomUUID();
      const receive=ev=>{
        if(ev.source!==win||ev.origin!==dashboard||ev.data?.token!==token||ev.data.pid!==pid)return;
        if(ev.data.type==='sh-ready'){
          win.postMessage({type:'sh-snapshot',token,...data},dashboard);
          status.textContent='已发送至 SH 预览。请在新窗口确认课题和内容。';
        }else if(ev.data.type==='sh-done'){
          const time=new Date().toLocaleString('zh-CN');
          local(key,String(pid));local(key+'.sent','课题 '+pid+' · '+time);
          status.innerHTML='已同步至 <a target="_blank" rel="noreferrer" href="'+dashboard+'/dashboard/projects/'+pid+'?tab=diagrams">SH 课题 '+pid+' ↗</a> · '+time;
          stop();
        }else if(ev.data.type==='sh-cancel'){status.textContent='已取消，网站图谱未更改。';stop()}
      };
      const timer=setInterval(()=>{if(win.closed){status.textContent='窗口已关闭，未收到确认。请到网站检查图谱。';stop()}},1500);
      const timeout=setTimeout(()=>{status.textContent='等待确认超时，请在 SH 检查同步状态。';stop()},300000);
      stop=()=>{window.removeEventListener('message',receive);clearInterval(timer);clearTimeout(timeout)};
      window.addEventListener('message',receive);
      status.textContent='正在打开 SH。请用有课题权限的账号登录。';
      win.location.replace(dashboard+'/dashboard/projects/'+pid+'?tab=diagrams&mailuo='+token);
    }catch(e){win?.close();status.textContent=e.message}
  };
  $('#shSend').onclick=()=>send(false);$('#shSave').onclick=()=>send(true);
}
