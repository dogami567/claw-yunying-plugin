export function createJobsSkeleton() {
  return {
    id: "jobs",
    summary: "Owns durable job state, stage state, and event logs for async operations.",
    responsibilities: [
      "Persist job snapshots and stage results",
      "Provide durable event streams for replay and review",
      "Keep long-term state out of live model context",
    ],
  };
}

export {
  appendJobEvent,
  createJob,
  listDeviceBrains,
  listJobsByDevice,
  readDeviceBrain,
  readJob,
  readJobEvents,
  readStageRuns,
  updateJob,
  upsertDeviceBrain,
  writeStageRun,
} from "./store.js";

export {
  createDeviceBrainRecord,
  createJobEventRecord,
  createOperationJobRecord,
  createStageRunRecord,
} from "./models.js";
