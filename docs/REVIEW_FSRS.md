# Local spaced repetition (FSRS)

StudyApp's existing Flashcards and Review screens use the same local scheduler
through the transactional rating service. The three existing ratings are mapped
to FSRS Again, Hard and Good (Known). No AI model, API, connection or network
request is needed. The default retention target is 90%; one ten-minute learning
and relearning step is retained. FSRS estimates each card's difficulty,
stability and recall probability from the user's ratings and intervals. It uses
the library's default model parameters, not a separately trained per-user model.

New ratings store versioned FSRS memory state alongside the existing card ID,
rating, counters and dates. Old progress is not rewritten on upgrade: existing
due dates and review history remain unchanged until the next real rating of
that card. At that moment the old interval and last rating seed the scheduler;
they are only an approximation because old state has no FSRS memory history.
Backups and selective archives accept both legacy and FSRS records. Use a
FSRS-capable StudyApp version to restore backups that contain new state.

StudyApp uses MIT-licensed `ts-fsrs` 5.4.2 (FSRS-6), pinned for the existing
Node 22 build pipeline. Its full license is distributed with the app in
`licenses/ts-fsrs-MIT.txt`. No source code from the AGPL Anki application is used.
