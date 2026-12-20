import { useLanguage } from "../../i18n/LanguageContext";
import { LocalChatGptConnectionControls } from "../assistant/LocalChatGptConnectionControls";
import type { useLocalChatGptConnection } from "../assistant/useLocalChatGptConnection";
import {
  STUDYAPP_LOCAL_START_ONLY_PROTOCOL_URL,
  STUDYAPP_LOCAL_STOP_ONLY_PROTOCOL_URL,
} from "../../infrastructure/local-companion/localCompanionClient";

interface Props {
  localEdition: boolean;
  connection: ReturnType<typeof useLocalChatGptConnection>;
  onRemoved: (revocationUnconfirmed: boolean) => void;
}

export function WorkspaceLocalHeaderControls({ localEdition, connection, onRemoved }: Props) {
  const { text } = useLanguage();
  const { status } = connection;
  const serverConfirmed = localEdition && status != null;
  const stopBlocked = serverConfirmed
    && (status.connectionState !== "disconnected" || status.approvalState === "pending");
  const stopLabel = text("Off · Stop server", "Off · Διακοπή server");
  const serverTitle = text("Local server", "Τοπικός server");

  return (
    <div className="workspace-beta-local-header-controls">
      <section aria-label={serverTitle} className="workspace-beta-local-header-control workspace-beta-local-header-server">
        <div className="workspace-beta-local-header-state">
          <strong>{serverTitle}</strong>
          <span className="workspace-beta-local-header-status" role="status">
            {serverConfirmed ? text("On", "Ενεργός (On)") : text("Status unconfirmed", "Η κατάσταση δεν επιβεβαιώθηκε")}
          </span>
        </div>
        <div className="workspace-beta-local-header-actions">
          {!localEdition ? (
            <a href={STUDYAPP_LOCAL_START_ONLY_PROTOCOL_URL}>{text("On · Start server", "On · Εκκίνηση server")}</a>
          ) : null}
          {stopBlocked ? <button type="button" disabled>{stopLabel}</button> : (
            <a href={STUDYAPP_LOCAL_STOP_ONLY_PROTOCOL_URL}>{stopLabel}</a>
          )}
          {localEdition ? (
            <a href="https://studyapp.markellosecosystem.com/#/workspace-beta" rel="noopener noreferrer" target="_blank">
              {text("Open Web controls", "Έλεγχοι στη Web έκδοση")}
            </a>
          ) : null}
          {!localEdition ? (
            <details className="workspace-beta-local-header-help">
              <summary aria-label={text("Local server info", "Πληροφορίες τοπικού server")}>{text("Info", "Πληροφορίες")}</summary>
              <p>{text("Requires the updated Windows launcher.", "Απαιτείται το ενημερωμένο πρόγραμμα εκκίνησης Windows.")}</p>
            </details>
          ) : null}
        </div>
        {stopBlocked ? <small>{text(
          "Finish or cancel approval and disconnect ChatGPT before stopping.",
          "Ολοκλήρωσε ή ακύρωσε την έγκριση και αποσύνδεσε το ChatGPT πριν σταματήσεις τον server.",
        )}</small> : null}
      </section>
      <section aria-label="ChatGPT" className="workspace-beta-local-header-control">
        <strong>ChatGPT</strong>
        {localEdition ? (
          <LocalChatGptConnectionControls connection={connection} onRemoved={onRemoved} />
        ) : (
          <>
            <span className="workspace-beta-local-header-status" role="status">{text("Connection unconfirmed", "Η σύνδεση δεν επιβεβαιώθηκε")}</span>
            <details className="workspace-beta-local-header-help">
              <summary aria-label={text("ChatGPT info", "Πληροφορίες ChatGPT")}>{text("Info", "Πληροφορίες")}</summary>
              <p>{text(
                "If needed, start the server with On. Then use ChatGPT in the StudyApp Local tab.",
                "Αν χρειάζεται, ξεκίνησε τον server με On. Έπειτα χρησιμοποίησε το ChatGPT στην καρτέλα StudyApp Local.",
              )}</p>
            </details>
          </>
        )}
      </section>
    </div>
  );
}
