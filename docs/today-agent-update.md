# TodoAgent 与今日看板更新

日期：2026-12-03。

## 国产模型与快捷输入

「设置 → TodoAgent 与模型」新增六组官方 API 预设。点击供应商，填写自己的普通按量付费 API Key 并保存，无需手填协议、地址和默认模型。已有档案不会被覆盖。

| 预设 | 默认模型 | 接口根地址 |
| --- | --- | --- |
| DeepSeek | deepseek-flash | https://api.deepseek.com |
| 千问（百炼中国内地） | qwen-plus | https://dashscope.aliyuncs.com/compatible-mode/v1 |
| 腾讯混元 | hunyuan-turbos-latest | https://api.hunyuan.cloud.tencent.com/v1 |
| 智谱 GLM | glm-5.4 | https://open.bigmodel.cn/api/paas/v4 |
| Kimi | kimi-k3.1-pro | https://api.moonshot.cn/v1 |
| 小米 MiMo | mimo-v2.6-pro | https://api.xiaomimimo.com/v1 |

小米预设使用 `api-key` 请求头，其余使用 Bearer。模型和地址仍可编辑；其他兼容服务继续支持自定义档案。API Key 的地域、余额和模型权限由供应商决定，订阅套餐专用 Key 可能要求不同地址。千问预设使用既有的中国内地兼容入口；新版专属工作空间域名可以在 Base URL 中调整。此次未使用真实 Key 发起计费请求，不宣称所有国产模型或所有套餐均经过真实联调。

对话输入区上方新增快捷提示词：新增任务、今天所有任务、今天未完成任务、今天专注看板、25 分钟专注。一键填入输入框，供补充后发送，不会自动提交操作。“今天所有任务”按今日计划、今日截止或今日完成查询；“未完成”额外过滤任务状态。

## 导航与页面

- “今天”仅保留列表和今天时间线。时间线仅显示当天完成的任务，不提供周/月或日历切换。
- 移除“未来几天”，其任务仍可在“任务总览”管理。
- “视图与回顾”移到“项目”上方，保留唯一的“今日看板”。项目页面仍有自己的日历和看板。
- 流程总览仅显示有前置/后续依赖或子任务的任务；独立任务不占用任务链显示上限。

## 今日专注时间口径

默认显示“总预估时间 + 总番茄钟时间”，通过卡片里的下拉按钮可单独查看两项。

- 总预估时间：今日计划/到期的未完成任务及今日完成任务的预计分钟之和；取消任务不计入。
- 总番茄钟时间：当天实际专注区间之和，包括自由专注。暂停不计时，跨午夜按当天边界裁剪。
- 对任务开始番茄钟时，清空原预计分钟，标记为番茄钟计时来源。任务完成时，将累计实际专注秒数向上换算为分钟回填；不足一分钟记一分钟，尚未产生专注时长则留空。
- 番茄钟来源的任务，其回填分钟仅用于任务展示，不再次计入总预估时间。任务完成后结束关联计时，防止继续累计。
- 普通任务完成、批量完成和看板拖动完成均遵循这一规则。正在进行关联专注时，不能手动覆盖预计分钟。
- 原有已完成任务不凭空推算或改写过去的专注记录。

今日看板下方新增“今日 24 小时”图、“今日已完成的任务”和“今日未完成的任务”。图和任务列表复用昨日小结组件；任务预估区间和实际番茄钟区间分开展示。

## 官方资料核对

以下入口在本次实现时读取，用于核对接口、认证和模型示例，不代表真实 Key 调用已通过：

- [DeepSeek 首次调用](https://api-docs.deepseek.com/zh-cn/)
- [千问 OpenAI 兼容](https://help.aliyun.com/zh/model-studio/compatibility-of-openai-with-dashscope)
- [混元 OpenAI 兼容](https://cloud.tencent.com/document/product/1729/111007)
- [智谱 OpenAI 兼容](https://docs.bigmodel.cn/cn/guide/develop/openai/introduction)
- [Kimi API 文档](https://platform.moonshot.cn/docs/guide/use-kimi-k2-thinking-model)
- [小米 MiMo 首次调用](https://mimo.mi.com/docs/en-US/quick-start/summary/first-api-call)

默认模型示例以文档读取时的可用名称为准。供应商若调整模型或权限，可在设置中手动更改。
