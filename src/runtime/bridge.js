import { appendJobEvent } from "../jobs/index.js";

function createRuntimeStageError(code, message, extras = {}) {
  const error = new Error(message);
  error.name = "RuntimeStageError";
  error.code = code;
  Object.assign(error, extras);
  return error;
}

function normalizeRuntimeStageError(error) {
  if (typeof error?.code === "string" && error.code.startsWith("RUNTIME_")) {
    return error;
  }

  return createRuntimeStageError(
    "RUNTIME_FAILED",
    error instanceof Error ? error.message : String(error),
    { cause: error },
  );
}

export async function runRuntimeStage({ rootDir, jobId, bridge, request }) {
  const runtimeEvents = [];

  try {
    const result = await bridge.runStage(
      {
        ...request,
        jobId,
      },
      {
      onEvent: async (event) => {
        runtimeEvents.push(event);
        await appendJobEvent({
          rootDir,
          jobId,
          type: `runtime.${event.type}`,
          payload: event,
        });
      },
      },
    );

    if (result.status === "failed") {
      throw createRuntimeStageError(result.finalEvent?.code ?? "RUNTIME_FAILED", result.message ?? "Runtime failed", {
        result,
      });
    }

    if (result.status === "stopped") {
      throw createRuntimeStageError("RUNTIME_STOPPED", result.message ?? "Runtime stopped", {
        result,
      });
    }

    return result;
  } catch (error) {
    const normalizedError = normalizeRuntimeStageError(error);
    const hasRecordedRuntimeError = runtimeEvents.some((event) => event?.type === "error");

    if (!hasRecordedRuntimeError && normalizedError.code !== "RUNTIME_STOPPED") {
      await appendJobEvent({
        rootDir,
        jobId,
        type: "runtime.error",
        payload: {
          code: normalizedError.code,
          message: normalizedError.message,
          result: normalizedError.result ?? null,
        },
      });
    }

    throw normalizedError;
  }
}
