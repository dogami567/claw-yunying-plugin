# Control Plane

## 目标

Control Plane 负责把前台主控聊天中的自然语言意图转成对后台手机执行器的确定性操作。

## 当前能力

- 注册设备
- 按 `deviceId` 路由任务
- 启动手机运营任务
- 中断并替换同设备任务
- 查询当前活跃任务
- 查询 Job 摘要日志

## 设计约束

- Control Plane 不直接持有长时间执行上下文
- Control Plane 不直接操作手机 Runtime
- 所有实际执行都下沉到 `DeviceWorker`
- 对不存在设备必须返回明确错误，不能静默创建未知目标
