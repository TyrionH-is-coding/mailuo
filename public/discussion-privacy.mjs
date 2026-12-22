// Local, best-effort masking. Only allow text through this boundary, including
// chart annotations, citations, project names and glossary definitions.
const removed='〔已遮盖〕',path='〔本地路径〕';
const link=/https?:\/\/[^\s<>"\]）。，；、！？]+/giu;
function publicLink(raw){
  let u;
  try{u=new URL(raw)}catch{return removed}
  const host=u.hostname.replace(/\.$/,'');
  if(!host.includes('.')||/^(?:0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)|(?:^|\.)(?:local|internal|localhost|lan|home|localdomain)$|^\[/i.test(host))return path;
  if(u.username||u.password||/(?:^|\/)(?:patients?|cases?|records?|private|users?)\/[^/]+/i.test(decode(u.pathname))||/\/(?:Users|home|Volumes|private|var)\/|(?:mail|token|secret|authorization|password|signature|credential|api[_-]?key|name|contact|phone|patient|session|subject|record|access_key|code|mrn|dob|case|patient[_-]?id|patient[_-]?no|case[_-]?id|subject[_-]?id|idcard|身份证|病历号|姓名)=/i.test(decode(u.href)))return removed;
  for(const k of [...u.searchParams.keys()])if(/^(utm_|fbclid|gclid|share_)/i.test(k))u.searchParams.delete(k);
  return u.href===raw?raw:u.href;
}
function decode(s){try{return decodeURIComponent(s)}catch{return s}}
const demographics=/(?:^|[\s，,。；;])([\u3400-\u9fff]{2,4})(?=\s*[,，、\t ]+\s*[男女]\s*[,，、\t ]+\s*\d{1,3}\s*岁?)/gmu;
const named=/(?:患者姓名|受试者姓名|患儿姓名|病人姓名|姓名|联系人|随访人|patient\s*name|full\s*name|\bname\b|\bpatient(?=\s*[:=]))(?:\s*[：:=]\s*|[ \t]+)([^\n,，。；;、|\t]{1,48})/giu;
const person=/(?:患者|患儿|病人|先证者|患方|受试者)(?:是|为)?[：:\s]*([\u3400-\u9fff]{2,4})(?=[,，。；;（(、\s]|$)/gu;
const descriptive=/^(?:两|一|多|三|病历|资料|就诊|随访|本人|家属|父亲|母亲|症状|体征|影像|报告|转录本|细胞|来源|功能|模型|成纤维|目前|可能|存在|体内|组|均|无|有|年龄|性别|情况|接受|观察|同意|已|未|中|说明|信息|的|相关|治疗|其他|分别|也|因此|同时|临床|尚|及|来看|表现|样本|检测|恢复|补回|携带|突变|基因|血管|关节|出现|血清|发病|如|为|来自)/;
const identifiers=/(?:病[例历案]\s*(?:号|编号)|病人\s*(?:编号|ID|号)|门急诊号|病区床号|住院(?:号|编号)|门诊(?:号|编号)|就诊(?:号|卡号)|就医卡号|档案号|检查号|检验号|床号|样本(?:号|编号)|患者\s*(?:编号|ID|号)|受试者(?:编号|ID)|身份证(?:件)?(?:号(?:码)?)?|医保(?:卡)?号|联系方式|联系电话|电话(?=\s*[：:=])|手机号(?:码)?|微信(?:号)?|出生(?:日期|年月|时间)|生辰|\bMRN(?![a-z])|patient\s*(?:id|no\.?|number)|case\s*(?:id|no\.?|number)|\bDOB\b|date of birth|phone|mobile)\s*[：:#=]?\s*[\w+\-./年月日()（）]+(?:[ \t-]+\d+)*/giu;
const localPaths=/(?:file:(?:\/|\\)+|(?<![a-z])[a-z]:[\\/]|\\\\[^\\\n]+\\|~\/|(?:\.\.?\/)+|\/(?:Users|home|Volumes|mnt|srv|tmp|opt|private|data|Library|storage|root|var|Applications|Desktop|Documents|Downloads|media|workspace)\/|(?:%2f)(?:Users|home|Volumes|tmp|private|data)%2f)[^\n|，。；、！？）)\]<>]*/giu;
const addresses=/(?:现住址|家庭住址|住址|通讯地址|家庭地址|居住地址|联系地址|户籍地|home address)\s*[：:=]?\s*[^\n。；;|]+/giu;
export function privateFilter(corpus,extra=''){
  const words=new Set(extra.split(/[，,\n；;]+/).map(t=>t.trim()).filter(Boolean));
  for(const m of corpus.matchAll(named)){
    const value=m[1].trim().split(/(?:\s+(?:性别|年龄|病历|住院|门诊|手机|患者|身份证)|[（(])/)[0].trim();
    if(value.length>=2)words.add(value);
  }
  for(const m of corpus.matchAll(demographics))if(!descriptive.test(m[1]))words.add(m[1]);
  for(const m of corpus.matchAll(person))if(!descriptive.test(m[1]))words.add(m[1]);
  const terms=[...words].sort((a,b)=>b.length-a.length);
  return input=>{
    let s=String(input??'').replace(/[\u200b-\u200d\ufeff]/g,'');
    // Mask full file links before inspecting individual pieces. Keep scientific
    // URL parameters (e.g. variant queries), never local paths or credentials.
    s=s.replace(/!\[[^\]\n]*\]\([^\n)]*\)/g,removed)
      .replace(/\[[^\]\n]*\]\(\s*(?!https?:\/\/|#)[^\n)]*\)/gi,path)
      .replace(/(?:^|[\s（(])(?!(?:\/(?:Users|home|Volumes|mnt|srv|tmp|opt|private|data|Library|storage|root|var|Applications|Desktop|Documents|Downloads|media|workspace)\/))(?:\/[^\s/，。：；()|]+){2,}[^\s，。；）)]*/gm,' '+path)
      .replace(link,raw=>{
        const tail=raw.match(/[).,;]+$/)?.[0]||'';
        const core=raw.slice(0,raw.length-tail.length);
        return (terms.some(t=>decode(core).includes(t))?removed:publicLink(core))+tail;
      })
      .replace(localPaths,path).replace(/(?:\b(?:localhost|127\.0\.0\.1|0\.0\.0\.0)(?::\d+)?\/)[^\s,，。；）)]+/g,path).replace(/(?:obsidian|zotero|codex|smb|vscode):\/\/[^\s，。；）)]+/gi,path)
      .replace(named,'姓名'+removed).replace(identifiers,removed).replace(addresses,removed)
      .replace(/\b[\w.%+-]+@[\w.-]+\.[a-z]{2,}\b/gi,removed)
      .replace(/(?<!\d)(?:\+?86[- ]?)?1[3-9]\d[- ]?\d{4}[- ]?\d{4}(?!\d)|(?<!\d)\d{17}[\dXx](?!\d)|(?<!\d)0\d{2,3}[- ]\d{7,8}(?!\d)/g,removed)
      .replace(/(?:\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}日?\s*(?:出生|生于)|(?:出生于|生于)\s*\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}日?)/g,removed)
      .replace(/(?:[a-z0-9]{8}-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{12})/gi,removed);
    for(const t of terms)s=s.replaceAll(t,removed);
    return s.replace(/(?:〔已遮盖〕\s*){2,}/g,removed+' ').trim();
  };
}
