# The seven steps of a module

State: trial on one project since 2026-12-26, review by 2027-03-01

For building a module, or several side by side. Steps 1 to 4 are done once for all of them; 5 and 6 run in parallel. Design comes before data work, because the tables come from the design.

| Step | Who | Comes out | Goes on only when |
|---|---|---|---|
| 1 Data and design (design first) | design lead | gaps closed for the main path; an open question is built as the strictest default, by name | every endpoint of the path has a rule, a permission key and its words |
| 2 Architecture reading | a reader who wrote none of it | one page: module borders, who owns each table, no direct read of another module's tables, a permission per action | no open "must change" |
| 3 Data | one writer (the data coordinator) | all tables of the main paths in one pass, numbers reserved once, row rules | signed |
| 4 Seams | one builder | every contract between modules as interface, event and stand-in | compiles in one build |
| 5 Logic and screens | one builder a module, own branch, in parallel | main path first, rare cases after | every line read |
| 6 Automated tests | an independent test writer, beside step 5 | set-ups repaired, missing tests written, run as the module's own list | run, nothing newly failing, reasons read |
| 7 Parallel work and join | merge owner | one candidate, one build, at fixed times | not worse than the main branch |

- A builder never waits for another module: it builds against the stand-in of step 4.
- A shared file (a permission list, migrations, seams) has one writer.
- A fault goes back to the step that made it. Three rounds, then an audit, never a fourth.
- Data, permission, personal-data and money parts are read line by line.
- A step counts as working for the user only when it can be done on their surface; a report says "tests only" or "on screen too".
