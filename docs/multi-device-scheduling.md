# Multi-device Scheduling

## 目标

在一个前台主控下，同时管理多台手机的独立后台脑，做到设备间并行、设备内串行。

## 当前能力

- `getFleetOverview`
  - 按设备返回 `busy / idle / missing`
  - 可选附带每台设备的最新 Job 日志
- `getDeviceLogs`
  - 直接按 `deviceId` 查看最近一次 Job 的日志
  - 不需要先手工记住 `jobId`
- 设备隔离
  - 同设备仍只允许一个活跃 Job
  - 不同设备可以并行运行不同任务

## 验收覆盖

- 两台设备并行执行不同 Job
- 同设备第二个并发任务被拒绝
- 缺失设备在总览中显示 `missing`
- 按设备查询日志时不会串到别的手机
