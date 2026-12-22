export const types={'记录':['note','slate'],'病历':['note','blue'],'文献':['book','blue'],'灵感':['bulb','gold'],'概念':['diamond','blue'],'问题':['question','blue'],'假设':['bulb','plum'],'实验':['trial','slate'],'结果':['result','jade'],'反例':['warn','rust'],'AI 对话':['ai','plum'],'结论':['check','jade'],'决定':['branch','gold'],'待查':['search','gold']};
export const uid=()=>crypto.randomUUID();
export const now=()=>new Date().toISOString();
export const active=p=>p.notes.filter(n=>!n.archived);
export const cut=(s,l=28)=>{let a=Array.from(String(s??'').trim().replace(/\s+/g,' '));return a.length>l?a.slice(0,l).join('')+'…':a.join('')};
export const clean=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
export function href(s){
  const doi=(s||'').match(/10\.\d{4,9}\/[-._;()/:A-Z0-9]+/i);
  const url=(s||'').match(/https?:\/\/[^\s<>，。；”）]+/i);
  return url?url[0]:doi?'https://doi.org/'+doi[0].replace(/[.;]$/,''):'';
}
export function infer(text){
  if(/^(我们|我|因此|考虑到.*?[，,])?(决定|暂缓|改用|放弃|暂不)/.test(text))return '决定';
  if(/^(假设|推测|怀疑|猜测)/.test(text))return '假设';
  if(/^(反例|相反|与预期不符|与预期相反)/.test(text))return '反例';
  if(href(text)||/\.pdf\b|文献|论文|^doi|PMID\s*[:：]/i.test(text))return '文献';
  if(/[?？]$|为什么|是否|怎么|能否|如何|会不会/.test(text))return '问题';
  if(/相反|不符合预期|反例|未能复现|矛盾|与预期不符|不支持/.test(text))return '反例';
  if(/假设|怀疑|猜测|可能|也许|推测/.test(text))return '假设';
  if(/决定|暂缓|改用|放弃/.test(text))return '决定';
  if(/待查|待办|需核实|下一步|尚需/.test(text))return '待查';
  if(/结论|综上|总结/.test(text))return '结论';
  if(/结果|发现|测得|检出|上升|下降|复测|增多|升高|降低|增加|减少|[0-9]%/.test(text))return '结果';
  if(/实验|测试|样本/.test(text))return '实验';
  if(/想到|灵感|试试|不妨/.test(text))return '灵感';
  if(/概念|定义|是指/.test(text))return '概念';
  return '记录';
}
export const makeProject=(name,question='')=>({id:uid(),name,question,notes:[],maps:[],mainId:'',chats:[],version:0,createdAt:now()});
export const makeNote=fields=>({id:uid(),type:'记录',text:'',source:'',why:'',files:[],parentId:'',relation:'关联',createdAt:now(),history:[],...fields});
export function sample(){
  const p=makeProject('示例 · 弱峰检出','信号平滑能让两台仪器都检出更多弱峰吗？');
  p.sample=true;
  const seq=[
    ['文献','原文仅报告仪器 A 的检出数增加。','模拟文献 P1 · 第 4 页','文献没测 B，值得检验结论能否推广。',-1,'关联'],
    ['假设','两台仪器都能从平滑处理中获益。','研究笔记 H1','想在 A 之外独立验证。',0,'引出'],
    ['结果','仪器 A 的 20 个已知弱峰中，平滑前检出 12 个，平滑后检出 16 个。','实验记录 A-01','与文献方向一致。',1,'支持'],
    ['反例','仪器 B 的 20 个已知弱峰中，平滑前检出 14 个，平滑后检出 12 个。','实验记录 B-02','与假设相反，暂不合并分析。',1,'相悖'],
    ['决定','本次仅 A 观察到改善。分开报告两组，核查仪器阈值。','阶段笔记 C1','合并会掩盖 B 下降的事实，不能确定差异原因。',3,'引出']
  ];
  seq.forEach(([type,text,source,why,i,relation],j)=>p.notes.push(makeNote({type,text,source,why,parentId:p.notes[i]?.id||'',relation,createdAt:new Date(Date.now()-(9-j*2)*86400000).toISOString()})));
  const steps=[
    ['问题','平滑能让更多弱峰被检出吗？',[],[0],'起点'],
    ['假设','两台仪器都能获益',[0],[1],'引出'],
    ['发现','A 多检出 4 个',[1],[2],'支持'],
    ['反例','B 少检出 2 个',[1],[3],'相悖'],
    ['判断','本次仅 A 有改善，阈值待核查',[2,3],[2,3,4],'限定']
  ].map(([kind,title,parents,refs,relation],i)=>({kind,title,detail:p.notes[i].why,parents,refs:refs.map(j=>p.notes[j].id),relation}));
  const m={id:uid(),steps,summary:'A 和 B 的结果方向相反，目前不能推广。',version:0,createdAt:now(),sample:true,records:contextNotes(p),project:{name:p.name,question:p.question}};
  p.maps=[m];p.mainId=m.id;return p;
}
export function contextNotes(p){
  return active(p).map(n=>({id:n.id,type:n.type,text:[n.text,n.why?'当时的理由：'+n.why:'',n.ai?'来源为 AI 推测，未经独立验证。':'',n.refs?.length?'引用记录 ID：'+n.refs.join(', '):''].filter(Boolean).join('\n'),source:[n.source,...n.files.map(f=>f.name+'（仅文件名）')].filter(Boolean).join(' · '),createdAt:n.createdAt,parentId:n.parentId||'',relation:n.relation}));
}
export function canLink(p,id,parentId){
  const byId=new Map(p.notes.map(n=>[n.id,n]));let seen=new Set([id]);
  while(parentId){
    if(seen.has(parentId)||!byId.has(parentId))return false;
    seen.add(parentId);parentId=byId.get(parentId).parentId;
  }
  return true;
}
// Large projects open one level at a time. Jumping to a search result
// expands its path, leaving unrelated branches in their current state.
export function overviewFolds(p){
  const notes=active(p);
  if(notes.length<16)return new Set();
  const ids=new Set(notes.map(n=>n.id));
  const parents=new Set(notes.map(n=>n.parentId).filter(id=>ids.has(id)));
  const roots=notes.filter(n=>!ids.has(n.parentId));
  if(roots.length===1)parents.delete(roots[0].id);
  return parents;
}
export function expandPath(p,folded,id){
  const index=new Map(active(p).map(n=>[n.id,n])),seen=new Set();
  while(index.has(id)&&!seen.has(id)){
    seen.add(id);id=index.get(id).parentId;folded.delete(id);
  }
}
export function graph(p,m,folded=new Set()){
  if(m){
    return m.steps.map((s,i)=>({id:'s'+i,title:s.title,type:({'发现':'结果','判断':'结论','线索':'记录'})[s.kind]||s.kind,label:s.kind,parents:s.parents.filter(k=>Number.isInteger(k)&&k>=0&&k<i).map(k=>'s'+k),relation:s.relation,refs:s.refs,detail:s.detail}));
  }
  const all=active(p),set=new Set(all.map(n=>n.id)),children=new Map();
  for(const n of all){
    const par=set.has(n.parentId)?n.parentId:'project';
    if(!children.has(par))children.set(par,[]);
    children.get(par).push(n);
  }
  const out=[{id:'project',type:'问题',label:'课题',title:p.question||p.name,parents:[],relation:'起点'}];
  const seen=new Set();
  for(let i=0;i<out.length;i++){
    const cur=out[i],kids=children.get(cur.id)||[];
    cur.children=kids.length;
    if(folded.has(cur.id))continue;
    // A synthesis may join sibling observations. Keep the original parent
    // when a cited observation moves or is archived.
    const ordered=kids.some(n=>n.viaRefs)?[...kids.filter(n=>!n.viaRefs),...kids.filter(n=>n.viaRefs)]:kids;
    for(const n of ordered){
      if(seen.has(n.id))continue;
      const refs=n.viaRefs&&Array.isArray(n.refs)?[...new Set(n.refs)]:[];
      const parents=refs.length>=2&&refs.every(id=>seen.has(id)&&kids.some(k=>k.id===id&&!k.viaRefs))?refs:[cur.id];
      seen.add(n.id);out.push({id:n.id,discussionNo:n.discussionNo,type:n.type,label:n.nodeLabel||n.type,title:n.text?.trim().split('\n')[0]||n.files[0]?.name||n.source,parents,relation:n.relation,source:n.source,pinned:n.pinned});
    }
  }
  // With a single designated starting record, omit the redundant project card.
  // Restore it if another independent branch is added or the start is archived.
  if(p.rootNoteId&&out[0].children===1&&out[1]?.id===p.rootNoteId){
    out.shift();out[0].parents=[];out[0].relation='起点';
  }
  return out;
}
// A layered graph. Vertical positioning follows parent order to keep siblings together.
export function layout(nodes,vertical=false,proof=false,compact=false,narrow=false){
  const columns=[],placed=new Map(),edges=[];
  const story=nodes.some(n=>n.refs?.length);
  const w=vertical?(narrow?169:219):compact?181:210;
  const h=(vertical?(narrow?119:105):story?compact?124:132:compact?113:108)+(proof?31:0);
  const dx=vertical?(narrow?14:24):compact?53:72;
  const dy=vertical?42:story?(compact?44:58):23;
  for(const n of nodes){
    const incoming=n.parents.map(id=>placed.get(id)).filter(Boolean);
    const depth=incoming.length?1+Math.max(...incoming.map(p=>p.depth)):0;
    const v={...n,depth,w,h};
    (columns[depth]??=[]).push(v);placed.set(n.id,v);
    incoming.forEach(parent=>edges.push({parent,child:v}));
  }
  // Independent excerpts read as a small grid instead of a very long chain.
  if(!edges.length&&nodes.length>2){
    const across=vertical?Math.min(2,nodes.length):Math.ceil(Math.sqrt(nodes.length));
    const gap=compact?16:26;
    const width=across*(w+gap)-gap,height=Math.ceil(nodes.length/across)*(h+gap)-gap;
    const grid=[...placed.values()];
    grid.forEach((n,i)=>{n.x=(i%across)*(w+gap);n.y=Math.floor(i/across)*(h+gap)});
    return {nodes:grid,width,height,edges,vertical,compact,narrow};
  }
  const count=Math.max(1,...columns.map(a=>a.length));
  const width=(vertical?count:columns.length)*(w+dx)-dx;
  const height=(vertical?columns.length:count)*(h+dy)-dy;
  columns.forEach((col,d)=>col.forEach((n,i)=>{
    const mid=i+(count-col.length)/2;
    n.x=(vertical?mid:d)*(w+dx);
    n.y=(vertical?d:mid)*(h+dy);
  }));
  return {nodes:[...placed.values()],width,height,edges,vertical,compact,narrow};
}
export function fitLayout(ns,width,height,proof){
  const rate=l=>Math.min((width-(width<540?22:54))/l.width,(height-60)/l.height);
  const regular=layout(ns,false,proof);
  if(rate(regular)>=.94)return regular;
  const small=layout(ns,false,proof,true),down=layout(ns,true,proof,true,width<510);
  if(width<520&&down.width<=490)return down;
  return rate(down)>rate(small)*1.04?down:small;
}
// Fold long notes at standalone 【section】 headings. Keep the underlying
// note editable as plain text, and only recognise explicit HTTPS links.
export function noteBody(body){
  const rich=s=>{
    let html='',pos=0;
    for(const m of s.matchAll(/\[([^\]\n]{1,96})\]\((https:\/\/[^\s<>()"]+)\)/g)){
      html+=clean(s.slice(pos,m.index))+'<a href="'+clean(m[2])+'" target="_blank" rel="noreferrer">'+clean(m[1])+' ↗</a>';
      pos=m.index+m[0].length;
    }
    return html+clean(s.slice(pos));
  };
  const parts=body.split(/^【([^【】\n]{1,48})】[ \t]*$/m);
  // Small two-column comparisons fit the side panel even on mobile.
  // Only render whole, validated blocks; everything else stays plain text.
  const plain=t=>'<p class="notebody">'+rich(t.trim())+'</p>';
  const paragraph=t=>{
    if(!t.includes('|'))return plain(t);
    return t.trim().split(/\n\s*\n/).map(block=>{
      const rows=block.split('\n').map(row=>row.trim().split('|').map(cell=>cell.trim()));
      if(rows.length<3||rows.some(row=>row.length!==4||row[0]||row[3])||
         !rows[1].slice(1,3).every(s=>/^:?-{3,}:?$/.test(s)))return plain(block);
      const [,a,b]=rows[0];
      return '<div class="noteTable"><table><thead><tr><th scope="col">'+rich(a)+'</th><th scope="col">'+rich(b)+'</th></tr></thead><tbody>'+
        rows.slice(2).map(([,k,v])=>'<tr><th scope="row">'+rich(k)+'</th><td>'+rich(v)+'</td></tr>').join('')+
        '</tbody></table></div>';
    }).join('');
  };
  let html=paragraph(parts[0]);
  for(let i=1;i<parts.length;i+=2)html+='<details class="notePart"'+(i===1?' open':'')+'><summary>'+clean(parts[i])+'</summary>'+paragraph(parts[i+1])+'</details>';
  return html;
}
export function validBrief(b,records){
  const text=s=>typeof s==='string';
  const strings=a=>Array.isArray(a)&&a.length>0&&a.every(text);
  if(!b||!Array.isArray(records)||![b.title,b.subtitle,b.lead,b.status,b.provenance].every(text))return false;
  const ids=new Set(records.filter(r=>r&&[r.id,r.text,r.source].every(text)).map(r=>r.id));
  return Array.isArray(b.sections)&&b.sections.length>0&&b.sections.every(s=>
    s&&[s.key,s.title,s.after??''].every(text)&&strings(s.body)&&strings(s.refs)&&s.refs.every(id=>ids.has(id))&&
    (!s.table||Array.isArray(s.table)&&s.table.length>1&&s.table.every(row=>strings(row)&&row.length===s.table[0].length)));
}
export function briefMarkdown(b,cite,level=1){
  const h='#'.repeat(level),out=[h+' '+b.title,b.subtitle,b.lead,'**当前进展**　'+b.status,b.provenance];
  const row=cells=>'| '+cells.map(c=>c.replaceAll('|','\\|').replace(/\r?\n/g,' ')).join(' | ')+' |';
  b.sections.forEach((s,i)=>{
    out.push(h+'# '+(i+1)+'. '+s.title,...s.body);
    if(s.table){
      const [head,...rows]=s.table;
      out.push([row(head),row(head.map(()=>'---')),...rows.map(row)].join('\n'));
    }
    if(s.after)out.push(s.after);
    out.push('**依据**　'+s.refs.map(cite).join(' · '));
  });
  return out.join('\n\n');
}
export function markdown(p,m){
  const byId=new Map(p.notes.map((n,i)=>[n.id,i+1]));
  const cite=id=>id==='project'?'课题':'记录 '+(byId.get(id)||'未知');
  let a=['# '+p.name,p.question];
  if(m){
    a.push('## '+(m.sample?'示例主线':'AI 整理稿')+' · '+m.createdAt.slice(0,10),m.summary);
    m.steps.forEach((s,i)=>a.push('### '+(i+1)+'. '+s.kind+' · '+s.title,s.detail,'依据：'+s.refs.map(cite).join('、')+(s.parents.length?'　上游步骤：'+s.parents.map(i=>i+1).join('、')+' · '+s.relation:'')));
    if(validBrief(m.brief,m.records))a.push(briefMarkdown(m.brief,cite,2));
    a.push('## 生成时的来源快照',...m.records.map(r=>'**'+cite(r.id)+'** '+r.text+'　'+r.source));
  }
  a.push('## 研究记录');
  for(const n of p.notes){
    a.push('### '+cite(n.id)+' · '+n.type+' · '+n.createdAt.slice(0,10)+(n.archived?'（已归档）':''),n.text);
    if(n.why)a.push('当时的理由：'+n.why);
    if(n.source)a.push('出处：'+n.source);
    if(n.parentId)a.push('与 '+cite(n.parentId)+' 的关系：'+n.relation);
    if(n.refs?.length)a.push('参考：'+n.refs.map(cite).join('、'));
    n.files.forEach(f=>a.push('附件：'+f.name));
  }
  return a.filter(Boolean).join('\n\n');
}
