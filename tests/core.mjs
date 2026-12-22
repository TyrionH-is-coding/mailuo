import test from 'node:test';
import {centeredLayout,extendScene,inspectFlow} from '../public/case-map.mjs';
import {decorate,connector,ancestry,worldMarkup,exportDrawing} from '../public/map-view.mjs';
import assert from 'node:assert/strict';
import {dictionary,referenceLabel,termSpans,validEntry} from '../public/glossary.mjs';
import {isDiagram,diagrams,drawerRange,pictureScale} from '../public/inspector.mjs';
import {addNode,addEdge,removeItem,validFlow,normalizedFlow,emptyFlow,exportFlow,flowMarkup,fitFlow,route} from '../public/flow-model.mjs';
import {legendMarkup,kinds,edgeColors,legendGroups} from '../public/flow-legend.mjs';
import {active,sample,makeNote,canLink,infer,graph,fitLayout,contextNotes,href,markdown,clean,overviewFolds,expandPath,validBrief,briefMarkdown,noteBody} from '../public/core.mjs';

test('机制图类别、重点、候选和证据状态互相独立，悬浮图例和导出共用标记',()=>{
  const f=emptyFlow('示例');
  const a=addNode(f,0,0),b=addNode(f,350,0);
  a.kind='focus';b.kind='protect';
  const r=addEdge(f,a.id,b.id);r.kind='inhibit';
  assert.equal(r.dashed,true);
  assert(validFlow(f));assert.equal(Object.keys(kinds).length,5);
  delete a.core;delete a.candidate;
  const g=normalizedFlow(f);
  assert.equal(a.kind,'focus');assert(g.nodes[0].core);assert.equal(g.nodes[1].kind,'molecule');
  g.nodes[0].candidate=true;
  const markup=flowMarkup(g,r.id),out=exportFlow(g),hint=legendMarkup();
  assert.ok(markup.includes('stroke-width="3.6" stroke-dasharray="8 5"'));
  assert.ok(markup.includes(edgeColors.inhibit));
  for(const [name,rows] of legendGroups){
    assert.ok(out.includes(name)&&hint.includes(name));
    for(const [,text] of rows)assert.ok(out.includes(text)&&hint.includes(text));
  }
  g.nodes[0].core='invalid';assert(!validFlow(g));
});
test('机制图可汇合多条路径，去重并在删除节点时清理连接',()=>{
  const f=emptyFlow('示例');
  const a=addNode(f,10,10),b=addNode(f,10,10),c=addNode(f,345,65);
  assert.notEqual(a.y,b.y);
  assert.equal(addEdge(f,a.id,a.id),undefined);
  assert.equal(addEdge(f,'missing',c.id),undefined);
  assert.ok(addEdge(f,a.id,c.id));
  assert.ok(!addEdge(f,a.id,c.id));
  assert.ok(addEdge(f,b.id,c.id));
  assert.ok(validFlow(JSON.parse(JSON.stringify(f))));
  assert.ok(!validFlow({...f,nodes:[a,b]}));
  assert.ok(!validFlow({...f,nodes:[a,b,c,c]}));
  assert.ok(!validFlow({...f,nodes:[{...a,x:Infinity},b,c]}));
  const oldPath=route(a,c).path;
  a.x+=90;
  assert.notEqual(route(a,c).path,oldPath);
  removeItem(f,c.id);
  assert.equal(f.nodes.length,2);assert.equal(f.edges.length,0);
});
test('机制图可编辑抑制线，静态导出转义用户输入并排除私有说明',()=>{
  const f=emptyFlow('示例 <img>');
  const a=addNode(f,0,0),b=addNode(f,500,85);
  a.title='<script>';b.note='不导出的内部注释';
  const r=addEdge(f,a.id,b.id);
  r.kind='inhibit';r.dashed=true;r.label='抑制';
  assert.match(flowMarkup(f),/data-fid=/);
  const svg=exportFlow(f);
  assert.match(svg,/M0 -8V8/);assert.match(svg,/stroke-dasharray/);
  assert.ok(!/<img>|<script>|不导出的内部注释|data-fid/.test(svg));
  assert.ok(svg.includes('&lt;script&gt;'));
  const fit=fitFlow(f,1050,700);assert.ok(fit.z>0);
  assert(a.x*fit.z+fit.x>0&&b.x*fit.z+fit.x<1050);
  assert.ok(!validFlow({...f,edges:[{...r,kind:'unknown'}]}));
});
test('详情只内嵌标为机制图的位图，图名和说明按纯文本显示',()=>{
  const f={id:'f1',name:'<1>.png',mime:'image/png',role:'mechanism',figureCaption:'<script>bad</script>'};
  assert.ok(isDiagram(f));
  assert.equal(diagrams([{...f,role:undefined},{...f,mime:'image/svg+xml'},{...f,mime:'application/pdf'}]),'');
  const html=diagrams([f,{...f,id:'f2',figureTitle:'两条分支'}]);
  assert.equal((html.match(/<img /g)||[]).length,2);
  assert.ok(html.includes('/api/files/f1')&&html.includes('两条分支')&&html.includes('&lt;1&gt;')&&!html.includes('<script>'));
});
test('调整侧栏保留可用画布，窄屏单独记忆，机制图全图与适宽按原比例计算',()=>{
  for(const [width,rail] of [[320,0],[390,0],[839,0],[840,0],[1161,264],[1440,288],[1920,306]]){
    const {min,max,base}=drawerRange(width,rail);
    assert(min>0&&base>=min&&base<=max&&max<width);
    if(width>=840)assert(width-max-rail>=350);
  }
  assert.notEqual(drawerRange(390).key,drawerRange(1440).key);
  assert.equal(pictureScale('fit',1200,800,1480,2064),800/2064);
  assert.equal(pictureScale('width',1200,800,1480,2064),1200/1480);
  assert.equal(pictureScale(1,1200,800,1480,2064),1);
});
test('两支记录汇合到原问题，归档和折叠后保留可达路径',()=>{
  const p=sample(),[root,question,a,b]=p.notes;
  p.notes=[root,question,a,b];p.rootNoteId=root.id;
  a.parentId=b.parentId=root.id;
  question.refs=[a.id,b.id];question.viaRefs=true;
  const nodes=graph(p);
  assert.deepEqual(nodes.map(n=>n.id),[root.id,a.id,b.id,question.id]);
  assert.deepEqual(nodes.at(-1).parents,question.refs);
  assert.equal(fitLayout(nodes,950,540,false).edges.length,4);
  assert.equal(graph(p,null,new Set([root.id])).length,1);
  a.archived=true;
  assert.deepEqual(graph(p).at(-1).parents,[root.id]);
});
test('长记录可分节阅读，文献链接使用 HTTPS，正文保留原始符号',()=>{
  const html=noteBody('c.123G>A\n\n【检测报告】\n<script>\n【资料】\n[来源](https://example.org/a)\n[不安全](javascript:foo)');
  assert.ok(html.includes('G&gt;A')&&html.includes('href="https://example.org/a"'));
  assert.ok(!html.includes('<script>')&&!html.includes('href="javascript:'));
  assert.equal((html.match(/<details/g)||[]).length,2);
  assert.equal((html.match(/ open>/g)||[]).length,1);
});

