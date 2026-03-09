# Claw 运营插件开发计划

## 项目定位

`claw-yunying-plugin` 是面向 `Clawdbot / OpenClaw` 的运营执行插件，目标不是做一个单纯的“手机点击器”，而是做一个可产品化的 **技能驱动运营执行层**：

- 前台只有一个主控聊天入口
- 后台按手机维度维护独立执行脑
- 运营 SOP/Skill 决定任务拆解方式
- 手机操作 Runtime 只负责执行和反馈
- 最终支持一台 Clawdbot 控制多台手机，完成多平台日常运营

这个插件未来要承接的，不只是“小红书自动化”，而是一个通用的：

- 技能驱动
- 多设备隔离
- 异步执行
- 可打断/可继续
- 可观测/可复盘

的运营系统。

---

## 当前实现状态

- 已完成插件骨架、Skill 解析、Job/DeviceBrain 持久化
- 已完成 Runtime Bridge、单手机 MVP、多手机并行调度
- 已完成 interrupt-and-replace、按设备总览、按设备日志查询
- 当前回归入口统一使用：`npm run check`

## 文档导航

- 架构边界：`docs/architecture.md`
- Skill 规范：`docs/skills.md`
- Runtime 事件流：`docs/runtime-bridge.md`
- 单手机 MVP：`docs/single-device-mvp.md`
- 多手机调度：`docs/multi-device-scheduling.md`
- 持久化 Worker / Supervisor：`docs/persistent-worker-supervisor-plan.md`
- 运维排障：`docs/operations.md`
- 开发约定：`docs/development.md`
- 当前集成差距：`docs/integration-gap-analysis.md`

---

## 核心目标

### 目标 1：前台聊天只做控制面

前台 Clawdbot 主要负责：

- 接收自然语言任务
- 识别使用哪个 Skill
- 选择目标手机/账号/平台
- 创建或切换后台任务
- 回传状态、摘要、结果

前台不负责长时间持有执行上下文，不负责持续盯着手机做每一步。

### 目标 2：每台手机有自己的后台执行脑

每台手机应绑定一个长期后台执行 Session/Agent，用于：

- 保留该手机的设备状态与最近执行上下文
- 处理来自前台的新任务
- 按阶段推进任务
- 负责中断当前任务并切换到新任务

关键原则：

- 不同手机之间上下文完全隔离
- 同一手机同一时刻只允许一个活跃执行流
- 新任务优先“复用该手机已有后台脑”，而不是为同一手机重复创建新 Agent

### 目标 3：Skill 决定运营方式，而不是把所有逻辑写死在 Prompt 里

例如：

- 小红书运营 Skill
- 大众点评运营 Skill
- 抖音评论运营 Skill
- 私信跟进 Skill

每个 Skill 负责描述：

- 今日目标
- 任务阶段
- 浏览/停留/互动规则
- 搜索关键词
- 发帖/评论/私聊策略
- 风险约束
- 完成判定
- 失败重试策略

### 目标 4：手机 Runtime 只负责动作执行与反馈

手机执行层（如 AutoGLM / 未来别的执行器）不应该承担整个业务策略，只应该承担：

- 接收当前阶段的明确操作目标
- 在手机上执行动作
- 返回阶段结果、页面反馈、错误信息

也就是说：

- “今天做小红书运营” 是上层任务
- “打开小红书 -> 搜某关键词 -> 浏览第 3 条内容 -> 点赞 -> 回复评论” 是阶段任务
- “点击底部按钮 / 查找设置按钮” 只是执行细节，不应直接作为产品层抽象

---

## 目标场景

## 场景 1：前台一句话发起当日运营任务

用户在前台聊天中发送：

> 根据小红书运营 Skill，帮我进行今天的小红书运营

系统应执行：

1. 识别目标平台为小红书
2. 读取对应 Skill
3. 选择目标手机
4. 创建一个新的运营 Job
5. 把 Job 分发给该手机绑定的后台执行脑
6. 后台开始分阶段执行
7. 前台立即返回：
   - jobId
   - 当前手机
   - 当前状态
   - 下一步可查看的命令/方式

## 场景 2：同一手机切换平台任务

用户在前台聊天中发送：

> 手机 1 现在不要运行小红书了，去运营大众点评

系统应执行：

1. 找到 `手机1` 当前绑定的后台执行脑
2. 不创建新的同设备 Agent
3. 将当前任务标记为：
   - interrupted
   - replaced
4. 向该后台脑下发“停止当前任务并切换新任务”
5. 加载大众点评对应 Skill
6. 在同一个手机执行上下文内继续运行

这样做的目的是：

- 不让同一手机出现多个 Agent 抢控制权
- 不让同一手机的操作记忆乱串
- 不让 token 和上下文浪费在重复建会话上

## 场景 3：一个前台主控，多台手机并行运营

用户可能同时发起：

- 手机 1 跑小红书
- 手机 2 跑大众点评
- 手机 3 跑评论回复

系统应支持：

- 前台仍然只有一个主控聊天入口
- 每台手机独立维护后台脑
- 不同手机之间并行执行
- 同一手机内部串行执行

## 场景 4：运营任务是阶段推进，而不是一次性黑盒执行

例如“给第 3 个和第 5 个内容点赞，并回复主贴 XX”，系统不应把这当成一个不可观测的大任务，而应拆成阶段：

1. 打开目标 App
2. 进入对应页面/流
3. 定位第 3、第 5 条内容
4. 点赞并校验结果
5. 进入主贴
6. 输入并发送回复
7. 校验回复已发出
8. 写入执行结果

