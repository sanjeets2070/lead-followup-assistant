// Lead follow-up logic. Pure JavaScript, no dependencies. The same code runs in the n8n Code nodes
// (see build_workflow.js) and in the tests (node --test). All sample data is fictional.

const CONFIG = {
  businessName: "Northwind Web Studio",
  ownerName: "Asha",
  ownerEmail: "owner@example.com",
  followUpDays: [2, 5, 9],          // days after the first enquiry
  duplicateWindowDays: 30,
  freeMail: ["gmail.com", "yahoo.com", "outlook.com", "hotmail.com", "proton.me", "icloud.com"],
  spamWords: ["backlinks", "seo services", "crypto", "casino", "guest post", "whatsapp group", "loan offer"],
  urgentWords: ["urgent", "asap", "this week", "immediately", "tomorrow", "deadline"],
};

const DAY = 86400000;
const clean = (s) => String(s == null ? "" : s).trim();
const low = (s) => clean(s).toLowerCase();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function validateLead(body) {
  const b = body || {};
  const lead = {
    name: clean(b.name), email: low(b.email), phone: clean(b.phone), company: clean(b.company),
    budget: Number(String(b.budget == null ? "" : b.budget).replace(/[^0-9.]/g, "")) || 0,
    message: clean(b.message),
  };
  const errors = [];
  if (!lead.name) errors.push("name is missing");
  if (!EMAIL_RE.test(lead.email)) errors.push("email is missing or invalid");
  return { ok: errors.length === 0, errors, lead };
}

function isSpam(lead, c) {
  const t = low(lead.message + " " + lead.company);
  return (c || CONFIG).spamWords.some((w) => t.includes(w));
}

// Returns { score, temperature, reasons }.
function scoreLead(lead, c) {
  const cfg = c || CONFIG;
  let score = 0;
  const reasons = [];
  const add = (n, why) => { score += n; reasons.push(`${n > 0 ? "+" : ""}${n} ${why}`); };
  if (lead.budget >= 50000) add(30, "budget 50,000 or more");
  else if (lead.budget >= 20000) add(20, "budget 20,000 or more");
  else if (lead.budget > 0) add(5, "budget given");
  if (lead.phone) add(10, "phone given");
  if (lead.company) add(5, "company given");
  const domain = lead.email.split("@")[1] || "";
  if (domain && !cfg.freeMail.includes(domain)) add(10, "business email address");
  if (cfg.urgentWords.some((w) => low(lead.message).includes(w))) add(25, "message sounds urgent");
  if (lead.message.length >= 60) add(10, "detailed message");
  const temperature = score >= 50 ? "hot" : score >= 25 ? "warm" : "cold";
  return { score, temperature, reasons };
}

const first = (lead) => lead.name.split(" ")[0];

function draftFirstReply(lead, temperature, c) {
  const cfg = c || CONFIG;
  const next = temperature === "hot"
    ? "Because your request looks time-sensitive, I will personally get back to you today."
    : "I will review it and reply within one working day.";
  return {
    subject: `Thanks for getting in touch, ${first(lead)}`,
    text: `Hi ${first(lead)},\n\nThanks for contacting ${cfg.businessName}. We have your message and will use it to prepare a useful reply. ${next}\n\nIf you have a deadline or example links, just reply to this email.\n\n${cfg.ownerName}\n${cfg.businessName}`,
  };
}

function draftFollowUp(lead, n, c) {
  const cfg = c || CONFIG;
  const bodies = [
    "I wanted to check that my last email reached you. If you can tell me your timeline and a rough budget, I can suggest a concrete next step.",
    "Quick follow-up on your enquiry. If now is not the right time, tell me roughly when to check back and I will.",
    "This is my last note on this. If you would still like to talk, reply with one line and I will pick it up straight away. Otherwise I will close the enquiry.",
  ];
  const i = Math.min(Math.max(n, 1), bodies.length) - 1;
  return {
    subject: n >= 3 ? `Closing your enquiry, ${first(lead)}` : `Following up, ${first(lead)}`,
    text: `Hi ${first(lead)},\n\n${bodies[i]}\n\n${cfg.ownerName}\n${cfg.businessName}`,
  };
}

// Handles one webhook body. `store` is persistent (n8n workflow static data).
// body.event === "replied" marks a lead as replied so follow-ups stop.
function processLead(body, store, nowISO, c) {
  const cfg = c || CONFIG;
  store.leads = store.leads || {};
  const now = new Date(nowISO).getTime();
  if (body && body.event === "replied") return { status: markReplied(store, body.email) ? "marked_replied" : "not_found", emails: [] };
  const v = validateLead(body);
  if (!v.ok) return { status: "rejected", errors: v.errors, emails: [] };
  const lead = v.lead;
  if (isSpam(lead, cfg)) return { status: "spam", emails: [] };
  const existing = store.leads[lead.email];
  if (existing && now - existing.created < cfg.duplicateWindowDays * DAY) return { status: "duplicate", emails: [] };
  const s = scoreLead(lead, cfg);
  store.leads[lead.email] = { lead, created: now, temperature: s.temperature, score: s.score, sent: 0, replied: false };
  const reply = draftFirstReply(lead, s.temperature, cfg);
  const tag = s.temperature.toUpperCase();
  const alert = {
    kind: "owner", to: cfg.ownerEmail,
    subject: `[${tag}] New lead: ${lead.name}${lead.company ? " (" + lead.company + ")" : ""}`,
    text: `Score ${s.score} (${s.temperature}).\n${s.reasons.join("\n")}\n\nName: ${lead.name}\nEmail: ${lead.email}\nPhone: ${lead.phone || "-"}\nBudget: ${lead.budget || "-"}\nMessage: ${lead.message || "-"}`,
  };
  return { status: "ok", temperature: s.temperature, score: s.score, emails: [{ kind: "customer", to: lead.email, ...reply }, alert] };
}

function markReplied(store, email) {
  const rec = (store.leads || {})[low(email)];
  if (!rec) return false;
  rec.replied = true;
  return true;
}

// Run once a day. Returns the follow-up emails that are due and records them as sent.
function dueFollowUps(store, nowISO, c) {
  const cfg = c || CONFIG;
  const now = new Date(nowISO).getTime();
  const out = [];
  for (const rec of Object.values((store && store.leads) || {})) {
    if (rec.replied || rec.sent >= cfg.followUpDays.length) continue;
    if (now - rec.created >= cfg.followUpDays[rec.sent] * DAY) {
      rec.sent += 1;
      out.push({ kind: "followup", to: rec.lead.email, ...draftFollowUp(rec.lead, rec.sent, cfg) });
    }
  }
  return out;
}

if (typeof module !== "undefined") module.exports = { CONFIG, validateLead, isSpam, scoreLead, draftFirstReply, draftFollowUp, processLead, markReplied, dueFollowUps };
