# Single-device MVP

## 目标

把前台一句话、Skill 阶段拆解、单手机后台执行器、Runtime Bridge 和状态查询串成一个最小闭环。

## 当前能力

- `SingleDeviceOperationsMvpService`
  - 加载 `examples/skills/*.skill.json`
  - 接受前台消息并解析为 `start / replace / status / logs`
  - 复用同一个 `deviceId` 的后台执行器
- 阶段执行
  - 按 Skill 的 `stages[]` 顺序执行
  - 每个阶段写入 `stages/<stageId>.json`
  - 事件流写入 Job `events.jsonl`
- 中断切换
  - 同设备收到替换指令时复用原后台脑
  - Runtime stop 会根据 `jobId -> runId` 映射停止正在运行的阶段

## 最小调用方式

1. 注册设备
2. 加载 Skill 目录
3. 前台发送：`根据小红书运营 Skill，帮我进行今天的小红书运营`
4. 用 `查看当前状态` 查询忙闲
5. 用替换指令打断当前任务并切换

## 验收覆盖

- 启动：前台一句话可启动小红书任务
- 执行：后台按 3 个阶段推进并写入阶段记录
- 查询：前台可查询 `busy/idle` 与 Job 日志
- 切换：同设备支持 interrupt-and-replace，旧任务保留 `job.replaced`
