# 持久化 Worker / Supervisor 方案

## 为什么不能让主控直接吃所有子 Agent 输出

如果每个子 Agent 都把完整思考、工具回执、长日志持续回流到主 Agent：

- 主 Agent 上下文会很快爆掉
- 多手机并行时，主控会被大量无关细节污染
- 中断 / 恢复时，系统会依赖上下文记忆而不是结构化状态

因此主控不应该消费“原始执行流”，而应该只消费：

- 当前阶段摘要
- 最近进度摘要
- 最近错误摘要
- 可点击展开的日志 / 产物引用

## 核心原则

### 1. 一手机一长期 Worker

每台手机绑定一个长期后台 Worker。

这个 Worker 最终应绑定到：

- 一个稳定的 `deviceId`
- 一个稳定的 `workerId`
- 一个稳定的 `sessionKey`（如果底层采用子 Agent / 子 Session）

这样做的目的不是“无限累积上下文”，而是让同一手机的执行历史有稳定归属，同时把真正长期保存的状态写入外部 Store。

### 2. 主控只看摘要，不看原始流

主控只读结构化状态：

- `activeJobId`
- `currentStage`
- `lastCheckpoint`
- `progressSummary`
- `lastError`
- `lastHeartbeatAt`
- `nextWakeAt`

只有在需要排障、人工接管、复盘时，才按需读取详细日志或阶段产物。

### 3. 长期状态外置，不靠模型记忆

真正的状态要写入 Job / Worker Store，而不是依赖会话上下文：

- Job 主状态
- Stage 产物
- Runtime 事件
- Worker 心跳
- 调度计划
- 最近摘要

模型上下文只保留“当前需要继续做什么”的最小工作集。

### 4. 调度器唤起 Worker，不是主控死盯着

定时任务不应该要求主控一直在线。

正确方式是：

- 主控写入调度意图
- Scheduler / Cron 到点唤起对应手机 Worker
- Worker 读取最新 Skill / Job 状态继续执行
- 主控只在用户询问或关键事件触发时回传摘要

## 推荐架构

```text
前台主控会话
  -> Supervisor / Control Plane
    -> Worker Registry
    -> Job Store
    -> Scheduler / Cron
      -> Phone Worker (one per device)
        -> Runtime Bridge
          -> Phone Runtime
```

## 状态分层

### 1. Worker Registry

每台手机一个 Worker 记录：

- `workerId`
- `deviceId`
- `sessionKey`
- `state`
- `activeJobId`
- `desiredGoal`
- `progressSummary`
- `lastHeartbeatAt`
- `lastCheckpointAt`
- `nextWakeAt`
- `lastError`

### 2. Job Store

每个运营任务一个 Job：

- `jobId`
- `deviceId`
- `skillId`
- `goal`
- `status`
- `currentStageId`
- `currentStageName`
- `lastRunId`
- `summary`
- `recovery`

### 3. Stage Artifact

每个阶段至少保留：

- 输入摘要
- 当前阶段目标
- runId
- runtime 事件摘要
- 结果摘要
- 失败原因

## Context 控制策略

### 主控永远不要直接吸收这些内容

- 子 Agent 长思考
- 全量 runtime step
- 每次截图的完整描述
- 多个手机并行产生的大量原始日志

### 主控只读这些压缩信息

- `progressSummary`
- `currentStageName`
- `worker state`
- `lastError`
- `lastHeartbeatAt`
- `job summary`

### 明细内容走外部引用

- `logs/<jobId>.jsonl`
- `artifacts/<jobId>/_summary.json`
- `artifacts/<jobId>/<stageId>.json`

## 子 Agent / Worker 中断后的恢复原则

当子 Agent 到达上下文上限、超时、模型错误、网关重启或进程重启时：

1. 主控 / Supervisor 必须能识别 Worker 失联
2. 读取最新 checkpoint，而不是读取整段旧上下文
3. 优先尝试让同一个 Worker Session 继续
4. 若原 Session 已不适合继续，则拉起新 Worker Session 接棒
5. 接棒时只注入：
   - 当前 Job 目标
   - 当前 Stage
   - 最近 checkpoint
   - 最近摘要
   - 必要风险约束

## 进度可见性

用户和主控随时应能知道：

- 手机 1 当前在做什么
- 当前阶段是什么
- 最近一次心跳是什么时候
- 是否已经停住 / 卡住 / 失败
- 下一次计划唤起时间

这意味着前台需要自然语言可调用的状态接口，而不是只靠 slash 命令。

## 定时任务与自动化保持

持续运营最终要支持：

- 定时发布
- 定时巡检
- 定时评论 / 回复
- 阶段性回访

所以调度层必须支持：

- `cron` / 调度记录
- 唤起特定 Worker
- 唤起后根据 Job / Skill 自动续跑
- 如果上一个 Job 未完成，先判断是继续 / 打断 / 替换

## 推荐开发顺序

### P0

1. 建立 `Worker Registry` 持久化模型
2. 在主控状态查询中展示 Worker / Job / Heartbeat / Summary
3. 建立 checkpoint / progress summary 写盘机制

### P1

4. 把 Phone Worker 绑定到稳定 `sessionKey`
5. 建立子 Agent 中断后的自动续跑逻辑
6. 让主控通过自然语言查询 / 打断 / 继续指定 Worker

### P2

7. 接入 `cron` / 定时唤起
8. 支持按手机的每日运营计划
9. 补齐双手机以上并行 live 回归

## 一句话结论

主控不应该成为“所有子 Agent 输出的垃圾桶”。

正确做法是：

> 一手机一个长期 Worker / Session，所有长期状态写入外部 Store，主控只消费压缩摘要，并通过调度器在需要时唤起、接管或续跑对应 Worker。
