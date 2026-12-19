import { type FormEvent, useState } from "react";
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

export function WorkspaceTalkBar({ onNavigate }: { onNavigate: (destination: TalkDestination, trigger: HTMLElement) => void }) {
  const { text } = useLanguage();
  const [command, setCommand] = useState("");
  const [unknown, setUnknown] = useState(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const destination = destinations.get(normalizeCommand(command));
    setUnknown(destination === undefined);
    if (!destination) return;
    const input = event.currentTarget.elements.namedItem("command");
    if (!(input instanceof HTMLInputElement)) return;
    setCommand("");
    onNavigate(destination, input);
  }

  return (
    <form aria-labelledby="workspace-talk-bar-label" className="workspace-beta-talk-bar" onSubmit={submit}>
      <label htmlFor="workspace-talk-command" id="workspace-talk-bar-label">Talk Bar</label>
      <div className="workspace-beta-talk-input">
        <input
          aria-describedby="workspace-talk-hint"
          id="workspace-talk-command"
          maxLength={120}
          name="command"
          onChange={(event) => { setCommand(event.target.value); setUnknown(false); }}
          placeholder={text("Show my progress", "Δείξε την πρόοδό μου")}
          required
          type="text"
          value={command}
        />
        <button className="workspace-beta-nav-link" type="submit">{text("Go", "Μετάβαση")}</button>
      </div>
      <p id="workspace-talk-hint">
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
  );
}
