# Skill 规范

## 目标

Skill 是运营策略的结构化输入源，用来描述：

- 平台
- 目标
- 阶段任务
- 浏览/互动/发布策略
- 风险约束
- 成功判定

MVP 阶段采用 JSON Skill，避免额外解析依赖。

## 顶层结构

```json
{
  "schemaVersion": 1,
  "id": "xiaohongshu-daily-operations",
  "name": "小红书日常运营",
  "platform": "xiaohongshu",
  "summary": "面向日常运营的阶段化执行规范",
  "goals": [],
  "stages": [],
  "strategies": {},
  "risks": [],
  "defaults": {}
}
```

## 字段说明

### `schemaVersion`

- 当前固定为 `1`

### `platform`

支持：

- `xiaohongshu`
- `dianping`
- `douyin`
- `generic`

### `goals`

至少一个目标，建议包含：

- `id`
- `title`
- `successSignal`

### `stages`

有序阶段列表，每项至少包含：

- `id`
- `name`
- `objective`
- `entryCriteria`
- `actions`
- `completionCriteria`

可选：

- `failureStrategy`

### `strategies`

平台策略块，建议按业务维度组织，例如：

- `browse`
- `search`
- `engage`
- `publish`

### `risks`

风险规则列表，每项包含：

- `id`
- `level`
- `rule`
- `fallback`

`level` 目前支持：

- `low`
- `medium`
- `high`

### `defaults`

用于放置默认行为，例如：

- 默认运行模式
- 人工复核要求
- 单阶段时间限制

## 校验约束

- 缺少 `goals` / `stages` 时必须报错
- `platform` 只能取支持枚举
- `risks[].level` 只能取支持枚举
- 非空字符串字段不能为空

## 示例

参考：

- `examples/skills/xiaohongshu-daily-operations.skill.json`
