import { useLanguage } from "../../i18n/LanguageContext";
import type { useLocalChatGptConnection } from "./useLocalChatGptConnection";

interface Props {
  connection: ReturnType<typeof useLocalChatGptConnection>;
  buttonClassName?: string;
  onRemoved?: (revocationUnconfirmed: boolean) => void;
}

export function LocalChatGptConnectionControls({ connection, buttonClassName, onRemoved }: Props) {
  const { text } = useLanguage();
  const { status, busy, error, setupStarted, run, refresh } = connection;
  let label: string;
  let action: "prepare" | "connect" | "disconnect" | "refresh" | undefined;
  let actionLabel: string | undefined;

  if (status === undefined) {
    label = text("Checking local connection…", "Έλεγχος τοπικής σύνδεσης…");
  } else if (status === null) {
    label = text(
      "StudyApp Local isn’t responding. Check that its server is running.",
      "Το StudyApp Local δεν αποκρίνεται. Έλεγξε ότι ο τοπικός server εκτελείται.",
    );
    action = "refresh";
    actionLabel = text("Check again", "Έλεγχος ξανά");
  } else if (status.chatGptSupported === false) {
    label = text("ChatGPT sign-in is currently available only on Windows. Local AI still works.", "Η σύνδεση ChatGPT είναι προς το παρόν διαθέσιμη μόνο στα Windows. Η τοπική AI λειτουργεί.");
  } else if (status.connected || status.connectionState === "unreadable") {
    action = "disconnect";
    if (status.connectionState === "unreadable") {
      label = text(
        "The saved ChatGPT connection can’t be read. Remove it before reconnecting.",
        "Δεν είναι δυνατή η ανάγνωση της αποθηκευμένης σύνδεσης ChatGPT. Αφαίρεσέ την πριν συνδεθείς ξανά.",
      );
      actionLabel = text("Remove saved connection", "Αφαίρεση αποθηκευμένης σύνδεσης");
    } else {
      label = status.planUsageAuthorized
        ? text("ChatGPT connected", "Το ChatGPT συνδέθηκε")
        : text("Plan approval needed. Disconnect and reconnect to approve plan use.", "Χρειάζεται έγκριση πλάνου. Αποσυνδέσου και συνδέσου ξανά για να την εγκρίνεις.");
      actionLabel = text("Disconnect", "Αποσύνδεση");
    }
  } else if (status.approvalState === "pending") {
    label = text("Finish approval in your browser", "Ολοκλήρωσε την έγκριση στον browser");
  } else {
    const approvalLabels = {
      cancelled: text("ChatGPT approval was cancelled. Select Connect to try again.", "Η έγκριση ChatGPT ακυρώθηκε. Πάτησε Σύνδεση για νέα προσπάθεια."),
      expired: text("ChatGPT approval expired. Select Connect to try again.", "Η έγκριση ChatGPT έληξε. Πάτησε Σύνδεση για νέα προσπάθεια."),
      failed: text("ChatGPT approval failed. Select Connect to try again.", "Η έγκριση ChatGPT απέτυχε. Πάτησε Σύνδεση για νέα προσπάθεια."),
    };
    const approvalState = status.approvalState;
    label = approvalState === "cancelled" || approvalState === "expired" || approvalState === "failed"
      ? approvalLabels[approvalState]
      : text("ChatGPT disconnected", "Το ChatGPT αποσυνδέθηκε");
    if (status.preparationRequired === false) {
      action = "connect";
      actionLabel = text("Connect", "Σύνδεση");
    } else {
      action = "prepare";
      actionLabel = busy === "prepare" ? text("Preparing…", "Προετοιμασία…") : text("Prepare connection", "Προετοιμασία σύνδεσης");
    }
  }

  const actionErrors = {
    prepare: text("Preparation failed. Close any setup window and try again.", "Η προετοιμασία απέτυχε. Κλείσε τυχόν παράθυρο εγκατάστασης και προσπάθησε ξανά."),
    connect: text("Couldn’t open ChatGPT approval. Check your browser and try again.", "Δεν άνοιξε η έγκριση ChatGPT. Έλεγξε τον browser και προσπάθησε ξανά."),
    disconnect: text("Couldn’t remove the saved connection. Try again.", "Δεν ήταν δυνατή η αφαίρεση της αποθηκευμένης σύνδεσης. Προσπάθησε ξανά."),
  };

  return (
    <>
      <span role="status">{label}</span>
      {action && <button className={buttonClassName} disabled={busy !== null} type="button" onClick={() => {
        if (action === "refresh") void refresh();
        else void run(action).then((result) => {
          if (action === "disconnect" && result) onRemoved?.(result.revocationUnconfirmed === true);
        });
      }}>{actionLabel}</button>}
      {setupStarted && status?.preparationRequired !== false && <p role="status">{text(
        "This optional ChatGPT setup installs a component for this StudyApp folder. Finish installation in the Windows setup window. Then restart StudyApp Local from the same folder and select Connect.",
        "Η προαιρετική ρύθμιση ChatGPT εγκαθιστά ένα στοιχείο για αυτόν τον φάκελο του StudyApp. Ολοκλήρωσέ τη στο παράθυρο Windows, ξεκίνα ξανά από τον ίδιο φάκελο και πάτησε Σύνδεση.",
      )}</p>}
      {status?.revocationUnconfirmed && <p role="alert">{text(
        "A previous ChatGPT session could not be revoked. Check Sign in with ChatGPT in ChatGPT security settings.",
        "Δεν επιβεβαιώθηκε η ανάκληση προηγούμενης συνεδρίας ChatGPT. Έλεγξε το Sign in with ChatGPT στις ρυθμίσεις ασφαλείας του ChatGPT.",
      )}</p>}
      {status && error && <p role="alert">{actionErrors[error]}</p>}
    </>
  );
}
