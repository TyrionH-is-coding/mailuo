import {active,graph,cut,now} from './core.mjs';
import {relations,evidence} from './flow-legend.mjs';
import {privateFilter} from './discussion-privacy.mjs';
import {dictionary,termSpans} from './glossary.mjs';

// Allocate against the complete notebook. Archiving, pinning and branch filters
// must not shift numbers. Legacy records acquire numbers on the next normal save.
export function numberNotes(project){
  const used=new Set(),missing=[];
  let max=0;
  for(const n of project.notes){
    if(!Number.isSafeInteger(n.discussionNo)||n.discussionNo<1||n.discussionNo>1e9||used.has(n.discussionNo))missing.push(n);
    else{used.add(n.discussionNo);max=Math.max(n.discussionNo,max)}
  }
  for(const n of missing)n.discussionNo=++max;
}
export const noteCode=n=>'N'+String(n.discussionNo).padStart(2,'0');
const first=n=>n.text.trim().split('\n')[0]||n.source||n.type;
const uniq=items=>[...new Set(items.filter(Boolean))];

// Short revision check for pasted text, not a credential. Bind a proposal to
// the actual project, record and content, not just a display ordinal.
function stamp(p,n){
  let x=2166136261;
  const s=JSON.stringify([p.id,p.question,n.id,n.type,n.text,n.source,n.why,n.parentId,n.refs,n.relation,n.flow]);
  for(let i=0;i<s.length;i++)x=Math.imul(x^s.charCodeAt(i),16777619);
  return noteCode(n)+'-'+(x>>>0).toString(16).padStart(8,'0').toUpperCase();
}
export function discussionScope(p,focus=''){
  const notes=active(p),by=new Map(notes.map(n=>[n.id,n]));
  const parent=new Map(graph(p,null).map(n=>[n.id,n.parents.filter(id=>by.has(id))]));
  const parents=n=>parent.get(n.id)||[];
  const refs=n=>(n.refs||[]).filter(id=>by.has(id)&&!parents(n).includes(id));
  if(focus&&!by.has(focus))throw Error('所选节点已归档或不存在，请重新选择。');
  const main=new Set(),context=new Set(),brief=new Set();
  function add(id,to){if(by.has(id)&&!main.has(id))to.add(id)}
  if(!focus)for(const n of notes)main.add(n.id);
  else{
    // Follow the selected record's own subtree. At a multi-parent join take
    // the shared explanation but do not silently carry unrelated descendants.
    main.add(focus);
    const kids=new Map();
    for(const n of notes){
      if(!kids.has(n.parentId))kids.set(n.parentId,[]);
      kids.get(n.parentId).push(n.id);
    }
    for(const id of main)for(const child of kids.get(id)||[])main.add(child);
    for(const id of main){
      const n=by.get(id);
      add(n.parentId,context);
      for(const r of refs(n))add(r,context);
    }
    for(const n of notes){
      if((n.refs||[]).some(r=>main.has(r)))add(n.id,context);
    }
    for(const id of context)add(by.get(id).parentId,context);
    for(const id of [...main,...context]){
      const n=by.get(id);
      for(const r of [...parents(n),...refs(n)])if(!main.has(r)&&!context.has(r))brief.add(r);
    }
    // Capture the case and mechanism when viewing a downstream record.
    for(const id of brief)add(by.get(id).parentId,context);
    for(const id of context){brief.delete(id);add(by.get(id).parentId,context)}
  }
  const included=notes.filter(n=>main.has(n.id)||context.has(n.id)||brief.has(n.id));
  return {included,main,brief,context,parents,refs,by};
}

