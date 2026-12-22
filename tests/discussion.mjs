import test from 'node:test';
import assert from 'node:assert/strict';
import {makeNote,makeProject} from '../public/core.mjs';
import {emptyFlow,addNode,addEdge} from '../public/flow-model.mjs';
import {numberNotes,buildDiscussion,readProposals,prepareChanges} from '../public/discussion.mjs';
import {projectNumber,shSnapshot} from '../public/sh-sync.mjs';
import {privateFilter} from '../public/discussion-privacy.mjs';

// All example records and identifying fields in these tests are fictional.
function sample(){
  const p=makeProject('样例','能否解释这个现象？');
  const add=(text,parent,type='结果',extra={})=>{
    const n=makeNote({text,parentId:parent?.id||'',type,...extra});p.notes.push(n);return n;
  };
  const root=add('起点\n观察到异常。',null,'病历',{files:[{name:'绝密报告.pdf'}],history:[{text:'历史个人信息'}]});
  p.rootNoteId=root.id;
  const g=add('分组检测\n已确认分组。',root);
  const a=add('甲组\n读数上升。\n\n甲组详细部分',g);
  const b=add('乙组\n峰值未实测。\n\n预测有三种结果。',g,'结果',{why:'重点核对乙组',source:'[论文](https://pubmed.ncbi.nlm.nih.gov/12345678/)'});
  const f=emptyFlow('机制'),x=addNode(f,0,0),y=addNode(f,200,300),z=addNode(f,600,200);
  Object.assign(x,{title:'分子甲',candidate:true,note:'仅模型中观察到'});y.title='过程乙';z.title='结果丙';
  Object.assign(addEdge(f,x.id,y.id),{kind:'inhibit',dashed:false,label:'阻断',note:'参考 PMID 12345678'});
  Object.assign(addEdge(f,y.id,z.id),{kind:'associate',dashed:true,note:'DOI 10.1234/example'});
  const join=add('共同机制\n假设有联系。',g,'概念',{refs:[a.id,b.id],viaRefs:true,flow:f});
  add('无关后续计划',join,'假设');
  add('临床问题？',root,'问题',{refs:[a.id,b.id]});
  add('完全无关的记录',root);
  add('归档资料',root,'记录',{archived:true});
  add('需要补充的文献',b,'文献',{source:'PMCID PMC1234567'});
  p.chats.push({question:'不收录的原始对话',answer:'原始聊天记录'});
  p.glossary=[{term:'乙组',definition:'涉及到的定义'},{term:'随机词',definition:'没有用到的定义'}];
  p.canvas={center:root.id,explanation:{from:join.id,label:'可能相关'}};
  return {p,root,g,a,b,join};
}
const key=(s,n='N04')=>s.match(new RegExp('回填码 ('+n+'-[A-F0-9]{8})'))[1];

