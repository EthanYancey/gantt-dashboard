import { acquireDeploymentLock } from "./deployment-lock.mjs";
import { readDeploymentState, atomicWriteJson } from "./state-store.mjs";
import { executeTransaction } from "./transaction.mjs";

export async function coordinateDeployment({ operation, releaseId, statePath, lockPath, inspectSchema, prepare, apply, verify, restore }) {
  const lock = acquireDeploymentLock(lockPath);
  try {
    const state = readDeploymentState(statePath);
    if (operation === "rollback" && !state.rollbackLineage.some((item) => item.releaseId === releaseId)) throw new Error("rollback target is outside compatible lineage");
    const prepared = await prepare({ operation, releaseId, state });
    await inspectSchema({ operation, releaseId, state, prepared });
    const result = await executeTransaction({ previous: state.current, target: releaseId, journal: { releaseId, operation }, save: () => {}, apply: (id) => apply({ id, prepared }), verify: (id) => verify({ id, prepared }), restore: (previous) => restore({ releaseId: previous, state }) });
    atomicWriteJson(statePath, { ...state, current: releaseId, previous: state.current });
    return result;
  } finally { lock.release(); }
}
