# Lead follow-up assistant (n8n)

An n8n workflow for people who sell services. When an enquiry arrives it scores it, sends the sender a first reply, alerts you with the score and reasons, and then sends up to three polite follow-ups until the lead replies or the sequence ends.

All data in this repository is fictional.

## What happens

| Step | Result |
| --- | --- |
| Enquiry arrives (form or any tool that can POST JSON) | Checked for a name and valid email; spam and repeat enquiries within 30 days are dropped |
| Scoring | Budget, urgency words, business email, phone, company and message length give a score and a hot / warm / cold label with the reasons |
| First reply | Sent to the lead straight away; hot leads are told you will answer today |
| Owner alert | Email to you, subject starts with [HOT], [WARM] or [COLD] |
| Follow-ups | Day 2, 5 and 9 after the enquiry, one email per day at most, sent by a daily 9 am schedule |
| Lead replied | POST `{"event": "replied", "email": "..."}` to the same URL and follow-ups stop |

Rules, not AI: every email is a fixed template, so nothing is invented.

## Set it up

1. In n8n choose Import from file and select `workflow.json`.
2. Edit the `CONFIG` block at the top of both Code nodes (they hold the same code): business name, your name, your email, follow-up days, spam words.
3. In the `Send email` node, choose an SMTP credential and set the from address.
4. Point your enquiry form at the production URL of the `lead-intake` webhook. A sample body is in `sample_payloads/lead.json`.
5. Activate the workflow.

To change the rules, edit `lead_logic.js` and run `npm run build` to regenerate `workflow.json`.

## Test it

```bash
npm test      # 18 tests, Node 18 or newer, no packages to install
```

They cover validation, scoring, spam, duplicates, the follow-up timing, stopping on reply, and running the workflow's embedded code with n8n's variables.

## Limits

- **Not yet run inside a live n8n instance.** The file follows n8n's documented node formats and its code is tested. If an import warning appears, re-select the node version or credential.
- **Replies are not detected automatically.** You (or another automation) must send the `replied` event, otherwise follow-ups continue. Reading your inbox is a different job.
- **Leads live in the workflow's static data**, which only persists while the workflow is active and is not a CRM. For real volume, store leads in a sheet or database.
- **Email only.** Check your local rules on unsolicited follow-ups; only contact people who made an enquiry.
- **Keyword spam filter.** It will miss some spam and could flag a rare real enquiry; flagged ones are dropped silently.
- **Follow-ups run once a day**, so timing is to the day, not the hour.

## Files

| File | Purpose |
| --- | --- |
| `workflow.json` | The importable n8n workflow |
| `lead_logic.js` | Scoring, templates, follow-up schedule |
| `build_workflow.js` | Builds `workflow.json` from `lead_logic.js` |
| `sample_payloads/` | Example enquiry |
| `test/` | Automated tests |

## Licence

MIT
