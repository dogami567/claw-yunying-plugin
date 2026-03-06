export function createControlPlaneSkeleton() {
  return {
    id: "control-plane",
    summary: "Receives user intent and converts it into deterministic device/job operations.",
    responsibilities: [
      "Parse front-desk commands into skill-driven jobs",
      "Route each job to the correct device brain",
      "Return status and summaries without blocking the chat session",
    ],
  };
}

export { ControlPlaneService, createControlPlaneService } from "./service.js";
