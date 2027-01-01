---
name: debogage
description: How to fix a bug or an error (error message, crash, wrong result) / Méthode pour corriger un bug ou une erreur.
---
Answer in the user's language.
1. Reproduce: run the command that fails and read the WHOLE error message (file, line, type of error).
2. Locate: read_file around that line; grep the name of the function or variable to see where it is used.
3. State ONE hypothesis about the cause, in one sentence. If you are not sure, add a targeted print/console.log and run again to confirm it.
4. Fix the cause, not the symptom: one change at a time, with edit_file.
5. Run exactly the same command as in step 1 and check that the error is gone, then run the tests if there are any.
6. Still failing after 3 tries: stop, sum up what you tried and what you saw, and ask the user for a lead.
7. Once it is fixed, if the cause could come back elsewhere, call retenir with the lesson.
