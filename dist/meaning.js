// Deliberately conservative: known equivalent meanings, never character-distance scoring.
const pos=/\b(?:adj|adv|vt|vi|n|v|prep|pron|conj|num|art|aux|int)\s*\./gi;
const split=/[;；,，、/。\n]+|或者|或是|以及|也指/;

export function recallAid(word){
  const aid=word.recall;
  return aid?.word===word.word&&aid.sourceMeaning===word.meaning?aid:null;
}
export function meaningPhrases(text){
  return String(text).normalize('NFKC').replace(pos,';').replace(/\([^)]*\)/g,'').split(split).map(s=>s.trim()).filter(Boolean);
}
function normalize(text){
  return String(text).normalize('NFKC').toLowerCase().trim()
    .replace(/(?:的意思|的含义)$/,'').replace(/[\s\p{P}]/gu,'').replace(/(?<=.{2})的$/u,'');
}
export function referenceMeaning(word){
  const aid=recallAid(word);
  return aid?.issue?aid.aliases.join('；'):word.meaning;
}
export function validMeaningCheck(value){
  if(!value||!['correct','partial','unmatched'].includes(value.status)||!['matched','unmatched'].every(k=>Array.isArray(value[k])&&value[k].every(x=>typeof x==='string')))return false;
  if(value.source!==undefined&&!['local','ai'].includes(value.source))return false;
  if(['reason','fallback'].some(k=>value[k]!==undefined&&(typeof value[k]!=='string'||value[k].length>500)))return false;
  if(value.source==='ai')return ['correct','partial','incorrect','uncertain'].includes(value.verdict)&&typeof value.reason==='string'&&!!value.reason.trim()&&value.status===({correct:'correct',partial:'partial',incorrect:'unmatched',uncertain:'unmatched'}[value.verdict]);
  return true;
}
export function assessMeaning(word,input){
  if(!String(input).trim())return {status:'empty',matched:[],unmatched:[]};
  const aid=recallAid(word);
  const expected=[...(!aid?.issue?meaningPhrases(word.meaning):[]),...(aid?.aliases??[])];
  const accepted=new Set(expected.map(normalize).filter(Boolean));
  const matches=text=>accepted.has(normalize(text))||accepted.has(normalize(text.trim().replace(/^(?:(?:我认为|我觉得)?(?:它的)?意思是|(?:它)?是指|指的是|表示的是|就是)/,'')));
  const matched=[],unmatched=[];
  // Keep parenthetical content in user answers: ignoring it could erase a negation.
  const answers=String(input).normalize('NFKC').replace(pos,';').split(split).map(s=>s.trim()).filter(Boolean);
  for(const answer of answers){
    if(matches(answer))matched.push(answer);
    else{
      // Split conjunctions only after attempting the complete phrase (e.g. 亲和力).
      const parts=answer.split(/和|或|及/);
      if(parts.length>1&&parts.every(matches))matched.push(answer);
      else unmatched.push(answer);
    }
  }
  if(!answers.length)unmatched.push(String(input));
  return {status:matched.length?(unmatched.length?'partial':'correct'):'unmatched',matched,unmatched};
}
