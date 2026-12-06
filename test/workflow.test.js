const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { workflow, intakeCode, dueCode } = require("../build_workflow.js");

const lead = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "sample_payloads", "lead.json"), "utf8"));

// Runs a Code node's source the way n8n does: with $input and $getWorkflowStaticData in scope.
function runCodeNode(source, json, staticData) {
  const fn = new Function("$input", "$getWorkflowStaticData", `return (function(){ ${source} })();`);
  return fn({ first: () => ({ json }) }, () => staticData);
}

test("workflow.json on disk matches the generator", () => {
  const onDisk = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "workflow.json"), "utf8"));
  assert.deepStrictEqual(onDisk, JSON.parse(JSON.stringify(workflow)));
});

test("connections point at real nodes and ids and names are unique", () => {
  const names = workflow.nodes.map((n) => n.name);
  assert.strictEqual(new Set(names).size, names.length);
  assert.strictEqual(new Set(workflow.nodes.map((n) => n.id)).size, names.length);
  for (const [from, c] of Object.entries(workflow.connections)) {
    assert.ok(names.includes(from), from);
    for (const branch of c.main) for (const link of branch) assert.ok(names.includes(link.node), link.node);
  }
});

test("the intake code returns a customer email and an owner alert as n8n items", () => {
  const store = {};
  const items = runCodeNode(intakeCode, { body: lead }, store);
  assert.deepStrictEqual(items.map((i) => i.json.kind), ["customer", "owner"]);
  assert.ok(store.leads["rhea@brightcafe.example"]);
});

test("a bad lead returns no items instead of failing the run", () => {
  assert.deepStrictEqual(runCodeNode(intakeCode, { body: { name: "x" } }, {}), []);
});

test("the daily code sends nothing for a lead created just now", () => {
  const store = {};
  runCodeNode(intakeCode, { body: lead }, store);
  assert.deepStrictEqual(runCodeNode(dueCode, {}, store), []);
});

test("the daily code sends a follow-up once a lead is old enough", () => {
  const store = {};
  runCodeNode(intakeCode, { body: lead }, store);
  store.leads["rhea@brightcafe.example"].created -= 3 * 86400000;
  const items = runCodeNode(dueCode, {}, store);
  assert.strictEqual(items.length, 1);
  assert.strictEqual(items[0].json.kind, "followup");
});

test("both paths feed the same Send email node, which reads to/subject/text", () => {
  const send = workflow.nodes.find((n) => n.name === "Send email");
  assert.strictEqual(send.parameters.toEmail, "={{ $json.to }}");
  assert.strictEqual(send.parameters.subject, "={{ $json.subject }}");
  assert.strictEqual(send.parameters.text, "={{ $json.text }}");
  const feeders = Object.entries(workflow.connections).filter(([, c]) => c.main[0].some((l) => l.node === "Send email")).map(([k]) => k);
  assert.deepStrictEqual(feeders.sort(), ["Find due follow-ups", "Score and draft"]);
});
