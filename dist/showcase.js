import {escapeHtml as e,icon,patchHtml,glideTo} from './ui.js';

let cleanupFns = [];
let activeCanController = null;

function prefersReducedMotion() {
  return typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

function addCleanup(fn) {
  cleanupFns.push(fn);
}

export function triggerActiveCanPortal(themeKey) {
  if (!activeCanController) return null;
  return activeCanController.triggerPortal(themeKey);
}

export function unmountShowcase() {
  activeCanController = null;
  for (const fn of cleanupFns) {
    try {
      fn();
    } catch {
      // Ignore teardown errors across detached nodes.
    }
  }
  cleanupFns = [];
}

function mountRevealSections(root) {
  const targets = [...root.querySelectorAll('[data-reveal]')];
  if (!targets.length) return;

  if (prefersReducedMotion() || typeof IntersectionObserver === 'undefined') {
    targets.forEach(el => el.classList.add('is-visible'));
    return;
  }

  const observer = new IntersectionObserver(
    entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('is-visible');
        observer.unobserve(entry.target);
      }
    },
    { threshold: 0.14, rootMargin: '0px 0px -8% 0px' }
  );

  const vh = window.innerHeight || 800;
  targets.forEach(el => {
    if (el.getBoundingClientRect().top < vh * 0.96) {
      el.classList.add('is-visible');
    } else {
      observer.observe(el);
    }
  });
  addCleanup(() => observer.disconnect());
}

function prepareTaglineTokens(el) {
  if (el.dataset.tokensPrepared === 'true') {
    return [...el.querySelectorAll('.reveal-word')];
  }
  const explicit = [...el.querySelectorAll('[data-reveal-word]')];
  if (explicit.length) {
    explicit.forEach(node => node.classList.add('reveal-word'));
    el.dataset.tokensPrepared = 'true';
    return explicit;
  }

  const raw = el.textContent ?? '';
  const hasSpaces = /\s/.test(raw.trim());
  const tokens = hasSpaces
    ? raw.trim().split(/(\s+)/)
    : [...raw.trim()];

  const frag = document.createDocumentFragment();
  const spans = [];
  for (const part of tokens) {
    if (!part) continue;
    if (/^\s+$/.test(part)) {
      frag.appendChild(document.createTextNode(part));
      continue;
    }
    const span = document.createElement('span');
    span.className = 'reveal-word';
    span.textContent = part;
    spans.push(span);
    frag.appendChild(span);
  }
  el.textContent = '';
  el.appendChild(frag);
  el.dataset.tokensPrepared = 'true';
  return spans;
}

function mountTaglineReveal(root) {
  const blocks = [...root.querySelectorAll('[data-tagline-reveal]')];
  if (!blocks.length) return;

  const prepared = blocks.map(el => ({ el, words: prepareTaglineTokens(el) }));

  if (prefersReducedMotion()) {
    prepared.forEach(({ words }) => {
      words.forEach(w => w.classList.add('is-lit'));
    });
    return;
  }

  let rafPending = false;
  const update = () => {
    rafPending = false;
    const vh = window.innerHeight || 800;
    const startY = vh * 0.88;
    const endY = vh * 0.32;

    for (const { el, words } of prepared) {
      if (!el.isConnected || !words.length) continue;
      const rect = el.getBoundingClientRect();
      const total = Math.max(1, startY - endY + rect.height * 0.35);
      const rawProgress = (startY - rect.top) / total;
      const progress = Math.max(0, Math.min(1, rawProgress));
      const litCount = Math.round(progress * words.length);
      words.forEach((word, index) => {
        word.classList.toggle('is-lit', index < litCount);
      });
    }
  };

  const onScroll = () => {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(update);
  };

  update();
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });
  addCleanup(() => {
    window.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', onScroll);
  });
}

const faceNames=['主标','配方与试玩','例句与入口'];
const shortCanLabels={dictation:'听音',meaning:'拼写',recall:'默写',review:'复习',mistakes:'错词',library:'词库',settings:'设置'};
const lineupGuide='滑动选罐，点罐进入';
const faceNotes=[
  '转动罐身，查看这个词的读音、释义和例句。',
  '查看音标、考频，试试本罐的学习方式。',
  '读完例句，即可进入对应板块。'
];

function wrapIndex(index,length){
  return (index+length)%length;
}

function canSlot(index,active,count){
  const center=Math.floor(count/2);
  return wrapIndex(index-active+center,count)-center;
}

