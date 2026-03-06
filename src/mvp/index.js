export function createMvpSkeleton() {
  return {
    id: "mvp",
    summary: "Provides a runnable single-device operations loop across front-desk, worker, skill, and runtime.",
    responsibilities: [
      "Accept one-line front-desk commands",
      "Run one phone against one skill end-to-end",
      "Expose status, logs, and interrupt-and-replace flows",
    ],
  };
}

export {
  createSingleDeviceOperationsMvpService,
  SingleDeviceOperationsMvpService,
} from "./service.js";
