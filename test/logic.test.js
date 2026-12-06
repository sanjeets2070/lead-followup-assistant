const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const L = require("../lead_logic.js");

const sample = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "sample_payloads", "lead.json"), "utf8"));
const T0 = "2026-12-01T09:00:00Z";
const plus = (days) => new Date(new Date(T0).getTime() + days * 86400000).toISOString();

test("validation needs a name and a valid email, and tidies the input", () => {
  assert.strictEqual(L.validateLead({}).ok, false);
  assert.strictEqual(L.validateLead({ name: "A", email: "not-an-email" }).ok, false);
  const v = L.validateLead({ name: " Ravi Rao ", email: " RAVI@Example.com ", budget: "Rs 25,000" });
  assert.strictEqual(v.ok, true);
  assert.strictEqual(v.lead.email, "ravi@example.com");
  assert.strictEqual(v.lead.budget, 25000);
  assert.deepStrictEqual(L.validateLead(null).errors.length, 2);
});

test("an urgent, funded, business-email lead is hot", () => {
  const s = L.scoreLead(L.validateLead(sample).lead);
  assert.strictEqual(s.temperature, "hot");
  assert.ok(s.score >= 50);
  assert.ok(s.reasons.some((r) => /urgent/.test(r)));
});

test("a thin gmail lead is cold; a middling one is warm", () => {
  assert.strictEqual(L.scoreLead(L.validateLead({ name: "A", email: "a@gmail.com", message: "hi" }).lead).temperature, "cold");
  const warm = L.validateLead({ name: "B", email: "b@shop.example", phone: "99999", budget: 20000 }).lead;
  assert.strictEqual(L.scoreLead(warm).temperature, "warm");
});

test("spam is detected and gets no reply", () => {
  const store = {};
  const r = L.processLead({ name: "Sam", email: "sam@seo.example", message: "Cheap SEO services and backlinks!" }, store, T0);
  assert.strictEqual(r.status, "spam");
  assert.deepStrictEqual(r.emails, []);
  assert.deepStrictEqual(store.leads || {}, {});
});

test("a good lead produces a customer reply and an owner alert, and is stored", () => {
  const store = {};
  const r = L.processLead(sample, store, T0);
  assert.strictEqual(r.status, "ok");
  assert.deepStrictEqual(r.emails.map((e) => e.kind), ["customer", "owner"]);
  assert.strictEqual(r.emails[0].to, "rhea@brightcafe.example");
  assert.match(r.emails[0].text, /today/);
  assert.match(r.emails[1].subject, /^\[HOT\] New lead: Rhea Kapoor \(Bright Cafe\)/);
  assert.ok(store.leads["rhea@brightcafe.example"]);
});

test("invalid leads are rejected with reasons", () => {
  const r = L.processLead({ name: "", email: "x" }, {}, T0);
  assert.strictEqual(r.status, "rejected");
  assert.strictEqual(r.errors.length, 2);
});

test("the same email within 30 days is a duplicate; after 30 days it is new", () => {
  const store = {};
  L.processLead(sample, store, T0);
  assert.strictEqual(L.processLead(sample, store, plus(10)).status, "duplicate");
  assert.strictEqual(L.processLead(sample, store, plus(31)).status, "ok");
});

test("follow-ups are sent on day 2, 5 and 9, once each, then stop", () => {
  const store = {};
  L.processLead(sample, store, T0);
  assert.strictEqual(L.dueFollowUps(store, plus(1)).length, 0);
  const d2 = L.dueFollowUps(store, plus(2));
  assert.strictEqual(d2.length, 1);
  assert.match(d2[0].subject, /Following up/);
  assert.strictEqual(L.dueFollowUps(store, plus(2)).length, 0);
  assert.strictEqual(L.dueFollowUps(store, plus(5)).length, 1);
  const d9 = L.dueFollowUps(store, plus(9));
  assert.match(d9[0].subject, /Closing your enquiry/);
  assert.strictEqual(L.dueFollowUps(store, plus(30)).length, 0);
});

test("a late run sends one follow-up at a time, not all three at once", () => {
  const store = {};
  L.processLead(sample, store, T0);
  assert.strictEqual(L.dueFollowUps(store, plus(20)).length, 1);
  assert.strictEqual(L.dueFollowUps(store, plus(21)).length, 1);
});

test("marking a lead as replied stops follow-ups", () => {
  const store = {};
  L.processLead(sample, store, T0);
  const r = L.processLead({ event: "replied", email: "RHEA@brightcafe.example" }, store, plus(1));
  assert.strictEqual(r.status, "marked_replied");
  assert.strictEqual(L.dueFollowUps(store, plus(6)).length, 0);
  assert.strictEqual(L.processLead({ event: "replied", email: "nobody@x.example" }, store, plus(1)).status, "not_found");
});

test("empty store and bad input do not throw", () => {
  assert.deepStrictEqual(L.dueFollowUps({}, T0), []);
  assert.deepStrictEqual(L.dueFollowUps(undefined, T0), []);
  assert.strictEqual(L.processLead(undefined, {}, T0).status, "rejected");
});
