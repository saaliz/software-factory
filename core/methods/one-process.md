# One process, end to end

State: proposed, not yet run, review by 2027-03-01

For whoever runs the line. One command and one record for each step from an idea to a removed folder. A step with no record did not happen; a second list or a hand step beside the command is how two states of one item appear.

| Step | Command (`branch.mjs` unless said) | Who | Recorded before the next step |
|---|---|---|---|
| 1 Pick and open branch and folder | `open` | orchestrator | item, owner, criteria, branch, base, folder |
| 2 Tests written and sealed | the test writer's own branch, then `join` | test writer, not the builder | sealed files and their hashes |
| 3 Tests approved | `tracker-cli.mjs approve` | a reader who is not the writer | the approval with its file list |
| 4 Build | `ready --compile <receipt>` | writer | a compile of this exact commit |
| 5 Read and join | `join --read-by` | merge owner | who read |
| 6 Build and test the frozen line | the project's own build and test commands | merge owner | receipts for that commit |
| 7 Main branch | `ship` | merge owner | one row an item |
| 8 Folder and branch removed | inside `ship`, or `close` | the tool, when the project turns removal on | removed, with date |
| 9 Report | `tracker-cli.mjs list`, `measures` | orchestrator | nothing new: read, never retyped |

After any merge, check the exit code AND search for conflict markers before a push: `git grep -nE "^(<{7}|>{7}|[|]{7})( |$)"` must find nothing.