function canDemo(can,canState={}){
  const {key,entry}=can;
  if(key==='dictation'){
    const playing=canState.audioState==='playing';
    const label=playing?'正在播放':canState.audioState==='loading'?'正在准备':'试听发音';
    return `<div class="wordcan-wave" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>
    <button type="button" class="wordcan-control" data-can-command="speak" data-showcase-speak data-explorer-speak aria-pressed="${playing}">${icon('sound')} <span>${label}</span></button>`;
  }
  if(key==='meaning'){
    const letters=[...entry.word],missing=Math.min(3,letters.length-1);
    const typo=letters.filter((_,index)=>index!==missing).join('');
    const shown=canState.diffShown===true;
    return `<p class="wordcan-spelling" data-can-typo lang="en" ${shown?'hidden':''}>${e(typo)||'（空白）'}</p>
      <p class="wordcan-spelling" data-can-diff lang="en" ${shown?'':'hidden'}>${letters.map((letter,index)=>index===missing?`<mark aria-label="漏写 ${e(letter)}">${e(letter)}</mark>`:e(letter)).join('')}</p>
      <button type="button" class="wordcan-control" data-can-command="diff" data-explorer-diff-toggle aria-pressed="${shown}">${shown?'看原始错拼':'拼写纠错'}</button>`;
  }
  if(key==='recall'){
    const revealed=canState.revealed===true;
    return `<div class="wordcan-mask ${revealed?'is-revealed':''}" data-can-mask>
    <p data-can-answer aria-hidden="${!revealed}">${e(entry.meaning)}</p></div>
    <button type="button" class="wordcan-control" data-can-command="reveal" data-explorer-reveal-toggle aria-pressed="${revealed}">${revealed?'重新遮住':'揭示释义'}</button>`;
  }
  if(key==='review')return `<p class="wordcan-intervals"><span>10m</span><span>1d</span><span>3d</span><span>7d</span><span>14d</span></p>
    <p class="wordcan-detail" data-can-field="note">${e(can.note)}</p>`;
  if(key==='mistakes'){
    const wrongCount=can.meta?.wrongCount??0;
    return `<p class="wordcan-detail" data-can-field="note">${e(can.note)}</p>
      ${wrongCount?`<button type="button" class="wordcan-control" data-can-portal data-action="review-wrong" data-value="mistakes">${icon('repeat')} 直接专攻错词 (${wrongCount})</button>`:`<p class="wordcan-intervals"><span>0 错误</span><span>状态良好</span></p>`}`;
  }
  if(key==='settings'){
    const pills=can.meta?.pills??[];
    return `<p class="wordcan-intervals">${pills.map(p=>`<span>${e(p)}</span>`).join('')}</p>
      <button type="button" class="wordcan-control" data-action="toggle-sound" data-can-stay-focus>${icon(can.meta?.soundOn?'sound':'soundOff')} ${can.meta?.soundOn?'切换静音提示':'开启庆祝音效'}</button>`;
  }
  return `<p class="wordcan-detail" data-can-field="note">${e(can.note)}</p>
    <button type="button" class="wordcan-control" data-can-command="swap" data-specimen-next>${icon('repeat')} 换一词装罐</button>`;
}

function renderCan(can,index,active,count){
  const {entry}=can;
  return `<article class="wordcan" data-can-index="${index}" data-can-theme="${can.key}" data-slot="${canSlot(index,active,count)}">
    <div class="wordcan-shadow" aria-hidden="true"></div>
    <div class="wordcan-neck" aria-hidden="true"></div>
    <div class="wordcan-lid" aria-hidden="true"><span></span></div>
    <div class="wordcan-body">
      <div class="wordcan-wrap">
        <section class="wordcan-facet wordcan-front" data-can-facet inert aria-hidden="true" aria-label="罐身正面">
          <div class="wordcan-label-top"><span>CET-6</span><span data-can-field="id">#${entry.id}</span></div>
          <div class="wordcan-type"><span class="wordcan-emblem">${icon(can.icon)}</span><strong lang="en">${can.mark}</strong><span>${can.label}</span></div>
          <div class="wordcan-printed"><strong lang="en" data-can-field="word">${e(entry.word)}</strong><span data-can-field="phonetic">${e(entry.phonetic)}</span></div>
        </section>
        <section class="wordcan-facet wordcan-formula" data-can-facet inert aria-hidden="true" aria-label="词汇配方">
          <h3>词汇配方</h3>
          <p class="wordcan-detail" data-can-field="facts">#${entry.id} · 原表考频 ${entry.frequency} 次</p>
          <p class="wordcan-mono" data-can-field="phonetic">${e(entry.phonetic)}</p>
          <div class="wordcan-hud-slot" data-can-fallback-demo>${canDemo(can)}</div>
        </section>
        <section class="wordcan-facet wordcan-context" data-can-facet inert aria-hidden="true" aria-label="双语例句">
          <h3>回到语境</h3>
          <div class="wordcan-example">
            <p data-can-field="example" lang="en">${e(entry.example)}</p>
            <p data-can-field="translation">${e(entry.translation||'这个词暂无可用的配套例句。')}</p>
          </div>
          <button type="button" class="wordcan-control" data-can-portal data-action="enter-can-module" data-value="${e(can.key)}">进入${e(can.label)} ${icon('arrow')}</button>
          ${can.key==='library'?'<button type="button" class="wordcan-control" data-action="mistakes">打开错词本</button>':''}
        </section>
      </div>
      <div class="wordcan-gloss" aria-hidden="true"></div>
    </div>
    <div class="wordcan-foot" aria-hidden="true"></div>
    <button type="button" class="wordcan-hit" data-can-command="pick" data-can-target="${index}"
      aria-label="${e(can.label+' · '+entry.word)}" aria-pressed="${index===active}"></button>
  </article>`;
}

function arrowButton(command,direction,label){
  return `<button type="button" class="wordcan-control wordcan-arrow" data-can-command="${command}" data-direction="${direction}" aria-label="${label}">${icon('arrow')}</button>`;
}

