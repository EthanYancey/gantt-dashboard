import { runChecked } from "./command-runner.mjs";
import { schemaFingerprint } from "./schema-compat.mjs";

export function readSchemaFingerprint(database, { run = runChecked } = {}) {
  if (!database.startsWith("/") || database.includes("..")) throw new Error("database path must be absolute");
  const sql = "SELECT json_group_array(json_object('type',type,'name',name,'tbl_name',tbl_name,'sql',sql)) FROM (SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name);";
  const output = run("sqlite3", ["-readonly", database, sql]);
  return schemaFingerprint(JSON.parse(output));
}
