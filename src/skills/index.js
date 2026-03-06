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
