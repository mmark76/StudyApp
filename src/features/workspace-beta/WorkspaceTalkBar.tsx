import { type CSSProperties, type FormEvent, type ReactNode, useRef, useState } from "react";
import { useLanguage } from "../../i18n/LanguageContext";

export type TalkDestination = "library" | "progress" | "flashcards" | "review" | "quiz" | "add-material";

function normalizeCommand(value: string) {
  return value.trim().toLocaleLowerCase("el").normalize("NFD")
    .replace(/\p{M}/gu, "").replace(/[.!?;;]+$/u, "").replace(/\s+/gu, " ");
}

const commands: readonly [string, TalkDestination][] = [
  ["Show my progress", "progress"], ["Δείξε την πρόοδό μου", "progress"],
  ["Open the Library", "library"], ["Άνοιξε τη Βιβλιοθήκη", "library"],
  ["Open flashcards", "flashcards"], ["Άνοιξε τις κάρτες", "flashcards"],
  ["Open review", "review"], ["Άνοιξε την επανάληψη", "review"],
  ["Open quiz", "quiz"], ["Άνοιξε το κουίζ", "quiz"],
  ["Add material", "add-material"], ["Πρόσθεσε υλικό", "add-material"],
];
const destinations = new Map(commands.map(([command, destination]) => [normalizeCommand(command), destination]));

const minimumHeight = 72;
const maximumHeight = 168;
const resizeStep = 12;

export function WorkspaceTalkBar({ onNavigate, tools, toolsStatus }: {
  onNavigate: (destination: TalkDestination, trigger: HTMLElement) => void;
  tools: ReactNode;
  toolsStatus: string;
}) {
  const { text } = useLanguage();
  const [command, setCommand] = useState("");
  const [unknown, setUnknown] = useState(false);
  const [height, setHeight] = useState(minimumHeight);
  const drag = useRef<{ y: number; height: number } | null>(null);

  function resize(nextHeight: number) {
    setHeight(Math.min(maximumHeight, Math.max(minimumHeight, Math.round(nextHeight))));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const destination = destinations.get(normalizeCommand(command));
    setUnknown(destination === undefined);
    if (!destination) return;
    const input = event.currentTarget.elements.namedItem("command");
    if (!(input instanceof HTMLTextAreaElement)) return;
    setCommand("");
    onNavigate(destination, input);
  }

  return (
    <div className="workspace-beta-talk-zone" style={{ "--talk-zone-height": `${height}px` } as CSSProperties}>
      <div
        aria-label={text("Resize Talk Bar area", "Αλλαγή ύψους ζώνης Talk Bar")}
        aria-orientation="horizontal"
        aria-valuemax={maximumHeight}
        aria-valuemin={minimumHeight}
        aria-valuenow={height}
        className="workspace-beta-talk-resizer"
        onKeyDown={(event) => {
          const sizes: Record<string, number> = {
            ArrowUp: height + resizeStep, ArrowDown: height - resizeStep, Home: minimumHeight, End: maximumHeight,
          };
          if (!Object.hasOwn(sizes, event.key)) return;
          event.preventDefault();
          resize(sizes[event.key]);
        }}
        onPointerDown={(event) => {
          if (event.button !== 0 || !event.isPrimary) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { y: event.clientY, height };
        }}
        onPointerMove={(event) => {
          if (!drag.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
          resize(drag.current.height + drag.current.y - event.clientY);
        }}
        onLostPointerCapture={() => { drag.current = null; }}
        role="separator"
        tabIndex={0}
      />
      <div className="workspace-beta-talk-controls">
        <img alt="" className="workspace-beta-talk-avatar" height={28} src="/study-assistant-avatar.svg" width={28} />
        <form aria-labelledby="workspace-talk-bar-label" className="workspace-beta-talk-bar" onSubmit={submit}>
          <label className="workspace-beta-talk-label" htmlFor="workspace-talk-command" id="workspace-talk-bar-label">Talk Bar</label>
          <div className="workspace-beta-talk-input">
            <textarea
              aria-describedby="workspace-talk-hint"
              id="workspace-talk-command"
              maxLength={120}
              name="command"
              onChange={(event) => { setCommand(event.target.value); setUnknown(false); }}
              onKeyDown={(event) => {
                if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }}
              placeholder={text("Type a StudyApp command", "Γράψε μια εντολή StudyApp")}
              required
              rows={1}
              value={command}
            />
            <button aria-label={text("Run command", "Εκτέλεση εντολής")} type="submit">
              <svg aria-hidden="true" fill="none" height="16" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" viewBox="0 0 24 24" width="16">
                <path d="M5 12h14m-6-6 6 6-6 6" />
              </svg>
            </button>
          </div>
          <p className="workspace-beta-talk-label workspace-beta-talk-hint" id="workspace-talk-hint">
            {text(
              "Local commands: Open the Library, Show my progress, Open flashcards, Open review, Open quiz, Add material.",
              "Τοπικές εντολές: Άνοιξε τη Βιβλιοθήκη, Δείξε την πρόοδό μου, Άνοιξε τις κάρτες, Άνοιξε την επανάληψη, Άνοιξε το κουίζ, Πρόσθεσε υλικό.",
            )}
          </p>
          {unknown ? <p role="status">{text(
            "Unknown command. Try “Open the Library” or “Show my progress”.",
            "Άγνωστη εντολή. Δοκίμασε «Άνοιξε τη Βιβλιοθήκη» ή «Δείξε την πρόοδό μου».",
          )}</p> : null}
        </form>
        {tools}
        {toolsStatus ? <p className="workspace-beta-talk-tools-status" role="status">{toolsStatus}</p> : null}
      </div>
    </div>
  );
}
