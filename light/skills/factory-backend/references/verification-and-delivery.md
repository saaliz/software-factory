# Verification and delivery

Choose checks by what they prove. Unit checks prove a rule; contracts prove boundary assumptions; real integration proves assembly; migration rehearsals prove a supported data transition; an end-to-end journey proves the behavior it exercises. None substitutes for all the others.

- Match criteria to evidence and counterexamples. Include relevant denial, concurrency, timeout, duplicate and partial-failure paths; avoid a universal matrix unrelated to the feature.
- During repairs use the reviewed affected-test mapping and keep compile/static checks. Unsupported adapters remain a gap. At delivery run explicitly required full checks and sealed commands.
- Keep acceptance author and reviewer independent of the builder. Derive tests from requirements. Show the counterexample fails at behavior after valid setup, restore correct code and seal the suite.
- Inspect tested revision, environment, fixtures and result. A successful command proves only what it checks. Skipped checks and mocked external boundaries remain visibly unverified.
- Before release check deployment configuration, schema/application compatibility and the build artifact. Identify rollout owner, smoke journey, stop signal and appropriate rollback or forward repair.
- Use staged rollout or feature flags when justified. Give temporary flags an owner and removal condition. Database contraction may need a later release after old readers are gone.
- After an authorized release verify the actual journey and telemetry. If deployment is outside scope, leave a concrete release candidate and evidence; do not claim it is deployed.

Return defects to their owning layer and improve the check that missed them. After a complete review, address recorded findings and changed behavior; explicitly escalate new scope instead of repeatedly broadening the review.
