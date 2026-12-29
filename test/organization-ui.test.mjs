import assert from "node:assert/strict";
import test from "node:test";

import { buildOrganizationMarkup } from "../skills/gantt-dashboard/assets/dashboard/app.js";
import { translate } from "../skills/gantt-dashboard/assets/dashboard/i18n.js";

const ORGANIZATION = {
  pendingCount: 1,
  candidates: [{
    id: "org_0123456789abcdef",
    relativePath: ".gantt-dashboard/notes<script>.txt",
    sourceKind: "legacy_unknown_file",
    detectedBy: ["legacy-store-name-scan"],
    reason: "Unknown file inside legacy store.",
    uncertainty: "Ownership is not proven.",
    suggestedDestination: "recovery/reviewed/01234567/notes.txt",
  }],
};

test("organization review markup lists path, reasons, destination, and escaped values", () => {
  const html = buildOrganizationMarkup(ORGANIZATION, "en");
  assert.match(html, /name="organization-candidate" value="org_0123456789abcdef"/);
  assert.match(html, /\.gantt-dashboard\/notes&lt;script&gt;\.txt/);
  assert.match(html, /Detected: Unknown file inside legacy store/);
  assert.match(html, /Why uncertain: Ownership is not proven/);
  assert.match(html, /Suggested destination: recovery\/reviewed\/01234567\/notes\.txt/);
  assert.match(html, /legacy-store-name-scan/);
  assert.equal(html.includes("<script>"), false);
  assert.equal(translate("zh", "organization_accept"), "整理所选");
  assert.equal(translate("zh", "organization_reject"), "不整理所选");
});
