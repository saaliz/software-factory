# Owner decisions for the factory improvements plan (7 Dec 2026)

Asked in one batch in the kit session of 7 Dec 2026, after the plan's independent check was clear. Each answer is the option the owner chose, in the words shown to them. The plan is `2026-12-07-factory-improvements-plan.md`; the evidence is `2026-12-07-factory-research.md`.

| # | Question, as asked | Owner's words | Not chosen |
|---|---|---|---|
| D1 | "On the session budget: I replayed Bayan's real coordinating sessions (12,299 calls) under each budget. It is a setting, so you can start loose and tighten after a week of measuring. Where should it start?" | "300k or 500 calls (Recommended)" | "200k or 300 calls"; "400k, no call limit"; "No budget" |
| D2 | "83% of calls from Bayan's main checkout use the top model. Should routing and status work run on the middle tier, with the top tier kept for rulings, plan writing and reviews?" | "Yes, middle tier (Recommended)" | "No, keep top tier" |
| D3 | "The kit ships 23 skill folders in three generations. How far should it fold? Your 3 December decision folded the step skills in Bayan and kept the scenario skills unchanged; it did not name the five layer skills (seams, integrate, migrations, business logic, backend)." | "Fold to 10 (Recommended)": the 8 scenario skills unchanged, onboarding, and one factory skill that holds the step skills and the layer skills as reference files | "Step skills only"; "Leave as is" |
| D4 | "Before review, should a builder have to record one real call for each port through the real entry point, as the app's own database role?" | "Yes, require it (Recommended)": a `Real path:` line per port, or `none` with a reason; the gate starts no review without it | "No" |
| D5 | "From now on, should the kit refuse an edit to a migration that has reached the main branch, so a change is always a new migration?" | "Yes, from now on (Recommended)": nothing already edited is redone | "No" |
| D6 | "Bayan's per-ticket gate takes a median of 18 minutes ... Should [lint and types] run only on the projects a ticket touches, with the full run kept for the test window?" | "Yes, scope them (Recommended)" | "Keep the full run" |
| D7 | "The scheduled test-window job you approved on 6 December fails every time with 'Operation not permitted' ... Only you can grant that, in System Settings under Privacy and Security. Will you grant it?" | "I'll grant it (Recommended)" | "Not now" |

Notes:
- D1 was first asked with 200,000 tokens or 300 calls as the recommendation. The owner answered "How do I know what is best?". The budgets were then replayed against the real sessions (research file, section 1, "Replay of four budgets") and the question asked again with the figures. The starting budget is 300,000 tokens of context or 500 calls; it is tightened to 200,000 or 300 after a week if no hand-over lost work.
- D7 is the owner's own action. No session changes a system setting.
- D5 was asked with a sentence before the question: "On 24 November, 25 migration files that had already been applied were edited in place and 10 were renamed." That sentence was wrong. The check built for D5, run on those commits the same day, shows the migrations were rewritten on a lane branch before it reached main, and that no migration already on main was changed (research file, section 2, Migrations). The owner's answer stands as recorded until the owner says otherwise; the owner has been told the fact behind the question was wrong.