每个阶段都应有：

- 输入
- 执行动作
- 反馈
- 验收条件
- 失败处理

## 场景 5：前台可以随时查看状态、日志、摘要

用户不一定每次都要等待最终结果，更希望：

- 看当前执行到哪一步
- 看最近失败原因
- 看这台手机当前跑的是什么 Job
- 看是否需要人工接管

因此系统必须具备：

- 状态查询
- 摘要日志
- 最近步骤回放
- 最终结果沉淀

---

## 产品原则

### 1. 一手机一后台脑

每台手机有一个长期后台执行 Session/Agent。

### 2. 一任务一 Job

每次运营任务有独立 Job ID，用于：

- 查询状态
- 查询日志
- 中断/切换
- 结果归档

### 3. 前台只做调度，不做长执行

前台聊天体验要保持流畅，不能因为后台运营任务而阻塞。

### 4. 后台上下文要隔离，但不能无限膨胀

要把长期状态写入磁盘，而不是把所有历史都硬塞进模型上下文。

### 5. 设备级串行，设备间并行

- 同一手机同一时刻只允许一个活跃操作流
- 不同手机之间允许并行执行

### 6. 技能优先，硬编码靠后

优先通过 Skill/SOP 描述运营策略，而不是把每个平台行为写死在代码里。

---

## 推荐总体架构

```text
前台聊天 Clawdbot
  -> 运营调度器（control plane）
    -> Skill 解析器 / Planner
      -> 设备路由器（按 deviceId 分发）
        -> 手机后台脑（每台手机一个长期 Session）
          -> 当前 Job 状态机
            -> 手机执行 Runtime（AutoGLM / 其他）
              -> 手机反馈 / 执行结果
```

### 分层说明

#### 1. Control Plane

负责：

- 接收自然语言命令
- 识别目标 Skill
- 创建/切换 Job
- 选定手机
- 返回状态摘要

#### 2. Skill Planner

负责：

- 读取 Skill 内容
- 产出阶段计划
- 决定下一阶段目标

#### 3. Device Worker

负责：

- 绑定特定手机
- 串行执行任务
- 保证同一手机不并发抢控

#### 4. Runtime Bridge

负责：

- 调用手机执行 URL
- 转换请求
- 记录中间步骤与最终结果

---

## 数据模型草案

## 1. DeviceBrain

每台手机一个：

- `deviceId`
- `sessionKey`
- `platform`
- `activeJobId`
- `state`
- `lastSeenAt`
- `memorySummary`

## 2. OperationJob

每次任务一个：

- `jobId`
- `deviceId`
- `skillId`
- `platform`
- `goal`
- `status`
- `currentStage`
- `createdAt`
- `updatedAt`
- `interruptedBy`
- `lastError`

## 3. StageRun

每个阶段一条：

- `stageId`
- `jobId`
- `name`
- `input`
- `expectedOutcome`
- `runtimeRequest`
- `runtimeResult`
- `status`

## 4. Event Log

事件流建议 JSONL：

- `job.created`
- `job.assigned`
- `job.interrupted`
- `job.replaced`
- `stage.started`
- `stage.completed`
- `stage.failed`
- `runtime.step`
- `runtime.end`

---

## 第一阶段 MVP

目标：先做通“一个前台主控 + 一台手机后台脑 + 一个 Skill + 可切换任务”。

### MVP 范围

- 支持注册 1 台手机后台脑
- 支持 1 个运营 Skill（优先小红书）
- 支持前台下发任务
- 支持查看状态
- 支持打断并替换任务
- 支持事件落盘
- 支持最终结果摘要

### MVP 不做

- 多租户权限系统
- 多账号并发池
- 复杂风控规避
- 可视化后台面板
- 大规模任务编排

---

## 第二阶段

目标：从“能跑”进化到“多平台、多手机、可复盘”。

### 范围

- 多手机并行
- 多 Skill
- 设备级队列/锁
- 任务重试
- 风险规则
- 人工接管入口
- 更细的日志与摘要

---

## 第三阶段

目标：面向产品化交付。

### 范围

- 插件配置界面
- 任务模板市场 / Skill 市场
- 账号/平台配置管理
- 运营报表
- 执行审计
- 推荐式运营套餐

---

## 当前开发优先级建议

建议按下面顺序落地：

1. 建立插件基础骨架
2. 定义 Skill 文件格式
3. 定义 `device brain` 与 `job` 目录结构
4. 实现前台命令到后台 Job 的分发
5. 实现同设备“中断并切换”
6. 接通 AutoGLM Runtime 事件流
7. 实现状态/日志/结果查询
8. 做第一条小红书运营链路

---

## 当前仓库内容概览

```text
README.md
docs/
  architecture.md
  control-plane.md
  data-model.md
  development.md
  multi-device-scheduling.md
  operations.md
  single-device-mvp.md
  skills.md
  runtime-bridge.md
src/
  control-plane/
  device-worker/
  jobs/
  mvp/
  runtime/
  skills/
examples/
scripts/
issues/
```

---

## 一句话共识

这个插件的目标不是“让模型直接盯着手机不停自言自语式操作”，而是：

> 让前台 Clawdbot 通过 Skill 驱动多个手机后台脑，以阶段化、可打断、可复盘的方式完成真实运营任务。

如果后续代码都推到这个仓库，那么这份文档就是当前的共同目标定义。
