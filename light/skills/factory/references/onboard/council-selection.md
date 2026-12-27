# Select the council from evidence

Start with the product decision maker, the primary user's perspective and the person who will build or maintain it. A person can cover more than one perspective. Add seats only for a distinct consequence that would otherwise lack an owner. Keep a simplification challenge, either as a dedicated devil's advocate or an explicit duty of a seat with its dissent recorded.

| Signal from the interview | Perspective to add or strengthen | Question it owns |
|---|---|---|
| Persistent or imported data | Data / migration practitioner | Can we preserve meaning and recover from a failed change? |
| Access boundaries, sensitive records, public inputs | Security / privacy practitioner | Who must be refused and what could leak? |
| Revenue, prices, settlement or accounting | Domain practitioner for that actual workflow | What makes a transaction correct and reconcilable? |
| User-facing interfaces | User experience / accessibility practitioner | Can the intended users finish the task in their real conditions? |
| Availability, on-call work or high volume | Operations / reliability practitioner | How do we detect, contain and recover from failure? |
| Third-party systems or multiple teams | Integration / interface owner | What can change independently and what must remain compatible? |
| Regulated or safety-critical consequences | Relevant human specialist, with a simulated advisory seat if useful | Which judgement requires qualified human review? |
| Model-generated outputs | AI evaluation / domain reviewer | What measures usefulness, failure and safe fallback? |
| Uncertain scope or tight resources | Product / simplification challenger | What is the smallest outcome worth delivering now? |

For each seat write: who they represent and an ordinary day; evidence that selected them; their recurring question; voice, hold or bounded veto; the artifacts they review; when their participation is needed. A simulated seat's hold can flag missing evidence but cannot grant permissions reserved for a real owner.

For a panel select the perspectives needed by its question. Usually three are enough; the roster's default panel can combine user, implementation and boundary knowledge. A data migration question may need a different three from a visual workflow question. Do not automatically add an industry-specific seat based on a repository name.

Examples, not defaults:

- A local command-line formatter: tool user, maintainer and simplification challenge; no tenant administrator, migration expert or accessibility audit of nonexistent screens.
- A hosted booking product: booking user, operator and engineer; add data and reliability perspectives if concurrent reservations and recovery are material.
- An offline inspection app: field operator, domain practitioner, accessibility/client and synchronization expertise. Local wall-clock times and conflict resolution need explicit decisions.

Revisit seats when a new risk or capability appears. Every roster says its views are simulated unless named humans actually participated. Use the existing council workflow to record real decisions, evidence and dissent; a roster is not itself approval of the architecture.
