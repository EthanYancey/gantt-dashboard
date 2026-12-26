import { createHash } from "node:crypto";

export function schemaFingerprint(rows) {
  if (!Array.isArray(rows)) throw new Error("schema rows must be an array");
  const normalized = rows.map((row) => [String(row.type), String(row.name), String(row.tbl_name), row.sql == null ? null : String(row.sql)])
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  return "sha256:" + createHash("sha256").update(JSON.stringify(normalized)).digest("hex");
}

export function canAutoCompensate({ databaseChange, beforeSchema, afterSchema }) {
  return databaseChange === "none" && beforeSchema !== null && beforeSchema === afterSchema;
}

export function canManualRollback({ currentSchema, targetRecord, lineage }) {
  if (!currentSchema || !targetRecord || !Array.isArray(lineage)) return false;
  if (targetRecord.schemaAfter !== currentSchema || !lineage.some((item) => item && item.releaseId === targetRecord.releaseId)) return false;
  return lineage.every((item) => item && item.databaseChange === "none" && item.schemaBefore === currentSchema);
}
