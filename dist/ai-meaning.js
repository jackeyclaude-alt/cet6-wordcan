import {assessMeaning,recallAid,validMeaningCheck} from './meaning.js';

export async function assessWithAI(word,input,{signal,fetchImpl=fetch,enabled=true}={}){
  signal?.throwIfAborted();
  const local={...assessMeaning(word,input),source:'local'};
  if(['correct','empty'].includes(local.status))return local;
  if(!enabled)return {...local,fallback:'AI 尚未配置，已使用本地近义词库。'};
  if(!recallAid(word))return {...local,fallback:'此词已手动修改，按你的自定义释义进行本地核对。'};
  try{
    const response=await fetchImpl('./api/assess-meaning',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:word.id,answer:input}),signal:signal?AbortSignal.any([signal,AbortSignal.timeout(18000)]):AbortSignal.timeout(18000)});
    signal?.throwIfAborted();
    const result=await response.json();
    if(!response.ok){
      const messages={not_configured:'AI 尚未配置，已使用本地近义词库。',credentials:'AI 密钥需要检查，已使用本地近义词库。',balance:'AI 账户余额不足，已使用本地近义词库。',busy:'AI 暂时繁忙，已使用本地近义词库。'};
      return {...local,fallback:messages[result.error]??'AI 未能完成复核，已使用本地近义词库。'};
    }
    if(!validMeaningCheck(result)||result.source!=='ai')throw Error('invalid assessment');
    return result;
  }catch(error){
    signal?.throwIfAborted();
    return {...local,fallback:'AI 未能完成复核，已使用本地近义词库。'};
  }
}