test('双列表可折叠，单元格转义，普通竖线保持原文',()=>{
  const html=noteBody('摘要\n【比较】\n|酶|反应|\n|---|---|\n|ENZ1|底物 → 产物 + Pi|\n|<img>|[原文](https://example.org/a)|\n\n正文甲|乙');
  assert.match(html,/<th scope="row">ENZ1<\/th><td>底物 → 产物 \+ Pi/);
  assert.ok(!html.includes('<img>')&&html.includes('&lt;img&gt;')&&html.includes('正文甲|乙'));
  assert.ok(html.includes('href="https://example.org/a"'));
  assert.ok(!noteBody('A|B\nC|D').includes('<table'));
});
test('项目释义可按需启用，短亚型、可溶型和普通名称独立匹配',()=>{
  const p={glossary:[{term:'ENZ1',definition:'酶'},{term:'ENZ1S',definition:'剪接'},{term:'sENZ1',definition:'可溶'},{term:'SUB2',definition:'解释',onDemand:true}]};
  const s='ENZ1，ENZ1S / sENZ1 SUB2';
  assert.deepEqual(termSpans(s,dictionary(p)).map(h=>h.item.term),['ENZ1','ENZ1S','sENZ1']);
  assert.equal(dictionary(p,true).get('sub2').definition,'解释');
  assert.equal(referenceLabel('https://pubmed.ncbi.nlm.nih.gov/12345678/'),'PubMed');
  assert.equal(referenceLabel('https://www.uniprot.org/uniprotkb/P12345/entry'),'UniProt');
  assert.equal(referenceLabel('https://pubmed.ncbi.nlm.nih.gov.example/12345678/'),'');
  assert.equal(referenceLabel('javascript:alert(1)'),'');
});

