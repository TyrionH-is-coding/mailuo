// Shared by the editor, interactive hint and standalone SVG.
export const kinds={
  molecule:['小分子及代谢物','#364558','#f6f7fa','#a8b2c1'],
  enzyme:['酶及功能蛋白','#1e5cae','#edf5ff','#85afe6'],
  signal:['受体及信号传导','#6841a8','#f6f2ff','#b6a0df'],
  effect:['生物学过程','#a35619','#fff5e8','#e0a061'],
  outcome:['病理表型及结局','#b13242','#fff0f1','#dd8190']
};
export const relations={arrow:'转化或生成',promote:'促进或激活',inhibit:'抑制',associate:'相关（无方向）'};
export const edgeColors={arrow:'#66778e',promote:'#cb4743',inhibit:'#138063',associate:'#66778e'};
export const evidence=['有直接证据支持','推测或待验证'];
export const frames={normal:'常规节点',core:'核心研究对象',candidate:'待验证的候选节点'};

export function frame(kind,core,candidate){
  const [,ink,bg,stroke]=kinds[kind];
  return 'fill="'+bg+'" stroke="'+(core?ink:stroke)+'" stroke-width="'+(core?3.6:1.6)+'"'+(candidate?' stroke-dasharray="8 5"':'');
}
function sample(key){
  if(Object.hasOwn(kinds,key))return '<rect x="5" y="2" width="24" height="16" rx="4" '+frame(key,false,false)+'/>';
  if(Object.hasOwn(frames,key))return '<rect x="3" y="2" width="28" height="16" rx="4" '+frame('molecule',key==='core',key==='candidate')+'/>';
  const color=edgeColors[key]||'#66778e';
  const marker=key==='inhibit'?'<path d="M29 3v14" stroke-width="3"/>':
    ['arrow','promote'].includes(key)?'<path d="M25 5l8 5-8 5z" stroke="none" fill="'+color+'"/>':'';
  return '<g fill="none" stroke="'+color+'" stroke-width="2.2"><path d="M1 10H'+(marker?29:33)+'"'+(key==='dashed'?' stroke-dasharray="5 3"':'')+'/>'+marker+'</g>';
}
export const legendGroups=[
  ['节点颜色',Object.entries(kinds).map(([key,[name]])=>[key,name])],
  ['连线关系',Object.entries(relations)],
  ['连线依据',[['solid','实线 · '+evidence[0]],['dashed','虚线 · '+evidence[1]]]],
  ['节点边框',Object.entries(frames)]
];
export function legendSVG(width){
  let y=0,html='';
  for(const [name,items] of legendGroups){
    let x=94;
    html+='<text x="0" y="'+(y+15)+'" font-size="14" font-weight="600" fill="#27334d">'+name+'</text>';
    for(const [key,label] of items){
      const length=58+label.length*14;
      if(x+length>width&&x>94){x=94;y+=29}
      html+='<g transform="translate('+x+' '+y+')">'+sample(key)+'<text x="42" y="15" fill="#42516b" font-size="14">'+label+'</text></g>';
      x+=length;
    }
    y+=31;
  }
  return {html,height:y};
}
export function legendMarkup(){
  const body=legendGroups.map(([name,items])=>'<section><h3>'+name+'</h3><div>'+
    items.map(([key,label])=>'<span><svg width="34" height="20" viewBox="0 0 34 20" aria-hidden="true">'+sample(key)+'</svg>'+label+'</span>').join('')+
    '</div></section>').join('');
  return '<div class="flHelp">'+
    '<button type="button" class="flHelpTrigger" aria-label="机制图图例" aria-expanded="false" aria-controls="flowKey">'+
    '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="7.8" r="1.1" fill="currentColor" stroke="none"/><path d="M12 11v5" stroke-linecap="round"/></svg></button>'+
    '<div id="flowKey" role="region" aria-label="机制图图例" hidden><div class="flHelpCard">'+
    '<div class="flHelpHead"><strong>机制图图例</strong><small>点击图标固定</small></div>'+body+
    '<footer>粗框和虚框可以叠加。淡紫色外圈表示当前选中。</footer></div></div></div>';
}
export function bindLegend(root,signal){
  const host=root.querySelector('.flHelp'),button=host.querySelector('button'),panel=host.querySelector('#flowKey');
  let pinned=false,delay;
  function position(){
    const r=button.getBoundingClientRect();
    const left=Math.max(10,Math.min(innerWidth-panel.offsetWidth-10,r.left+r.width/2-panel.offsetWidth/2));
    panel.style.left=left+'px';
    panel.style.top=(r.bottom-1)+'px';
    panel.style.setProperty('--key-x',r.left+r.width/2-left+'px');
  }
  function show(fix=false){
    clearTimeout(delay);
    pinned=fix||pinned;
    panel.hidden=false;
    button.setAttribute('aria-expanded','true');
    host.classList.toggle('pinned',pinned);
    host.querySelector('small').textContent=pinned?'再次点击关闭':'点击图标固定';
    position();
  }
  function hide(){
    clearTimeout(delay);
    pinned=false;panel.hidden=true;
    host.classList.remove('pinned');
    button.setAttribute('aria-expanded','false');
  }
  host.addEventListener('pointerenter',ev=>{if(ev.pointerType!=='touch')show()});
  host.addEventListener('pointerleave',()=>{
    if(!pinned)delay=setTimeout(hide,160);
  });
  button.addEventListener('focus',()=>{if(button.matches(':focus-visible'))show()});
  button.addEventListener('blur',()=>{if(!pinned)hide()});
  button.addEventListener('click',()=>{if(pinned)hide();else show(true)});
  document.addEventListener('pointerdown',ev=>{if(!panel.hidden&&!host.contains(ev.target))hide()},{capture:true,signal});
  document.addEventListener('keydown',ev=>{
    if(panel.hidden)return;
    if(ev.key==='Escape'){
      ev.preventDefault();ev.stopPropagation();hide();
    }else if(ev.key==='Tab')hide();
  },{capture:true,signal});
  window.addEventListener('resize',()=>{if(!panel.hidden)position()},{signal});
  signal.addEventListener('abort',()=>clearTimeout(delay),{once:true});
}
