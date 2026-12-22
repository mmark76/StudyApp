const paths = {
  book: "M8 4c-2-1.4-4-1.4-6-.5v9c2-.9 4-.9 6 .5 2-1.4 4-1.4 6-.5v-9c-2-.9-4-.9-6 .5Zm0 0v9",
  document: "M4 2h5l3 3v9H4z M7 8h2m-2 3h2",
  folder: "M2 5V3h5l2 2h5v8H2z",
  list: "M5 4h8M5 8h8m-8 4h8M2 4h.1M2 8h.1m-.1 4h.1",
  archive: "M2 3h12v3H2z M3 6v7h10V6m-7 3h4",
  external: "M9 2h5v5m0-5L7 9m5 0v4H3V4h4",
  help: "M14 8a6 6 0 1 0-12 0 6 6 0 0 0 12 0ZM6.5 6a1.5 1.5 0 1 1 2 1.4L8 8v.5m0 2h.01",
  info: "M14 8a6 6 0 1 0-12 0 6 6 0 0 0 12 0ZM8 7.5v3m0-5h.01",
  message: "M2 3h12v8H7l-4 3v-3H2z",
  shield: "M8 2 3 4v3c0 3 2.1 5.5 5 7 2.9-1.5 5-4 5-7V4z M6 8l1 1 3-3",
  chart: "M3 3v10h11M6 10V8m3 2V5m3 5V3",
  copyright: "M14 8a6 6 0 1 0-12 0 6 6 0 0 0 12 0ZM10 6a2.8 2.8 0 1 0 0 4",
  spark: "M8 2c0 4 2 6 6 6-4 0-6 2-6 6 0-4-2-6-6-6 4 0 6-2 6-6Z",
  terminal: "M2 3h12v10H2z m3 3 2 2-2 2m4 0h2",
  compare: "M3 5h10m-3-3 3 3-3 3M13 11H3m3-3-3 3 3 3",
  target: "M14 8a6 6 0 1 0-12 0 6 6 0 0 0 12 0ZM11 8a3 3 0 1 0-6 0 3 3 0 0 0 6 0Z",
  cards: "M5 3h9v8H5z m-3-5v8h9",
  repeat: "M3 7V4h10m-3-3 3 3-3 3m3 2v3H3m3-3-3 3 3 3",
  edit: "m3 10 7.5-7.5 3 3L6 13H3z m6-6 3 3",
  split: "M2 3h5v10H2z m7 0h5v10H9z",
  download: "M8 2v8M5 7l3 3 3-3M3 11v3h10v-3",
  language: "M14 8a6 6 0 1 0-12 0 6 6 0 0 0 12 0ZM2 8h12M8 2c-3 3-3 9 0 12 3-3 3-9 0-12Z",
  stop: "M4 4h8v8H4z",
  theme: "M13.5 9A5.5 5.5 0 0 1 7 2.5 5.5 5.5 0 1 0 13.5 9Z",
} as const;

export type WorkspaceMenuIconName = keyof typeof paths;

export function WorkspaceMenuIcon({ name }: { name: WorkspaceMenuIconName }) {
  return (
    <svg aria-hidden="true" className="workspace-beta-menu-icon" data-icon={name} fill="none" focusable="false"
      stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.15" viewBox="0 0 16 16">
      <path d={paths[name]} />
    </svg>
  );
}
