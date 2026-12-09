# 项目架构

```text
官方 PDF → 核对后的短摘录与页码（src/data.js）→ 事件引擎（src/engine.js）
浏览器文件预览或粘贴文本 → /api/analyze → DeepSeek → 校验 JSON → 引句定位 → 待核验材料
事件引擎 → 当前结论、时间线、关系、站内提醒 → 浏览器单页（src/web）
本机 Node 服务 / Sites Worker → 共享 HTTP 处理入口（src/server）
Netlify 公网页面 → Netlify Functions → Sites Worker → DeepSeek
```

正式公告目录为只读。每次导入保存公告快照和导入时间。事件引擎以收购方、标的、方式、交易轮次作为有向事件键。比较状态时按披露时间还原版本，界面时间线按事件发生时间排序。对于相同披露日的相斥状态，不推定日内顺序。冲突会保留支持证据并把当前状态置为待核验。可信更正须指向当前或冲突版本的公告 ID。

引擎允许筹划进入预案或进入终止、取消、完成、否认或失效，预案也允许进入这些后续状态。一条已明确结束的轮次再出现不相容状态时，需要查证或更正。相同的公告 ID 幂等。晚到的证据回填历史，只有当前结论或结论依据变化时才产生提醒。

要约事件至换股事件的依赖需要引句支持。依赖作为可追溯关系，不联动改写另一事件状态。换股交易和要约交易分别使用各自公告证明最后状态。

`GET /api/model` 公布是否已配置模型与显示名称。`POST /api/analyze` 接收 `{"text":"..."}`，校验大小和格式，调用服务端配置的模型并校验返回字段。客户端只检查模型原句是否可以在粘贴文本中定位。来源、引句、模型、尝试时间等与待核验项一起在浏览器保存。

`scripts/build.mjs` 把 HTML、CSS、客户端模块与 API 打包成 Sites 支持的单文件 Worker。`scripts/dev.mjs` 用 Node HTTP 运行同一处理入口。`scripts/verify-live.mjs` 只使用公开材料，它把真实输出及引句比对追加到审查记录。

`netlify.toml` 将两个模型路径重写至 Netlify Functions。云函数校验请求后转发到固定的 Sites Worker。DeepSeek 密钥由 Worker 运行时读取。GitHub Pages 使用单独的回放构建。
