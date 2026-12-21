import { useEffect, useRef, useState, type ReactNode } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useLanguage } from "../../i18n/LanguageContext";
import { studyDatabase } from "../../infrastructure/database/studyDatabase";
import type { LocalStudyFile } from "../../shared/types/models";
import { MaterialUploadPanel } from "../study-materials/MaterialUploadPanel";
import { openLocalStudyFile, validateStoredLocalStudyFile } from "../study-materials/localFilePolicy";
import {
  builtInStudyMaterials,
  parseStoredStudyMaterials,
  STUDY_MATERIALS_SETTING_KEY,
  type StudyMaterialLink,
} from "../study-materials/studyMaterials";

export type WorkspaceMaterial = { file: LocalStudyFile } | { link: StudyMaterialLink };

export function WorkspaceAddMaterial({ onSaved }: { onSaved: (material: WorkspaceMaterial) => void }) {
  const { text } = useLanguage();
  const heading = useRef<HTMLHeadingElement>(null);
  const [message, setMessage] = useState("");
  const files = useLiveQuery(() => studyDatabase.studyFiles.toArray(), []);
  const links = useLiveQuery(async () => {
    const setting = await studyDatabase.settings.get(STUDY_MATERIALS_SETTING_KEY);
    try {
      return { items: [...builtInStudyMaterials, ...parseStoredStudyMaterials(setting?.value)], blocked: false };
    } catch {
      return { items: [], blocked: true };
    }
  }, []);

  useEffect(() => { heading.current?.focus(); }, []);

  return (
    <div className="workspace-beta-study-material">
      <h3 ref={heading} tabIndex={-1}>{text("Add source material", "Προσθήκη υλικού πηγής")}</h3>
      {files && links ? <MaterialUploadPanel
        destination="library"
        existingLinks={links.items}
        files={files}
        linksBlocked={links.blocked}
        onMessage={setMessage}
        onFileSaved={(file) => onSaved({ file })}
        onLinkSaved={(link) => onSaved({ link })}
      /> : <p role="status">{text("Loading Library…", "Φόρτωση βιβλιοθήκης…")}</p>}
      {message ? <p role="status">{message}</p> : null}
    </div>
  );
}

type Preview = { text: string } | { image: string };
const maxInlineTextBytes = 256 * 1024;

export function WorkspaceStudyMaterial({ material, actions }: { material: WorkspaceMaterial; actions?: ReactNode }) {
  const { text } = useLanguage();
  const file = "file" in material ? material.file : undefined;
  const [preview, setPreview] = useState<Preview>();
  const [openFailed, setOpenFailed] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => { heading.current?.focus(); }, []);

  useEffect(() => {
    if (!file) return;
    let active = true;
    let imageUrl: string | undefined;

    async function preparePreview() {
      if (!file) return;
      const validated = await validateStoredLocalStudyFile(file);
      if (!active || validated.openMode !== "preview") return;
      const mime = validated.canonicalMimeType;
      if (mime.startsWith("image/")) {
        imageUrl = URL.createObjectURL(file.data.slice(0, file.size, mime));
        setPreview({ image: imageUrl });
      } else if (mime.startsWith("text/") && file.size <= maxInlineTextBytes) {
        const contents = await file.data.text();
        if (active) setPreview({ text: contents });
      }
    }

    void preparePreview().catch(() => {
      if (active) setOpenFailed(true);
    });
    return () => {
      active = false;
      if (imageUrl) URL.revokeObjectURL(imageUrl);
    };
  }, [file]);

  return (
    <section className="workspace-beta-study-material" aria-label={text("Selected material", "Επιλεγμένο υλικό")}>
      <h3 ref={heading} tabIndex={-1}>{("file" in material ? material.file : material.link).title}</h3>
      {"link" in material ? (
        <a className="workspace-beta-nav-link" href={material.link.url} rel="noopener noreferrer" target="_blank">
          {text("Open source link", "Άνοιγμα συνδέσμου πηγής")}
        </a>
      ) : (
        <>
          {preview && ("image" in preview ? <img alt={material.file.title} src={preview.image} /> : <pre>{preview.text}</pre>)}
          <button className="workspace-beta-nav-link" onClick={() => {
            void openLocalStudyFile(material.file).then(() => setOpenFailed(false), () => setOpenFailed(true));
          }} type="button">{text("Open or download file", "Άνοιγμα ή λήψη αρχείου")}</button>
          {actions}
          {openFailed ? <p role="alert">{text("The file could not be opened.", "Το αρχείο δεν μπορεί να ανοίξει.")}</p> : null}
        </>
      )}
    </section>
  );
}
