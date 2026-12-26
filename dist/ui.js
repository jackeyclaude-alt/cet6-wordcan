export const escapeHtml = value => String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const paths={
 book:'<path d="M12 5c-3-2-6-2-9-1v15c3-1 6-1 9 1 3-2 6-2 9-1V4c-3-1-6-1-9 1Z"/><path d="M12 5v15"/>',
 home:'<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
 headphones:'<path d="M4 14v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="12" width="5" height="9" rx="2"/><rect x="16" y="12" width="5" height="9" rx="2"/>',
 pen:'<path d="m15 4 5 5M4 16 16 4a2.1 2.1 0 0 1 3 0l1 1a2.1 2.1 0 0 1 0 3L8 20l-5 1 1-5Z"/>',
 layers:'<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',
 repeat:'<path d="M3 8h14a4 4 0 0 1 4 4M17 4l4 4-4 4M21 16H7a4 4 0 0 1-4-4M7 12l-4 4 4 4"/>',
 settings:'<path d="M4 7h16M4 17h16"/><circle cx="8" cy="7" r="3" fill="currentColor"/><circle cx="16" cy="17" r="3" fill="currentColor"/>',
 check:'<path d="m5 12 4 4L19 6"/>',
 shield:'<path d="M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6l-8-3Z"/><path d="m8 12 3 3 5-6"/>',
 arrow:'<path d="M4 12h16m-6-6 6 6-6 6"/>',
 sound:'<path d="m11 4-6 5H2v6h3l6 5V4Zm4 4a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>',
 soundOff:'<path d="m11 4-6 5H2v6h3l6 5V4Zm10 5-5 6m0-6 5 6"/>',
 calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v5m10-5v5M3 11h18m-13 4h2m4 0h2"/>',
 target:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
 clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
 close:'<path d="m6 6 12 12M6 18 18 6"/>',
 download:'<path d="M12 3v12m-4-4 4 4 4-4M4 16v5h16v-5"/>',
 upload:'<path d="M12 16V4m-4 4 4-4 4 4M4 16v5h16v-5"/>',
 search:'<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>',
 info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v1"/>',
 pause:'<path d="M8 5v14m8-14v14"/>',
 chevron:'<path d="m9 5 7 7-7 7"/>',
 chart:'<path d="M4 20V4m0 16h17M8 15v-4m5 4V6m5 9v-6"/>',
 sparkles:'<path d="m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3Z"/><path d="m19 16 .9 2.1L22 19l-2.1.9L19 22l-.9-2.1L16 19l2.1-.9L19 16Z"/>',
 flame:'<path d="M12 3c.5 3.5-2.5 5.2-2.5 8a3.5 3.5 0 0 0 7 0c0-2-1-3.5-2-4.8 2.5 1.3 4.5 3.8 4.5 7A7 7 0 1 1 5 13c0-4 3-7.5 7-10Z"/>',
 trophy:'<path d="M8 21h8m-4-4v4m-5-9a5 5 0 0 0 10 0V4H7v8Z"/><path d="M7 6H4v3a3 3 0 0 0 3 3m10-6h3v3a3 3 0 0 1-3 3"/>'
};
export const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]??paths.book}</svg>`;
export const modeNames={dictation:'听音拼写',meaning:'看义拼写',recall:'词义默写'};
export const outcomeNames={correct:'独立答对',assisted:'提示后完成',wrong:'答错',skipped:'已跳过',remembered:'自评记得',uncertain:'自评模糊',forgot:'自评忘记'};
export function outcomeBadge(outcome,mode){return `<span class="status ${outcome==='correct'?'good':outcome==='wrong'||outcome==='forgot'?'bad':outcome==='assisted'||outcome==='uncertain'?'warn':'blue'}">${mode==='recall'&&outcome==='wrong'?'待巩固':outcomeNames[outcome]??''}</span>`;}
export const button=(label,action,classes='',extra='')=>`<button type="button" class="button ${classes}" data-action="${action}" ${extra}>${label}</button>`;

/* ----------------------------------------------------------------------------
   DOM patching
   render() describes a whole screen as one HTML string. patchDom() turns the live
   DOM into that description but keeps every node that still means the same thing,
   so focus, caret, scroll position and running transitions survive a re-render and
   entrance animations only play for nodes that are really new.
   ---------------------------------------------------------------------------- */
const identity=node=>node.nodeType===1
  ?`${node.nodeName}|${node.getAttribute('data-key')??node.id}|${node.classList[0]??''}`
  :`#${node.nodeType}`;

