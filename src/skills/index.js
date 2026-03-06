import {
  parseSkillDefinition,
  parseSkillFile,
  SkillValidationError,
  validateSkillDefinition,
} from "./parse-skill.js";
import { RISK_LEVELS, SKILL_SCHEMA_SUMMARY, SUPPORTED_PLATFORMS } from "./schema.js";

export function createSkillsSkeleton() {
  return {
    id: "skills",
    summary: "Parses and validates skill definitions that describe operations strategy.",
    responsibilities: [
      "Load structured skill definitions",
      "Expose platform and stage guidance to planners",
      "Keep strategy editable without hard-coding runtime actions",
    ],
  };
}

export {
  parseSkillDefinition,
  parseSkillFile,
  RISK_LEVELS,
  SKILL_SCHEMA_SUMMARY,
  SkillValidationError,
  SUPPORTED_PLATFORMS,
  validateSkillDefinition,
};
