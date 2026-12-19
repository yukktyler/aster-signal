import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const workflow = readFileSync(".github/workflows/deploy-cloudflare.yml", "utf8");
assert.match(workflow, /^on:\n  workflow_dispatch:/m, "Production deployment must be manual-only");
assert.doesNotMatch(workflow, /^  push:/m, "A push must never deploy production automatically");
assert.doesNotMatch(workflow, /^  pull_request:/m, "A pull request must never deploy production automatically");
assert.match(workflow, /confirm_tp4_tp5_migration:/, "Explicit D1 migration confirmation input is required");
assert.match(workflow, /default: false/, "Migration confirmation must default to false");
assert.match(workflow, /steps\.migration\.outputs\.confirmed == 'true'/, "Deploy must be blocked without migration confirmation");
assert.match(workflow, /steps\.credentials\.outputs\.available == 'true'/, "Deploy must require Cloudflare credentials");
assert.match(workflow, /scripts\/smoke-test\.mjs/, "A production smoke test must follow deployment");

const runbook = readFileSync("docs/PRODUCTION_READINESS.md", "utf8");
assert.match(runbook, /backing up production D1/i, "Runbook must require a production D1 backup");
assert.match(runbook, /operator attestation/i, "Runbook must clarify that confirmation is not automatic schema inspection");
console.log("Production release gate contract passed.");
