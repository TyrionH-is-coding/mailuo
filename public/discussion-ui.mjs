import {clean as e,cut,active} from './core.mjs';
import {icon} from './icons.js';
import {buildDiscussion,readProposals,prepareChanges,noteCode,discussionScope} from './discussion.mjs';

function download({text,filename}){
  const a=document.createElement('a');
  const url=URL.createObjectURL(new Blob([text],{type:'text/markdown;charset=utf-8'}));
  a.href=url;a.download=filename;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}
export function showDiscussion({project:p,focus,dialog,box,commit}){
  const notes=active(p);
  if(!notes.length){dialog('与 GPT 讨论','<p>先保存一条记录，就能生成讨论稿。</p>');return}
  const selected=notes.find(n=>n.id===focus);
  const chatList=(p.chats||[]).filter(c=>!notes.some(n=>n.chatId===c.id));
  const opts=notes.map(n=>'<option value="'+e(n.id)+'"'+(n===selected?' selected':'')+'>'+noteCode(n)+'　'+e(cut(n.text.trim().split('\n')[0]||n.type,48))+'</option>').join('');
  dialog('与 GPT 讨论',`
    <div class="gptTabs">
      <button id="gpt-out" aria-pressed="true">${icon('export',15)}导出研究档案</button>
      <button id="gpt-in" aria-pressed="false">${icon('undo',15)}带回讨论结果</button>
    </div>
    <section id="gpt-compose">
      <div class="gptScope" role="group" aria-label="讨论范围">
        <button id="gpt-all" aria-pressed="${!selected}">${icon('map')}整个课题</button>
        <button id="gpt-branch" aria-pressed="${!!selected}">${icon('branch')}当前分支</button>
      </div>
      <select id="gpt-record" aria-label="分支起点">${opts}</select>
      <div class="gptStatus"><strong>Markdown 预览</strong><small id="gpt-count"></small></div>
      <textarea id="gpt-preview" readonly spellcheck="false" aria-label="讨论稿预览"></textarea>
      <details class="gptOptions">
        <summary>讨论重点、名词解释与隐私设置</summary>
        <label>本轮希望讨论什么？<input id="gpt-ask" autocomplete="off" maxlength="1200" placeholder="可选，如现有证据最薄弱的是哪一环？"></label>
        <label>额外遮盖的姓名或其他字词<input id="gpt-mask" autocomplete="off" maxlength="1200" placeholder="用逗号隔开，仅在本次导出中替换"></label>
        <label class="gptCheck"><input type="checkbox" id="gpt-terms">加入文中出现的名词解释</label>
        <small>只保留已收录的 AI 记录与已采用的主线。可在下方另选未收录的回答片段。</small>
        <div id="gpt-chats"></div>
      </details>
      <p class="gptPrivate">${icon('lock',15)}<span id="gpt-notice"></span></p>
      <div class="gptBottom"><span role="status" id="gpt-status"></span>
        <button id="gpt-copy" class="subtle">${icon('note',15)}复制全文</button>
        <button id="gpt-save" class="primary">${icon('export',15)}下载 .md</button>
      </div>
    </section>
    <section id="gpt-return" hidden>
      <p>讨论稿末尾已附回填格式。粘贴 GPT 返回的代码块，按节点核对后再写入。</p>
      <textarea id="gpt-paste" spellcheck="false" rows="5" aria-label="粘贴讨论结果" placeholder="【节点回填码｜类别】新增判断、依据和局限"></textarea>
      <div class="gptStatus"><small>只追加勾选的内容，保留原文和修改历史。</small><button id="gpt-read" class="subtle">预览改动</button></div>
      <div id="gpt-items"></div>
      <div class="gptBottom"><span id="gpt-result" role="status"></span><button id="gpt-commit" class="primary" hidden disabled>确认写入</button></div>
    </section>`);
  box.classList.add('discussion');
  const $=id=>box.querySelector('#gpt-'+id);
  let branch=!!selected,doc=null,rows=[],busy=false;
  const pressed=(a,b,v)=>{ $(a).setAttribute('aria-pressed',!v);$(b).setAttribute('aria-pressed',v) };
  function tab(incoming){
    if(busy)return;
    pressed('out','in',incoming);
    $('compose').hidden=incoming;$('return').hidden=!incoming;box.scrollTop=0;
    if(incoming)$('paste').focus();
  }
  $('out').onclick=()=>tab(false);$('in').onclick=()=>tab(true);
  function refresh(reset=false){
    pressed('all','branch',branch);$('record').hidden=!branch;
    const focus=branch?$('record').value:'';
    if(reset){
      const scope=discussionScope(p,focus);
      const snippets=chatList.filter(c=>!focus||scope.main.has(c.key)||c.refs.some(id=>scope.main.has(id)))
        .flatMap(c=>c.answer.split(/\n\s*\n/).map(s=>s.trim()).filter(Boolean));
      $('chats').innerHTML=snippets.length?'<details><summary>手选对话摘录 · '+snippets.length+' 段</summary>'+
        snippets.map(s=>'<label class="gptCheck"><input type="checkbox"><span>'+e(s)+'</span></label>').join('')+'</details>':'';
    }
    const excerpts=[...$('chats').querySelectorAll('input:checked')].map(item=>item.nextElementSibling.textContent);
    doc=buildDiscussion(p,{focus,ask:$('ask').value,terms:$('terms').checked,extra:$('mask').value,excerpts});
    $('preview').value=doc.text;
    $('preview').scrollTop=0;
    $('count').textContent=[branch?doc.main+' 条分支 + '+doc.background+' 条背景':doc.count+' 个节点',doc.flows+' 张机制图',doc.refs+' 个引用',doc.text.length.toLocaleString('zh-CN')+' 字符'].join(' · ');
    $('notice').textContent='仅在本机生成。已排除附件、路径和修改历史'+(doc.masks?'，遮盖 '+doc.masks+' 处':'')+'。分享前请复核姓名、罕见病情等可识别信息。';
    $('status').textContent='';
    const long=doc.text.length>7500;
    for(const k of ['copy','save'])$(k).className=(k==='save')===long?'primary':'subtle';
  }
  $('all').onclick=()=>{if(branch){branch=false;refresh(true)}};
  $('branch').onclick=()=>{if(!branch){branch=true;refresh(true);if(!selected)$('record').focus()}};
  $('record').onchange=()=>refresh(true);
  for(const k of ['ask','mask','terms','chats'])$(k).oninput=()=>refresh();
  $('copy').onclick=async()=>{
    const preview=$('preview'),status=$('status');
    try{await navigator.clipboard.writeText(doc.text);status.textContent='已复制，可以粘贴到 GPT'}
    catch{preview.focus();preview.select();status.textContent='已选中全文，请按 ⌘C 或 Ctrl+C'}
  };
  $('save').onclick=()=>{download(doc);$('status').textContent='已生成文件，可手动上传到 GPT'};
  function count(){
    const n=$('items').querySelectorAll('input:checked').length;
    $('commit').disabled=!n||busy;
    $('commit').textContent=n?'确认写入 '+n+' 条':'确认写入';
    $('result').textContent=n?'将标记为「待核实」':'请勾选要保留的建议';
  }
  function clear(){
    rows=[];$('items').replaceChildren();$('result').textContent='';
    $('commit').hidden=true;$('commit').disabled=true;
  }
  $('paste').oninput=clear;
  $('read').onclick=()=>{
    clear();
    try{
      const edits=readProposals(p,$('paste').value);
      for(const item of edits){
        const row=document.createElement('div');row.className='gptItem';
        row.innerHTML='<label class="gptCheck"><input type="checkbox"><strong>'+e(item.key.split('-')[0]+' · '+item.kind)+'</strong> '+e(item.title)+'</label>'+
          '<details><summary>查看原记录</summary><p>'+e(item.original)+'</p></details>'+
          '<textarea rows="3" maxlength="6000" aria-label="拟追加的内容"></textarea>';
        const input=row.querySelector('input'),area=row.querySelector('textarea');
        area.value=item.body;input.onchange=count;
        rows.push({input,area,item});$('items').append(row);
      }
      $('commit').hidden=false;count();
    }catch(error){$('result').textContent=error.message}
  };
  $('commit').onclick=async()=>{
    if(busy)return;
    try{
      const updates=prepareChanges(p,rows.filter(r=>r.input.checked).map(r=>({...r.item,body:r.area.value})));
      busy=true;$('commit').disabled=true;
      await commit(updates);
    }catch(error){busy=false;$('commit').disabled=false;$('result').textContent=error.message}
  };
  refresh(true);
}
