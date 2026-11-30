# Adaptive interview

Work from outcome to constraints. Explain unfamiliar terms using the user's product. Record answers in factory/project.md with their sources.

| Round | Questions to resolve | Decision it enables |
|---|---|---|
| Outcome | Who uses it? What do they do today? What should the first working version change? | Product statement, primary user, first journey |
| Scope | What must work first? What can wait? What would make the result unacceptable? | Observable criteria and exclusions |
| Starting point | Is there existing code, data, design, hosting or an integration to preserve? | Brownfield compatibility or a new project |
| Constraints | Who maintains it? Where must it run? What budget or deadline is real? | Smallest viable stack and operating profile |
| Data and access | What is stored? Who may see or change it? Are there separate organizations, sensitive records or retention rules? | Storage, authorization and risk seats, only if applicable |
| Reliability | What happens if it is slow, offline, duplicated or unavailable? What loss is tolerable? | Failure semantics, latency and recovery targets |
| Interaction | Is there a screen, command, API, scheduled job or device? Any accessibility, language or offline needs? | Relevant frontend/backend/device expertise |
| Ownership | Who resolves product gaps? Who may release or change live data? What is already authorized? | Decision rights and bounded autonomy |

Use optional follow-ups: a payment feature needs reconciliation and financial-domain questions; a recurring local schedule needs zone and daylight-saving semantics; an external API needs ownership, quotas and sandbox access. Do not ask all of these for a static page.

For a user who cannot answer a technical question, offer one recommended choice and a meaningful alternative with costs. An unselected recommendation remains proposed. Read evidence already available before asking the user to repeat it.

Stop interviewing when the first journey can be specified with known constraints and owned gaps. Further questions can be asked when later work makes them relevant. “Complete every field” is not a reason to delay a useful small build.