test('病历作为唯一图谱起点，独立记录和归档仍可回退到课题',()=>{
  const p=sample();p.rootNoteId=p.notes[0].id;p.notes[0].type='病历';
  const tree=graph(p);
  assert.deepEqual(tree[0].parents,[]);assert.equal(tree[0].id,p.rootNoteId);
  assert.equal(tree.length,p.notes.length);
  p.notes.push(makeNote({text:'另一个问题'}));assert.equal(graph(p)[0].id,'project');
  p.notes.pop();p.notes[0].archived=true;assert.equal(graph(p)[0].id,'project');
});
test('术语匹配保留别名、大小写、长词优先和英文单词边界',()=>{
  const entries=new Map(['alpha/beta','alpha','beta','enz1','a+b','基因'].map(k=>[k,k]));
  const text='Alpha / BETA、ALPHA、beta 基因 ENZ11 ENZ1，A+B';
  assert.deepEqual(termSpans(text,entries).map(t=>text.slice(t.start,t.end)),['Alpha / BETA','ALPHA','beta','基因','ENZ1','A+B']);
  assert.ok(!validEntry({term:'',definition:'x'}));
  assert.ok(validEntry({term:'x',definition:'y'}));
});
test('研究详稿的引用必须来自图谱快照，表格行列必须对齐',()=>{
  const p=sample(),m=p.maps[0];
  m.records=contextNotes(p);
  const section={title:'比较',key:'分组',body:['观察与判断'],refs:[m.records[0].id],table:[['组别','观察'],['A|B','待查']]};
  const b={title:'详稿',subtitle:'日期',lead:'问题',status:'进度',provenance:'记录',sections:[section]};
  assert.equal(validBrief(b,m.records),true);
  assert.equal(validBrief(b,[]),false);
  assert.equal(validBrief({...b,sections:[{...section,table:[['1','2'],['a']]}]},m.records),false);
  assert.equal(validBrief({...b,sections:[{...section,refs:'oops'}]},m.records),false);
  assert.equal(validBrief(null,m.records),false);
  const exported=briefMarkdown(b,()=>'引用');
  assert.ok(exported.includes('| A\\|B | 待查 |'));
  assert.ok(exported.includes('**依据**　引用'));
  assert.ok(!markdown(p,m).includes('## 详稿'));
  assert.ok(markdown(p,{...m,brief:b}).includes('### 1. 比较'));
});

