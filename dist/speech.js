let generation=0;
let currentUtterance=null;
let currentAudio=null;
let timer;
export function voices(){return ('speechSynthesis' in window)?speechSynthesis.getVoices().filter(v=>/^en(?:-|_)/i.test(v.lang)):[];}
export function stopSpeech(){
  generation++; clearTimeout(timer); currentUtterance=null;
  if(currentAudio){currentAudio.pause();currentAudio=null;}
  if('speechSynthesis' in window)speechSynthesis.cancel();
}
export function speak(text,settings,onState,audioUrl=null){
  stopSpeech();
  const token=generation;
  let usedClip=false,usedDevice=false;
  const finish=(state,message='')=>{if(token!==generation)return;clearTimeout(timer);currentUtterance=null;currentAudio=null;onState(state,message);};
  const failed=()=>finish('error','发音未能播放。请检查声音或网络后重试，也可以切换到看义拼写；本次故障不会计错。');
  const playing=()=>{if(token!==generation)return;clearTimeout(timer);onState('playing');timer=setTimeout(()=>{stopSpeech();onState('error','播放超时，请重试；这不会计入答错。');},20000);};
  const fallback=()=>{
    if(token!==generation)return;
    clearTimeout(timer);
    if(currentAudio){currentAudio.onended=null;currentAudio.onerror=null;currentAudio.onplaying=null;currentAudio.pause();currentAudio=null;}
    if(!usedClip&&audioUrl)playClip();
    else if(!usedDevice)playDevice();
    else failed();
  };
  const playClip=()=>{
    usedClip=true;
    const clip=new Audio(audioUrl);currentAudio=clip;clip.playbackRate=settings.speed;
    clip.onplaying=playing;clip.onended=()=>finish('ended');clip.onerror=fallback;
    onState('loading');timer=setTimeout(fallback,8000);
    clip.play().catch(fallback);
  };
  const playDevice=()=>{
    usedDevice=true;
    const available=voices();if(!available.length){fallback();return;}
    const utterance=new SpeechSynthesisUtterance(text);currentUtterance=utterance;
    utterance.voice=available.find(v=>v.voiceURI===settings.voice)??available.find(v=>v.lang==='en-GB')??available[0];
    utterance.lang=utterance.voice.lang;utterance.rate=settings.speed;
    utterance.onstart=playing;utterance.onend=()=>finish('ended');
    utterance.onerror=ev=>{if(!['interrupted','canceled'].includes(ev.error))fallback();};
    onState('loading');timer=setTimeout(()=>{utterance.onerror=null;speechSynthesis.cancel();fallback();},7000);
    try{speechSynthesis.resume();speechSynthesis.speak(utterance);}catch{fallback();}
  };
  if(audioUrl&&!settings.voice)playClip();else playDevice();
}