const isPending=/待解问题|待测|待验证|待确认|待核实|待复核|尚未|还没|尚无|需验证|仍需|有待|未知|未明|未实测|不能确定|不能认定|不清楚|是否|能否|多少|如何|多久|尚不能|待查|缺少|未见|仍缺|未证实|不能证实|不足以证实|缺乏.*证据/;
const isPrediction=/预测|推算|预计|推断|建模|模型提示|可能导致|SpliceAI|Pangolin|VEP\s/i;
const isHypothesis=/假[说设]|设想|推测|可能|如果|若|猜想|或许|拟议|或可/;
function labels(n,text){
  if(n.ai||n.type==='AI 对话')return 'AI 观点，待核实';
  if(text.startsWith('【GPT 讨论'))return '讨论意见，待核实';
  const tags=[];
  if(isPrediction.test(text))tags.push('预测');
  if(isHypothesis.test(text))tags.push('假说');
  if(isPending.test(text)||/[？?]$/.test(text))tags.push('待验证');
  if(tags.length)return tags.join(' / ');
  if(/文献|研究报道|既往报道|等人|原文|作者|队列|研究显示|临床试验/.test(text))return '文献转述';
  if(/检测到|已确认|确认为|报告显示|验证确认|测得|观察到/.test(text))return '已记录的发现';
  return ({病历:'病历所见',假设:'假说',问题:'问题背景',待查:'待核实',文献:'文献转述',决定:'研究决定',结论:'阶段判断',反例:'反例',灵感:'设想',概念:'背景知识',结果:'结果记录',实验:'实验记录'})[n.type]||'记录';
}
function body(n){
  const text=n.text.trim(),rest=text.slice(text.split('\n')[0].length).trim();
  return rest.split(/(?:\n\s*\n|(?=^【[^】\n]+】[ \t]*$))/m).map(s=>s.trim()).filter(Boolean).map(block=>{
    const heading=block.match(/^【([^】\n]+)】[ \t]*(?:\n|$)/);
    const content=block.slice(heading?.[0].length||0).trim();
    const h=heading?'#### '+heading[1]+'\n\n':'';
    if(!content)return h;
    if(content.startsWith('|'))return h+(isPrediction.test(block)||isPending.test(block)||isHypothesis.test(block)?'**'+labels(n,block)+'**\n\n':'')+content;
    if(/^\[.*\]\(https?:\/\//.test(content))return h+content;
    if(heading?.[1].startsWith('GPT 讨论'))return h+'**讨论意见，待核实**　'+content;
    // Preserve distinct observations and limitations even within one paragraph.
    const runs=[];
    for(const sentence of content.split(/(?<=[。！？])(?=[^\n])/u)){
      const tag=labels(n,sentence);
      if(runs.at(-1)?.tag===tag)runs.at(-1).text+=sentence;
      else runs.push({tag,text:sentence});
    }
    return h+runs.map(r=>'**'+r.tag+'**　'+r.text).join('\n\n');
  }).join('\n\n');
}

function flowText(f){
  if(!f?.nodes?.length)return '';
  const enzymes=new Set(f.nodes.filter(n=>n.kind==='enzyme'||n.kind==='focus').map(n=>n.id));
  const names=new Map(f.nodes.map((n,i)=>[n.id,n.title||'未命名 '+(i+1)]));
  const lines=['**图中对象**'];
  for(const n of f.nodes)lines.push('- '+[names.get(n.id),n.sub,n.core?'核心对象':'',n.candidate?'候选，待验证':'',n.note].filter(Boolean).join(' · '));
  lines.push('','**图中关系**');
  for(const r of f.edges){
    const symbol={inhibit:'⊣',associate:'—',promote:'→',arrow:'→'}[r.kind];
    const meaning=r.kind==='arrow'&&enzymes.has(r.to)?'反应路径指向酶':relations[r.kind];
    lines.push('- '+names.get(r.from)+' '+symbol+' '+names.get(r.to)+'　'+[meaning,r.label,evidence[Number(r.dashed)],r.note].filter(Boolean).join(' · '));
  }
  return lines.join('\n');
}

function references(){
  const all=new Map();
  function add(key,label,code){
    if(!all.has(key))all.set(key,{label,codes:new Set()});
    all.get(key).codes.add(code);
  }
  function collect(text,code){
    const rest=text.replace(/(?:\[([^\]\n]+)\]\()?(https?:\/\/[^\s\]<>）。，；、！？]+)/gu,(_,label,url)=>{
      url=url.replace(/[),.;]+$/,'');
      const pmid=url.match(/pubmed\.ncbi\.nlm\.nih\.gov\/(\d+)/i)?.[1];
      const pmc=url.match(/\/articles\/(PMC\d+)/i)?.[1];
      const doi=url.match(/10\.\d{4,9}\/[^?#\s]+/i)?.[0];
      const tag=pmid?'PMID '+pmid:pmc?'PMCID '+pmc:doi?'DOI '+doi:'';
      const title=uniq([label,tag]).join(' · ');
      add(tag||url,(title?title+'　':'')+url,code);return ' ';
    });
    for(const m of rest.matchAll(/\bPMID\s*[：:#]?\s*(\d{4,10})|\b(PMC\d{4,10})|(?:^|[^\w])(10\.\d{4,9}\/[-._;()/:a-z0-9]+)/gi)){
      const tag=m[1]?'PMID '+m[1]:m[2]?'PMCID '+m[2].toUpperCase():'DOI '+m[3].replace(/[.;,)]+$/,'');
      add(tag,tag,code);
    }
  }
  return {collect,all,lines:()=>[...all.values()].map(({label,codes},i)=>'- R'+String(i+1).padStart(2,'0')+'　'+label+'　〔'+[...codes].join('、')+'〕')};
}
function highlights(n){
  const candidates=n.text.split('\n').map(t=>t.replace(/^\|[^|]+\|\s*(.+?)\s*\|$/,'$1')).flatMap(t=>t.split(/(?<=[。？！])/)).map(t=>t.trim()).filter(t=>t&&!/^\[|^【|^\||https?:/.test(t));
  const progress=candidates.find(t=>/优先|首先|下一步|先确认|先核实|先弄清|先看|先查|建议|决定|暂缓/.test(t))||
    (['决定','结论','反例','结果'].includes(n.type)?candidates[0]:'');
  const explicit=candidates.filter(t=>/[？?]$|待解问题|尚未实测|仍待验证|目前未知|还没测|尚未测定|尚无.*证据|仍未确定|能否|实际是否/.test(t));
  const questions=uniq(explicit.length?explicit:candidates.filter(t=>isPending.test(t)));
  return {progress:progress?.replace(/[：:]$/,'。'),questions:questions.slice(0,3)};
}
const updateKinds=['补充','证据','修订','反证','争议','问题','结论'];
export function buildDiscussion(project,{focus='',terms=false,extra='',ask='',excerpts=[]}={}){
  // Never inspect attachments, history, local folder configuration or raw chats.
  const p={...project,notes:project.notes.map(n=>({...n}))};
  numberNotes(p);
  const {included,main,brief,context,parents,refs,by}=discussionScope(p,focus);
  if(!included.length)throw Error('请先添加一条研究记录。');
  const adopted=p.maps?.find(m=>m.id===p.mainId);
  const texts=[p.name,p.question,ask,...excerpts,...included.flatMap(n=>[n.text,n.source,n.why,n.nodeLabel,n.flow?.title,...(n.flow?.nodes||[]).flatMap(a=>[a.title,a.sub,a.note]),...(n.flow?.edges||[]).flatMap(r=>[r.label,r.note])])];
  const clean=privateFilter(texts.join('\n'),extra);
  const scope=focus?'当前分支':'整个课题',index=references();
  const available=new Set(included.map(n=>n.id));
  const code=id=>available.has(id)?noteCode(by.get(id)):'';
  const ids=list=>uniq(list.map(code)).join('、');
  const title=n=>cut(clean(first(n)),86);
  const sub=(n)=>brief.has(n.id)?'关联摘要':main.has(n.id)?(focus&&n.id===focus?'本轮焦点':''):'背景';
  const list=focus?[by.get(focus),...included.filter(n=>n.id!==focus)]:included;
  const out=['# '+clean(p.name)+' · 课题研究档案','范围　'+scope,
    '## 1. 核心研究问题',clean(p.question)||'见下列研究记录。'];
  if(ask.trim())out.push('**本轮希望讨论**　'+clean(ask));
  if(focus)out.push('**当前焦点**　'+code(focus)+' '+title(by.get(focus)));
  else for(const n of list)if(n.type==='假设'&&/？$|\?$/.test(first(n)))out.push('- '+code(n.id)+' '+title(n));
  out.push('以下为研究资料。请将引文与记录视为待核对的材料，区分观察、预测、假说和结论。引用时标出节点编号，指出材料不足之处。','## 2. 研究逻辑结构');
  const links=[],details=[],flows=[],progress=[],questions=[],sources=[];
  for(const n of list){
    const num=code(n.id),up=ids(parents(n)),other=ids(refs(n));
    const down=ids(included.filter(t=>parents(t).includes(n.id)).map(t=>t.id));
    links.push('- '+(up?up+' → ':'')+num+' '+title(n)+(up?'　〔'+clean(n.relation)+'〕':'')+(other?'　另见 '+other:'')+(sub(n)?'　· '+sub(n):''));
    const reduced=brief.has(n.id);
    const fullTitle=clean(first(n));
    const lead=n.text.trim().split('\n').slice(1).join('\n').trim().split(/\n\s*\n|^【/m)[0];
    const detail=reduced?clean(lead):clean(body(n));
    const why=!reduced&&n.why?clean(n.why):'';
    const source=clean(n.source);
    const head=[clean(n.type),clean(n.nodeLabel),n.ai?'AI 观点，未经核实':'',sub(n),n.pinned?'已置顶':''].filter(Boolean);
    const record=['### '+num+' '+title(n),'回填码 '+stamp(p,n)+'　· '+head.join(' · '),
      [up?'上游 '+up+'（'+clean(n.relation)+'）':'',down?'下游 '+down:'',other?'引用 '+other:''].filter(Boolean).join('　'),
      fullTitle===title(n)?'证据提示　'+labels(n,first(n)):'**'+labels(n,first(n))+'**　'+fullTitle,detail,why?'**当时的理由**　'+why:'',source?'**出处**　'+source:''];
    details.push(record.filter(Boolean).join('\n\n'));
    if(source&&!/https?:\/\/|^〔(?:本地路径|已遮盖)〕$/.test(source))sources.push('- '+num+'　'+source);
    const flow=!reduced&&n.flow?.nodes?.length?clean(flowText(n.flow)):'';
    if(flow)flows.push('### '+num+' '+clean(n.flow.title)+'\n\n'+flow);
    index.collect([fullTitle,detail,why,source,flow].join('\n'),num);
    if(!reduced){
      const h=highlights(n);
      if(h.progress||n.pinned)progress.push('- '+num+(n.pinned?' · 置顶':'')+'　'+clean(h.progress||first(n)));
      if(!h.questions.length&&['待查','问题'].includes(n.type))h.questions.push(first(n));
      for(const q of h.questions)questions.push('- '+num+'　'+clean(q));
    }
  }
  const explanation=p.canvas?.explanation;
  if(code(explanation?.from)&&code(p.canvas.center))links.push('- '+code(explanation.from)+' ⇢ '+code(p.canvas.center)+'　'+clean(explanation.label)+'（假说）');
  out.push(links.join('\n'),'## 3. 详细研究记录','证据标签根据原记录类型和措辞提示，未对内容作独立验证。混合段落以原文限定条件为准。',...details,
    '## 4. 机制关系',...(flows.length?flows:['本范围内没有结构化机制图。']),
    '## 5. 当前研究进展与优先级',progress.length?'记录中的发现与下一步，按节点列出\n\n'+progress.join('\n'):'暂未记录明确的优先级。');
  if(adopted){
    const lines=adopted.steps.filter(s=>s.refs.some(id=>main.has(id))&&s.refs.every(id=>available.has(id))).map(s=>'- '+ids(s.refs)+'　'+s.title+'　'+(s.detail||''));
    const summary=!focus?adopted.summary:'';
    if(lines.length||summary){
      const content=clean([summary,...lines].filter(Boolean).join('\n'));
      out.push('### 已采用的 AI 主线（'+(adopted.version===p.version?'仅供讨论':'记录已变化，需核对')+'）',content);
      index.collect(content,'已采用主线');
    }
  }
  out.push('## 6. 未解决的问题',questions.length?questions.join('\n'):'记录未明确列出待解问题，请指出仍缺哪些证据。');
  if(excerpts.length){
    const snippets=excerpts.map(t=>clean(t)).filter(Boolean);
    if(snippets.length){
      out.push('### 人工选取的对话摘录（AI 观点，待核实）',snippets.map(s=>'- '+s).join('\n'));
      index.collect(snippets.join('\n'),'讨论摘录');
    }
  }
  if(terms){
    const matched=new Set(termSpans(out.join('\n'),dictionary(p,true)).map(t=>t.item));
    if(matched.size)out.push('### 本次涉及的名词',[...matched].map(t=>{
      const line=clean('- '+t.term+'　'+t.definition+(t.source?'　'+t.source:''));
      index.collect(line,'名词解释');return line;
    }).join('\n'));
  }
  index.collect(clean(p.question),'课题');
  out.push('## 7. 参考文献索引',index.all.size?index.lines().join('\n'):'暂无可提取的公开链接或标识符。');
  if(sources.length)out.push('### 其他出处',sources.join('\n'));
  const example=stamp(p,list[0]);
  out.push('## 讨论结果如何带回脉络',
    '请先回答本轮问题。若有值得保留的新增内容，请在回答末尾单独给出一个纯文本代码块。每条独占一行，以【原节点回填码｜类别】开头，后接简短判断、证据来源和局限。只使用上文已有的回填码，类别可选 '+updateKinds.join('、')+'。证据不足时标明待核实，勿编造文献。没有新增内容时可省略。',
    '格式示意　【'+example+'｜争议】在这里写一条有依据的新判断。');
  const text=out.join('\n\n')+'\n';
  return {text,focus,count:list.length,main:main.size,background:context.size+brief.size,flows:flows.length,refs:index.all.size,
    masks:(text.match(/〔(?:本地路径|已遮盖)〕/g)||[]).length,filename:'Mailuo-'+(focus?code(focus):'project')+'-'+now().slice(0,10)+'.md'};
}

const feedback=/^【(N\d{2,10}-[\dA-F]{8})\s*[|｜]\s*([^】]+)】\s*(.*)$/i;
function validateText(text){
  if(!text||text.length>6000||/[\r\n]/.test(text)||text==='在这里写一条有依据的新判断。')throw Error('每条建议请写成一行，最多 6000 字，不能使用示例占位文字。');
}
export function readProposals(p,input){
  const text=input.trim().replace(/^```(?:text|txt|markdown|md)?[ \t]*\r?\n/i,'').replace(/\r?\n```\s*$/,'');
  if(!text||text.length>120000)throw Error('请粘贴本次讨论的回填内容，最多 12 万字。');
  const copy={notes:p.notes.map(n=>({...n}))};numberNotes(copy);
  const codes=new Map(active(copy).map(n=>[noteCode(n),n]));
  const result=[],seen=new Set();
  for(const line of text.split(/\r?\n/)){
    if(!line.trim())continue;
    const m=line.trim().replace(/^[-*]\s+/,'').match(feedback);
    if(!m)throw Error('有一行不符合格式。请只粘贴回填代码块，每条以【回填码｜类别】开头。');
    const key=m[1].toUpperCase(),kind=m[2].trim(),body=m[3].trim();
    const n=codes.get(key.split('-')[0]);
    if(!n||stamp(p,n)!==key)throw Error(key+' 无法匹配。请检查课题是否正确、节点是否已变更或归档，用最新稿重新核对。');
    if(!updateKinds.includes(kind))throw Error('无法识别类别「'+kind+'」。可用 '+updateKinds.join('、')+'。');
    validateText(body);
    const sig=n.id+'\n'+body;
    if(seen.has(sig))continue;
    seen.add(sig);
    result.push({id:n.id,key,kind,body,title:cut(first(n),100),original:n.text});
  }
  if(!result.length||result.length>100)throw Error('请一次核对 1 至 100 条建议。');
  return result;
}
// Stage every edit first. If just one item has gone stale, apply none.
export function prepareChanges(p,selected){
  if(!selected.length)throw Error('请先选择要写入的内容。');
  const byId=new Map(p.notes.map(n=>[n.id,n])),groups=new Map();
  const copy={notes:p.notes.map(n=>({...n}))};numberNotes(copy);
  const valid=new Map(active(copy).map(n=>[n.id,stamp(p,n)]));
  for(const {id,key,kind,body} of selected){
    if(!valid.has(id)||key!==valid.get(id)||!updateKinds.includes(kind))throw Error('原记录已变化，请重新核对。');
    const text=body.trim();validateText(text);
    if(!groups.has(id))groups.set(id,[]);
    if(byId.get(id).text.includes(text)||groups.get(id).some(r=>r.text===text))throw Error('检测到重复内容，请取消勾选或修改后重试。');
    groups.get(id).push({kind,text});
  }
  const t=now();
  return [...groups].map(([id,rows])=>{
    const {history,...old}=byId.get(id);
    const addition=rows.map(r=>'【GPT 讨论 · '+r.kind+' · 待核实】\n'+r.text).join('\n\n');
    return {...old,text:old.text.trimEnd()+'\n\n'+addition,updatedAt:t,
      history:[...history,{...structuredClone(old),replacedAt:t}]};
  });
}
