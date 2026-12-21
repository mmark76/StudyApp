# Windows Local AI learning goals

This action uses one selected study file and samples up to three readable
excerpts. Ollama runs through the existing local-only endpoint with no tool
calls, web search, or remote fallback. Connected ChatGPT requires a separate
confirmation naming the file and excerpt count, using a bounded dedicated
loopback endpoint and the existing plan inference transport with
`store: false`. Nothing changes in the general text-only Talk Bar or the
manual Learning Goals view.

Drafts describe 3–6 measurable activities supported by specific source quotes.
Untrusted material and output are not instructions. The UI validates the
bounded structure, measurable verb, and verbatim evidence and shows each goal
for review. Evidence is not proof of semantic correctness. Explicit Save
creates a new local practice chapter with the reviewed objectives, preserving
existing chapters and manual learning goals. The existing Core Knowledge
Learning Goals view reads the saved objectives.
