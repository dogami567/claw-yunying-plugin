import { MODULE_LAYERS, PLUGIN_BOUNDARIES } from "../src/index.js";

const expected = ["control-plane", "skills", "jobs", "device-worker", "runtime"];
const ids = MODULE_LAYERS.map((item) => item.id);

for (const id of expected) {
  if (!ids.includes(id)) {
    throw new Error(`Missing skeleton module: ${id}`);
  }
}

if (!PLUGIN_BOUNDARIES.controlPlane || !PLUGIN_BOUNDARIES.runtimeBridge) {
  throw new Error("Plugin boundaries are incomplete");
}

console.log(
  JSON.stringify(
    {
      ok: true,
      modules: ids,
      boundaries: Object.keys(PLUGIN_BOUNDARIES),
    },
    null,
    2,
  ),
);