test('整题导出记录、引用和机制语义，排除附件、历史、归档和聊天原文',()=>{
  const {p,root}=sample(),snapshot=structuredClone(p);
  const {text,count,flows,refs}=buildDiscussion(p);
  assert.deepEqual(p,snapshot);
  assert.equal(count,9);assert.equal(flows,1);assert.equal(refs,3);
  assert.equal(text.match(/^## [1-7]\./gm).length,7);
  for(const t of ['N03、N04 → N05','N05 ⇢ N01','模型中观察到','分子甲 ⊣ 过程乙','过程乙 — 结果丙','有直接证据支持','推测或待验证','候选，待验证','10.1234/example','PMCID PMC1234567','PMID 12345678','重点核对乙组','无关后续计划','预测','未实测'])assert.ok(text.includes(t),t);
  for(const t of [root.id,'绝密报告','历史个人信息','归档资料','原始聊天记录','涉及到的定义','createdAt','"x":'])assert(!text.includes(t),t);
  assert.equal(text.match(/^- R\d+.*12345678/gm).length,1);
});
test('分支优先展示焦点，保留关联机制、上游、摘要及本分支后续记录',()=>{
  const {p,b}=sample();
  const {text}=buildDiscussion(p,{focus:b.id,terms:true,ask:'当下的疑问',excerpts:['保留此项争议']});
  for(const t of ['本轮焦点','N04 乙组','起点','分组检测','N03 甲组','临床问题','共同机制','需要补充的文献','当下的疑问','涉及到的定义','保留此项争议'])assert(text.includes(t),t);
  for(const t of ['完全无关的记录','甲组详细部分','无关后续计划','没有用到的定义','原始聊天记录'])assert(!text.includes(t),t);
  assert(text.indexOf('### N04')<text.indexOf('### N01'));
  assert.throws(()=>buildDiscussion(p,{focus:'missing'}));
});
test('编号在归档、新增、重排及不同导出范围之间保持一致',()=>{
  const {p,a,b}=sample();numberNotes(p);
  const token=key(buildDiscussion(p).text);
  a.archived=true;p.notes.reverse();p.notes.push(makeNote({text:'新记录'}));numberNotes(p);
  assert.equal(key(buildDiscussion(p,{focus:b.id}).text),token);
  assert.equal(p.notes.at(-1).discussionNo,11);
});
test('项目、节点、机制、文献、术语和补充要求共同经过本地隐私过滤',()=>{
  const {p,join,b}=sample();
  p.name='观察 患者姓名：顾某甲，病历号 1088812';
  p.question='顾某甲 与代号小恒 的对照';
  b.why='姓名 李丽，住院号：XY9901；手机号 139 1234 5698。';
  b.text+='\n李丽，女，20岁，出生日期 2000年5月2日，住址：丽安路43号。';
  join.flow.nodes[0].note='[报告](/Users/person/Example Files/a b.pdf) phone: 18812347777';
  join.flow.edges[1].note='patient name: Alice One, MRN A-1105';
  p.glossary[0].definition='顾某甲：abc@example.org';
  b.source='C:\\Users\\user\\secret-file.docx';
  const {text,masks,filename}=buildDiscussion(p,{terms:true,ask:'看看顾某甲',extra:'代号小恒',excerpts:['链接 http://127.0.0.1:4317/private']});
  assert(masks>5);
  assert.doesNotMatch(text+filename,/顾某甲|1088812|李丽|代号小恒|XY9901|139 1234|2000年|丽安路|Example|188123|Alice|A-1105|abc@|secret-file|127\.0\.0\.1/);
});
test('路径与敏感链接默认排除，正常基因、坐标、DOI 和 PMID 得以保留',()=>{
  const mask=privateFilter('');
  for(const s of ['file:///Users/person/report.txt','~/Downloads/report.txt','[报告](../private/report.txt)','https://example.org/doc?patient_id=person','https://user:person@example.org','https://example.org/doc?token=person','/home/person/test.jpg','https://192.168.0.12/person','病例号：person'])assert(!mask(s).includes('person'),s);
  for(const s of ['mRNA-LNP','NM_000000.1 c.123G>A','chr1:12345','PMID 12345678','DOI 10.1000/abc','https://pubmed.ncbi.nlm.nih.gov/12345678/','https://example.org/v?hg=38&variant=chr1-12345-G-A'])assert.equal(mask(s),s);
});
test('只追加逐条确认的建议，一次写入保留一份快照和所有原始字段',()=>{
  const {p,b}=sample(),before=structuredClone(p);
  const token=key(buildDiscussion(p).text);
  const lines='【'+token+'｜证据】第一条\n【'+token+'|反证】第二条\n【'+token+'｜修订】第三条';
  const items=readProposals(p,lines);
  assert.equal(items.length,3);assert.throws(()=>prepareChanges(p,[]));
  const [n]=prepareChanges(p,items.slice(1));
  assert.deepEqual(p,before);assert.equal(n.history.length,1);assert.equal(n.history[0].text,b.text);
  assert(!n.text.includes('第一条'));assert(n.text.includes('第二条'));assert(n.text.includes('第三条'));
  assert(n.text.startsWith(b.text));assert(n.text.includes('待核实'));assert.equal(n.source,b.source);
  p.notes[p.notes.indexOf(b)]=n;
  assert.throws(()=>readProposals(p,lines),/无法匹配/);
});
test('拒绝跨项目、过期、归档、重复或格式混杂的回填，整个批次不部分写入',()=>{
  const {p,b}=sample(),t=key(buildDiscussion(p).text),line='【'+t+'｜争议】新观点';
  const suggestions=readProposals(p,line);
  assert.throws(()=>readProposals({...p,id:'other'},line));
  assert.throws(()=>readProposals(p,line+'\n未经确认的额外内容'));
  assert.throws(()=>readProposals(p,line.replace('争议','删除')));
  assert.throws(()=>prepareChanges(p,[...suggestions,...suggestions]));
  b.text+=' 新内容';assert.throws(()=>prepareChanges(p,suggestions));
  b.archived=true;assert.throws(()=>readProposals(p,line));assert(!b.text.includes('新观点'));
});


test('SH 同步只投递将要展示的记录、稳定编号、引文与机制关系',()=>{
  const {p,root,join,a,b}=sample();
  p.canvas.layout='center';
  p.canvas.positions={[a.id]:[-1,.5],[b.id]:[1,.5]};
  p.folder={path:'/Users/person/秘密'};
  root.folders=[{path:'本地目录',id:'本地目录编号'}];
  join.flow.nodes[0].internal='未知字段';
  join.flow.edges[0].local='隐藏信息';
  root.text+='\n姓名：张三，病历号：Z12345，/Users/test/private';
  root.source='张三 备注 需要隐藏';
  const orig=structuredClone(p);
  const s=shSnapshot(p,'需要隐藏');
  assert.deepEqual(orig,p);
  assert.equal(s.nodes.length,9);
  const n=s.nodes.find(n=>n.id==='N05');
  assert.deepEqual(n.parents,['N03','N04']);
  assert.equal(s.canvas.center,'N01');
  assert.equal(s.canvas.explanation.from,'N05');
  assert.deepEqual(s.canvas.positions.N03,[-1,.5]);
  assert.equal(n.flow.edges[0].kind,'inhibit');
  assert.equal(n.flow.edges[1].dashed,true);
  const text=JSON.stringify(s);
  assert.match(text,/pubmed.ncbi.nlm.nih.gov/);
  assert.doesNotMatch(text,/绝密报告|未知字段|隐藏信息|历史个人信息|本地目录|归档资料|张三|Z12345|\/Users|需要隐藏|不收录的原始对话|原始聊天记录|没有用到的定义|\.pdf/);
  assert.equal(s.nodes.find(n=>n.title==='需要补充的文献').id,'N10');
  assert.deepEqual(s,shSnapshot(p,'需要隐藏'));
});

test('SH 链接只提取目标课题编号，拒绝其他域名、错误路径或无效编号',()=>{
  for(const x of [22,' 22 ','https://shsciencegroup.online/dashboard/projects/22?tab=diagrams'])assert.equal(projectNumber(x),22);
  for(const x of ['javascript:alert(1)','https://shsciencegroup.online.example/dashboard/projects/22','//example.org/22','0','-1','22/10'])assert.throws(()=>projectNumber(x));
  assert.throws(()=>shSnapshot(makeProject('空课题')));
});

test('SH 的节点标题不能把本地附件名作为默认标题带出',()=>{
  const p=makeProject('测试');
  p.notes.push(makeNote({text:'',files:[{name:'confidential.pdf'}]}));
  const s=shSnapshot(p);
  assert.doesNotMatch(JSON.stringify(s),/confidential/);
  assert.equal(s.nodes[0].id,'project');
  assert.deepEqual(s.nodes[1].parents,['project']);
});
