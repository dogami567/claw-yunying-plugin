# Runtime Bridge

## 目标

Runtime Bridge 把阶段任务转成手机 Runtime 可执行请求，并把执行中的事件流回写到 Job。

## 当前实现

- `AutoGlmRuntimeBridge`
  - `POST /run`
  - `GET /run/stream`
  - `POST /run/stop`
  - 支持 `timeoutMs`，超时后会主动请求 stop
- `runRuntimeStage`
  - 负责把 `start/step/log/end/error` 事件写入 Job 事件流
  - 把 `failed/stopped/timeout` 归一化为可查询的错误结果

## 约束

- Runtime Bridge 只做执行适配与事件归一化
- 运营策略与阶段拆解不在此层实现
- 上层必须用 `jobId` 来持久化运行事件

## 验收覆盖

- 正常完成：`start -> step -> log -> end`
- 运行报错：保留 `runtime.error`
- 中途 stop：保留 `runtime.end(message=stopped)`
- 超时：写入 `runtime.error(code=RUNTIME_TIMEOUT)` 并调用 stop
