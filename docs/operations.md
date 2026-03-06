# Operations Runbook

## 目标

给新协作者一份最小可执行的接入、验证和排障入口，避免只看 README 还不知道从哪开始。

## 本地准备

- Node.js 22+
- 一个可用的 `deviceId`
- 一个可访问的 Runtime API
  - 例如本地 AutoGLM 网关：`http://127.0.0.1:7860/api`
  - 模型参数示例：`autoglm-phone`

## 最小接入步骤

1. `npm install`
2. `npm run check`
3. 准备 Runtime 参数
   - `runtimeApiUrl`
   - `deviceType`
   - `model`
   - `apiKey`
   - `baseUrl`
4. 注册设备
5. 发送前台消息：`根据小红书运营 Skill，帮我进行今天的小红书运营`

## 运行时产物

默认落盘目录由调用方传入 `rootDir`，目录下主要包含：

- `device-brains/<deviceId>.json`
- `jobs/<jobId>/job.json`
- `jobs/<jobId>/events.jsonl`
- `jobs/<jobId>/stages/<stageId>.json`

## 手工验证建议

### 单手机

- 注册 `device-1`
- 启动小红书 Skill
- 查询 `getCurrentTask`
- 查询 `getJobLogs`
- 发送 replace 指令确认旧 Job 被标记 `interrupted`

### 多手机

- 注册 `device-1` 与 `device-2`
- 同时启动两个任务
- 调用 `getFleetOverview({ includeLogs: true })`
- 确认两台设备互不串 `latestJobId`

## 常见排障

### `Unknown device`

- 先确认是否调用过 `registerDevice`
- 检查 `device-brains/<deviceId>.json` 是否已生成

### `Device worker already active`

- 说明同一手机已有活跃执行流
- 若需要切换任务，使用 replace 指令而不是第二次 start

### `RUNTIME_TIMEOUT`

- 检查 Runtime 是否卡住或没有关闭 SSE
- 检查 `timeoutMs` 是否过短
- 查看 `runtime.error` 是否已写入 `events.jsonl`

### `missing_run_id`

- 说明 stop 时没有匹配到当前运行中的 `runId`
- 优先检查 `runRuntimeStage` 是否把 `jobId` 传给了 Runtime Bridge

## 当前限制

- 仓库内回归脚本默认使用 fake runtime server，不会直接连接真实手机
- 真实 AutoGLM / 真实双机链路仍需要手工补做 live 验证
