export async function executeTransaction({ previous, target, journal, save, apply, verify, restore }) {
  save({ ...journal, status: "applying", previous, target });
  try {
    await apply(target);
    await verify(target);
    save({ ...journal, status: "succeeded", previous, target });
    return { compensated: false };
  } catch (error) {
    save({ ...journal, status: "compensating", previous, target, failure: String(error?.message ?? error) });
    try {
      await restore(previous);
      await verify(previous);
      save({ ...journal, status: "compensated", previous, target });
      throw new Error(`deployment failed and was compensated: ${error?.message ?? error}`);
    } catch (compensationError) {
      if (String(compensationError.message).startsWith("deployment failed and was compensated")) throw compensationError;
      save({ ...journal, status: "compensation_failed", previous, target, failure: String(compensationError?.message ?? compensationError) });
      throw new Error(`deployment and compensation failed: ${compensationError?.message ?? compensationError}`);
    }
  }
}