// Longest common subsequence: which old nodes can be kept, in order, for which new ones.
function pairNodes(before,after){
  const rows=before.length,cols=after.length+1,pairs=new Map();
  if(!rows||cols===1||rows*cols>90000)return pairs;
  const best=new Uint16Array((rows+1)*cols);
  for(let i=rows-1;i>=0;i--)for(let j=cols-2;j>=0;j--){
    best[i*cols+j]=before[i]===after[j]?best[(i+1)*cols+j+1]+1:Math.max(best[(i+1)*cols+j],best[i*cols+j+1]);
  }
  for(let i=0,j=0;i<rows&&j<cols-1;){
    if(before[i]===after[j])pairs.set(j++,i++);
    else if(best[(i+1)*cols+j]>=best[i*cols+j+1])i++;
    else j++;
  }
  return pairs;
}

function patchChildren(from,to){
  const live=[...from.childNodes],wanted=[...to.childNodes];
  const liveIds=live.map(identity),wantedIds=wanted.map(identity);
  // Most renders change one spot, so trim the equal head and tail before pairing the middle.
  let head=0,tail=0;
  while(head<live.length&&head<wanted.length&&liveIds[head]===wantedIds[head])head++;
  const spare=Math.min(live.length,wanted.length)-head;
  while(tail<spare&&liveIds[live.length-1-tail]===wantedIds[wanted.length-1-tail])tail++;
  const pairs=pairNodes(liveIds.slice(head,live.length-tail),wantedIds.slice(head,wanted.length-tail));
  const kept=new Set(pairs.values());
  for(let i=head;i<live.length-tail;i++)if(!kept.has(i-head))live[i].remove();
  let next=live[live.length-tail]??null;
  for(let j=wanted.length-tail-1;j>=head;j--){
    const old=live[pairs.get(j-head)+head];
    if(old)patchDom(old,wanted[j]);
    else from.insertBefore(wanted[j],next);
    next=old??wanted[j];
  }
  for(let i=0;i<head;i++)patchDom(live[i],wanted[i]);
  for(let i=1;i<=tail;i++)patchDom(live[live.length-i],wanted[wanted.length-i]);
}

export function patchDom(from,to){
  if(from.nodeType!==1){
    if(from.data!==to.data)from.data=to.data;
    return;
  }
  // data-live marks nodes that a script positions by itself, such as the sliding nav pill.
  if(from.hasAttribute('data-live'))return;
  for(const {name,value} of to.attributes)if(from.getAttribute(name)!==value)from.setAttribute(name,value);
  for(const {name} of [...from.attributes]){
    // Inline style may hold the pointer position of the glass highlight; an open <details> is the reader's choice.
    if(!to.hasAttribute(name)&&name!=='style'&&name!=='open')from.removeAttribute(name);
  }
  patchChildren(from,to);
  // Typing changes properties, not attributes, so form state needs its own comparison.
  if('checked'in from&&from.checked!==to.checked)from.checked=to.checked;
  if(/^(INPUT|SELECT|TEXTAREA)$/.test(from.nodeName)&&from.type!=='file'&&from.value!==to.value)from.value=to.value;
}

export function patchHtml(host,html){
  const next=host.cloneNode(false);
  next.innerHTML=html;
  patchChildren(host,next);
}

/* FLIP: give the pill its final box at once, then animate only a transform from the old box.
   Nothing but the compositor works during the slide, and the resting pill is never stretched. */
export function glideTo(pill,target,{animate=true}={}){
  const rail=pill.parentElement,host=rail.getBoundingClientRect(),to=target?.getBoundingClientRect();
  if(!to?.width){pill.classList.remove('is-placed');return;}
  // The stylesheet's reduced-motion rule does not reach motion started from script, so it is asked for here
  const still=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches===true;
  const from=pill.getBoundingClientRect(),slides=animate&&!still&&pill.classList.contains('is-placed')&&from.width>0;
  const x=to.left-host.left-rail.clientLeft,y=to.top-host.top-rail.clientTop;
  pill.getAnimations().forEach(motion=>motion.cancel());
  Object.assign(pill.style,{width:`${to.width}px`,height:`${to.height}px`,transform:`translate(${x}px,${y}px)`});
  pill.classList.add('is-placed');
  if(slides&&(Math.abs(from.left-to.left)>.5||Math.abs(from.top-to.top)>.5||Math.abs(from.width-to.width)>.5))pill.animate([
    {transform:`translate(${x+from.left-to.left}px,${y+from.top-to.top}px) scale(${from.width/to.width},${from.height/to.height})`},
    {transform:`translate(${x}px,${y}px)`}
  ],{duration:420,easing:'cubic-bezier(.22,1,.36,1)'});
}
