import { createControlPlaneSkeleton } from "./control-plane/index.js";
import { createDeviceWorkerSkeleton } from "./device-worker/index.js";
import { createJobsSkeleton } from "./jobs/index.js";
import { createMvpSkeleton } from "./mvp/index.js";
import { createRuntimeSkeleton } from "./runtime/index.js";
import { createSkillsSkeleton } from "./skills/index.js";
export * from "./control-plane/index.js";
export * from "./skills/index.js";
export * from "./jobs/index.js";
export * from "./device-worker/index.js";
export * from "./mvp/index.js";
export * from "./runtime/index.js";

export const MODULE_LAYERS = [
  createControlPlaneSkeleton(),
  createSkillsSkeleton(),
  createJobsSkeleton(),
  createDeviceWorkerSkeleton(),
  createMvpSkeleton(),
  createRuntimeSkeleton(),
];

export const PLUGIN_BOUNDARIES = {
  controlPlane: "Translate user intent into jobs, routing, status, and summaries.",
  planner: "Interpret skill strategy and decide the next stage goal.",
  jobStore: "Persist device brains, jobs, stage snapshots, and event logs.",
  deviceWorker: "Guarantee one active execution flow per device.",
  runtimeBridge: "Send stage instructions to phone runtimes and normalize feedback.",
};
