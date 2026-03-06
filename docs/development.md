# 开发约定

## 目标

本仓库围绕 issues CSV 推进，每条 issue 都需要落到：

- 代码
- 文档
- 验证证据
- CSV 状态更新

## 约定

### 1. 先保边界，再做能力

优先保证 control plane、job store、device worker、runtime bridge 的边界稳定，再逐步补功能。

### 2. 同一手机只允许一个活跃执行流

任何实现都不能破坏设备级串行约束。

### 3. Skill 是策略源

运营行为优先从 Skill 读取，不要把平台策略散落到执行代码中。

### 4. 长期状态落盘

DeviceBrain、Job、Stage、EventLog 必须可持久化，不能依赖单次进程内内存。

### 5. 文档与代码同步

新增模块、协议和数据结构时，要同步更新：

- `README.md`
- `docs/architecture.md`
- 相关 issue CSV `refs`

## 日常命令

- 全量验证：`npm run check`
- Runtime 桥接回归：`node scripts/check-runtime-bridge.mjs`
- 单手机 MVP 回归：`node scripts/check-single-device-mvp.mjs`
- 多手机调度回归：`node scripts/check-multi-device-orchestration.mjs`

## 协作交接最少要看

- `README.md`
- `docs/architecture.md`
- `docs/operations.md`
- `issues/2026-03-06_18-32-49-claw-yunying-plugin.csv`

## 最小目录

```text
docs/
scripts/
src/
  control-plane/
  device-worker/
  jobs/
  mvp/
  runtime/
  skills/
examples/
plan/
issues/
```
