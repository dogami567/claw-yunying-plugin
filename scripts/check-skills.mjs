import { readFile } from "node:fs/promises";

import { parseSkillDefinition, SkillValidationError } from "../src/skills/index.js";

const examplePath = new URL("../examples/skills/xiaohongshu-daily-operations.skill.json", import.meta.url);
const example = JSON.parse(await readFile(examplePath, "utf8"));
const parsed = parseSkillDefinition(example);

if (parsed.platform !== "xiaohongshu") {
  throw new Error(`Unexpected platform: ${parsed.platform}`);
}

if (parsed.stages.length < 3) {
  throw new Error(`Expected at least 3 stages, got ${parsed.stages.length}`);
}

let invalidErrored = false;
try {
  parseSkillDefinition({
    schemaVersion: 1,
    id: "",
    name: "broken",
    platform: "xiaohongshu",
    goals: [],
    stages: [],
    strategies: {},
    risks: [],
  });
} catch (error) {
  if (!(error instanceof SkillValidationError)) {
    throw error;
  }
  invalidErrored = /id|goals|stages/i.test(error.message);
}

if (!invalidErrored) {
  throw new Error("Invalid skill did not raise a clear validation error");
}

console.log(
  JSON.stringify(
    {
      ok: true,
      skillId: parsed.id,
      stageCount: parsed.stages.length,
      invalidSkillErrorChecked: true,
    },
    null,
    2,
  ),
);
