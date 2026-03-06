export function createDeviceWorkerSkeleton() {
  return {
    id: "device-worker",
    summary: "Maintains one active execution flow per device while allowing multi-device parallelism.",
    responsibilities: [
      "Bind a long-lived worker/session to one device",
      "Serialize jobs within a single device",
      "Support stop, replace, and resume flows",
    ],
  };
}

export { createDeviceWorkerManager, DeviceWorkerManager } from "./manager.js";