test('手记类型和 DOI 识别',()=>{
  assert.equal(infer('决定先核实图表难度是否一致。'),'决定');
  assert.equal(infer('是否能跨仪器复现？'),'问题');
  assert.equal(infer('与预期相反，B 下降了 5%'),'反例');
  assert.equal(infer('怀疑与光照有关'),'假设');
  assert.equal(href(' DOI: 10.1234/Example.2026.'),'https://doi.org/10.1234/Example.2026');
  assert.equal(href('javascript:example()'),'');
  assert.equal(clean('<a> & "'), '&lt;a&gt; &amp; &quot;');
});
test('分支不能形成循环，收起和归档不删除原始记录',()=>{
  const p=sample(),[root,h,a]=p.notes;
  assert.equal(canLink(p,root.id,a.id),false);
  assert.equal(canLink(p,a.id,root.id),true);
  assert.equal(graph(p,null,new Set([h.id])).length,3);
  assert.equal(active(p).length,5);
  h.archived=true;
  assert.equal(graph(p).length,5);
  assert.equal(graph(p).find(n=>n.id===a.id).parents[0],'project');
  assert.equal(contextNotes(p).some(r=>r.id===h.id),false);
});
test('大项目按分支折叠，搜索只展开目标路径，画布只显示首行',()=>{
  const p=sample();
  assert.equal(overviewFolds(p).size,0);
  const a=makeNote({text:'第二个问题\n带有详细说明'}),b=makeNote({text:'分支',parentId:a.id});
  p.notes.push(a,b,...Array.from({length:14},(_,i)=>makeNote({text:String(i),parentId:b.id})));
  const folded=overviewFolds(p),base=graph(p,null,folded);
  assert.equal(base.length,3);
  assert.equal(base.at(-1).title,'第二个问题');
  expandPath(p,folded,p.notes.at(-1).id);
  assert.ok(folded.has(p.notes[0].id));
  assert.ok(graph(p,null,folded).some(n=>n.id===p.notes.at(-1).id));
  assert.ok(contextNotes(p).some(r=>r.text.includes('带有详细说明')));
});
test('主线快照保留反例和改变判断的依据',()=>{
  const p=sample(),m=p.maps[0],n=p.notes[3];
  n.text='修订后的观察';
  assert.match(m.records[3].text,/12 个/);
  assert.ok(graph(p,m).some(s=>s.type==='反例'&&s.refs.includes(n.id)));
  const doc=markdown(p,m);
  for(const k of ['模拟文献 P1','实验记录 B-02','修订后的观察','生成时的来源快照','当时的理由'])assert.ok(doc.includes(k));
});
test('多列图在窄屏优先纵向排列，节点不重叠',()=>{
  const p=sample(),items=graph(p,p.maps[0]);
  for(const [w,h] of [[690,600],[1200,650],[360,510]]){
    const a=fitLayout(items,w,h,false);
    assert.ok(a.edges.length===5);
    if(w===690)assert.equal(a.vertical,true);
    for(const i of a.nodes)for(const j of a.nodes)if(i!==j)assert.ok(Math.abs(i.x-j.x)>=i.w||Math.abs(i.y-j.y)>=i.h);
  }
});
test('AI 文本包含来源和决策理由，不含附件二进制或历史编辑草稿',()=>{
  const p=sample();
  p.notes.push(makeNote({text:'摘录',why:'核实出处',files:[{name:'P1.pdf',id:'local_123'}],history:[{text:'旧草稿'}]}));
  const request=JSON.stringify(contextNotes(p));
  assert.ok(request.includes('核实出处')&&request.includes('P1.pdf'));
  assert.doesNotMatch(request,/local_123|旧草稿/);
});

test('分支按路径分色，悬停只强调该路径及后续合流',()=>{
  const p=sample(),m=p.maps[0],scene=decorate(fitLayout(graph(p,m),1300,670,false),m);
  const [root,h,a,b,end]=scene.nodes;
  assert.ok(root.root&&end.merge&&b.conflict);
  assert.notEqual(a.ink,b.ink);
  assert.deepEqual(ancestry(scene,a.id).nodes,new Set([root.id,h.id,a.id,end.id]));
  assert.match(connector(scene,scene.edges.find(e=>e.child===b),0).svg,/stroke-dasharray/);
  const card=worldMarkup(scene,m,a.id,new Set(),true);
  assert.ok(card.includes('aria-pressed="true"')&&card.includes('模拟文献 P1')&&card.includes('条依据'));
});
test('导出只含可见节点和标题，特殊字符按纯文本处理',()=>{
  const p=sample(),m=p.maps[0];
  m.steps[1].title='两组 <相同> & 独立';
  m.steps[1].detail='不应出现在导出文件里';
  const svg=exportDrawing(graph(p,m),m,'例子 & 检验',m.summary);
  assert.match(svg,/例子 &amp; 检验/);
  assert.match(svg,/&lt;相同&gt;/);
  assert.doesNotMatch(svg,/不应出现|模拟文献|<script|foreignObject/);
  const folded=graph(p,null,new Set([p.notes[1].id]));
  assert.doesNotMatch(exportDrawing(folded,null,'原始图',''),/本次仅 A/);
});
test('独立摘录按网格排列，窄屏与横屏下标题和节点坐标有效',()=>{
  const p=sample(),m=p.maps[0];
  m.steps=m.steps.slice(0,4).map(n=>({...n,parents:[]}));
  for(const [w,h] of [[390,600],[680,530],[1000,640]]){
    const scene=decorate(fitLayout(graph(p,m),w,h,true),m);
    assert.equal(scene.edges.length,0);
    assert.equal(new Set(scene.nodes.map(n=>n.x+','+n.y)).size,4);
    assert.ok(!scene.nodes.some(n=>n.x<0||n.y<0||n.x+n.w>scene.width||n.y+n.h>scene.height));
  }
});

