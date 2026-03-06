# 数据模型

## DeviceBrain

每台手机一个持久化记录，建议字段：

- `deviceId`
- `sessionKey`
- `platform`
- `activeJobId`
- `state`
- `memorySummary`
- `createdAt`
- `updatedAt`

## OperationJob

每次运营任务一个 Job：

- `jobId`
- `deviceId`
- `skillId`
- `platform`
- `goal`
- `status`
- `currentStageId`
- `interruptedBy`
- `lastError`
- `createdAt`
- `updatedAt`

## StageRun

每个阶段一条结构化记录：

- `stageId`
- `jobId`
- `name`
- `status`
- `input`
- `expectedOutcome`
- `runtimeRequest`
- `runtimeResult`
- `createdAt`
- `updatedAt`

## EventLog

每个 Job 一个 `events.jsonl`，每行至少包含：

- `jobId`
- `type`
- `ts`
- `payload`

## 建议目录

```text
.claw-yunying/
  device-brains/
    <deviceId>.json
  jobs/
    <jobId>/
      job.json
      events.jsonl
      stages/
        <stageId>.json
```
