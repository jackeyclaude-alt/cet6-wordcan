# 词间 Implementation Plan

**Goal:** 用真实六级词表完成选词、回忆/听写、订正、复测和本地持久化的学习闭环。

**Architecture:** 无后端静态 Web App，使用 ES modules 和浏览器语音合成。词表预先离线提取为 JSON；原始条目保持不变，用户修正存为本地覆盖。学习状态、训练恢复、备份使用版本化 JSON。

**Tech Stack:** HTML / CSS / JavaScript, Node built-in test runner, Python PDF extraction.

**Spec:** 用户已认可本对话上一轮完整提示词并授权实施；无需重复审批。

## Constraints
- 原 PDF 不修改；保留编号、原文、页码、源考频与重复单词。
- 无注册、无云端学习记录；默认私有部署，仅资源文件上线。
- 音频使用设备英语语音；不保证离线；错误不计学习错误。
- 三种模式各自记录，提示答对不计独立正确，同日复测不提前推进间隔。
- 使用浅灰纸面、深蓝文字、电光蓝主操作和青柠细节点缀，突出学习而非营销。

## Files and tasks
- [x] 1. `dist/data/words.json`, `scripts/import_words.py`, `docs/import-report.md`: 提取全部条目并核查编号、字段、异常。资产任务在 checkout 外进行，由主代理整合。
- [x] 2. `tests/core.test.mjs` → `dist/core.js`: 先验证失败，再实现范围解析、严格判分、复习时间、会话复测队列、备份校验。独立 literal 期望验证21—40=20词、错拼失败、提示不算正确、刷新序列化可恢复。
- [x] 3. `dist/index.html`, `dist/styles.css`, `dist/app.js`, `dist/speech.js`: 今日学习、词库、训练、结果、错词和设置。选词预览、多区间、手选、三种学习模式、练习/测验、纠错与恢复、导入导出。
- [x] 4. `scripts/serve.mjs`, `README.md`: 稳定本地预览和运行说明。
- [x] 5. 浏览器验证桌面/手机主流程、无提示拼写、范围、订正、刷新和异常；Node 测试通过，核对无横向溢出。
- [ ] 6. 保存经验证的确切源代码并私有部署，验证部署终态，再交付使用链接。

## Behavior contracts
`parseRange(text,max)` returns unique sorted original IDs or throws for malformed/out-of-bound inputs.
`grade(word,input,assisted)` returns empty/correct/assisted/wrong; explicit variants only.
`recordAttempt(state,entry,now)` preserves immutable event history and updates the relevant mode only.
`createSession(ids,config)` stores a queue and all transient input needed for reload.
`submitAttempt(state,word,input,options,now)` records initial/retest phase and bounded retry insertion.
`validateBackup(data,validIds)` validates all persisted state before replacement.

## Validation
`node --test tests/*.test.mjs`; `node --check dist/app.js`; real browser flows against `http://localhost:4173`; desktop and 390px mobile visual inspection. Speech API mechanics can be tested with controlled browser fixtures but actual audibility remains device-dependent and will be reported honestly.
