export function streamFixture(answer: string, sources: unknown[] = []) {
  return {
    contentType: "application/x-ndjson",
    body: [{ type: "start" }, { type: "text", text: answer },
      { type: "complete", answer, sources }].map((event) => JSON.stringify(event) + "\n").join(""),
  };
}
export function localTalkPayload(raw: Record<string, unknown>) {
  const { runId: _, ...body } = raw;
  return body;
}
