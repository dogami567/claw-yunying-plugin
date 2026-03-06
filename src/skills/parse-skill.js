import { readFile } from "node:fs/promises";

import { RISK_LEVELS, SUPPORTED_PLATFORMS } from "./schema.js";

export class SkillValidationError extends Error {
  constructor(errors) {
    super(`Invalid skill definition: ${errors.join("; ")}`);
    this.name = "SkillValidationError";
    this.errors = errors;
  }
}

function isRecord(value) {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function readNonEmptyString(value, label, errors) {
  if (typeof value !== "string" || !value.trim()) {
    errors.push(`${label} must be a non-empty string`);
    return "";
  }
  return value.trim();
}

function readStringList(value, label, errors) {
  if (!Array.isArray(value) || value.length === 0) {
    errors.push(`${label} must be a non-empty array`);
    return [];
  }
  const normalized = value
    .filter((item) => typeof item === "string" && item.trim())
    .map((item) => item.trim());
  if (normalized.length === 0) {
    errors.push(`${label} must contain non-empty strings`);
  }
  return normalized;
}

function normalizeGoal(goal, index, errors) {
  if (!isRecord(goal)) {
    errors.push(`goals[${index}] must be an object`);
    return null;
  }
  return {
    id: readNonEmptyString(goal.id, `goals[${index}].id`, errors),
    title: readNonEmptyString(goal.title, `goals[${index}].title`, errors),
    successSignal: readNonEmptyString(goal.successSignal, `goals[${index}].successSignal`, errors),
  };
}

function normalizeStage(stage, index, errors) {
  if (!isRecord(stage)) {
    errors.push(`stages[${index}] must be an object`);
    return null;
  }
  return {
    id: readNonEmptyString(stage.id, `stages[${index}].id`, errors),
    name: readNonEmptyString(stage.name, `stages[${index}].name`, errors),
    objective: readNonEmptyString(stage.objective, `stages[${index}].objective`, errors),
    entryCriteria: readStringList(stage.entryCriteria, `stages[${index}].entryCriteria`, errors),
    actions: readStringList(stage.actions, `stages[${index}].actions`, errors),
    completionCriteria: readStringList(
      stage.completionCriteria,
      `stages[${index}].completionCriteria`,
      errors,
    ),
    failureStrategy:
      typeof stage.failureStrategy === "string" && stage.failureStrategy.trim()
        ? stage.failureStrategy.trim()
        : undefined,
  };
}

function normalizeRisks(risks, errors) {
  if (!Array.isArray(risks)) {
    errors.push("risks must be an array");
    return [];
  }
  return risks
    .map((risk, index) => {
      if (!isRecord(risk)) {
        errors.push(`risks[${index}] must be an object`);
        return null;
      }
      const level = readNonEmptyString(risk.level, `risks[${index}].level`, errors);
      if (level && !RISK_LEVELS.includes(level)) {
        errors.push(`risks[${index}].level must be one of: ${RISK_LEVELS.join(", ")}`);
      }
      return {
        id: readNonEmptyString(risk.id, `risks[${index}].id`, errors),
        level,
        rule: readNonEmptyString(risk.rule, `risks[${index}].rule`, errors),
        fallback: readNonEmptyString(risk.fallback, `risks[${index}].fallback`, errors),
      };
    })
    .filter(Boolean);
}

export function validateSkillDefinition(input) {
  const errors = [];
  if (!isRecord(input)) {
    errors.push("skill must be an object");
    return { ok: false, errors, value: null };
  }

  const schemaVersion = Number(input.schemaVersion);
  if (!Number.isInteger(schemaVersion) || schemaVersion !== 1) {
    errors.push("schemaVersion must be integer 1");
  }

  const platform = readNonEmptyString(input.platform, "platform", errors);
  if (platform && !SUPPORTED_PLATFORMS.includes(platform)) {
    errors.push(`platform must be one of: ${SUPPORTED_PLATFORMS.join(", ")}`);
  }

  const strategies = isRecord(input.strategies) ? input.strategies : null;
  if (!strategies) {
    errors.push("strategies must be an object");
  }

  const defaults =
    input.defaults === undefined ? {} : isRecord(input.defaults) ? input.defaults : null;
  if (defaults === null) {
    errors.push("defaults must be an object when provided");
  }

  const normalized = {
    schemaVersion,
    id: readNonEmptyString(input.id, "id", errors),
    name: readNonEmptyString(input.name, "name", errors),
    platform,
    summary: typeof input.summary === "string" ? input.summary.trim() : "",
    goals: (Array.isArray(input.goals) ? input.goals : []).map((goal, index) =>
      normalizeGoal(goal, index, errors),
    ),
    stages: (Array.isArray(input.stages) ? input.stages : []).map((stage, index) =>
      normalizeStage(stage, index, errors),
    ),
    strategies,
    risks: normalizeRisks(input.risks, errors),
    defaults: defaults ?? {},
  };

  if (!Array.isArray(input.goals) || input.goals.length === 0) {
    errors.push("goals must contain at least one goal");
  }
  if (!Array.isArray(input.stages) || input.stages.length === 0) {
    errors.push("stages must contain at least one stage");
  }

  return {
    ok: errors.length === 0,
    errors,
    value: {
      ...normalized,
      goals: normalized.goals.filter(Boolean),
      stages: normalized.stages.filter(Boolean),
    },
  };
}

export function parseSkillDefinition(input) {
  const result = validateSkillDefinition(input);
  if (!result.ok || !result.value) {
    throw new SkillValidationError(result.errors);
  }
  return result.value;
}

export async function parseSkillFile(filePath) {
  const raw = await readFile(filePath, "utf8");
  return parseSkillDefinition(JSON.parse(raw));
}
