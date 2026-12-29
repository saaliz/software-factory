# Domain glossary and decision records

Read with the `coding` skill when you name a domain concept, meet a word the requirements and the code use differently, or make a choice a later reader will wonder about. Why: an agent that reads "account" in a criterion and `User` in the code guesses which is meant, and two modules guess differently. One agreed word per concept removes the guess for every later session.

## The glossary

- **One glossary per project**, where `factory/project.md` says (for example `docs/glossary.md`); a product with clearly separate areas may keep one per area with a short map that says how they relate. Create it when the first term is settled, not before.
- **One entry per term**: the term in bold, one or two sentences on what it is (not what the code does with it), and the words to avoid for it. For example: **Borrower**: a person allowed to take items out in their own name. *Avoid*: user, customer.
- **No implementation detail.** No table names, classes, endpoints or flags. The glossary says what the business means; the code follows it. It is not a spec and not a notes page.
- **Only this product's terms.** General programming words do not belong.
- **Code uses the glossary's words**: class, method, event and column names. A rename to match the glossary in code you are already changing is in scope; a rename across modules is a contract change (`references/contracts.md`).

The glossary sits below the requirements in the authority order. Changing what a term means is a change to `factory/` or `docs/` that the owner's process governs: propose it, do not settle it alone.

## Challenge fuzzy and conflicting terms

- **A term used two ways** (the requirement says "order" for a customer's request, the code means the sequence of a list): stop that criterion and ask, naming both sources and lines. Do not pick one silently.
- **A vague or overloaded word** ("record", "account", "status"): propose the precise term the glossary should hold, with one example of each meaning it could have had.
- **Test the boundary with a concrete case** (for example, in a lending library): can a borrower also be a staff member? What is a membership between two renewals? A case the sources do not answer is a question, not a guess.
- **Code that disagrees with a stated rule** is reported, with both places.

## Decision records: only when all three hold

Record a decision only when it is:

1. **Hard to reverse**: changing your mind later costs real work or data;
2. **Surprising without context**: a later reader would ask why it was done this way;
3. **A real trade-off**: there were genuine alternatives, and this one was picked for stated reasons.

If any one is missing, do not write one: say it in the build note instead. A record is a short paragraph: the context, the decision, why. In this factory an accepted decision binds code through its rule card (the `product-manager` skill), and only the owner accepts: a builder proposes the record in its report, it does not write it into the decisions folder.
