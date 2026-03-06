# 架构边界

## 目标

插件采用“前台主控 + 后台手机脑 + 设备级执行器 + Runtime Bridge”的分层结构，避免把运营策略、设备状态和手机操作耦合在一起。

## 分层

### 1. Control Plane

- 接收主控聊天会话的自然语言
- 选择 Skill、设备和当前任务动作
- 返回状态、摘要、错误信息

### 1.5 MVP Orchestration

- `src/mvp/service.js` 负责把 front message、Skill、Device Worker 和 Runtime Bridge 串成可运行闭环
- 单手机 MVP 与多手机调度都复用同一套编排入口
- 该层不持久化业务状态，只负责组合下层能力

### 2. Skill / Planner

- 读取结构化 Skill
- 决定当前阶段目标
- 把运营策略转成阶段任务

### 3. Job Store

- 保存 DeviceBrain、OperationJob、StageRun、EventLog
- 作为后台任务的长期状态源
- 防止执行历史无限堆积在模型上下文里

### 4. Device Worker

- 每台手机只有一个活跃执行流
- 管理同设备的 stop / replace / resume
- 保证设备内串行、设备间并行

### 5. Runtime Bridge

- 把阶段任务发送给手机 Runtime
- 采集中间 step / log / end 事件
- 归一化为上层可消费的数据结构

## 数据流

```text
前台主控
  -> MVP Orchestration
    -> Control Plane
    -> Skill / Planner
      -> Job Store
        -> Device Worker (per device)
          -> Runtime Bridge
            -> Phone Runtime
```

## 边界约束

- Control Plane 不直接做长时间手机操作
- Runtime Bridge 不负责运营业务策略
- Device Worker 不决定运营内容，只负责可靠执行
- Skill 层不直接读写手机 Runtime
- 所有长期状态优先写入持久化存储，而不是保存在会话上下文中
- MVP Orchestration 只是组合层，不应变成新的“万能业务层”