export function wordCanShowcase({cans,active}, statusMarkup=''){
  const initialCan=cans[active]??cans[0];
  return `<section class="wordcan-stage has-3d-canvas is-3d-pending" data-wordcan-stage data-stage-view="lineup" data-can-active="${e(initialCan.key)}" aria-labelledby="wordcan-title">
    ${cans.map(can=>`<div class="wordcan-light" data-can-theme="${can.key}" aria-hidden="true"></div>`).join('')}
    <p class="wordcan-watermark" data-can-watermark aria-hidden="true"></p>
    <div class="wordcan-canvas-wrap" data-can-canvas-wrap></div>
    <header class="wordcan-header">
      <div class="wordcan-reading" data-view="lineup" data-can-theme="${e(initialCan.key)}">
        <div class="wordcan-reading-mode"><span data-reading-label>${e(initialCan.label)}</span><span lang="en" data-reading-mark>${e(initialCan.mark)}</span></div>
        <div class="wordcan-reading-title">
          <h1 id="wordcan-title" lang="en">${e(initialCan.entry.word)}</h1>
          <button type="button" class="wordcan-listen" data-can-command="speak" aria-label="听 ${e(initialCan.entry.word)} 的发音">${icon('sound')}</button>
        </div>
        <div class="wordcan-reading-gloss">
          <span lang="en" data-reading-phonetic>${e(initialCan.entry.phonetic)}</span>
          <button type="button" data-can-command="reveal" data-reading-reveal aria-expanded="false" aria-controls="wordcan-gloss" hidden>看释义</button>
          <span id="wordcan-gloss"${initialCan.key==='recall'?' hidden':''}>${e(initialCan.entry.meaning)}</span>
        </div>
      </div>
      <div class="wordcan-gesture"><span data-can-guide>${lineupGuide}</span><span class="wordcan-key-guide" data-can-key-guide>← → 选罐 · 回车进入</span></div>
    </header>
    <div class="wordcan-rotate-controls" data-can-only-focus data-can-face-nav role="group" aria-label="旋转罐身" hidden>
      ${arrowButton('turn',-1,'上一切面')}
      ${faceNames.map((label,index)=>`<button type="button" class="wordcan-control wordcan-turn" data-can-command="face" data-can-target="${index}" aria-pressed="${index===0}"><span>0${index+1}</span> ${label}</button>`).join('')}
      ${arrowButton('turn',1,'下一切面')}
    </div>
    <div class="wordcan-scene" data-can-scene>
      <div class="wordcan-gallery" aria-label="六级全功能词罐陈列">
        ${cans.map((can,index)=>renderCan(can,index,active,cans.length)).join('')}
      </div>
    </div>
    <div class="wordcan-lineup-controls" data-can-only-lineup>
      <div class="wordcan-lineup-actions">
        <button type="button" class="wordcan-control wordcan-primary wordcan-enter-btn" data-can-portal data-can-lineup-action data-action="enter-can-module" data-value="${e(initialCan.key)}"><span>进入${e(initialCan.label)}</span> ${icon('arrow')}</button>
        <button type="button" class="wordcan-control wordcan-inspect-btn" data-can-command="open" data-specimen-flip>查看罐身</button>
      </div>
      <div class="wordcan-picker" role="group" aria-label="选择功能词罐">
        ${arrowButton('step',-1,'上一只词罐')}
        <div class="wordcan-tags">
          <span class="nav-glider" data-live aria-hidden="true"></span>
          ${cans.map((can,index)=>`<button type="button" class="wordcan-control wordcan-tag" data-can-command="select" data-can-theme="${can.key}" data-can-target="${index}" data-explorer-mode="${can.key}" aria-label="${e(can.label+' '+can.entry.word)}" aria-pressed="${index===active}"><span class="tag-full">${can.label}</span><span class="tag-short" aria-hidden="true">${shortCanLabels[can.key]??can.label}</span><strong lang="en" data-can-tag-word>${e(can.entry.word)}</strong></button>`).join('')}
        </div>
        ${arrowButton('step',1,'下一只词罐')}
      </div>
    </div>
      <div class="wordcan-focus-copy" data-can-only-focus hidden>
        <button type="button" class="wordcan-control wordcan-back" data-can-command="back">${icon('arrow')} 返回 ${cans.length} 罐阵列</button>
        <p class="wordcan-focus-label" data-can-focus-label></p>
        <h3 lang="en" data-can-focus-word></h3>
        <p class="wordcan-focus-facts" data-can-focus-facts></p>
        <p data-can-focus-summary></p>
        <div class="wordcan-focus-cta-row">
          <button type="button" class="wordcan-control wordcan-primary wordcan-enter-btn" data-can-portal data-can-focus-action data-action="enter-can-module"><span></span> ${icon('arrow')}</button>
          <button type="button" class="wordcan-control wordcan-inspect-btn" data-action="practice-setup" data-can-scope-btn hidden>调整练词范围</button>
        </div>
      </div>
      <aside class="wordcan-side-note" data-can-only-focus hidden>
        <p class="wordcan-mono" data-can-face-counter></p>
        <h3 data-can-face-name></h3>
        <p data-can-face-note></p>
        <div class="wordcan-hud-card" data-can-hud-card></div>
      </aside>
    <p class="wordcan-announcer" data-can-announcer role="status"></p>
    ${statusMarkup}
  </section>`;
}

const EASE='cubic-bezier(.22,1,.36,1)';
let engineModule;