test('病历分出检测与临床两路，解释虚线不进入记录的父子关系',()=>{
  const a=makeNote({type:'病历',text:'病历'}),g=makeNote({text:'检测',parentId:a.id});
  const q=makeNote({text:'临床问题',parentId:a.id});
  const b=makeNote({text:'左支',parentId:g.id}),c=makeNote({text:'右支',parentId:g.id});
  const end=makeNote({text:'功能',parentId:g.id,viaRefs:true,relation:'待查',refs:[b.id,c.id]});
  const p={rootNoteId:a.id,notes:[a,g,q,b,c,end]};
  const options={layout:'center',center:a.id,explanation:{from:end.id,label:'可能解释'},
    positions:{[g.id]:[0,-1],[b.id]:[-1,.5],[c.id]:[1,.5],[q.id]:[0,1],[end.id]:[0,2]},
    portrait:{[g.id]:[0,-2],[b.id]:[-.5,-1],[c.id]:[.5,-1],[q.id]:[0,1],[end.id]:[0,2]}};
  const ns=graph(p,null);
  assert.equal(centeredLayout(ns,null),null);
  for(const small of [true,false]){
    const sc=decorate(centeredLayout(ns,options,small,small),null);
    assert.equal(sc.nodes.length,6);
    assert.equal(sc.edges.filter(t=>t.hypothesis).length,1);
    assert.equal(sc.nodes[0].x+sc.nodes[0].w/2,sc.width/2);
    assert.deepEqual(sc.nodes.find(t=>t.id===q.id).parents,[a.id]);
    assert.deepEqual(sc.nodes.at(-1).parents,[b.id,c.id]);
    assert(!ancestry(sc,q.id).nodes.has(b.id));
    for(const n of sc.nodes)for(const t of sc.nodes)if(n!==t)
      assert(Math.abs(n.x-t.x)>=t.w||Math.abs(n.y-t.y)>=t.h);
    const html=worldMarkup(sc,null,'',new Set(),false);
    assert.match(html,/可能解释/);assert.doesNotMatch(html,/NaN|Infinity/);
  }
  const partial=centeredLayout(graph(p,null,new Set([g.id])),options);
  assert.deepEqual(partial.nodes.map(t=>t.id),[a.id,g.id,q.id]);
  assert(!partial.edges.some(x=>x.hypothesis));
});

test('机制图在主节点下方有后续问题时从侧边展开，不穿过后续卡片',()=>{
  const flow=emptyFlow('原理');addNode(flow,0,0);
  const a=makeNote({text:'起点'}),b=makeNote({text:'机制',parentId:a.id,flow});
  const c=makeNote({text:'后续问题',parentId:b.id});
  const p={notes:[a,b,c],rootNoteId:a.id};
  for(const width of [390,800,1440]){
    const sc=centeredLayout(graph(p,null),{layout:'center',center:a.id,positions:{[b.id]:[0,1]}},true,width<560);
    extendScene(sc,b,width,670);
    const [,card,child]=sc.nodes;
    assert.equal(sc.inline.horizontal,width===1440);
    const coords=sc.inline.path.match(/-?[\d.]+/g).map(Number);
    assert.equal(coords[0],card.x+card.w);
    if(sc.inline.horizontal){
      assert.equal(coords.at(-2),sc.inline.x);
      assert(coords.every((v,i)=>i%2===0?v>=child.x+child.w:v<child.y));
    }else{
      assert(coords[4]>child.x+child.w&&coords[5]<child.y);
      assert(coords[6]>child.y+child.h);
    }
    assert.equal(sc.inline.path.includes('NaN'),false);
  }
});

test('同一机制图可随主图展开，支持横向、纵向与不包含说明的静态导出',()=>{
  const f=emptyFlow('机制 <X>'),a=addNode(f,0,0),b=addNode(f,250,0);
  a.note='仅限内部的备注';a.title='节点甲';b.title='节点乙';
  const r=addEdge(f,a.id,b.id);
  assert.equal(inspectFlow(f,a.id).body,a.note);
  assert.equal(inspectFlow(f,r.id).status,'推测或待验证');
  const note=makeNote({text:'中心',flow:f}),ns=graph({notes:[note],rootNoteId:note.id});
  const original=structuredClone(f);
  for(const w of [380,1400]){
    const sc=decorate(centeredLayout(ns,{layout:'center',center:note.id}),null);
    sc.nodes[0].hasFlow=true;
    extendScene(sc,note,w,650);
    assert.equal(sc.inline.horizontal,w>850);
    assert(sc.inline.w+sc.inline.x<=sc.width&&sc.inline.h+sc.inline.y<=sc.height);
    const markup=worldMarkup(sc,null,'',new Set(),false);
    assert.match(markup,/inlineFlow/);assert.match(markup,/aria-expanded="true"/);
    assert.equal((markup.match(/data-fid=/g)||[]).length,3);
    const svg=exportDrawing(ns,null,'课题','',sc);
    assert.match(svg,/节点甲/);assert.match(svg,/机制 &lt;X&gt;/);
    assert.doesNotMatch(svg,/仅限内部的备注|data-fid|<X>|NaN/);
  }
  assert.deepEqual(f,original);
});


