import {clean as e} from './core.mjs';

const targets='.node strong,.rowTitle,.meta p,.startTitle h2,.steptitle,.notebody,.noteTable td,.noteTable th,.notePart summary,.reason p,.snapshot p,.snapshot strong,.brief h2,.brief h3,.brief p,.brief td,.bot p,#panelBody>p,#panelBody>h2,.ref span:nth-child(2)';
const normalize=s=>s.trim().replace(/\s*\/\s*/g,'/').replace(/\s+/g,' ').toLowerCase();
export const validEntry=t=>!!t&&typeof t.term==='string'&&!!t.term.trim()&&t.term.length<=128&&
  typeof t.definition==='string'&&!!t.definition.trim()&&t.definition.length<=1000&&
  (!t.aliases||Array.isArray(t.aliases)&&t.aliases.every(a=>typeof a==='string'&&a.trim()&&a.length<=128));

export function dictionary(p,includeUnused=false){
  const entries=new Map();
  for(const item of p?.glossary||[]){
    if(!validEntry(item)||(item.onDemand&&!includeUnused))continue;
    for(const key of [item.term,...(item.aliases||[])]){
      if(!item.onDemand||!entries.has(normalize(key)))entries.set(normalize(key),item);
    }
  }
  return entries;
}
// A project can supply a reference for a definition. Never turn arbitrary
// text or URLs from an imported project into a trusted reference.
export function referenceLabel(url){
  if(typeof url!=='string')return '';
  if(/^https:\/\/www\.genome\.gov\/genetics-glossary(?:\/[A-Za-z-]+)?(?:\?id=\d+)?$/.test(url))return 'NHGRI';
  if(/^https:\/\/www\.ncbi\.nlm\.nih\.gov\/medgen\/\d+\/?$/.test(url))return 'NCBI MedGen';
  if(/^https:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/\d+\/?$/.test(url))return 'PubMed';
  if(/^https:\/\/pmc\.ncbi\.nlm\.nih\.gov\/articles\/PMC\d+\/?$/.test(url))return '全文';
  if(/^https:\/\/www\.uniprot\.org\/uniprotkb\/[A-Z0-9]{6,10}\/entry$/.test(url))return 'UniProt';
  return '';
}
export function termSpans(text,terms){
  const hits=[];
  // Literal matching per term avoids treating user-selected text as a pattern.
  for(const [key,item] of terms){
    const literal=key.replace(/[.*+?^$()|[\]\\{}]/g,'\\$&').replaceAll('/','\\s*/\\s*').replaceAll(' ','\\s+');
    const pattern=(/^[a-z0-9_]/i.test(key)?'(?<![a-z0-9_])':'')+literal+(/[a-z0-9_]$/i.test(key)?'(?![a-z0-9_])':'');
    for(const m of text.matchAll(new RegExp(pattern,'gi')))hits.push({start:m.index,end:m.index+m[0].length,item});
  }
  let pos=0;
  return hits.sort((a,b)=>a.start-b.start||b.end-a.end).filter(h=>{
    if(h.start<pos)return false;
    pos=h.end;return true;
  });
}
export function installGlossary({project,define,save,box,openNote}){
  let pop=null,blockClick=false;
  const pending=new Map();
  function dismiss(){
    pop?.remove();pop=null;
  }
  function mark(root,reset=false){
    if(reset)root.querySelectorAll('.knownTerm').forEach(n=>{
      const parent=n.parentNode;n.replaceWith(n.textContent);parent.normalize();
    });
    const terms=dictionary(project());
    if(!terms.size)return;
    const fields=root.matches?.(targets)?[root]:root.querySelectorAll(targets);
    for(const field of fields){
      if(field.closest('.termPop,.knownTerm,textarea,input,select'))continue;
      for(const node of [...field.childNodes]){
        if(node.nodeType!==3||!node.data.trim())continue;
        const matches=termSpans(node.data,terms);if(!matches.length)continue;
        const out=document.createDocumentFragment();
        let from=0;
        for(const {start,end,item} of matches){
          out.append(node.data.slice(from,start));
          const term=document.createElement('span');
          term.className='knownTerm';term.dataset.term=item.term;
          term.setAttribute('role','button');term.tabIndex=0;term.title='查看名词解释';
          term.textContent=node.data.slice(start,end);out.append(term);
          from=end;
        }
        out.append(node.data.slice(from));node.replaceWith(out);
      }
    }
  }
  // Apply to newly rendered cards and text only. Changes inside a marked span
  // must not trigger a rebuild of the canvas or disturb the current selection.
  const observer=new window.MutationObserver(changes=>{
    for(const change of changes)for(const n of change.addedNodes){
      if(n.nodeType===1&&n.isConnected&&!n.matches('.knownTerm,.termPop')&&!n.closest('.termPop'))mark(n);
    }
  });
  for(const root of [document.getElementById('desk'),box])observer.observe(root,{childList:true,subtree:true});

  function show(rect,html,small=false){
    dismiss();
    pop=document.createElement('div');pop.className='termPop'+(small?' termQuick':'');
    pop.setAttribute('role','dialog');pop.setAttribute('aria-label','名词解释');
    pop.innerHTML=html;
    (box.open?box:document.body).append(pop);
    const width=pop.offsetWidth,height=pop.offsetHeight;
    pop.style.left=Math.max(10,Math.min(innerWidth-width-10,(rect.left+rect.right-width)/2))+'px';
    const y=rect.top>height+16?rect.top-height-8:rect.bottom+8;
    pop.style.top=Math.max(10,Math.min(innerHeight-height-10,y))+'px';
    pop.querySelector('.termClose')?.addEventListener('click',dismiss);
    return pop;
  }
  function heading(word){
    return '<div class="row"><strong>'+e(word)+'</strong><span class="grow"></span><button type="button" class="termClose" aria-label="关闭解释">×</button></div>';
  }
  function explain(item,rect){
    const label=referenceLabel(item.source);
    const source=label?'<a rel="noreferrer" target="_blank" href="'+e(item.source)+'">'+label+' ↗</a>':
      item.manual?'手动释义':'AI 释义 · 请核对';
    const note=typeof item.noteId==='string'&&item.noteId&&project()?.notes?.find(n=>n.id===item.noteId&&!n.archived);
    const link=openNote&&note&&!box.open?'<button type="button" class="termNote subtle">查看课题节点 →</button>':'';
    const panel=show(rect,heading(item.term)+'<p>'+e(item.definition)+'</p><div class="row" style="flex-wrap:wrap"><small>'+source+'</small>'+link+'<span class="grow"></span><button class="termRemove flat" type="button">移除解释</button></div>');
    if(link)panel.querySelector('.termNote').onclick=()=>{dismiss();openNote(note.id)};
    panel.querySelector('.termRemove').onclick=()=>{
      const p=project();
      p.glossary=p.glossary.filter(t=>t!==item);
      save(p);dismiss();mark(document,true);
    };
  }
  function remember(p,item){
    if(!validEntry(item))throw Error('没有得到有效解释。');
    const existing=dictionary(p).get(normalize(item.term));
    if(existing)return existing;
    if(item.onDemand)delete item.onDemand;
    else (p.glossary??=[]).push(item);
    save(p);
    if(p===project())mark(document,true);
    return item;
  }
  async function generate(word,rect){
    const p=project(),key=p.id+'\n'+normalize(word);
    const panel=show(rect,heading(word)+'<p aria-live="polite">正在生成解释…</p>');
    if(!pending.has(key)){
      const promise=define(word).then(({definition})=>remember(p,{term:word,definition}))
        .finally(()=>pending.delete(key));
      pending.set(key,promise);
    }
    try{
      const item=await pending.get(key);
      if(pop===panel&&p===project())explain(item,rect);
    }catch(err){
      if(pop!==panel)return;
      const retry=show(rect,heading(word)+'<p>'+e(err.message)+'</p><div class="row"><button type="button" class="subtle retryTerm">重新解释</button><button type="button" class="flat writeTerm">自己填写</button></div>');
      retry.querySelector('.retryTerm').onclick=()=>generate(word,rect);
      retry.querySelector('.writeTerm').onclick=()=>{
        const editor=show(rect,heading(word)+'<textarea aria-label="名词解释" rows="4" maxlength="1000" placeholder="输入释义，仅保存在本项目"></textarea><button class="primary" type="button" disabled>保存解释</button>');
        const input=editor.querySelector('textarea'),saveButton=editor.querySelector('.primary');
        input.oninput=()=>{saveButton.disabled=!input.value.trim()};
        saveButton.onclick=()=>{
          if(project()!==p||!input.value.trim())return;
          explain(remember(p,{term:word,definition:input.value.trim(),manual:true}),rect);
        };
        input.focus();
      };
    }
  }
  const at=node=>node?.nodeType===1?node:node?.parentElement;
  document.addEventListener('pointerdown',ev=>{
    blockClick=false;
    if(!pop?.contains(ev.target))dismiss();
  },true);
  document.addEventListener('mouseup',ev=>{
    if(ev.button!==0||!project()||pop?.contains(ev.target))return;
    const sel=window.getSelection();
    if(!sel?.rangeCount||sel.isCollapsed)return;
    const field=at(sel.anchorNode)?.closest(targets);
    if(!field||!field.contains(sel.focusNode)||!field.closest('#desk,#popup'))return;
    blockClick=true;
    const word=sel.toString().trim();
    if(!word||[...word].length>64||/[\r\n\t]/.test(word))return;
    const rect=sel.getRangeAt(0).getBoundingClientRect();
    const item=dictionary(project(),true).get(normalize(word));
    const tip=show(rect,item?'<button type="button" class="primary">查看解释</button>':
      '<button type="button" class="primary">AI 解释</button><small>仅将选词发给 Codex</small>',true);
    tip.onmousedown=e=>e.preventDefault();
    tip.querySelector('button').onclick=()=>{
      sel.removeAllRanges();
      if(item)explain(remember(project(),item),rect);else generate(word,rect);
    };
  },true);
  function openWord(ev,word){
    ev.preventDefault();ev.stopImmediatePropagation();
    const item=dictionary(project()).get(normalize(word.dataset.term));
    if(item)explain(item,word.getBoundingClientRect());
  }
  document.addEventListener('click',ev=>{
    if(pop?.contains(ev.target))return;
    if(blockClick){blockClick=false;ev.preventDefault();ev.stopImmediatePropagation();return}
    const word=ev.target.closest('.knownTerm');
    if(word)openWord(ev,word);
  },true);
  document.addEventListener('keydown',ev=>{
    if(ev.key==='Escape'&&pop){dismiss();ev.preventDefault();ev.stopImmediatePropagation();return}
    if(ev.target.matches?.('.knownTerm')&&['Enter',' '].includes(ev.key))openWord(ev,ev.target);
  },true);
  window.addEventListener('resize',dismiss);
  document.addEventListener('scroll',ev=>{if(pop&&!pop.contains(ev.target))dismiss()},true);
  box.addEventListener('close',dismiss);
  return dismiss;
}
