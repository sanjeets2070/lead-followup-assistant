// Builds workflow.json (import it in n8n: Workflows > Import from file).
// The Code nodes contain lead_logic.js verbatim, so what the tests check is what runs in n8n.
const fs = require("node:fs");
const path = require("node:path");

const logic = fs.readFileSync(path.join(__dirname, "lead_logic.js"), "utf8");

const intakeCode = `${logic}
// ---- n8n glue ----
const store = $getWorkflowStaticData('global');   // leads are remembered here between runs
const result = processLead($input.first().json.body, store, new Date().toISOString());
return result.emails.map((e) => ({ json: e }));
`;

const dueCode = `${logic}
// ---- n8n glue ----
const store = $getWorkflowStaticData('global');
return dueFollowUps(store, new Date().toISOString()).map((e) => ({ json: e }));
`;

const node = (n, name, type, typeVersion, position, parameters, extra = {}) => ({
  id: `b2c3d4e5-000${n}-4000-8000-00000000000${n}`, name, type, typeVersion, position, parameters, ...extra,
});

const workflow = {
  name: "Lead follow-up assistant (demo)",
  nodes: [
    node(1, "New lead (webhook)", "n8n-nodes-base.webhook", 2, [0, 0],
      { httpMethod: "POST", path: "lead-intake", responseMode: "onReceived", options: {} },
      { webhookId: "b2c3d4e5-1001-4000-8000-000000000001" }),
    node(2, "Score and draft", "n8n-nodes-base.code", 2, [260, 0],
      { language: "javaScript", mode: "runOnceForAllItems", jsCode: intakeCode }),
    node(3, "Every morning", "n8n-nodes-base.scheduleTrigger", 1.2, [0, 220],
      { rule: { interval: [{ field: "days", daysInterval: 1, triggerAtHour: 9 }] } }),
    node(4, "Find due follow-ups", "n8n-nodes-base.code", 2, [260, 220],
      { language: "javaScript", mode: "runOnceForAllItems", jsCode: dueCode }),
    node(5, "Send email", "n8n-nodes-base.emailSend", 2.1, [520, 110],
      { fromEmail: "you@example.com", toEmail: "={{ $json.to }}", subject: "={{ $json.subject }}", emailFormat: "text", text: "={{ $json.text }}", options: {} }),
  ],
  connections: {
    "New lead (webhook)": { main: [[{ node: "Score and draft", type: "main", index: 0 }]] },
    "Score and draft": { main: [[{ node: "Send email", type: "main", index: 0 }]] },
    "Every morning": { main: [[{ node: "Find due follow-ups", type: "main", index: 0 }]] },
    "Find due follow-ups": { main: [[{ node: "Send email", type: "main", index: 0 }]] },
  },
  active: false,
  settings: { executionOrder: "v1" },
  pinData: {},
};

if (require.main === module) {
  fs.writeFileSync(path.join(__dirname, "workflow.json"), JSON.stringify(workflow, null, 2) + "\n");
  console.log("Wrote workflow.json with", workflow.nodes.length, "nodes");
}
module.exports = { workflow, intakeCode, dueCode };