function forkMap(){
  const notes=[];
  const add=(n,parent,refs=[])=>{
    const item=makeNote({id:'r'+n,text:'记录 '+n,discussionNo:n,parentId:parent?.id||'',
      viaRefs:!!refs.length,refs:refs.map(n=>n.id),relation:'引出'});
    notes.push(item);return item;
  };
  const root=add(1),family=add(2,root);add(3,root);
  const a=add(4,family),b=add(5,family),join=add(9,family,[a,b]),effect=add(6,join);
  add(8,effect);
  const model=add(10,effect);add(7,add(11,model));
  const canvas={layout:'center',center:root.id,positions:{r10:[0,4]},explanation:{from:effect.id,label:'可能相关'}};
  return {rootNoteId:root.id,notes,canvas};
}

test('病例布局的四个方向使用固定接点，连线和回指不穿过其他记录',()=>{
  const p=forkMap(),ns=graph(p),original=structuredClone(ns);
  for(const [compact,narrow] of [[false,false],[true,false],[true,true]]){
    const sc=decorate(centeredLayout(ns,p.canvas,compact,narrow),null);
    assert(sc.bridge);assert.equal(sc.edges.length,12);
    const segs=[];
    sc.edges.forEach((edge,i)=>{
      const {points,svg}=connector(sc,edge,i);
      assert.doesNotMatch(svg,/NaN|Infinity|undefined/);
      if(edge.hypothesis)assert.match(svg,/stroke-dasharray/);
      for(let j=1;j<points.length;j++){
        const [x,y]=points[j-1],[u,v]=points[j];
        assert(x===u||y===v);
        const minX=Math.min(x,u),maxX=Math.max(x,u),minY=Math.min(y,v),maxY=Math.max(y,v);
        for(const n of sc.nodes){
          assert(maxX<=n.x||minX>=n.x+n.w||maxY<=n.y||minY>=n.y+n.h,'crosses '+n.id);
        }
        for(const seg of segs){
          if(seg.flat===(y===v))continue;
          assert(minX>=seg.maxX||maxX<=seg.minX||minY>=seg.maxY||maxY<=seg.minY,'crossing');
        }
        segs.push({minX,maxX,minY,maxY,flat:y===v});
      }
    });
    const html=worldMarkup(sc,null,'',new Set(),false);
    assert.match(html,/N09/);assert.match(html,/可能相关/);
    if(narrow)assert.match(html,/upright/);
    assert.doesNotMatch(exportDrawing(ns,null,'图谱','',sc),/NaN|undefined/);
    for(const node of sc.nodes)assert(node.x>=0&&node.y>=0&&node.x+node.w<=sc.width&&node.y+node.h<=sc.height);
  }
  assert.deepEqual(ns,original);
});

test('折叠、展开或新增旁支时，已有主要节点间的相对位置不变',()=>{
  const p=forkMap(),all=graph(p);
  const pos=(ns,small,ref=ns)=>{
    const sc=centeredLayout(ns,p.canvas,small,small,ref),base=sc.nodes[0];
    return new Map(sc.nodes.map(n=>[n.id,[n.x-base.x,n.y-base.y]]));
  };
  for(const small of [true,false]){
    const expected=pos(all,small);
    for(const key of ['r2','r6','r10']){
      const partial=graph(p,null,new Set([key]));
      for(const [id,pt] of pos(partial,small,all))assert.deepEqual(pt,expected.get(id));
    }
    const extra=makeNote({text:'补充记录',parentId:'r8'});
    const next=pos(graph({...p,notes:[...p.notes,extra]}),small);
    for(const [id,pt] of expected)assert.deepEqual(next.get(id),pt);
  }
});
