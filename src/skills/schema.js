export const SUPPORTED_PLATFORMS = ["xiaohongshu", "dianping", "douyin", "generic"];
export const RISK_LEVELS = ["low", "medium", "high"];

export const SKILL_SCHEMA_SUMMARY = {
  schemaVersion: "number, current version is 1",
  id: "stable skill id",
  name: "human readable name",
  platform: SUPPORTED_PLATFORMS,
  summary: "short description",
  goals: "list of measurable objectives",
  stages: "ordered stage definitions for execution",
  strategies: "platform-specific strategy blocks",
  risks: "risk controls and fallback rules",
  defaults: "optional execution defaults",
};
