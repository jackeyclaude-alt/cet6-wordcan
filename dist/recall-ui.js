import {escapeHtml as e,icon} from './ui.js';
import {recallAid,referenceMeaning} from './meaning.js';

export function recallReference(word){
  const aid=recallAid(word);
  return `<p class="meaning-reference">${e(referenceMeaning(word))}</p>${aid?.issue?`<p class="field-help source-check">词表核对：${e(aid.issue)}<br>本题按上方核对后的含义练习；原文仍保留在词库。</p>`:''}`;
}
export function memoryCard(word){
  const aid=recallAid(word);
  return `<section class="memory-card" aria-label="记忆提示"><h3>${icon('book')} 放进语境，再记一次</h3>${aid?`<p class="memory-focus">${e(aid.focus)}</p><p class="memory-example" lang="en">${e(aid.example)}</p><p class="memory-translation">${e(aid.translation)}</p><p class="field-help">把这句话想成一个具体画面，再用你自己的经历替换句中的人物或事物。</p>`:`<p class="small">把 <strong>${e(word.word)}</strong> 和“${e(referenceMeaning(word))}”放进一个你熟悉的场景，用自己的话说一遍。</p>`}<div class="memory-step"><strong>遮住 → 回忆 → 再写</strong><span>看懂例句后，遮住释义再回忆。练习中可用“隐藏答案，重写词义”检查自己。</span></div></section>`;
}
export function meaningFeedback(word,feedback){
  if(!feedback.meaningCheck)return `<p class="field-help">${feedback.outcome==='skipped'?'这次跳过了，先借助例句建立一个印象。':'这是旧版的自评记录，已按原结果保留。'}</p>`;
  const check=feedback.meaningCheck;
  if(check.source==='ai')return `<p class="small">你的输入：<strong>${e(feedback.answer)}</strong></p><p class="ai-verdict">DeepSeek 复核 · ${{correct:'含义正确',partial:'部分含义正确',incorrect:'含义有偏差',uncertain:'暂时无法确认'}[check.verdict]}</p><p class="small">${e(check.reason)}</p><p class="field-help">${feedback.hinted?'本题使用过提示，不计独立答对。':check.verdict==='uncertain'?'本题先记为待巩固，请对照参考含义与例句。':'AI 判断供学习参考，可结合词典核对。'}</p>`;
  if(check.status==='correct')return `<p class="small">你的表达“${e(feedback.answer)}”与一个常见词义相符。${feedback.hinted?'本题使用过提示，记为提示后完成。':'本题词义通过；其他含义可结合例句继续积累。'}</p>`;
  return `${check.fallback?`<p class="field-help ai-fallback">${e(check.fallback)}</p>`:''}<p class="small">你的输入：<strong>${e(feedback.answer)}</strong></p>${check.status==='partial'?`<p class="small">已匹配：${e(check.matched.join('、'))}。还需核对：${e(check.unmatched.join('、'))}。</p>`:'<p class="small">暂未确认这个表达与参考词义相符，请对照含义和例句再写一次。</p>'}<p class="field-help">近义表达库不能穷尽所有说法，未匹配不一定表示你的理解有误。本题先记为待巩固。</p>`;
}