export function mountWordCanShowcase(root,options={}){
  if(typeof window==='undefined'||!options.studio)return;
  const stage=root?.querySelector('[data-wordcan-stage]');
  if(!stage)return;

  const {cans,deck}=options.studio;
  const nodes=[...stage.querySelectorAll('[data-can-index]')];
  const tags=[...stage.querySelectorAll('.wordcan-tag')];
  const tagPill=stage.querySelector('.wordcan-tags .nav-glider');
  const faceButtons=[...stage.querySelectorAll('.wordcan-turn')];
  const focusPanels=[...stage.querySelectorAll('[data-can-only-focus]')];
  const lineupPanels=[...stage.querySelectorAll('[data-can-only-lineup]')];
  const lineupAction=stage.querySelector('[data-can-lineup-action]');
  const primary=stage.querySelector('[data-can-focus-action]');
  const scopeBtn=stage.querySelector('[data-can-scope-btn]');
  const hudCard=stage.querySelector('[data-can-hud-card]');
  const canvasWrap=stage.querySelector('[data-can-canvas-wrap]');
  const announcement=stage.querySelector('[data-can-announcer]');
  const reading=stage.querySelector('.wordcan-reading');
  const title=reading.querySelector('h1');
  const listen=reading.querySelector('.wordcan-listen');
  const gloss=reading.querySelector('#wordcan-gloss');
  const reveal=reading.querySelector('[data-reading-reveal]');
  const setText=(selector,text)=>{stage.querySelector(selector).textContent=text;};
  const isCompact=()=>window.matchMedia('(max-width: 680px)').matches;
  const canStates=cans.map(()=>({audioState:'idle',diffShown:false,revealed:false}));

  let active=options.studio.active,focused=false;
  let facet=0,facetTurn=0,deckIndex=0,frame=0,speechCanIndex=-1;
  let engine3d=null,handle3d=null,destroyed=false,mounted=false;
  let wrapFrame=0,drag=null,skipClick=false,pendingEnter=0;

  /* ---- Entrances and exits ----
     A panel that leaves is lifted out of the grid where it stands. The next view gets its final layout at once and the
     old panel fades above it, so nothing jumps when it is finally hidden. Changing one's mind halfway plays the same
     animation backwards from wherever it is.
     Panels fade piece by piece, never as a whole: a glass button cannot blur the canvas while an ancestor is fading. */
  const exits=new Map();
  const isPiece=el=>el.matches('.wordcan-control,.wordcan-side-note,.wordcan-tags')||!el.querySelector('.wordcan-control');
  const pieces=el=>isPiece(el)?[el]:[...el.children].flatMap(pieces);
  function unpin(el){
    el.removeAttribute('style');
    el.inert=false;
  }
  function leavePanel(el,box){
    if(el.hidden)return;
    if(prefersReducedMotion()){el.hidden=true;return;}
    const origin=stage.getBoundingClientRect();
    Object.assign(el.style,{position:'absolute',gridArea:'auto',margin:0,left:`${box.left-origin.left}px`,top:`${box.top-origin.top}px`,
      width:`${box.width}px`,height:`${box.height}px`});
    el.inert=true;
    const running=exits.get(el);
    if(running){
      running.forEach(motion=>{if(motion.playbackRate<0)motion.reverse();});
      return;
    }
    // Only the end is given, so a panel that is still arriving leaves from where it is.
    const exit=pieces(el).map(piece=>piece.animate([{opacity:0,transform:'translate3d(0,12px,0)'}],
      {duration:240,easing:'cubic-bezier(.4,0,.6,1)',fill:'forwards'}));
    exits.set(el,exit);
    exit[0].onfinish=()=>{
      exits.delete(el);
      el.hidden=exit[0].playbackRate>0;
      unpin(el);
      exit.forEach(motion=>motion.cancel());
    };
  }
  function enterPanel(el){
    const running=exits.get(el);
    unpin(el);
    if(running){
      running.forEach(motion=>{if(motion.playbackRate>0)motion.reverse();});
      return;
    }
    if(!el.hidden)return;
    el.hidden=false;
    if(prefersReducedMotion())return;
    pieces(el).forEach((piece,index)=>piece.animate([{opacity:0,transform:'translate3d(0,14px,0)'},{opacity:1,transform:'none'}],
      {duration:520,delay:index*40,easing:EASE,fill:'backwards'}));
  }
  function swapView(){
    const leaving=focused?lineupPanels:focusPanels;
    const boxes=leaving.map(el=>el.getBoundingClientRect());
    const before=canvasWrap.getBoundingClientRect();
    stage.dataset.stageView=focused?'focus':'lineup';
    (focused?focusPanels:lineupPanels).forEach(enterPanel);
    leaving.forEach((el,index)=>leavePanel(el,boxes[index]));
    // On phones the canvas changes height with the view. A can's size follows that height, so starting from the old
    // height and easing into the new one hides the jump.
    const after=canvasWrap.getBoundingClientRect();
    const scale=before.height/after.height,shift=before.top+before.height/2-after.top-after.height/2;
    if(!prefersReducedMotion()&&after.height&&(Math.abs(scale-1)>.01||Math.abs(shift)>1)){
      canvasWrap.animate([{transform:`translate3d(0,${shift}px,0) scale(${scale})`},{transform:'none'}],{duration:460,easing:EASE});
    }
  }

  /* The headline never blinks: a copy of the old one drifts out while the real node, which already holds the new text,
     drifts in from the other side. Assistive technology only ever meets the real node. */
  let echo=null,subject='';
  function crossfadeReading(direction){
    const opacity=getComputedStyle(reading).opacity; // a quick second switch carries on from what is visible now
    echo?.remove();
    const old=echo=reading.cloneNode(true);
    old.querySelectorAll('[id]').forEach(el=>el.removeAttribute('id'));
    old.classList.add('is-echo');
    old.setAttribute('aria-hidden','true');
    old.inert=true;
    Object.assign(old.style,{left:`${reading.offsetLeft}px`,top:`${reading.offsetTop}px`,width:`${reading.offsetWidth}px`});
    reading.parentElement.append(old);
    const haze=isCompact()?{}:{filter:'blur(9px)'},clear=isCompact()?{}:{filter:'blur(0)'};
    old.animate([{opacity,transform:'none',...clear},{opacity:0,transform:`translate3d(${-16*direction}px,0,0)`,...haze}],
      {duration:210,easing:'ease-in',fill:'forwards'}).onfinish=()=>old.remove();
    reading.getAnimations().forEach(motion=>motion.cancel());
    reading.animate([{opacity:0,transform:`translate3d(${18*direction}px,0,0)`,...haze},{opacity:1,transform:'none',...clear}],
      {duration:400,delay:70,easing:EASE,fill:'backwards'});
  }

  // Text beside the focused can: new copy eases in, unchanged copy stays still.
  function refresh(selector,text,eased){
    const el=stage.querySelector(selector);
    if(el.textContent===text)return;
    el.textContent=text;
    if(eased&&!prefersReducedMotion())el.animate([{opacity:0,transform:'translate3d(0,7px,0)'},{opacity:1,transform:'none'}],{duration:300,easing:EASE});
  }

  function renderHud(){
    const st=canStates[active],markup=canDemo(cans[active],st);
    listen.dataset.audioState=st.audioState;
    hudCard.dataset.audioState=st.audioState;
    patchHtml(hudCard,markup);
    if(!engine3d)patchHtml(nodes[active].querySelector('[data-can-fallback-demo]'),markup);
  }

  function stopAudio(){
    if(speechCanIndex===-1)return;
    const prevIdx=speechCanIndex;
    canStates[prevIdx].audioState='idle';
    delete nodes[prevIdx].dataset.audioState;
    speechCanIndex=-1;
    engine3d?.updateCanData(prevIdx,cans[prevIdx],canStates[prevIdx]);
    if(prevIdx===active)renderHud();
    options.onStopSpeech?.();
  }

  function updateEntry(index,can){
    cans[index]=can;
    const {entry}=can;
    const fields={id:`#${entry.id}`,word:entry.word,phonetic:entry.phonetic,
      facts:`#${entry.id} · 原表考频 ${entry.frequency} 次`,note:can.note,example:entry.example,
      translation:entry.translation||'这个词暂无可用的配套例句。'};
    for(const field of nodes[index].querySelectorAll('[data-can-field]')){
      field.textContent=fields[field.dataset.canField]??'';
    }
    tags[index].querySelector('[data-can-tag-word]').textContent=entry.word;
    engine3d?.updateCanData(index,can,canStates[index]);
    if(index===active)renderHud();
  }

  function sync(direction=0){
    const can=cans[active],entry=can.entry;
    const wasFocused=stage.dataset.stageView==='focus',stays=focused&&wasFocused;
    const nextSubject=`${focused}|${can.key}|${entry.id}|${entry.word}`;
    if(mounted&&subject!==nextSubject&&!prefersReducedMotion())crossfadeReading(direction);
    subject=nextSubject;
    if(focused!==wasFocused)swapView();
    stage.dataset.canActive=can.key;
    stage.style.setProperty('--facet',facet);
    stage.style.setProperty('--facet-turn',facetTurn);

    reading.dataset.canTheme=can.key;
    reading.dataset.view=focused?'focus':'lineup';
    reading.querySelector('[data-reading-label]').textContent=can.label;
    reading.querySelector('[data-reading-mark]').textContent=can.mark;
    title.textContent=focused?'罐身预览':entry.word;
    title.lang=focused?'zh-CN':'en';
    reading.querySelector('[data-reading-phonetic]').textContent=entry.phonetic;
    listen.setAttribute('aria-label',`听 ${entry.word} 的发音`);
    gloss.textContent=entry.meaning;
    gloss.hidden=can.key==='recall'&&!canStates[active].revealed;
    reveal.hidden=can.key!=='recall';
    reveal.textContent=gloss.hidden?'看释义':'收起释义';
    reveal.setAttribute('aria-expanded',String(!gloss.hidden));
    setText('[data-can-guide]',focused?'横拖旋转罐身':lineupGuide);
    setText('[data-can-key-guide]',focused?'Esc 返回罐阵':'← → 选罐 · 回车进入');

    nodes.forEach((node,index)=>{
      const slot=canSlot(index,active,cans.length);
      const selected=index===active,hideCan=focused?!selected:Math.abs(slot)>2;
      if(!engine3d&&Math.abs(slot-Number(node.dataset.slot))>Math.floor(cans.length/2)){
        node.toggleAttribute('data-wrapping',true);
      }
      node.dataset.slot=slot;
      node.inert=hideCan;
      node.setAttribute('aria-hidden',String(hideCan));
      const hit=node.querySelector('.wordcan-hit');
      hit.hidden=focused;
      hit.setAttribute('aria-pressed',String(selected));
      const label=`${cans[index].label} · ${cans[index].entry.word}`;
      hit.setAttribute('aria-label',`进入${label}`);
      node.querySelectorAll('[data-can-facet]').forEach((face,faceIndex)=>{
        const visible=focused&&selected&&faceIndex===facet;
        face.inert=!visible;
        face.setAttribute('aria-hidden',String(!visible));
        face.classList.toggle('is-current',faceIndex===facet&&selected||!focused&&faceIndex===0);
      });
      tags[index].setAttribute('aria-pressed',String(selected));
      tags[index].setAttribute('aria-label',`选择${label}`);
    });
    if(!engine3d&&nodes.some(node=>node.hasAttribute('data-wrapping'))){
      cancelAnimationFrame(wrapFrame);
      wrapFrame=requestAnimationFrame(()=>{
        wrapFrame=requestAnimationFrame(()=>nodes.forEach(node=>node.removeAttribute('data-wrapping')));
      });
    }
    faceButtons.forEach((btn,index)=>btn.setAttribute('aria-pressed',String(index===facet)));
    lineupAction.dataset.value=primary.dataset.value=can.key;
    lineupAction.querySelector('span').textContent='进入'+can.label;
    if(focused||!mounted){
      // While these panels fade out they keep the words the reader was looking at.
      setText('[data-can-watermark]',entry.word.toUpperCase());
      refresh('[data-can-focus-label]',can.label,stays);
      refresh('[data-can-focus-word]',entry.word,stays);
      refresh('[data-can-focus-facts]',`${entry.phonetic} · #${entry.id} · 考频 ${entry.frequency} 次`,stays);
      refresh('[data-can-focus-summary]',can.summary,stays);
      refresh('[data-can-face-counter]',`0${facet+1} / 03`,stays);
      refresh('[data-can-face-name]',faceNames[facet],stays);
      refresh('[data-can-face-note]',faceNotes[facet],stays);
      primary.querySelector('span').textContent='进入'+can.label;
      scopeBtn.hidden=!['dictation','meaning','recall'].includes(can.key);
      scopeBtn.dataset.value=can.key;
    }
    options.onSelectCan?.(can.key);
    renderHud();
    glideTo(tagPill,tags[active],{animate:mounted});
    engine3d?.setState({active,focused,facet});
  }

  function cancelPendingEnter(){
    clearTimeout(pendingEnter);
    pendingEnter=0;
  }

  function select(next){
    cancelPendingEnter();
    stopAudio();
    const previous=active;
    active=wrapIndex(next,cans.length);
    facetTurn-=canSlot(facet,0,faceNames.length);
    facet=0;
    sync(Math.sign(canSlot(active,previous,cans.length)));
    announcement.textContent=`已选${cans[active].label}，${cans[active].entry.word}`;
  }

  function pick(index,target,point){
    const needsCentering=index!==active;
    if(needsCentering)select(index);
    else cancelPendingEnter();
    if(!needsCentering||prefersReducedMotion()){
      options.onEnter?.(cans[index].key,target,point);
      return;
    }
    pendingEnter=setTimeout(()=>{
      pendingEnter=0;
      options.onEnter?.(cans[index].key,target,point);
    },240);
  }

  function showFace(next){
    stopAudio();
    turnTo(next);
    sync();
    announcement.textContent=faceNames[facet];
  }

  function turnTo(next){
    const wrapped=wrapIndex(next,faceNames.length);
    facetTurn+=canSlot(wrapped,facet,faceNames.length);
    facet=wrapped;
  }

  function speakCan(){
    stopAudio();
    const idx=active,node=nodes[idx],entry=cans[idx].entry;
    if(focused&&facet!==1)showFace(1);
    speechCanIndex=idx;
    options.onSpeak?.(entry.word,entry.audio||null,status=>{
      if(speechCanIndex!==idx)return;
      canStates[idx].audioState=(status==='ended'||status==='error')?'idle':status;
      node.dataset.audioState=canStates[idx].audioState;
      engine3d?.updateCanData(idx,cans[idx],canStates[idx]);
      if(idx===active)renderHud();
      if(status==='ended'||status==='error')speechCanIndex=-1;
    });
  }

  function setFocus(next){
    cancelPendingEnter();
    cancelGesture();
    focused=next;
    resetParallax();
    showFace(0);
    if(focused&&isCompact())stage.scrollIntoView({block:'start'});
    const target=focused?faceButtons[0]:(stage.classList.contains('has-3d-canvas')?tags[active]:nodes[active].querySelector('.wordcan-hit'));
    target?.focus({preventScroll:true});
  }

  function onClick(ev){
    const btn=ev.target.closest('[data-can-command]');
    if(!btn)return;
    const target=Number(btn.dataset.canTarget);
    const direction=Number(btn.dataset.direction);
    switch(btn.dataset.canCommand){
      case 'pick':
        if(!skipClick||!ev.detail)pick(target,btn,ev.detail?{x:ev.clientX,y:ev.clientY}:null);
        break;
      case 'select': select(target); break;
      case 'step': select(active+direction); break;
      case 'open': setFocus(true); break;
      case 'back': setFocus(false); break;
      case 'face': showFace(target); break;
      case 'turn': showFace(facet+direction); break;
      case 'speak': speakCan(); break;
      case 'diff': {
        canStates[active].diffShown=!canStates[active].diffShown;
        const pressed=canStates[active].diffShown;
        if(focused)turnTo(1);
        sync();
        engine3d?.updateCanData(active,cans[active],canStates[active]);
        announcement.textContent=pressed?'已标出漏写的字母':'显示原始错拼';
        break;
      }
      case 'reveal': {
        canStates[active].revealed=!canStates[active].revealed;
        const pressed=canStates[active].revealed;
        if(focused)turnTo(1);
        sync();
        engine3d?.updateCanData(active,cans[active],canStates[active]);
        announcement.textContent=pressed?cans[active].entry.meaning:'已遮住释义';
        break;
      }
      case 'swap':
        deckIndex=wrapIndex(deckIndex+1,deck.length);
        updateEntry(active,{...cans[active],entry:deck[deckIndex]});
        engine3d?.pulseSpin(active);
        sync();
        announcement.textContent=`已换为 ${cans[active].entry.word}`;
        speakCan();
        break;
    }
  }

  function onKey(ev){
    if(ev.altKey||ev.ctrlKey||ev.metaKey||ev.shiftKey)return;
    if(ev.key==='Escape'&&(focused||pendingEnter)){
      ev.preventDefault();
      if(focused)setFocus(false);
      else cancelPendingEnter();
      return;
    }
    const outside=!stage.contains(ev.target);
    if(ev.key==='Enter'&&!focused&&(outside||ev.target===tags[active])){
      ev.preventDefault();
      if(!ev.repeat)pick(active,tags[active],null);
      return;
    }
    if(ev.key!=='ArrowLeft'&&ev.key!=='ArrowRight')return;
    ev.preventDefault();
    const direction=ev.key==='ArrowLeft'?-1:1;
    if(outside&&focused||ev.target.closest('[data-can-face-nav]')){
      showFace(facet+direction);
      faceButtons[facet].focus({preventScroll:true});
    }else{
      select(active+direction);
      if(!focused)tags[active].focus({preventScroll:true});
      else stage.querySelector('[data-can-command="back"]').focus({preventScroll:true});
    }
  }

  // The hints on the stage promise these keys, so they also work while nothing has the focus: on arrival, or after
  // the mouse has dragged a can.
  function onIdleKey(ev){
    const idle=ev.target===document.body||ev.target.id==='main-content';
    if(idle&&!ev.defaultPrevented&&!stage.closest('[inert]')&&!document.querySelector('dialog[open],.wordcan-portal-veil'))onKey(ev);
  }

  const scene=stage.querySelector('[data-can-scene]');
  function resetParallax(){
    cancelAnimationFrame(frame);
    frame=0;
    stage.style.removeProperty('--can-parallax');
  }
  function onPointer(ev){
    if(drag||focused||engine3d||ev.pointerType==='touch'||prefersReducedMotion()||isCompact())return;
    const rect=scene.getBoundingClientRect();
    const shift=Math.max(-10,Math.min(10,((ev.clientX-rect.left)/rect.width-.5)*20));
    cancelAnimationFrame(frame);
    frame=requestAnimationFrame(()=>stage.style.setProperty('--can-parallax',shift+'px'));
  }

  // ---- Moving the row ----
  // One can of travel in pixels. The 3D stage reports its real spacing, so the row stays under the finger.
  const stride=()=>engine3d?.stride()??Math.max(100,Math.min(205,stage.clientWidth*.21));
  const reach=()=>engine3d?3:1;
  const limit=(value,most)=>Math.max(-most,Math.min(most,value));
  function followRow(offset){
    if(engine3d)engine3d.setLineupOffset(offset);
    else stage.style.setProperty('--lineup-drag',(-limit(offset,1)*stride())+'px');
  }
  function releaseRow(){
    stage.style.removeProperty('--lineup-drag');
    engine3d?.releaseLineup();
  }

  // Let vertical touch movement scroll. Capture only after a horizontal gesture wins.
  const listeners=new AbortController();
  const {signal}=listeners;
  function startGesture(ev){
    if(!ev.isPrimary||ev.button!==0)return;
    cancelPendingEnter();
    skipClick=false;
    const surface=ev.target.closest('[data-can-canvas-wrap],[data-can-scene]');
    if(!surface||drag||(focused&&engine3d)||ev.target.closest('button:not(.wordcan-hit)'))return;
    drag={id:ev.pointerId,x:ev.clientX,y:ev.clientY,at:ev.clientX,stamp:ev.timeStamp,speed:0,stride:stride(),surface,locked:false};
  }
  function moveGesture(ev){
    if(!drag||ev.pointerId!==drag.id)return;
    const dx=ev.clientX-drag.x,dy=ev.clientY-drag.y,gap=ev.timeStamp-drag.stamp;
    if(gap>0){
      drag.speed+=((ev.clientX-drag.at)/gap-drag.speed)*Math.min(1,gap/36);
      drag.at=ev.clientX;
      drag.stamp=ev.timeStamp;
    }
    if(!drag.locked){
      if(Math.max(Math.abs(dx),Math.abs(dy))<8)return;
      if(Math.abs(dx)<Math.abs(dy)*1.2){cancelGesture();return;}
      drag.locked=true;
      skipClick=true;
      drag.surface.setPointerCapture(ev.pointerId);
      stage.toggleAttribute('data-dragging',true);
      resetParallax();
    }
    if(focused)stage.style.setProperty('--facet-turn',facetTurn+limit(-dx/drag.stride,1));
    else followRow(-dx/drag.stride);
  }
  function cancelGesture(){
    if(!drag)return;
    if(drag.surface.hasPointerCapture(drag.id))drag.surface.releasePointerCapture(drag.id);
    drag=null;
    stage.removeAttribute('data-dragging');
    stage.style.setProperty('--facet-turn',facetTurn);
    releaseRow();
  }
  function endGesture(ev){
    if(!drag||ev.pointerId!==drag.id)return;
    // Where would the row coast to? A finger that rested before lifting adds no speed.
    const coast=ev.timeStamp-drag.stamp<80?drag.speed*140:0;
    const travel=-(ev.clientX-drag.x+coast)/drag.stride;
    const steps=ev.type==='pointerup'&&drag.locked
      ?limit(Math.round(travel)||(Math.abs(travel)>.3?Math.sign(travel):0),reach()):0;
    cancelGesture();
    if(!steps)return;
    if(focused)showFace(facet+steps);
    else select(active+steps);
  }

  /* Trackpads send small deltas and then a long, fading momentum tail. The row follows the fingers, one swipe moves one
     can, and the tail is ignored until the fingers push again: a pause, a new surge, a change of direction, or simply
     not slowing down for a quarter of a second. */
  const wheel={sum:0,locked:false,direction:0,floor:0,start:0,since:0,last:0,idle:0};
  function restWheel(){
    clearTimeout(wheel.idle);
    wheel.sum=0;
  }
  function onWheel(ev){
    if(focused||drag||ev.ctrlKey)return;
    const dx=ev.deltaMode===1?ev.deltaX*32:ev.deltaX,size=Math.abs(dx);
    if(size<=Math.abs(ev.deltaY)*1.35)return;
    ev.preventDefault();
    const now=ev.timeStamp,paused=now-wheel.last>140;
    wheel.last=now;
    if(wheel.locked){
      const pushedAgain=paused||Math.sign(dx)!==wheel.direction||size>wheel.floor*1.8+6||(now-wheel.since>260&&size>wheel.start*.75);
      wheel.floor=Math.min(wheel.floor,size);
      if(!pushedAgain)return;
      wheel.locked=false;
    }
    wheel.sum+=dx;
    clearTimeout(wheel.idle);
    const travel=wheel.sum/stride();
    if(Math.abs(travel)<.34){
      followRow(travel);
      wheel.idle=setTimeout(()=>{restWheel();releaseRow();},110);
      return;
    }
    restWheel();
    Object.assign(wheel,{locked:true,direction:Math.sign(dx),floor:size,start:size,since:now});
    releaseRow();
    select(active+wheel.direction);
  }

  function reviewChanged(){
    const index=cans.findIndex(can=>can.key==='review'),old=cans[index],next=options.readReview?.();
    if(!old||!next||next.entry.id===old.entry.id&&next.entry.word===old.entry.word&&next.note===old.note)return;
    updateEntry(index,next);
    sync();
  }
  function soundChanged(ev){
    const index=cans.findIndex(can=>can.key==='settings');
    cans[index]={...cans[index],meta:{...cans[index].meta,soundOn:ev.detail}};
    if(index===active)renderHud();
  }

  stage.addEventListener('pointerdown',startGesture,{passive:true,signal});
  window.addEventListener('pointermove',moveGesture,{passive:true,signal});
  window.addEventListener('pointerup',endGesture,{passive:true,signal});
  window.addEventListener('pointercancel',endGesture,{passive:true,signal});
  window.addEventListener('blur',()=>{
    cancelPendingEnter();
    cancelGesture();
  },{signal});
  stage.addEventListener('click',ev=>{
    if(skipClick&&ev.detail>0&&ev.target.closest('[data-can-scene],[data-can-canvas-wrap]')){
      ev.preventDefault();
      ev.stopPropagation();
      skipClick=false;
    }
  },{capture:true,signal});
  stage.addEventListener('click',onClick,{signal});
  stage.addEventListener('keydown',onKey,{signal});
  document.addEventListener('keydown',onIdleKey,{signal});
  stage.addEventListener('wheel',onWheel,{passive:false,signal});
  stage.addEventListener('wordcan:review-change',reviewChanged,{signal});
  stage.addEventListener('wordcan:sound-change',soundChanged,{signal});
  scene.addEventListener('pointermove',onPointer,{passive:true,signal});
  scene.addEventListener('pointerleave',resetParallax,{signal});
  sync();
  mounted=true;
  const tagSizes=typeof ResizeObserver==='undefined'?null:new ResizeObserver(()=>glideTo(tagPill,tags[active],{animate:false}));
  tagSizes?.observe(tagPill.parentElement);

  activeCanController={
    // Opens the can. Returns a function that locates its mouth on screen, or null when there is no 3D can to open.
    triggerPortal(themeKey){
      cancelPendingEnter();
      cancelGesture();
      const idx=themeKey?cans.findIndex(c=>c.key===themeKey):-1;
      const chosen=idx!==-1?idx:active;
      if(chosen!==active)select(chosen);
      stage.classList.add('is-portal-charging');
      if(!engine3d)return null;
      const engine=engine3d;
      engine.enterPortal(chosen);
      return ()=>engine.mouthPoint();
    }
  };

  /* The 3D stage. Until its first frame there is only light; CSS cans take over if WebGL is missing or very slow.
     A parked engine is back within this very task, so returning to the home view shows no gap at all. */
  const showCssCans=()=>stage.classList.remove('has-3d-canvas','is-3d-pending');
  const patience=setTimeout(showCssCans,5000);
  async function start3d(){
    const {createWordCan3D,hasParkedEngine}=await (engineModule??=import('./wordcan-3d.js'));
    // Building the engine keeps the main thread busy, so a running page transition goes first.
    if(!hasParkedEngine())await options.settled;
    if(destroyed)return false;
    handle3d=createWordCan3D({
      container:canvasWrap,
      cans:[...cans],
      initialActive:active,
      curtain:options.curtain,
      onCanClick:(clicked,point)=>{
        if(focused||skipClick)return;
        pick(clicked,canvasWrap,point);
      },
      onFacetSettled:showFace
    });
    return handle3d?.ready;
  }
  start3d().catch(error=>{
    engineModule=undefined;
    console.warn('3D 展台不可用，已改用 CSS 词罐。',error);
  }).then(shown=>{
    clearTimeout(patience);
    options.onStageReady?.();
    if(destroyed)return;
    if(!shown){showCssCans();return;}
    engine3d=handle3d;
    stage.classList.add('has-3d-canvas');
    stage.classList.remove('is-3d-pending');
    stage.querySelectorAll('[data-can-fallback-demo]').forEach(el=>el.replaceChildren());
    // Catch up with whatever happened while the engine was getting ready.
    cans.forEach((can,index)=>engine3d.updateCanData(index,can,canStates[index]));
    engine3d.setState({active,focused,facet});
  });

  return ()=>{
    destroyed=true;
    activeCanController=null;
    clearTimeout(patience);
    restWheel();
    cancelPendingEnter();
    cancelGesture();
    listeners.abort();
    tagSizes?.disconnect();
    cancelAnimationFrame(wrapFrame);
    resetParallax();
    stopAudio();
    engine3d=null;
    handle3d?.destroy();
  };
}

function mountBackToTop(root) {
  const btns = [...root.querySelectorAll('[data-scroll-top]')];
  if (!btns.length) return;
  const onClick = () => {
    window.scrollTo({
      top: 0,
      behavior: prefersReducedMotion() ? 'instant' : 'smooth'
    });
  };
  btns.forEach(btn => btn.addEventListener('click', onClick));
  addCleanup(() => btns.forEach(btn => btn.removeEventListener('click', onClick)));
}

/**
 * Mount interactive showcase behaviors onto the current rendered app container.
 * Safe to invoke after every render() call and safe as a no-op outside browser DOM.
 */
export function mountShowcase(options = {}) {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  unmountShowcase();

  const root = options.root instanceof Element
    ? options.root
    : document.querySelector('#app') || document.body;
  if (!root) return;

  mountRevealSections(root);
  mountTaglineReveal(root);
  const unmountWordCans=mountWordCanShowcase(root,options);
  if(unmountWordCans)addCleanup(unmountWordCans);
  mountBackToTop(root);
}
