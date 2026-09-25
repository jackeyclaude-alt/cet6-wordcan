# DeepSeek 词义判分

已匹配参考义或常见近义表达时直接通过；其他表述交给 DeepSeek 复核。AI 返回简短中文理由，并区分正确、部分正确、错误和无法判断。无法判断不计为掌握。例句、订正、复测规则继续沿用。

## 在本机启用

1. 打开项目根目录 `.env`，在 `DEEPSEEK_API_KEY=` 后填写自己的 Key，保存。不要把 Key 发到聊天、截图或写进 `dist/`。
2. 保留 `DEEPSEEK_MODEL=deepseek-flash`，重启 `node scripts/serve.mjs`。
3. 刷新 http://localhost:4173，选择“词义默写”。提示应变为“复杂表述由 DeepSeek 复核”。
4. 测试 flexible：输入“可以按照实际情况作出调整”，应调用 AI 并显示复核理由；输入“不灵活”应不通过。实际结果仍需结合词典核对。

`.env` 已加入 Git 忽略列表，页面和学习备份不会包含密钥。前端只提交当前词条编号和答案；服务端从原词库提取单词及已核对释义，再发送给 DeepSeek，不发送学习历史或账户资料。修改过的自定义词条暂时按自定义释义本地判断。

## 在已发布网站启用

为当前 Sites 项目设置服务端密钥 `DEEPSEEK_API_KEY`（标记为 secret），以及普通环境变量 `DEEPSEEK_MODEL=deepseek-flash`，然后发布最新 Worker 版本。本机 `.env` 不会自动上传。网站保持原来的私有访问权限；API 需要平台验证的登录身份。

发布前运行 `node scripts/build.mjs`。构建把公开资源放到 `dist/client/`，服务端代码放到 `dist/server/index.js`，不会读取或打包 `.env`。不要把整个项目目录作为静态网站根目录。

## 费用与失败处理

DeepSeek API 按用量计费，Chat 网页会员与 API 余额不是一回事。本地明确匹配不调用模型；不会自动重试收费请求。单次请求最长等待约 15 秒，未配置、余额不足或服务失败时标明原因并回退本地判分。

服务端按调用者限制每分钟 30 次并限制同一调用者并发；此限制在单个服务实例内生效，不是严格的账户预算上限。请在服务商后台管理余额与用量。暂停、换题或刷新时保留草稿，迟到的 AI 结果不会写入新题。

官方依据：[接口](https://api-docs.deepseek.com/api/create-chat-completion/)、[JSON 输出](https://api-docs.deepseek.com/guides/json_mode/)、[模型与计费](https://api-docs.deepseek.com/quick_start/pricing/)。当前默认模型使用 `deepseek-flash`，明确关闭思考模式以减少判分等待。

## 本次验证（2026-09-25）

51 项自动化测试通过，包括请求校验、密钥隔离、取消传播、并发限制、备份兼容和发布资源检查。使用真实 DeepSeek 接口测试 flexible：“可以按照实际情况作出调整”通过，“完全不能改变，也不能弯曲”判错，“灵活或者僵硬”判部分正确。页面也已验证 award 的错误解释、AI 订正以及刷新后恢复原始判分理由。这些是功能样例测试，不代表对全部答案的准确率保证。
