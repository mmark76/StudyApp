import { ConnectionHelp } from "./ConnectionCostBadge";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useLanguage } from "../../i18n/LanguageContext";
import { validateLocalStudyFile } from "../study-materials/localFilePolicy";
import { isLocalStudyFileName } from "./localStudyFileExtraction";
import { MAX_STUDY_PDF_BYTES } from "./localStudyPdfs";
import type { WorkspacePriority } from "./WorkspacePriorityCalendar";

type Course = { id: number; name: string };
type MoodleFile = { name: string; url: string; size: number; module: string };
type Session = { site: string; token?: string; remembered?: boolean; courses: Course[] };
type ConnectionResult = { site: string; courses: Course[]; remembered?: boolean };
type MoodleEvent = { id: number; title: string; start: number };
type ImportPayload = { name: string; data: string };

async function request<T>(action: string, input: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch("/api/study-import/" + action, {
    method: "POST", headers: { "Content-Type": "application/json" },
    credentials: "same-origin", cache: "no-store", signal,
    body: JSON.stringify({ ...input, confirmed: true }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(typeof result.error === "string" ? result.error : "Import failed.");
  return result as T;
}

function credentials(session: Session) {
  return session.remembered ? { site: session.site, useSaved: true } : { site: session.site, token: session.token };
}

async function unpack(payload: ImportPayload) {
  if (!isLocalStudyFileName(payload.name) || typeof payload.data !== "string" ||
      payload.data.length > Math.ceil(MAX_STUDY_PDF_BYTES / 3) * 4) throw new Error("Unsupported study file.");
  const binary = atob(payload.data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const file = new File([bytes], payload.name);
  if (!file.size || file.size > MAX_STUDY_PDF_BYTES) throw new Error("Invalid file size.");
  await validateLocalStudyFile(file);
  return file;
}

function localDate(seconds: number) {
  const d = new Date(seconds * 1000);
  return [String(d.getFullYear()).padStart(4, "0"), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
}

export function useMoodleConnector(online: boolean) {
  const [canRemember, setCanRemember] = useState(false);
  const [hasSaved, setHasSaved] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [events, setEvents] = useState<WorkspacePriority[]>([]);
  const [error, setError] = useState("");
  const [calendarError, setCalendarError] = useState("");
  const [busy, setBusy] = useState(false);
  const [calendarBusy, setCalendarBusy] = useState(false);
  const [lastSync, setLastSync] = useState<number | null>(null);
  const active = useRef<Session | null>(null);
  const connectionRequest = useRef<AbortController | null>(null);
  const calendarRequest = useRef<AbortController | null>(null);
  function clearConnection() {
    connectionRequest.current?.abort(); connectionRequest.current = null;
    calendarRequest.current?.abort(); calendarRequest.current = null;
    active.current = null; setSession(null); setEvents([]); setLastSync(null);
    setBusy(false); setCalendarBusy(false); setError(""); setCalendarError("");
  }
  async function disconnect() {
    if (!online || busy) return;
    if (hasSaved || active.current?.remembered) {
      setBusy(true);
      try {
        await request<{ saved: boolean }>("forget", {});
        setHasSaved(false);
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : "Could not forget Moodle.");
        setBusy(false);
        return;
      }
    }
    clearConnection();
  }
  useEffect(() => {
    if (!online) { clearConnection(); setCanRemember(false); setHasSaved(false); return; }
    const controller = new AbortController();
    connectionRequest.current = controller; setBusy(true); setError("");
    // Only the locally protected record can authorize automatic reconnection.
    // This capability check does not send anything to Moodle.
    async function restore() {
      try {
        const capability = await request<{ supported: boolean; saved: boolean }>("capability", {}, controller.signal);
        if (controller.signal.aborted) return;
        setCanRemember(capability.supported === true);
        setHasSaved(capability.saved === true);
        if (capability.saved !== true || connectionRequest.current !== controller || active.current) return;
        const result = await request<ConnectionResult>("resume", {}, controller.signal);
        if (controller.signal.aborted || connectionRequest.current !== controller || result.remembered !== true) return;
        const next = { site: result.site, courses: result.courses, remembered: true };
        active.current = next; setSession(next); void syncCalendar(next);
      } catch (failure) {
        if (!controller.signal.aborted && connectionRequest.current === controller) {
          setError(failure instanceof Error ? failure.message : "Automatic Moodle connection failed.");
        }
      } finally {
        if (connectionRequest.current === controller) { connectionRequest.current = null; setBusy(false); }
      }
    }
    void restore();
    return () => { controller.abort(); if (connectionRequest.current === controller) connectionRequest.current = null; };
  // Only react to the local server changing availability, never poll the institution.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online]);
  useEffect(() => () => { connectionRequest.current?.abort(); calendarRequest.current?.abort(); active.current = null; }, []);
  async function syncCalendar(target = active.current) {
    if (!online || !target || target !== active.current || calendarRequest.current) return;
    const controller = new AbortController();
    calendarRequest.current = controller; setCalendarBusy(true); setCalendarError("");
    try {
      const now = new Date();
      const start = Math.floor(new Date(now.getFullYear(), now.getMonth() - 3, 1).getTime() / 1000);
      const end = Math.floor(new Date(now.getFullYear(), now.getMonth() + 9, 1).getTime() / 1000);
      const data = await request<{ events: MoodleEvent[] }>("calendar", {
        ...credentials(target), courses: target.courses.map(course => course.id), start, end,
      }, controller.signal);
      if (active.current !== target || controller.signal.aborted) return;
      const unique = new Map<number, WorkspacePriority>();
      for (const event of data.events) {
        if (!Number.isSafeInteger(event.id) || !Number.isSafeInteger(event.start) || event.start < start || event.start >= end || typeof event.title !== "string") continue;
        unique.set(event.id, { id: "moodle:" + event.id, title: event.title, due: localDate(event.start), completed: false, source: "Moodle", start: event.start });
      }
      setEvents([...unique.values()].sort((a, b) => (a.start ?? 0) - (b.start ?? 0)));
      setLastSync(Date.now());
    } catch (failure) {
      if (!controller.signal.aborted && active.current === target) setCalendarError(failure instanceof Error ? failure.message : "Calendar sync failed.");
    } finally {
      if (calendarRequest.current === controller) { calendarRequest.current = null; setCalendarBusy(false); }
    }
  }
  async function connect(site: string, token: string, remember = false) {
    if (!online || connectionRequest.current || active.current) return;
    const controller = new AbortController();
    connectionRequest.current = controller; setBusy(true); setError("");
    try {
      const result = await request<ConnectionResult>("connect", { site: site.trim(), token: token.trim(), ...(canRemember ? { remember } : {}) }, controller.signal);
      if (controller.signal.aborted) return;
      const next: Session = { site: result.site, courses: result.courses, ...(result.remembered ? { remembered: true } : { token: token.trim() }) };
      setHasSaved(result.remembered === true);
      active.current = next; setSession(next);
      void syncCalendar(next);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Connection failed.");
    } finally {
      if (connectionRequest.current === controller) { connectionRequest.current = null; setBusy(false); }
    }
  }
  return { session, online, busy, error, canRemember, hasSaved, connect, disconnect, isCurrent: (s: Session) => active.current === s,
    events, calendarBusy, calendarError, lastSync, syncCalendar: () => void syncCalendar() };
}

export type MoodleConnector = ReturnType<typeof useMoodleConnector>;

export function MoodleConnectionPanel({ moodle }: { moodle: MoodleConnector }) {
  const { text } = useLanguage();
  const [site, setSite] = useState("");
  const [token, setToken] = useState("");
  const [remember, setRemember] = useState(true);
  if (moodle.session) return <>
    <p>{moodle.session.site} · {moodle.session.courses.length} {text("courses", "μαθήματα")}</p>
    <p>{moodle.session.remembered ? text("Automatic connection enabled on this computer.", "Αυτόματη σύνδεση ενεργή σε αυτόν τον υπολογιστή.") : text("Connected for this session.", "Σύνδεση για αυτή τη συνεδρία.")}</p>
    <button type="button" disabled={moodle.busy} onClick={() => void moodle.disconnect()}>{text("Disconnect", "Αποσύνδεση")}</button>
    {moodle.error && <p role="alert">{moodle.error}</p>}
  </>;
  return <form className="workspace-beta-moodle-form" onSubmit={(event: FormEvent) => {
    event.preventDefault();
    void moodle.connect(site, token, moodle.canRemember && remember);
    setToken("");
  }}>
    <ConnectionHelp><p>{text("Enter your institution's Moodle URL and authorized API token. Connect reads courses and calendar only; no passwords are collected.", "Εισάγετε τη διεύθυνση Moodle και εξουσιοδοτημένο API token. Η σύνδεση διαβάζει μόνο μαθήματα και ημερολόγιο· δεν ζητούνται κωδικοί πρόσβασης.")}</p><p>{text("If automatic connection is enabled, Disconnect forgets the protected token.", "Αν ενεργοποιηθεί η αυτόματη σύνδεση, η Αποσύνδεση αφαιρεί το προστατευμένο token.")}</p></ConnectionHelp>
    <label>{text("Moodle URL", "Διεύθυνση Moodle")}<input type="url" required placeholder="https://moodle.example.edu" value={site} onChange={event => setSite(event.target.value)} disabled={moodle.busy || !moodle.online} /></label>
    <label>{text("API token", "Token API")}<input type="password" autoComplete="off" maxLength={512} required value={token} onChange={event => setToken(event.target.value)} disabled={moodle.busy || !moodle.online} /></label>
    {moodle.canRemember && <label className="workspace-moodle-remember"><input type="checkbox" checked={remember} onChange={event => setRemember(event.target.checked)} disabled={moodle.busy} />{text("Reconnect automatically (encrypted on this computer)", "Αυτόματη σύνδεση (κρυπτογραφημένα στον υπολογιστή)")}</label>}
    {!moodle.canRemember && <small>{text("Session only.", "Μόνο για τη συνεδρία.")}</small>}
    {moodle.hasSaved && <button type="button" disabled={moodle.busy || !moodle.online} onClick={() => void moodle.disconnect()}>{text("Forget saved connection", "Αφαίρεση αποθηκευμένης σύνδεσης")}</button>}
    <button type="submit" disabled={!moodle.online || moodle.busy || !site.trim() || !token.trim()}>{moodle.busy ? text("Connecting…", "Σύνδεση…") : text("Connect", "Σύνδεση")}</button>
    {!moodle.online && <p>{text("Start the local server first.", "Εκκινήστε πρώτα τον τοπικό server.")}</p>}
    {moodle.error && <p role="alert">{moodle.error}</p>}
  </form>;
}

export function WorkspaceImportDialog({ kind, moodle, onClose, onImport }: {
  kind: "cloud" | "moodle"; moodle: MoodleConnector; onClose: () => void; onImport: (file: File) => void;
}) {
  const { text } = useLanguage();
  const dialog = useRef<HTMLDialogElement>(null);
  const active = useRef<AbortController | null>(null);
  const [course, setCourse] = useState("");
  const [files, setFiles] = useState<MoodleFile[]>([]);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    dialog.current?.showModal();
    return () => { active.current?.abort(); };
  }, []);
  useEffect(() => {
    active.current?.abort(); active.current = null;
    setCourse(""); setFiles([]); setLoaded(false); setBusy(false); setError("");
  }, [moodle.session]);
  async function perform<T>(action: string, input: object, then: (data: T, alive: () => boolean) => Promise<void> | void) {
    if (active.current || !moodle.online) return;
    const controller = new AbortController();
    active.current = controller; setBusy(true); setError("");
    const session = moodle.session;
    const alive = () => !controller.signal.aborted && (kind === "cloud" || (session !== null && moodle.isCurrent(session)));
    try {
      const result = await request<T>(action, input, controller.signal);
      if (alive()) await then(result, alive);
    } catch (failure) {
      if (alive()) setError(failure instanceof Error ? failure.message : "Import failed.");
    } finally {
      if (active.current === controller) { active.current = null; setBusy(false); }
    }
  }
  function importFile(action: string, input: object) {
    void perform<ImportPayload>(action, input, async (result, alive) => {
      const file = await unpack(result);
      if (alive()) { onImport(file); onClose(); }
    });
  }
  const session = moodle.session;
  return <dialog ref={dialog} className="workspace-beta-priority-calendar workspace-beta-import-dialog" aria-label={kind === "cloud" ? text("Import from cloud", "Εισαγωγή από cloud") : text("Import from Moodle", "Εισαγωγή από Moodle")} onCancel={event => { event.preventDefault(); onClose(); }}>
    <header><h2>{kind === "cloud" ? text("Import from cloud", "Εισαγωγή από cloud") : text("Import from Moodle", "Εισαγωγή από Moodle")}</h2><button type="button" onClick={onClose}>{text("Close", "Κλείσιμο")}</button></header>
    {kind === "cloud" ? <form onSubmit={event => { event.preventDefault(); importFile("cloud", { url: url.trim() }); }}>
      <p>{text("Paste an authorized HTTPS direct download link (PDF, DOCX, PPTX, TXT or MD, up to 50 MB). For files requiring a cloud account, create a permitted download link or download using your browser and import from this device. No cloud account is connected here.", "Επικολλήστε εξουσιοδοτημένο απευθείας σύνδεσμο λήψης HTTPS (PDF, DOCX, PPTX, TXT ή MD έως 50 MB). Για αρχεία που απαιτούν λογαριασμό cloud, δημιουργήστε επιτρεπόμενο σύνδεσμο λήψης ή κατεβάστε τα μέσω του browser και εισαγάγετέ τα από αυτή τη συσκευή. Δεν συνδέεται λογαριασμός cloud εδώ.")}</p>
      <label>{text("Download URL", "Διεύθυνση λήψης")}<input type="url" autoComplete="off" required value={url} onChange={event => setUrl(event.target.value)} disabled={busy} /></label>
      <button type="submit" disabled={busy || !moodle.online || !url.trim()}>{text("Download and import", "Λήψη και εισαγωγή")}</button>
    </form> : !session ? <MoodleConnectionPanel moodle={moodle} /> : <>
      <label>{text("Course", "Μάθημα")}<select aria-label={text("Course", "Μάθημα")} value={course} disabled={busy} onChange={event => { setCourse(event.target.value); setFiles([]); setLoaded(false); setError(""); }}>
        <option value="">{text("Select course", "Επιλέξτε μάθημα")}</option>
        {session.courses.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select></label>
      <button type="button" disabled={!course || busy || !moodle.online} onClick={() => void perform<{ files: MoodleFile[] }>("files", { ...credentials(session), course: Number(course) }, result => { setFiles(result.files); setLoaded(true); })}>{text("Load course files", "Φόρτωση αρχείων μαθήματος")}</button>
      {loaded && !files.length && <p>{text("No supported downloadable files found.", "Δεν βρέθηκαν υποστηριζόμενα αρχεία για λήψη.")}</p>}
      <ul className="workspace-beta-calendar-agenda">
        {files.map((file, i) => <li key={i}><span>{file.module} · {file.name} ({Math.ceil(file.size / 1024)} KB)</span>
          <button type="button" disabled={busy || !moodle.online} onClick={() => importFile("download", { ...credentials(session), course: Number(course), name: file.name, url: file.url })}>{text("Import", "Εισαγωγή")}</button></li>)}
      </ul>
    </>}
    {busy && <p role="status">{text("Working…", "Επεξεργασία…")}</p>}
    {!moodle.online && <p>{text("The local server is unavailable.", "Ο τοπικός server δεν είναι διαθέσιμος.")}</p>}
    {error && <p role="alert">{error}</p>}
  </dialog>;
}
