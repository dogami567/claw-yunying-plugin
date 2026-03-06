export function createRuntimeSkeleton() {
  return {
    id: "runtime",
    summary: "Bridges staged job instructions to a phone runtime and captures execution feedback.",
    responsibilities: [
      "Submit runtime actions for the current stage",
      "Capture step/log/end events",
      "Normalize runtime responses for planners and control plane",
    ],
  };
}

export { createAutoglmRuntimeBridge, AutoGlmRuntimeBridge } from "./autoglm-bridge.js";
export { runRuntimeStage } from "./bridge.js";
