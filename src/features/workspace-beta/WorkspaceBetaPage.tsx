import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { Link } from "react-router-dom";
import { studyConfig } from "../../app/studyConfig";
import { useLanguage } from "../../i18n/LanguageContext";
import { LanguageSwitcher } from "../../shared/components/LanguageSwitcher";
import { useAppearanceSettings } from "../appearance/useAppearanceSettings";
import { WorkspaceLocalHeaderControls } from "./WorkspaceLocalHeaderControls";
import { WorkspaceThemeToggle } from "./WorkspaceThemeToggle";
import { WorkspaceMenuIcon, type WorkspaceMenuIconName } from "./WorkspaceMenuIcon";
import { WorkspaceHoverMenu } from "./WorkspaceHoverMenu";
import { StudyAppLocalWindowsZipLink } from "../../shared/components/StudyAppReleaseZipLinks";
import { getStudyAppAssistantUrl } from "../assistant/assistantDestination";
import { WorkspaceAddMaterial, WorkspaceStudyMaterial, type WorkspaceMaterial } from "./WorkspaceStudyMaterial";
import { WorkspacePriorities } from "./WorkspacePriorities";
import { WorkspaceTalkBar, type TalkDestination } from "./WorkspaceTalkBar";
import { WorkspaceMaterialManager } from "./WorkspaceMaterialManager";
import type { MaterialPanel } from "./workspaceMaterialService";
import { WorkspaceLocalChat } from "./WorkspaceLocalChat";
import { WorkspaceReleaseArchive } from "./WorkspaceReleaseArchive";
import { LocalChatGptConnectionControls } from "../assistant/LocalChatGptConnectionControls";
import { useLocalChatGptConnection } from "../assistant/useLocalChatGptConnection";
import { LocalPortNote } from "../local-installation/LocalPortNote";
import {
  isStudyAppLocalEdition,
  openWriterFromFolder,
  WRITER_FOLDER_KEY,
  STUDYAPP_LOCAL_PROTOCOL_URL,
} from "../../infrastructure/local-companion/localCompanionClient";

type WorkspacePanelId = "sources" | "knowledge" | "practice" | "ai";
type WorkspaceDivider = 0 | 1 | 2;
type PanelWidths = [number, number, number, number];
type PhaseOneDivider = 0 | 1;
type PhaseOnePanelWidths = [number, number, number];
type WorkspaceInfoRoute = "/appearance" | "/ai-assistant-comparison" | "/instructions" | "/important-info" | "/local-installation-guide";
type WorkspaceSourcePopupRoute = "/library" | "/study/theory" | "/tools" | "/summary" | "/progress";
type WorkspaceModalRoute = WorkspaceInfoRoute | WorkspaceSourcePopupRoute;
type WorkspaceView = "empty" | "add-material" | "material" | "local" | "learning-goals" | "key-points" | "important-terms" | "summary" | "flashcards" | "review" | "quiz" | "progress";

interface ResizeDragState {
  divider: WorkspaceDivider;
  pointerId: number;
  startX: number;
  startWidths: PanelWidths;
}

interface PhaseOneResizeDragState {
  divider: PhaseOneDivider;
  pointerId: number;
  startX: number;
  startWidths: PhaseOnePanelWidths;
}

interface AgentResizeDragState {
  pointerId: number;
  startY: number;
  startHeights: [number, number];
}

const panelRoutes: Record<WorkspacePanelId, string> = {
  sources: "/#/sources",
  knowledge: "/#/core-knowledge",
  practice: "/#/learn",
  ai: "/#/ai-assistant-guide",
};

const workspaceTools: ReadonlyArray<{
  id: Exclude<WorkspaceView, "empty" | "add-material" | "material" | "local">;
  english: string;
  greek: string;
  icon: WorkspaceMenuIconName;
  descriptionEnglish: string;
  descriptionGreek: string;
  route: string;
}> = [
  { id: "learning-goals", icon: "target", english: "Learning Goals", greek: "Στόχοι μάθησης", descriptionEnglish: "View goals in imported practice chapters.", descriptionGreek: "Δες στόχους σε εισαγμένα κεφάλαια εξάσκησης.", route: "/#/core-knowledge?view=goals" },
  { id: "key-points", icon: "list", english: "Key Points", greek: "Βασικά σημεία", descriptionEnglish: "View key points in imported practice chapters.", descriptionGreek: "Δες βασικά σημεία σε εισαγμένα κεφάλαια εξάσκησης.", route: "/#/core-knowledge?view=key-points" },
  { id: "important-terms", icon: "document", english: "Important Terms", greek: "Σημαντικοί όροι", descriptionEnglish: "View terms in imported practice chapters.", descriptionGreek: "Δες όρους σε εισαγμένα κεφάλαια εξάσκησης.", route: "/#/core-knowledge?view=terms" },
  { id: "summary", icon: "document", english: "Summary of Uploaded Material", greek: "Περίληψη ανεβασμένου υλικού", descriptionEnglish: "Choose Library files or chapters to summarize.", descriptionGreek: "Επίλεξε αρχεία Βιβλιοθήκης ή κεφάλαια για περίληψη.", route: "/#/summary?workspace=beta" },
  { id: "flashcards", icon: "cards", english: "Flashcards", greek: "Κάρτες", descriptionEnglish: "Use cards you create or import.", descriptionGreek: "Χρησιμοποίησε κάρτες που δημιούργησες ή εισήγαγες.", route: "/#/flashcards" },
  { id: "review", icon: "repeat", english: "Review", greek: "Επανάληψη", descriptionEnglish: "Practice due cards you create or import.", descriptionGreek: "Εξασκήσου σε κάρτες για επανάληψη που δημιούργησες ή εισήγαγες.", route: "/#/review" },
  { id: "quiz", icon: "help", english: "Quiz", greek: "Κουίζ", descriptionEnglish: "Test yourself with cards you create or import.", descriptionGreek: "Δοκίμασε τον εαυτό σου με κάρτες που δημιούργησες ή εισήγαγες.", route: "/#/quiz" },
  { id: "progress", icon: "chart", english: "Progress", greek: "Πρόοδος", descriptionEnglish: "View practice results. Backup, restore and archive open separately.", descriptionGreek: "Δες αποτελέσματα εξάσκησης. Αντίγραφα, επαναφορά και αρχείο ανοίγουν ξεχωριστά.", route: "/#/progress?workspace=beta" },
];


const workspaceInfoRoutes = new Set<WorkspaceInfoRoute>([
  "/appearance",
  "/ai-assistant-comparison",
  "/instructions",
  "/important-info",
  "/local-installation-guide",
]);
const workspaceSourcePopupRoutes = new Set<WorkspaceSourcePopupRoute>([
  "/library",
  "/study/theory",
  "/tools",
  "/summary",
  "/progress",
]);
const defaultPanelWeights: PanelWidths = [25, 28, 25, 22];
const minimumPanelWidths: PanelWidths = [260, 240, 340, 280];
const phaseOneMinimumPanelWidths: PhaseOnePanelWidths = [180, 260, 180];
const defaultPhaseOnePanelWeights: PhaseOnePanelWidths = [21, 50.25, 28.75];
const defaultPhaseOnePanelWeightsWithSourcesCollapsed: PhaseOnePanelWidths = [0, 4, 3];
const phaseOneDividerWidth = 10;
const agentMinimumPanelHeights: [number, number] = [160, 44];
const disconnectedAgentPanelWeights: [number, number] = [90, 10];
const connectedAgentPanelWeights: [number, number] = [50, 50];
const keyboardResizeStep = 32;
const focusableSelector = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

function closeWorkspaceMenu(trigger: HTMLElement) {
  const menu = trigger.closest<HTMLDetailsElement>(".workspace-beta-column-menu, .workspace-beta-tools-menu");
  if (!menu) return;
  for (const nested of menu.querySelectorAll<HTMLDetailsElement>("details[open]")) nested.open = false;
  menu.open = false;
  menu.querySelector("summary")?.focus();
}

function getFocusableElements(document: Document): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(focusableSelector)].filter((element) => (
    element.getClientRects().length > 0
    && element.getAttribute("aria-hidden") !== "true"
    && !element.closest("[inert]")
  ));
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum);
}

function getWorkspaceHashPath(href: string): string | null {
  try {
    const url = new URL(href, window.location.href);
    if (!url.hash.startsWith("#/")) return null;
    return url.hash.slice(1).split(/[?#]/u)[0] ?? null;
  } catch {
    return null;
  }
}

function getWorkspaceInfoRoute(href: string): WorkspaceInfoRoute | null {
  const path = getWorkspaceHashPath(href);
  return path && workspaceInfoRoutes.has(path as WorkspaceInfoRoute)
    ? path as WorkspaceInfoRoute
    : null;
}

function resizeAdjacentPanels(
  divider: WorkspaceDivider,
  widths: PanelWidths,
  delta: number,
): PanelWidths {
  const next: PanelWidths = [widths[0], widths[1], widths[2], widths[3]];
  const firstIndex = divider;
  const secondIndex = divider + 1;
  const combinedWidth = widths[firstIndex] + widths[secondIndex];
  const firstWidth = clamp(
    widths[firstIndex] + delta,
    minimumPanelWidths[firstIndex],
    combinedWidth - minimumPanelWidths[secondIndex],
  );

  next[firstIndex] = firstWidth;
  next[secondIndex] = combinedWidth - firstWidth;
  return next;
}

function resizePhaseOneAdjacentPanels(
  divider: PhaseOneDivider,
  widths: PhaseOnePanelWidths,
  delta: number,
): PhaseOnePanelWidths {
  const next: PhaseOnePanelWidths = [...widths];
  const firstIndex = divider;
  const secondIndex = divider + 1;
  const combinedWidth = widths[firstIndex] + widths[secondIndex];
  const firstWidth = clamp(
    widths[firstIndex] + delta,
    phaseOneMinimumPanelWidths[firstIndex],
    combinedWidth - phaseOneMinimumPanelWidths[secondIndex],
  );

  next[firstIndex] = firstWidth;
  next[secondIndex] = combinedWidth - firstWidth;
  return next;
}

function resizeAgentPanels(
  heights: [number, number],
  delta: number,
): [number, number] {
  const combinedHeight = heights[0] + heights[1];
  const upperHeight = clamp(
    heights[0] + delta,
    agentMinimumPanelHeights[0],
    combinedHeight - agentMinimumPanelHeights[1],
  );
  return [upperHeight, combinedHeight - upperHeight];
}

export function WorkspaceBetaPage() {
  useAppearanceSettings();
  const { text } = useLanguage();
  const localEdition = isStudyAppLocalEdition();
  const localConnection = useLocalChatGptConnection(localEdition);
  const chatGptPlanConnection = localConnection.status;
  const [writerLaunchMessage, setWriterLaunchMessage] = useState("");
  const [writerLaunching, setWriterLaunching] = useState(false);
  async function launchWriter() {
    let folder = "";
    try { folder = localStorage.getItem(WRITER_FOLDER_KEY) ?? ""; } catch { /* report below */ }
    if (!folder.trim()) { setWriterLaunchMessage(text("Set the Writer folder in Settings first.", "Όρισε πρώτα τον φάκελο Writer στις Ρυθμίσεις.")); return; }
    if (!window.confirm(text(`Open the Writer from this trusted folder?\n${folder}`, `Να ανοίξει ο Writer από αυτόν τον έμπιστο φάκελο;\n${folder}`))) return;
    setWriterLaunching(true); setWriterLaunchMessage("");
    try {
      await openWriterFromFolder(folder);
      setWriterLaunchMessage(text("Writer start requested. Check your browser.", "Ζητήθηκε η εκκίνηση του Writer. Έλεγξε τον browser."));
      return true;
    } catch {
      setWriterLaunchMessage(text("Could not start Writer. Check its folder and Python installation.", "Δεν ήταν δυνατή η εκκίνηση. Έλεγξε τον φάκελο Writer και το Python."));
    } finally { setWriterLaunching(false); }
  }
  const [localAiOptionsVisible, setLocalAiOptionsVisible] = useState(false);
  const [workspaceView, setWorkspaceView] = useState<WorkspaceView>("empty");
  const [aiOptionsVisible, setAiOptionsVisible] = useState(false);
  const [selectedMaterial, setSelectedMaterial] = useState<WorkspaceMaterial | null>(null);
  const [frameVersions, setFrameVersions] = useState<Record<WorkspacePanelId, number>>({
    sources: 0,
    knowledge: 0,
    practice: 0,
    ai: 0,
  });
  const [panelWeights, setPanelWeights] = useState<PanelWidths | null>(null);
  const [collapsedPanels, setCollapsedPanels] = useState<WorkspacePanelId[]>([]);
  const [sourcesPanelExpanded, setSourcesPanelExpanded] = useState(true);
  const [toolsPanelExpanded, setToolsPanelExpanded] = useState(true);
  const [sourcesOpened, setSourcesOpened] = useState(false);
  const [agentBarVisible, setAgentBarVisible] = useState<boolean | null>(null);
  const [agentPanelExpanded, setAgentPanelExpanded] = useState(false);
  const [phaseOnePanelWeights, setPhaseOnePanelWeights] = useState<PhaseOnePanelWidths | null>(null);
  const [agentPanelWeights, setAgentPanelWeights] = useState<[number, number] | null>(null);
  const [activePhaseOneDivider, setActivePhaseOneDivider] = useState<PhaseOneDivider | null>(null);
  const [agentDividerActive, setAgentDividerActive] = useState(false);
  const [activeDivider, setActiveDivider] = useState<WorkspaceDivider | null>(null);
  const [infoModalRoute, setInfoModalRoute] = useState<WorkspaceModalRoute | null>(null);
  const [releaseArchiveOpen, setReleaseArchiveOpen] = useState(false);
  const [materialPanel, setMaterialPanel] = useState<MaterialPanel | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const resizeDragRef = useRef<ResizeDragState | null>(null);
  const phaseOneGridRef = useRef<HTMLDivElement>(null);
  const phaseOneResizeDragRef = useRef<PhaseOneResizeDragState | null>(null);
  const agentSplitRef = useRef<HTMLDivElement>(null);
  const agentResizeDragRef = useRef<AgentResizeDragState | null>(null);
  const modalReturnFocusRef = useRef<HTMLElement | null>(null);
  const modalCloseButtonRef = useRef<HTMLButtonElement>(null);
  const modalFrameRef = useRef<HTMLIFrameElement>(null);
  const modalRef = useRef<HTMLElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const skipLinkRef = useRef<HTMLAnchorElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const aiOptionsTriggerRef = useRef<HTMLButtonElement>(null);

  const localChatReady = localEdition
    && chatGptPlanConnection?.connected
    && chatGptPlanConnection.planUsageAuthorized;
  const defaultAgentPanelWeights = localChatReady
    ? connectedAgentPanelWeights
    : disconnectedAgentPanelWeights;

  useEffect(() => {
    // Connection transitions get a fresh default; drag adjustments remain intact
    // during the periodic connection-status refreshes.
    setAgentPanelWeights(null);
  }, [localChatReady]);

  function selectWorkspaceView(view: WorkspaceView) {
    setWorkspaceView(view);
    setAiOptionsVisible(false);
  }

  function handleTalkCommand(destination: TalkDestination, trigger: HTMLElement) {
    if (destination === "library") openInfoModal("/library", trigger);
    else selectWorkspaceView(destination);
  }

  function openAiOptions() {
    const trigger = aiOptionsTriggerRef.current;
    const menu = trigger?.closest("details");
    if (menu) menu.open = true;
    setAiOptionsVisible(true);
    trigger?.focus();
  }

  function afterLocalDisconnect(revocationUnconfirmed: boolean) {
    if (revocationUnconfirmed) return;
    setWorkspaceView("empty");
    openAiOptions();
  }

  useEffect(() => {
    if (infoModalRoute === null && !releaseArchiveOpen) return undefined;

    const inertStates = new Map<HTMLElement, boolean>();
    const makeInert = (element: HTMLElement | null) => {
      if (!element || inertStates.has(element)) return;
      inertStates.set(element, element.inert);
      element.inert = true;
    };
    makeInert(skipLinkRef.current);
    makeInert(headerRef.current);
    makeInert(mainRef.current);

    const workspaceShell = shellRef.current;
    const workspaceHost = workspaceShell?.parentElement ?? null;
    const inertOutsideWorkspace = (node: Node) => {
      if (node instanceof HTMLElement && node !== workspaceShell) makeInert(node);
    };
    workspaceHost?.childNodes.forEach(inertOutsideWorkspace);
    const workspaceHostObserver = workspaceHost
      ? new MutationObserver((records) => {
          records.forEach((record) => record.addedNodes.forEach(inertOutsideWorkspace));
        })
      : null;
    if (workspaceHost && workspaceHostObserver) {
      workspaceHostObserver.observe(workspaceHost, { childList: true });
    }

    modalCloseButtonRef.current?.focus();
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      closeActiveModal();
    };
    const keepFocusInModal = (event: FocusEvent) => {
      const target = event.target;
      if (target instanceof Node && !modalRef.current?.contains(target)) {
        modalCloseButtonRef.current?.focus();
      }
    };
    window.addEventListener("keydown", closeOnEscape);
    document.addEventListener("focusin", keepFocusInModal);
    return () => {
      window.removeEventListener("keydown", closeOnEscape);
      document.removeEventListener("focusin", keepFocusInModal);
      workspaceHostObserver?.disconnect();
      inertStates.forEach((wasInert, element) => {
        element.inert = wasInert;
      });
    };
  }, [infoModalRoute, releaseArchiveOpen]);

  const ids: WorkspacePanelId[] = ["sources", "knowledge", "practice", "ai"];
  const collapsedGridTemplate = collapsedPanels.length
    ? ids.map((id, index) => {
        const track = collapsedPanels.includes(id) ? "36px" : "minmax(0, " + (panelWeights ?? defaultPanelWeights)[index] + "fr)";
        return index === 0 ? track : "10px " + track;
      }).join(" ")
    : undefined;
  function togglePanelVisibility(id: WorkspacePanelId) {
    setCollapsedPanels((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  }

  const gridStyle = panelWeights
    ? ({
        "--workspace-sources-track": `${panelWeights[0]}fr`,
        "--workspace-knowledge-track": `${panelWeights[1]}fr`,
        "--workspace-practice-track": `${panelWeights[2]}fr`,
        "--workspace-ai-track": `${panelWeights[3]}fr`,
      } as CSSProperties)
    : undefined;

  function resetPanel(panel: WorkspacePanelId) {
    setFrameVersions((current) => ({
      ...current,
      [panel]: current[panel] + 1,
    }));
  }

  function openInfoModal(route: WorkspaceModalRoute, returnFocusTarget?: HTMLElement) {
    modalReturnFocusRef.current = returnFocusTarget
      ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setInfoModalRoute(route);
  }

  function openReleaseArchive(returnFocusTarget?: HTMLElement) {
    modalReturnFocusRef.current = returnFocusTarget
      ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setReleaseArchiveOpen(true);
  }

  function closeActiveModal() {
    setInfoModalRoute(null);
    setReleaseArchiveOpen(false);
    window.requestAnimationFrame(() => {
      const returnFocusTarget = modalReturnFocusRef.current;
      if (returnFocusTarget?.isConnected) returnFocusTarget.focus();
      modalReturnFocusRef.current = null;
    });
  }

  function closeInfoModal(focusPanel?: WorkspacePanelId) {
    setInfoModalRoute(null);
    window.requestAnimationFrame(() => {
      if (focusPanel) {
        document.querySelector<HTMLIFrameElement>(
          `iframe[name="studyapp-workspace-${focusPanel}"]`,
        )?.focus();
      } else {
        const returnFocusTarget = modalReturnFocusRef.current;
        if (returnFocusTarget?.isConnected) {
          const details = returnFocusTarget.closest("details");
          if (details instanceof HTMLDetailsElement) {
            details.open = true;
            details.dataset.restoredFocus = "";
          }
          returnFocusTarget.focus();
        }
      }
      modalReturnFocusRef.current = null;
    });
  }

  useEffect(() => {
    const openWorkspaceSetup = (event: MessageEvent<unknown>) => {
      if (event.origin !== window.location.origin || !event.data || typeof event.data !== "object") return;
      const { type, route } = event.data as { type?: unknown; route?: unknown };
      if (type !== "studyapp-workspace-open-modal" || (route !== "/summary" && route !== "/progress")) return;
      openInfoModal(route);
    };
    window.addEventListener("message", openWorkspaceSetup);
    return () => window.removeEventListener("message", openWorkspaceSetup);
  }, []);

  function focusModalFrameEdge(edge: "first" | "last") {
    const frame = modalFrameRef.current;
    if (!frame) return;
    try {
      const focusableElements = frame.contentDocument
        ? getFocusableElements(frame.contentDocument)
        : [];
      const target = edge === "first"
        ? focusableElements[0]
        : focusableElements[focusableElements.length - 1];
      if (target) target.focus();
      else frame.focus();
    } catch {
      frame.focus();
    }
  }

  function trapParentModalFocus(event: ReactKeyboardEvent<HTMLElement>) {
    if (event.key !== "Tab") return;
    const activeElement = document.activeElement;
    if (activeElement !== modalCloseButtonRef.current && activeElement !== modalFrameRef.current) {
      return;
    }

    event.preventDefault();
    if (activeElement === modalCloseButtonRef.current) {
      focusModalFrameEdge(event.shiftKey ? "last" : "first");
    } else if (event.shiftKey) {
      modalCloseButtonRef.current?.focus();
    } else {
      focusModalFrameEdge("first");
    }
  }

  function wirePanelInfoLinks(frame: HTMLIFrameElement) {
    try {
      const frameDocument = frame.contentDocument;
      if (!frameDocument || frameDocument.documentElement.dataset.workspaceInfoModalWired === "true") {
        return;
      }

      frameDocument.documentElement.dataset.workspaceInfoModalWired = "true";
      frameDocument.addEventListener("click", (event) => {
        const mouseEvent = event as MouseEvent;
        if (
          mouseEvent.button !== 0
          || mouseEvent.metaKey
          || mouseEvent.ctrlKey
          || mouseEvent.shiftKey
          || mouseEvent.altKey
        ) {
          return;
        }

        const target = event.target as Element | null;
        const anchor = target?.closest?.("a[href]") as HTMLAnchorElement | null;
        if (!anchor) return;
        const infoRoute = getWorkspaceInfoRoute(anchor.href);
        const sourceRoute = frame.name === "studyapp-workspace-sources"
          ? getWorkspaceHashPath(anchor.href)
          : null;
        const route = infoRoute ?? (
          sourceRoute && workspaceSourcePopupRoutes.has(sourceRoute as WorkspaceSourcePopupRoute)
          && (frame.name === "studyapp-workspace-sources"
            || (frame.name === "studyapp-workspace-workspace" && (sourceRoute === "/summary" || sourceRoute === "/progress")))
            ? sourceRoute as WorkspaceSourcePopupRoute
            : null
        );
        if (!route) return;

        event.preventDefault();
        event.stopPropagation();
        openInfoModal(route);
      }, true);
    } catch {
      // Workspace panels are same-origin; fail open if access is blocked.
    }
  }

  function wireModalFrame(frame: HTMLIFrameElement) {
    try {
      const frameDocument = frame.contentDocument;
      if (!frameDocument || frameDocument.documentElement.dataset.workspaceInfoModalFrameWired === "true") {
        return;
      }

      frameDocument.documentElement.dataset.workspaceInfoModalFrameWired = "true";
      frameDocument.addEventListener("keydown", (event) => {
        const keyboardEvent = event as KeyboardEvent;
        if (keyboardEvent.key === "Escape") {
          event.preventDefault();
          closeInfoModal();
          return;
        }
        if (keyboardEvent.key !== "Tab") return;

        const focusableElements = getFocusableElements(frameDocument);
        const activeElement = frameDocument.activeElement;
        const first = focusableElements[0];
        const last = focusableElements[focusableElements.length - 1];
        const leavingStart = keyboardEvent.shiftKey
          && (!first || activeElement === first || activeElement === frameDocument.body);
        const leavingEnd = !keyboardEvent.shiftKey
          && (!last || activeElement === last || activeElement === frameDocument.body);
        if (!leavingStart && !leavingEnd) return;

        event.preventDefault();
        modalCloseButtonRef.current?.focus();
      }, true);
      frameDocument.addEventListener("click", (event) => {
        const mouseEvent = event as MouseEvent;
        if (
          mouseEvent.button !== 0
          || mouseEvent.metaKey
          || mouseEvent.ctrlKey
          || mouseEvent.shiftKey
          || mouseEvent.altKey
        ) {
          return;
        }

        const target = event.target as Element | null;
        const anchor = target?.closest?.("a[href]") as HTMLAnchorElement | null;
        if (!anchor) return;
        const route = getWorkspaceHashPath(anchor.href);
        const focusPanel: WorkspacePanelId | null = route === "/sources"
          ? "sources"
          : route === "/core-knowledge"
            ? "knowledge"
            : route === "/learn"
              ? "practice"
              : route === "/ai-assistant-guide"
                ? "ai"
                : null;
        if (!focusPanel && route !== "/") return;

        event.preventDefault();
        event.stopPropagation();
        closeInfoModal(focusPanel ?? undefined);
      }, true);
    } catch {
      // The modal uses same-origin StudyApp routes; fail open if access is blocked.
    }
  }

  function resetPanelWidths() {
    resizeDragRef.current = null;
    setActiveDivider(null);
    setPanelWeights(null);
  }

  function readPanelWidths(): PanelWidths | null {
    const panels = gridRef.current?.querySelectorAll<HTMLElement>(
      ".workspace-beta-functional-panel",
    );
    if (!panels || panels.length !== 4) return null;

    return [
      panels[0].getBoundingClientRect().width,
      panels[1].getBoundingClientRect().width,
      panels[2].getBoundingClientRect().width,
      panels[3].getBoundingClientRect().width,
    ];
  }

  function beginResize(
    divider: WorkspaceDivider,
    event: ReactPointerEvent<HTMLDivElement>,
  ) {
    if (event.button !== 0) return;
    const widths = readPanelWidths();
    if (!widths) return;

    resizeDragRef.current = {
      divider,
      pointerId: event.pointerId,
      startX: event.clientX,
      startWidths: widths,
    };
    setActiveDivider(divider);
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  function continueResize(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = resizeDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    setPanelWeights(
      resizeAdjacentPanels(
        drag.divider,
        drag.startWidths,
        event.clientX - drag.startX,
      ),
    );
  }

  function finishResize(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = resizeDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    resizeDragRef.current = null;
    setActiveDivider(null);
  }

  function resizeWithKeyboard(
    divider: WorkspaceDivider,
    event: ReactKeyboardEvent<HTMLDivElement>,
  ) {
    if (event.key === "Home") {
      event.preventDefault();
      resetPanelWidths();
      return;
    }

    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const widths = readPanelWidths();
    if (!widths) return;

    event.preventDefault();
    const direction = event.key === "ArrowRight" ? 1 : -1;
    setPanelWeights(
      resizeAdjacentPanels(
        divider,
        widths,
        keyboardResizeStep * direction,
      ),
    );
  }

  function dividerValue(divider: WorkspaceDivider): number {
    const weights = panelWeights ?? defaultPanelWeights;
    const firstIndex = divider;
    const secondIndex = divider + 1;
    const combined = weights[firstIndex] + weights[secondIndex];
    return Math.round((weights[firstIndex] / combined) * 100);
  }

  const resizeTitle = text(
    "Drag to resize. Use Left/Right arrow keys. Double-click to reset.",
    "Σύρε για αλλαγή πλάτους. Χρησιμοποίησε τα βέλη Αριστερά/Δεξιά. Διπλό κλικ για επαναφορά.",
  );
  const infoModalTitle = infoModalRoute === "/appearance"
    ? text("Settings", "Ρυθμίσεις")
    : infoModalRoute === "/ai-assistant-comparison"
      ? text("Compare AI options", "Σύγκριση επιλογών AI")
      : infoModalRoute === "/instructions"
        ? text("StudyApp instructions", "Οδηγίες StudyApp")
        : infoModalRoute === "/local-installation-guide"
          ? text("Installation Guide", "Οδηγός εγκατάστασης")
        : infoModalRoute === "/important-info"
          ? text("Important Info", "Σημαντικές πληροφορίες")
          : infoModalRoute === "/library"
            ? text("Library", "Βιβλιοθήκη")
            : infoModalRoute === "/study/theory"
              ? text("Manual Import", "Χειροκίνητη εισαγωγή")
              : infoModalRoute === "/tools"
                ? text("Split PDF Tool", "Εργαλείο χωρισμού PDF")
                : infoModalRoute === "/summary"
                  ? text("Create summary", "Δημιουργία περίληψης")
                  : infoModalRoute === "/progress"
                    ? text("Progress management", "Διαχείριση προόδου")
          : "";
  const infoModalKicker = infoModalRoute === "/appearance"
    ? text("Workspace", "Χώρος εργασίας")
    : infoModalRoute === "/summary" || infoModalRoute === "/progress"
      ? text("AI-Assisted Tools", "Εργαλεία με υποστήριξη AI")
    : infoModalRoute && workspaceSourcePopupRoutes.has(infoModalRoute as WorkspaceSourcePopupRoute)
      ? text("Sources & Materials", "Πηγές & Υλικό")
      : text("Information", "Πληροφορίες");

  const renderDivider = (
    divider: WorkspaceDivider,
    englishLabel: string,
    greekLabel: string,
  ) => import.meta.env.MODE === "e2e" ? (
    <div
      aria-label={text(englishLabel, greekLabel)}
      aria-orientation="vertical"
      aria-valuenow={dividerValue(divider)}
      className={`workspace-beta-resizer${activeDivider === divider ? " is-active" : ""}`}
      onDoubleClick={resetPanelWidths}
      onKeyDown={(event) => resizeWithKeyboard(divider, event)}
      onPointerDown={(event) => beginResize(divider, event)}
      onPointerMove={continueResize}
      onPointerUp={finishResize}
      onPointerCancel={finishResize}
      role="separator"
      tabIndex={0}
      title={resizeTitle}
    />
  ) : (
    <div
      aria-hidden="true"
      className="workspace-beta-resizer is-locked"
    />
  );

  function resetPhaseOnePanelWidths() {
    phaseOneResizeDragRef.current = null;
    setActivePhaseOneDivider(null);
    setPhaseOnePanelWeights(null);
  }

  function readPhaseOnePanelWidths(): PhaseOnePanelWidths | null {
    const panels = phaseOneGridRef.current?.querySelectorAll<HTMLElement>(
      ":scope > .workspace-beta-panel",
    );
    if (!panels || panels.length !== 3) return null;
    return [
      panels[0].getBoundingClientRect().width,
      panels[1].getBoundingClientRect().width,
      panels[2].getBoundingClientRect().width,
    ];
  }

  function beginPhaseOneResize(
    divider: PhaseOneDivider,
    event: ReactPointerEvent<HTMLDivElement>,
  ) {
    if (event.button !== 0) return;
    const widths = readPhaseOnePanelWidths();
    if (!widths) return;
    phaseOneResizeDragRef.current = {
      divider,
      pointerId: event.pointerId,
      startX: event.clientX,
      startWidths: widths,
    };
    setActivePhaseOneDivider(divider);
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  function continuePhaseOneResize(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = phaseOneResizeDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    setPhaseOnePanelWeights(resizePhaseOneAdjacentPanels(
      drag.divider,
      drag.startWidths,
      event.clientX - drag.startX,
    ));
  }

  function finishPhaseOneResize(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = phaseOneResizeDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    phaseOneResizeDragRef.current = null;
    setActivePhaseOneDivider(null);
  }

  function resizePhaseOneWithKeyboard(
    divider: PhaseOneDivider,
    event: ReactKeyboardEvent<HTMLDivElement>,
  ) {
    if (event.key === "Home") {
      event.preventDefault();
      resetPhaseOnePanelWidths();
      return;
    }
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const widths = readPhaseOnePanelWidths();
    if (!widths) return;
    event.preventDefault();
    setPhaseOnePanelWeights(resizePhaseOneAdjacentPanels(
      divider,
      widths,
      keyboardResizeStep * (event.key === "ArrowRight" ? 1 : -1),
    ));
  }

  function getPhaseOnePanelWeights(): PhaseOnePanelWidths {
    return phaseOnePanelWeights ?? (sourcesPanelExpanded
      ? defaultPhaseOnePanelWeights
      : defaultPhaseOnePanelWeightsWithSourcesCollapsed);
  }

  function phaseOneDividerValue(divider: PhaseOneDivider): number {
    const weights = getPhaseOnePanelWeights();
    const combined = weights[divider] + weights[divider + 1];
    return Math.round((weights[divider] / combined) * 100);
  }

  function renderPhaseOneDivider(
    divider: PhaseOneDivider,
    englishLabel: string,
    greekLabel: string,
  ) {
    const enabled = divider === 0 ? sourcesPanelExpanded : toolsPanelExpanded;
    return (
      <div
        aria-disabled={!enabled}
        aria-label={text(englishLabel, greekLabel)}
        aria-orientation="vertical"
        aria-valuenow={phaseOneDividerValue(divider)}
        className={`workspace-beta-resizer workspace-beta-phase-divider workspace-beta-phase-divider-${divider}${activePhaseOneDivider === divider ? " is-active" : ""}${enabled ? "" : " is-locked"}`}
        onDoubleClick={() => { if (enabled) resetPhaseOnePanelWidths(); }}
        onKeyDown={(event) => { if (enabled) resizePhaseOneWithKeyboard(divider, event); }}
        onPointerCancel={finishPhaseOneResize}
        onPointerDown={(event) => { if (enabled) beginPhaseOneResize(divider, event); }}
        onPointerMove={continuePhaseOneResize}
        onPointerUp={finishPhaseOneResize}
        role="separator"
        tabIndex={enabled ? 0 : -1}
        title={resizeTitle}
      />
    );
  }

  function resetAgentPanelHeights() {
    agentResizeDragRef.current = null;
    setAgentDividerActive(false);
    setAgentPanelWeights(null);
  }

  function readAgentPanelHeights(): [number, number] | null {
    const upper = agentSplitRef.current?.querySelector<HTMLElement>(
      ":scope > .workspace-beta-central-content",
    );
    const lower = agentSplitRef.current?.querySelector<HTMLElement>(
      ":scope > .workspace-beta-persistent-agent",
    );
    if (!upper || !lower) return null;
    return [
      upper.getBoundingClientRect().height,
      lower.getBoundingClientRect().height,
    ];
  }

  function beginAgentResize(event: ReactPointerEvent<HTMLDivElement>) {
    if (!agentPanelExpanded || event.button !== 0) return;
    const heights = readAgentPanelHeights();
    if (!heights) return;
    agentResizeDragRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startHeights: heights,
    };
    setAgentDividerActive(true);
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  function continueAgentResize(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = agentResizeDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    setAgentPanelWeights(resizeAgentPanels(
      drag.startHeights,
      event.clientY - drag.startY,
    ));
  }

  function finishAgentResize(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = agentResizeDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    agentResizeDragRef.current = null;
    setAgentDividerActive(false);
  }

  function resizeAgentWithKeyboard(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (!agentPanelExpanded) return;
    if (event.key === "Home") {
      event.preventDefault();
      resetAgentPanelHeights();
      return;
    }
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    const heights = readAgentPanelHeights();
    if (!heights) return;
    event.preventDefault();
    setAgentPanelWeights(resizeAgentPanels(
      heights,
      keyboardResizeStep * (event.key === "ArrowDown" ? 1 : -1),
    ));
  }

  function agentDividerValue(): number {
    const weights = agentPanelWeights ?? defaultAgentPanelWeights;
    return Math.round((weights[0] / (weights[0] + weights[1])) * 100);
  }

  function renderPhaseOne() {
    const selectedTool = workspaceTools.find((tool) => tool.id === workspaceView) ?? null;
    const isSelectedMode = workspaceView !== "empty";
    const showAgentBar = agentBarVisible === true;
    const agentStatus = localChatReady
      ? text("Available", "Διαθέσιμο")
      : text("Not available", "Μη διαθέσιμο");
    const phaseOneWeights = getPhaseOnePanelWeights();
    const dividerWidth = `${phaseOneDividerWidth}px`;
    const availableWidth = `(100% - ${phaseOneDividerWidth * 2}px)`;
    const panelTrack = (index: 0 | 1 | 2) =>
      `minmax(${phaseOneMinimumPanelWidths[index]}px, ${phaseOneWeights[index]}fr)`;
    const useExpandedDefaults = phaseOnePanelWeights === null && sourcesPanelExpanded && toolsPanelExpanded;
    const phaseOneTracks = useExpandedDefaults
      ? [
          `max(${phaseOneMinimumPanelWidths[0]}px, calc(${availableWidth} * ${phaseOneWeights[0] / 100}))`,
          dividerWidth,
          `minmax(${phaseOneMinimumPanelWidths[1]}px, 1fr)`,
          dividerWidth,
          `calc(${availableWidth} * ${phaseOneWeights[2] / 100})`,
        ]
      : [
          sourcesPanelExpanded ? panelTrack(0) : "3rem",
          dividerWidth,
          panelTrack(1),
          dividerWidth,
          toolsPanelExpanded ? panelTrack(2) : "3rem",
        ];
    const phaseOneGridStyle = { gridTemplateColumns: phaseOneTracks.join(" ") } satisfies CSSProperties;
    const agentWeights = agentPanelWeights ?? defaultAgentPanelWeights;
    const agentSplitStyle = {
      gridTemplateRows: agentPanelExpanded
        ? `minmax(0, ${agentWeights[0]}fr) 10px minmax(${agentMinimumPanelHeights[1]}px, ${agentWeights[1]}fr)`
        : "minmax(0, 1fr) 10px auto",
    } satisfies CSSProperties;

    const toolsBody = (
      <div className="workspace-beta-tools-body">
        <div className="workspace-beta-tools-grid">
          {workspaceTools.map((tool) => <button className={workspaceView === tool.id ? "is-selected" : undefined} key={tool.id} onClick={(event) => { selectWorkspaceView(tool.id); closeWorkspaceMenu(event.currentTarget); }} title={text(tool.descriptionEnglish, tool.descriptionGreek)} type="button"><WorkspaceMenuIcon name={tool.icon} /><span>{text(tool.english, tool.greek)}</span></button>)}
          <button disabled={!localEdition || writerLaunching} onClick={(event) => {
            const trigger = event.currentTarget;
            void launchWriter().then((launched) => { if (launched) closeWorkspaceMenu(trigger); });
          }} title={text("Available in StudyApp Local only.", "Διαθέσιμο μόνο στο StudyApp Local.")} type="button"><WorkspaceMenuIcon name="edit" /><span>Writer &amp; Translator</span></button>
        </div>
        <div className="workspace-beta-tools-availability">
          <button className="workspace-beta-nav-link" onClick={(event) => {
            const trigger = event.currentTarget;
            const summary = trigger.closest("details")?.querySelector("summary");
            closeWorkspaceMenu(trigger);
            openInfoModal("/tools", summary ?? trigger);
          }} type="button">
            <WorkspaceMenuIcon name="split" />{text("Split PDF Tool", "Εργαλείο χωρισμού PDF")}
          </button>
        </div>
        <p className="workspace-beta-tools-availability">
          <a href="https://github.com/mmark76/StudyApp/releases/download/v1.5.20/Writer-Translator-Setup.exe" title={text("Unsigned Windows setup. Save the Writer folder in StudyApp Local Settings after installation.", "Μη υπογεγραμμένος εγκαταστάτης Windows. Μετά την εγκατάσταση αποθήκευσε τον φάκελο Writer στις Ρυθμίσεις του StudyApp Local.")}><WorkspaceMenuIcon name="download" />{text("Download Writer setup", "Λήψη εγκαταστάτη Writer")}</a>
        </p>
      </div>
    );

    return (
      <div
        className={`workspace-beta-shell workspace-beta-functional-shell workspace-beta-phase-one${agentPanelExpanded ? "" : " is-agent-collapsed"}${activePhaseOneDivider !== null ? " is-resizing" : ""}${agentDividerActive ? " is-resizing-agent" : ""}`}
        ref={shellRef}
      >
        <a
          className="skip-link workspace-beta-skip"
          href="#workspace-beta-main"
          onClick={(event) => {
            event.preventDefault();
            mainRef.current?.focus();
            mainRef.current?.scrollIntoView({ block: "start" });
          }}
          ref={skipLinkRef}
        >
          {text("Skip to workspace", "Μετάβαση στον χώρο εργασίας")}
        </a>
        <header className="workspace-beta-header" ref={headerRef}>
          <strong className="workspace-beta-dashboard-brand">
            <svg aria-hidden="true" fill="none" height="25" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" viewBox="0 0 28 26" width="27">
              <path d="M14 6C10.3 3.6 6.4 3.1 2.5 4.6v15.1c4-1.5 8-1 11.5 1.6 3.5-2.6 7.5-3.1 11.5-1.6V4.6C21.6 3.1 17.7 3.6 14 6v15.3" />
              <path className="workspace-beta-bookmark" d="M18 4.2c1.3-.4 2.4-.6 3.6-.5v8.8l-1.8-1.5-1.8 1.8Z" stroke="none" />
            </svg>
            StudyApp
          </strong>
          <WorkspaceLocalHeaderControls connection={localConnection} localEdition={localEdition} onRemoved={(unconfirmed) => {
            if (workspaceView === "local") afterLocalDisconnect(unconfirmed);
          }} />
          <StudyAppLocalWindowsZipLink className="workspace-beta-local-download workspace-beta-windows-download" windowsLabel />
          <WorkspaceHoverMenu className="workspace-beta-info-menu workspace-beta-dashboard-menu">
            <summary aria-label={text("StudyApp menu", "Μενού StudyApp")}>⋯</summary>
            <div className="workspace-beta-info-popover">
              <nav aria-label={text("StudyApp actions", "Ενέργειες StudyApp")}>
                <LocalPortNote noteIcon={<WorkspaceMenuIcon name="info" />} stopIcon={<WorkspaceMenuIcon name="stop" />} />
                <Link className="workspace-beta-installation-guide-link" onClick={(event) => {
                  event.preventDefault();
                  openInfoModal("/local-installation-guide", event.currentTarget);
                }} to="/local-installation-guide"><WorkspaceMenuIcon name="book" />{text("Installation Guide", "Οδηγός εγκατάστασης")}</Link>
                <div className="workspace-beta-menu-language"><WorkspaceMenuIcon name="language" /><LanguageSwitcher /></div>
                {!localEdition ? <button className="workspace-beta-release-archive-trigger" onClick={(event) => openReleaseArchive(event.currentTarget)} type="button"><WorkspaceMenuIcon name="archive" />{text("ZIP versions", "Εκδόσεις ZIP")}</button> : null}
                <a className="workspace-beta-ecosystem-link" href="https://markellosecosystem.com/" rel="noopener noreferrer" target="_blank"><WorkspaceMenuIcon name="external" />{text("Back to markellosecosystem", "Πίσω στο markellosecosystem")}</a>
                <Link onClick={(event) => { event.preventDefault(); openInfoModal("/instructions", event.currentTarget); }} to="/instructions"><WorkspaceMenuIcon name="help" />{text("Help / Instructions", "Βοήθεια / Οδηγίες")}</Link>
                <WorkspaceThemeToggle icon={<WorkspaceMenuIcon name="theme" />} />
                <WorkspaceHoverMenu className="workspace-beta-dashboard-about">
                  <summary>{text("About", "Σχετικά")}</summary>
                  <div>
                    <Link onClick={(event) => { event.preventDefault(); openInfoModal("/important-info", event.currentTarget); }} to="/important-info"><WorkspaceMenuIcon name="info" />{text("Important Info", "Σημαντικές πληροφορίες")}</Link>
                    <a href="mailto:markellos.markides@gmail.com?subject=StudyApp%20Feedback"><WorkspaceMenuIcon name="message" />{text("Feedback", "Σχόλια")}</a>
                    <span className="workspace-beta-info-separator" aria-hidden="true" />
                    <Link rel="noopener noreferrer" target="_blank" to="/legal/license"><WorkspaceMenuIcon name="document" />{text("License", "Άδεια")}</Link>
                    <Link rel="noopener noreferrer" target="_blank" to="/legal/privacy"><WorkspaceMenuIcon name="shield" />{text("Privacy", "Απόρρητο")}</Link>
                    <Link rel="noopener noreferrer" target="_blank" to="/legal/analytics"><WorkspaceMenuIcon name="chart" />{text("Analytics information", "Πληροφορίες analytics")}</Link>
                    <Link rel="noopener noreferrer" target="_blank" to="/legal/copyright"><WorkspaceMenuIcon name="copyright" />{text("Copyright protected", "Πνευματικά δικαιώματα")}</Link>
                    <div className="workspace-beta-info-meta">
                      <p>© 2026 Markellos Markides. {text("All rights reserved.", "Με επιφύλαξη παντός δικαιώματος.")}</p>
                      <p>{text("Your data stays under your control.", "Τα δεδομένα σου παραμένουν υπό τον έλεγχό σου.")}</p>
                      <small className="workspace-beta-info-version">{__APP_BUILD_ID__}</small>
                    </div>
                  </div>
                </WorkspaceHoverMenu>
              </nav>
            </div>
          </WorkspaceHoverMenu>
        </header>
        <main className="workspace-beta-main" id="workspace-beta-main" ref={mainRef} tabIndex={-1}>
          <div aria-label={text("Workspace panels", "Πάνελ χώρου εργασίας")} className="workspace-beta-phase-one-grid" ref={phaseOneGridRef} style={phaseOneGridStyle}>
            <section className={`workspace-beta-panel workspace-beta-phase-sources${sourcesOpened ? " has-view" : ""}${sourcesPanelExpanded ? "" : " is-collapsed"}`} aria-labelledby="workspace-sources-title">
              <div className="workspace-beta-panel-header workspace-beta-functional-panel-header">
                <div className="workspace-beta-panel-heading workspace-beta-source-heading">
                  <WorkspaceHoverMenu className="workspace-beta-column-menu">
                    <summary><h2 id="workspace-sources-title">{text("Sources and Material", "Πηγές και Υλικό")}</h2></summary>
                    <div className="workspace-beta-column-choices">
                      <button onClick={(event) => { setSourcesOpened(true); closeWorkspaceMenu(event.currentTarget); }} type="button"><WorkspaceMenuIcon name="folder" />{text("Sources", "Πηγές")}</button>
                      <button onClick={(event) => openInfoModal("/library", event.currentTarget)} type="button"><WorkspaceMenuIcon name="archive" />{text("Library", "Βιβλιοθήκη")}</button>
                      <button onClick={(event) => openInfoModal("/study/theory", event.currentTarget)} type="button"><WorkspaceMenuIcon name="book" />{text("Structured Study", "Δομημένη μελέτη")}</button>
                    </div>
                  </WorkspaceHoverMenu>
                  <button
                    aria-label={text("Add material", "Προσθήκη υλικού")}
                    className="workspace-beta-add-material"
                    onClick={() => {
                      const adding = workspaceView === "add-material" && !aiOptionsVisible;
                      selectWorkspaceView("add-material");
                      if (adding) mainRef.current?.querySelector<HTMLElement>(".workspace-beta-study-material h3")?.focus();
                    }}
                    title={text("Add material", "Προσθήκη υλικού")}
                    type="button"
                  >
                    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                      <path d="M10 3v14M3 10h14" />
                    </svg>
                  </button>
                </div>
                <div className="workspace-beta-side-header-actions">
                  <button
                    aria-controls={sourcesOpened ? "workspace-beta-sources-content" : undefined}
                    aria-expanded={sourcesPanelExpanded}
                    aria-label={text(sourcesPanelExpanded ? "Hide sources panel" : "Show sources panel", sourcesPanelExpanded ? "Απόκρυψη πάνελ πηγών" : "Εμφάνιση πάνελ πηγών")}
                    className="workspace-beta-column-toggle workspace-beta-side-toggle"
                    onClick={() => setSourcesPanelExpanded((expanded) => !expanded)}
                    title={text(sourcesPanelExpanded ? "Hide sources panel" : "Show sources panel", sourcesPanelExpanded ? "Απόκρυψη πάνελ πηγών" : "Εμφάνιση πάνελ πηγών")}
                    type="button"
                  >
                    <span aria-hidden="true" className="workspace-beta-column-symbol" />
                  </button>
                </div>
              </div>
              {sourcesOpened ? <div className="workspace-beta-frame-wrap" id="workspace-beta-sources-content"><iframe key={`sources-${frameVersions.sources}`} className="workspace-beta-frame" name="studyapp-workspace-sources" onLoad={(event) => wirePanelInfoLinks(event.currentTarget)} src={panelRoutes.sources} title={text("Functional Sources & Materials panel", "Λειτουργικό πάνελ Πηγών & Υλικού")} /></div> : null}
            </section>
            {renderPhaseOneDivider(0, "Resize Sources and Workspace", "Αλλαγή πλάτους Πηγών και Χώρου εργασίας")}
            <section className={`workspace-beta-panel workspace-beta-phase-workspace workspace-beta-view-${workspaceView}${isSelectedMode || aiOptionsVisible || showAgentBar ? " has-view" : ""}`} aria-labelledby="workspace-studio-title">
              <div className="workspace-beta-panel-header workspace-beta-functional-panel-header">
                <WorkspaceHoverMenu className="workspace-beta-column-menu">
                  <summary><h2 id="workspace-studio-title">{text("Workspace", "Χώρος εργασίας")}</h2></summary>
                  <div className="workspace-beta-column-choices">
                    {selectedMaterial ? <button onClick={(event) => {
                      selectWorkspaceView("material");
                      closeWorkspaceMenu(event.currentTarget);
                    }} type="button"><WorkspaceMenuIcon name="document" />{text("Selected material", "Επιλεγμένο υλικό")}</button> : null}
                    <button
                      aria-controls="workspace-beta-ai-options"
                      aria-expanded={aiOptionsVisible}
                      onClick={() => setAiOptionsVisible((visible) => !visible)}
                      ref={aiOptionsTriggerRef}
                      type="button"
                    ><WorkspaceMenuIcon name="spark" />{text("AI Assistant", "Βοηθός AI")}</button>
                    <button
                      aria-controls={agentBarVisible === null ? undefined : "workspace-beta-agent-content"}
                      aria-expanded={showAgentBar}
                      onClick={() => {
                        setAgentBarVisible(!showAgentBar);
                        if (!showAgentBar) setAgentPanelExpanded(true);
                      }}
                      type="button"
                    ><WorkspaceMenuIcon name="terminal" />{text("AI Agent bar", "Μπάρα AI Agent")}</button>
                    <button onClick={(event) => openInfoModal("/ai-assistant-comparison", event.currentTarget)} type="button"><WorkspaceMenuIcon name="compare" />{text("Compare AI options", "Σύγκριση επιλογών AI")}</button>
                  </div>
                </WorkspaceHoverMenu>
              </div>
              <div className="workspace-beta-workspace-body">
              <div className="workspace-beta-agent-split" ref={agentSplitRef} style={showAgentBar ? agentSplitStyle : undefined}>
                <div className="workspace-beta-central-content">
                  <div id="workspace-beta-ai-options" hidden={!aiOptionsVisible}>
                    {aiOptionsVisible ? <div className="workspace-beta-ai-options" aria-label={text("AI connection options", "Επιλογές σύνδεσης AI")}>
                  <a className="workspace-beta-ai-option" href={getStudyAppAssistantUrl()} rel="noopener noreferrer" target="_blank"><strong>StudyApp AI Assistant</strong><p>{text("Open the dedicated assistant in ChatGPT. Work there directly; StudyApp does not send your material.", "Άνοιξε τον ειδικό βοηθό StudyApp στο ChatGPT. Η εργασία γίνεται εκεί· το StudyApp δεν στέλνει υλικό.")}</p><span className="workspace-beta-availability is-available">{text("Available", "Διαθέσιμο")}</span></a>
                  <button className="workspace-beta-ai-option" onClick={() => {
                    setAgentBarVisible(true);
                    selectWorkspaceView("local");
                  }} type="button"><strong>{text("Sign in with ChatGPT", "Σύνδεση με ChatGPT")}</strong><p>{text("Windows Local: connect your ChatGPT plan for direct questions. RAG is under construction.", "Windows Local: σύνδεσε το πλάνο ChatGPT για άμεσες ερωτήσεις. Το RAG είναι υπό κατασκευή.")}</p><span className="workspace-beta-availability is-available">{localEdition ? text("Available", "Διαθέσιμο") : text("Available in Windows Local only", "Διαθέσιμο μόνο στο Windows Local")}</span></button>
                  <button className="workspace-beta-ai-option" disabled type="button"><strong>ChatGPT App / MCP</strong><p>{text("Planned option to use approved StudyApp tools inside ChatGPT. Not available yet.", "Μελλοντική χρήση εγκεκριμένων εργαλείων StudyApp μέσα στο ChatGPT. Δεν είναι διαθέσιμο ακόμη.")}</p><span>{text("Coming soon", "Σύντομα")}</span></button>
                  <button className="workspace-beta-ai-option" disabled type="button"><strong>StudyApp AI / API</strong><p>{text("Planned automatic help with selected material. It is not active and there are no charges yet.", "Μελλοντική αυτόματη βοήθεια με επιλεγμένο υλικό. Δεν είναι ενεργό και δεν γίνεται χρέωση ακόμη.")}</p><span>{text("Coming soon", "Σύντομα")}</span></button>
                    </div> : null}
                  </div>
                  <div className="workspace-beta-active-view" hidden={aiOptionsVisible}>
                  {workspaceView === "empty" ? (
                    <div className="workspace-beta-study-material">
                      <h3>{text("Study material", "Υλικό μελέτης")}</h3>
                      <p>{text("Use + to add a source or open your Library.", "Χρησιμοποίησε το + για να προσθέσεις πηγή ή άνοιξε τη Βιβλιοθήκη.")}</p>
                      <button className="workspace-beta-nav-link" onClick={(event) => openInfoModal("/library", event.currentTarget)} type="button">
                        {text("Open Library", "Άνοιγμα Βιβλιοθήκης")}
                      </button>
                    </div>
                  ) : workspaceView === "add-material" ? (
                    <WorkspaceAddMaterial onSaved={(material) => {
                      setSelectedMaterial(material);
                      setWorkspaceView((current) => current === "add-material" ? "material" : current);
                    }} />
                  ) : workspaceView === "material" && selectedMaterial ? (
                    <WorkspaceStudyMaterial
                      key={"file" in selectedMaterial ? selectedMaterial.file.id : selectedMaterial.link.id}
                      material={selectedMaterial}
                    />
                  ) : workspaceView === "local" && !localEdition ? (
                <div className="workspace-beta-local-mode workspace-beta-local-only-notice">
                  <h3>{text("Available only in StudyApp Local for Windows", "Διαθέσιμο μόνο στο StudyApp Local για Windows")}</h3>
                  <p>{text("Install or open the Windows Local edition to connect your ChatGPT plan. The Web/PWA edition does not create an in-app chat.", "Εγκατάστησε ή άνοιξε την έκδοση Windows Local για να συνδέσεις το πλάνο ChatGPT. Η έκδοση Web/PWA δεν δημιουργεί συνομιλία μέσα στην εφαρμογή.")}</p>
                  <div className="workspace-beta-local-only-actions">
                    <a className="workspace-beta-nav-link" href={STUDYAPP_LOCAL_PROTOCOL_URL} title={text("Open the installed Local app. It safely restarts only its verified local server.", "Άνοιξε την εγκατεστημένη Local εφαρμογή. Επανεκκινεί με ασφάλεια μόνο τον επιβεβαιωμένο τοπικό server της.")}>{text("Open StudyApp Local", "Άνοιγμα StudyApp Local")}</a>
                    <StudyAppLocalWindowsZipLink className="workspace-beta-nav-link" />
                    <button className="workspace-beta-nav-link" onClick={(event) => openInfoModal("/local-installation-guide", event.currentTarget)} type="button">{text("Installation Guide", "Οδηγός εγκατάστασης")}</button>
                  </div>
                </div>
              ) : workspaceView === "local" ? (
                <div className="workspace-beta-local-mode">
                  <div className="workspace-local-connection-controls">
                    <LocalChatGptConnectionControls connection={localConnection} onRemoved={afterLocalDisconnect} />
                  </div>
                  {!localChatReady ? <p className="workspace-beta-agent-unavailable">{text("Connect in StudyApp Local to use this conversation area.", "Συνδέσου στο StudyApp Local για να χρησιμοποιήσεις αυτή την περιοχή συνομιλίας.")}</p> : null}
                </div>
              ) : (
                <div className="workspace-beta-workspace-layout">
                  <div className="workspace-beta-workspace-upper"><div className="workspace-beta-frame-wrap"><iframe key={`workspace-${workspaceView}-${frameVersions.ai}`} className="workspace-beta-frame" name="studyapp-workspace-workspace" onLoad={(event) => wirePanelInfoLinks(event.currentTarget)} src={selectedTool?.route ?? "/#/ai-assistant-guide"} title={selectedTool ? text(`${selectedTool.english} workspace`, `${selectedTool.greek} χώρος εργασίας`) : text("StudyApp AI Assistant", "Βοηθός AI του StudyApp")} /></div></div>
                </div>
                  )}
                  {workspaceView === "local" || selectedTool ? <div className="workspace-beta-return-actions"><button className="workspace-beta-nav-link" onClick={openAiOptions} type="button">{text("Back to AI options", "Πίσω στις επιλογές AI")}</button></div> : null}
                  </div>
                </div>
                {agentBarVisible !== null ? <>
                <div
                  aria-disabled={!agentPanelExpanded}
                  aria-label={text("Resize Workspace and AI Agent", "Αλλαγή ύψους Χώρου εργασίας και Agent AI")}
                  aria-orientation="horizontal"
                  aria-valuenow={agentDividerValue()}
                  className={`workspace-beta-resizer workspace-beta-agent-resizer${agentDividerActive ? " is-active" : ""}${agentPanelExpanded ? "" : " is-locked"}`}
                  hidden={!showAgentBar}
                  onDoubleClick={() => { if (agentPanelExpanded) resetAgentPanelHeights(); }}
                  onKeyDown={resizeAgentWithKeyboard}
                  onPointerCancel={finishAgentResize}
                  onPointerDown={beginAgentResize}
                  onPointerMove={continueAgentResize}
                  onPointerUp={finishAgentResize}
                  role="separator"
                  tabIndex={agentPanelExpanded ? 0 : -1}
                  title={text(
                    `Drag to resize. Use Up/Down arrow keys. Double-click to reset to ${localChatReady ? "50/50" : "90/10"}.`,
                    `Σύρε για αλλαγή ύψους. Χρησιμοποίησε τα βέλη Πάνω/Κάτω. Διπλό κλικ για επαναφορά σε ${localChatReady ? "50/50" : "90/10"}.`,
                  )}
                />
                <div className={`workspace-beta-persistent-agent${localChatReady ? " has-chat" : ""}`} id="workspace-beta-agent-content" hidden={!showAgentBar}>
                  <div className="workspace-beta-agent-bar">
                    <div className="workspace-beta-agent-bar-title">
                      <strong>{text("AI Agent bar — Available only in Local version", "Μπάρα AI Agent — Διαθέσιμη μόνο στην έκδοση Local")}</strong>
                      {!localEdition ? <small className="workspace-beta-agent-web-unavailable">{text("Not available in web app", "Δεν είναι διαθέσιμο στην web εφαρμογή")}</small> : null}
                    </div>
                    <span className={`workspace-beta-availability ${localChatReady ? "is-available" : "is-unavailable"}`} role="status">{agentStatus}</span>
                    <button
                      aria-expanded={agentPanelExpanded}
                      aria-label={text(agentPanelExpanded ? "Hide AI Agent panel" : "Show AI Agent panel", agentPanelExpanded ? "Απόκρυψη πάνελ Agent AI" : "Εμφάνιση πάνελ Agent AI")}
                      className="workspace-beta-column-toggle workspace-beta-agent-toggle"
                      onClick={() => setAgentPanelExpanded((expanded) => !expanded)}
                      title={text(agentPanelExpanded ? "Hide AI Agent panel" : "Show AI Agent panel", agentPanelExpanded ? "Απόκρυψη πάνελ Agent AI" : "Εμφάνιση πάνελ Agent AI")}
                      type="button"
                    >
                      <span aria-hidden="true" className="workspace-beta-agent-toggle-symbol" />
                    </button>
                  </div>
                  {localChatReady ? <WorkspaceLocalChat key={chatGptPlanConnection?.connectionId ?? "existing-connection"} /> : null}
                </div>
                </> : null}
              </div>
              <WorkspaceTalkBar onNavigate={handleTalkCommand} toolsStatus={writerLaunchMessage} tools={
                <WorkspaceHoverMenu className="workspace-beta-tools-menu">
                  <summary aria-label={text("Tools", "Εργαλεία")} title={text("Tools", "Εργαλεία")}>
                    <svg aria-hidden="true" fill="none" height="18" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" viewBox="0 0 24 24" width="18">
                      <rect height="12" rx="2" width="18" x="3" y="8" />
                      <path d="M8 8V6a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M3 13h18m-9 0v2" />
                    </svg>
                  </summary>
                  {toolsBody}
                </WorkspaceHoverMenu>
              } />
              </div>
            </section>
            {renderPhaseOneDivider(1, "Resize Workspace and Timeline", "Αλλαγή πλάτους Χώρου εργασίας και Χρονολογίου")}
            <section className={`workspace-beta-panel workspace-beta-phase-tools${toolsPanelExpanded ? "" : " is-collapsed"}`} aria-labelledby="workspace-timeline-title">
              <div className="workspace-beta-panel-header workspace-beta-functional-panel-header">
                <WorkspacePriorities />
                <div className="workspace-beta-side-header-actions">
                  <button
                    aria-expanded={toolsPanelExpanded}
                    aria-label={text(toolsPanelExpanded ? "Hide Timeline panel" : "Show Timeline panel", toolsPanelExpanded ? "Απόκρυψη πάνελ χρονολογίου" : "Εμφάνιση πάνελ χρονολογίου")}
                    className="workspace-beta-column-toggle workspace-beta-side-toggle"
                    onClick={() => setToolsPanelExpanded((expanded) => !expanded)}
                    title={text(toolsPanelExpanded ? "Hide Timeline panel" : "Show Timeline panel", toolsPanelExpanded ? "Απόκρυψη πάνελ χρονολογίου" : "Εμφάνιση πάνελ χρονολογίου")}
                    type="button"
                  >
                    <span aria-hidden="true" className="workspace-beta-column-symbol" />
                  </button>
                </div>
              </div>
            </section>
          </div>
        </main>
        <footer className="workspace-beta-global-footer" aria-label={text("Workspace footer", "Υποσέλιδο χώρου εργασίας")}>
          <Link aria-label={text("Settings", "Ρυθμίσεις")} className="workspace-beta-footer-settings" onClick={(event) => {
            event.preventDefault();
            openInfoModal("/appearance", event.currentTarget);
          }} title={text("Settings", "Ρυθμίσεις")} to="/appearance">
            <svg aria-hidden="true" fill="none" height="22" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" viewBox="0 0 24 24" width="22">
              <path d="m10 3-.7 2.5-1.5.9-2.5-.7-2 3.5 1.8 1.8v2l-1.8 1.8 2 3.5 2.5-.7 1.5.9.7 2.5h4l.7-2.5 1.5-.9 2.5.7 2-3.5-1.8-1.8v-2l1.8-1.8-2-3.5-2.5.7-1.5-.9L14 3Z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
          </Link>
          <span>© Markellos Markides</span>
          <span className="workspace-beta-footer-version">{__APP_BUILD_ID__.split("_")[0]}</span>
        </footer>
        {infoModalRoute ? <div className="workspace-beta-info-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) closeInfoModal(); }}><section aria-labelledby="workspace-beta-info-modal-title" aria-modal="true" className={`workspace-beta-info-modal${infoModalRoute === "/appearance" ? " workspace-beta-settings-modal" : ""}`} onKeyDown={trapParentModalFocus} ref={modalRef} role="dialog"><header className="workspace-beta-info-modal-header"><div><p>{infoModalKicker}</p><h2 id="workspace-beta-info-modal-title">{infoModalTitle}</h2></div><button aria-label={text("Close", "Κλείσιμο")} onClick={() => closeInfoModal()} ref={modalCloseButtonRef} type="button">{text("Close", "Κλείσιμο")}</button></header><iframe className="workspace-beta-info-modal-frame" name="studyapp-workspace-info-modal" onLoad={(event) => wireModalFrame(event.currentTarget)} ref={modalFrameRef} src={`/#${infoModalRoute}`} title={infoModalTitle} /></section></div> : null}
        {releaseArchiveOpen ? <div className="workspace-beta-info-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) closeActiveModal(); }}><section aria-labelledby="workspace-beta-release-archive-title" aria-modal="true" className="workspace-beta-release-archive-modal" onKeyDown={trapParentModalFocus} ref={modalRef} role="dialog"><header><h2 id="workspace-beta-release-archive-title">{text("Releases · GitHub", "Εκδόσεις · GitHub")}</h2><button aria-label={text("Close", "Κλείσιμο")} onClick={closeActiveModal} ref={modalCloseButtonRef} type="button">×</button></header><WorkspaceReleaseArchive /></section></div> : null}
      </div>
    );
  }

  return (<>{renderPhaseOne()}{false ? (
    <div
      className={`workspace-beta-shell workspace-beta-functional-shell${activeDivider !== null ? " is-resizing" : ""}`}
      ref={shellRef}
    >
      <a
        className="skip-link workspace-beta-skip"
        href="#workspace-beta-main"
        onClick={(event) => {
          event.preventDefault();
          mainRef.current?.focus();
          mainRef.current?.scrollIntoView({ block: "start" });
        }}
        ref={skipLinkRef}
      >
        {text("Skip to workspace", "Μετάβαση στον χώρο εργασίας")}
      </a>

      <header className="workspace-beta-header" ref={headerRef}>
        <div className="workspace-beta-header-left">
          <div className="workspace-beta-brand">
            <strong>{studyConfig.appName}</strong>
            <span className="workspace-beta-badge">BETA</span>
            <span className="workspace-beta-title">{text("Workspace", "Χώρος εργασίας")}</span>
            <StudyAppLocalWindowsZipLink className="workspace-beta-local-download" compact />
            <LocalPortNote />
            <Link
              className="workspace-beta-installation-guide-link"
              onClick={(event) => {
                event.preventDefault();
                openInfoModal("/local-installation-guide", event.currentTarget);
              }}
              to="/local-installation-guide"
            >
              {text("Installation Guide", "Οδηγός εγκατάστασης")}
            </Link>
          </div>
        </div>
        <div className="workspace-beta-header-actions">
          <LanguageSwitcher />
          <a
            className="workspace-beta-ecosystem-link"
            href="https://markellosecosystem.com/"
            rel="noopener noreferrer"
            target="_blank"
          >
            {text("Back to markellosecosystem", "Πίσω στο markellosecosystem")}
          </a>
          <Link
            onClick={(event) => {
              event.preventDefault();
              openInfoModal("/instructions", event.currentTarget);
            }}
            to="/instructions"
          >
            {text("Help / Instructions", "Βοήθεια / Οδηγίες")}
          </Link>
          <WorkspaceThemeToggle />
          <Link
            onClick={(event) => {
              event.preventDefault();
              openInfoModal("/appearance", event.currentTarget);
            }}
            to="/appearance"
          >
            {text("Settings", "Ρυθμίσεις")}
          </Link>
          <details className="workspace-beta-info-menu">
            <summary>{text("Info", "Πληροφορίες")}</summary>
            <div className="workspace-beta-info-popover">
              <nav aria-label={text("Workspace information", "Πληροφορίες χώρου εργασίας")}>
                <Link
                  onClick={(event) => {
                    event.preventDefault();
                    openInfoModal("/important-info", event.currentTarget);
                  }}
                  to="/important-info"
                >
                  {text("Important Info", "Σημαντικές πληροφορίες")}
                </Link>
                <a href="mailto:markellos.markides@gmail.com?subject=StudyApp%20Feedback">
                  {text("Feedback", "Σχόλια")}
                </a>
                <span className="workspace-beta-info-separator" aria-hidden="true" />
                <Link rel="noopener noreferrer" target="_blank" to="/legal/license">
                  {text("License", "Άδεια")}
                </Link>
                <Link rel="noopener noreferrer" target="_blank" to="/legal/privacy">
                  {text("Privacy", "Απόρρητο")}
                </Link>
                <Link rel="noopener noreferrer" target="_blank" to="/legal/analytics">
                  {text("Analytics information", "Πληροφορίες analytics")}
                </Link>
                <Link rel="noopener noreferrer" target="_blank" to="/legal/copyright">
                  {text("Copyright protected", "Πνευματικά δικαιώματα")}
                </Link>
              </nav>
              <div className="workspace-beta-info-meta">
                <p>
                  © 2026 Markellos Markides. {text("All rights reserved.", "Με επιφύλαξη παντός δικαιώματος.")}
                </p>
                <small className="workspace-beta-info-version">{__APP_BUILD_ID__}</small>
              </div>
            </div>
          </details>
        </div>
      </header>

      <main className="workspace-beta-main" id="workspace-beta-main" ref={mainRef} tabIndex={-1}>
        <div
          className="workspace-beta-grid workspace-beta-functional-grid"
          aria-label={text("Workspace panels", "Πάνελ χώρου εργασίας")}
          ref={gridRef}
          style={{ ...gridStyle, ...(collapsedGridTemplate ? { gridTemplateColumns: collapsedGridTemplate } : {}) }}
        >
          <section
            className={"workspace-beta-panel workspace-beta-panel-sources workspace-beta-functional-panel" + (collapsedPanels.includes("sources") ? " is-collapsed" : "")}
            aria-labelledby="workspace-sources-title"
          >
            <div className="workspace-beta-panel-header workspace-beta-functional-panel-header">
              <button
                className="workspace-beta-column-toggle"
                aria-label={text(collapsedPanels.includes("sources") ? "Show sources column" : "Hide sources column", collapsedPanels.includes("sources") ? "Εμφάνιση στήλης" : "Απόκρυψη στήλης")}
                title={text(collapsedPanels.includes("sources") ? "Show column" : "Hide column", collapsedPanels.includes("sources") ? "Εμφάνιση στήλης" : "Απόκρυψη στήλης")}
                aria-expanded={!collapsedPanels.includes("sources")}
                onClick={() => togglePanelVisibility("sources")}
                type="button"
              ><span aria-hidden="true" className="workspace-beta-column-symbol" /></button>
              <div>
                <p className="workspace-beta-panel-kicker">01</p>
                <h2 id="workspace-sources-title">{text("Sources & Materials", "Πηγές & Υλικό")}</h2>
              </div>
              <div className="workspace-beta-panel-tools">
                <button type="button" onClick={() => setMaterialPanel("sources")}>{text("Manage / Delete","Διαχείριση / Διαγραφή")}</button>
                <button className="workspace-beta-back-action" onClick={() => resetPanel("sources")} type="button">
                  {text("Back to Sources & Materials home", "Πίσω στην αρχική Πηγών & Υλικού")}
                </button>
              </div>
            </div>
            <div className="workspace-beta-frame-wrap">
              <iframe
                key={`sources-${frameVersions.sources}`}
                className="workspace-beta-frame"
                name="studyapp-workspace-sources"
                onLoad={(event) => wirePanelInfoLinks(event.currentTarget)}
                src={panelRoutes.sources}
                title={text("Functional Sources & Materials panel", "Λειτουργικό πάνελ Πηγών & Υλικού")}
              />
            </div>
          </section>

          {renderDivider(
            0,
            "Resize Sources & Materials and Core Knowledge",
            "Αλλαγή πλάτους Πηγών & Υλικού και Βασικής Γνώσης",
          )}

          <section
            className={"workspace-beta-panel workspace-beta-panel-knowledge workspace-beta-functional-panel" + (collapsedPanels.includes("knowledge") ? " is-collapsed" : "")}
            aria-labelledby="workspace-knowledge-title"
          >
            <div className="workspace-beta-panel-header workspace-beta-functional-panel-header">
              <button
                className="workspace-beta-column-toggle"
                aria-label={text(collapsedPanels.includes("knowledge") ? "Show knowledge column" : "Hide knowledge column", collapsedPanels.includes("knowledge") ? "Εμφάνιση στήλης" : "Απόκρυψη στήλης")}
                title={text(collapsedPanels.includes("knowledge") ? "Show column" : "Hide column", collapsedPanels.includes("knowledge") ? "Εμφάνιση στήλης" : "Απόκρυψη στήλης")}
                aria-expanded={!collapsedPanels.includes("knowledge")}
                onClick={() => togglePanelVisibility("knowledge")}
                type="button"
              ><span aria-hidden="true" className="workspace-beta-column-symbol" /></button>
              <div>
                <p className="workspace-beta-panel-kicker">02</p>
                <h2 id="workspace-knowledge-title">{text("Core Knowledge", "Βασική Γνώση")}</h2>
              </div>
              <div className="workspace-beta-panel-tools">
                <button type="button" onClick={() => setMaterialPanel("knowledge")}>{text("Manage / Delete","Διαχείριση / Διαγραφή")}</button>
                <button className="workspace-beta-back-action" onClick={() => resetPanel("knowledge")} type="button">
                  {text("Back to Core Knowledge home", "Πίσω στην αρχική Βασικής Γνώσης")}
                </button>
              </div>
            </div>
            <div className="workspace-beta-frame-wrap">
              <iframe
                key={`knowledge-${frameVersions.knowledge}`}
                className="workspace-beta-frame"
                name="studyapp-workspace-knowledge"
                onLoad={(event) => wirePanelInfoLinks(event.currentTarget)}
                src={panelRoutes.knowledge}
                title={text("Functional Core Knowledge panel", "Λειτουργικό πάνελ Βασικής Γνώσης")}
              />
            </div>
          </section>

          {renderDivider(
            1,
            "Resize Core Knowledge and Practice & Mastery",
            "Αλλαγή πλάτους Βασικής Γνώσης και Εξάσκησης & Εμπέδωσης",
          )}

          <section
            className={"workspace-beta-panel workspace-beta-panel-practice workspace-beta-functional-panel" + (collapsedPanels.includes("practice") ? " is-collapsed" : "")}
            aria-labelledby="workspace-practice-title"
          >
            <div className="workspace-beta-panel-header workspace-beta-functional-panel-header">
              <button
                className="workspace-beta-column-toggle"
                aria-label={text(collapsedPanels.includes("practice") ? "Show practice column" : "Hide practice column", collapsedPanels.includes("practice") ? "Εμφάνιση στήλης" : "Απόκρυψη στήλης")}
                title={text(collapsedPanels.includes("practice") ? "Show column" : "Hide column", collapsedPanels.includes("practice") ? "Εμφάνιση στήλης" : "Απόκρυψη στήλης")}
                aria-expanded={!collapsedPanels.includes("practice")}
                onClick={() => togglePanelVisibility("practice")}
                type="button"
              ><span aria-hidden="true" className="workspace-beta-column-symbol" /></button>
              <div>
                <p className="workspace-beta-panel-kicker">03</p>
                <h2 id="workspace-practice-title">{text("Practice & Mastery", "Εξάσκηση & Εμπέδωση")}</h2>
              </div>
              <div className="workspace-beta-panel-tools">
                <button type="button" onClick={() => setMaterialPanel("practice")}>{text("Manage / Delete","Διαχείριση / Διαγραφή")}</button>
                <button className="workspace-beta-back-action" onClick={() => resetPanel("practice")} type="button">
                  {text("Back to Practice & Mastery home", "Πίσω στην αρχική Εξάσκησης & Εμπέδωσης")}
                </button>
              </div>
            </div>
            <div className="workspace-beta-frame-wrap">
              <iframe
                key={`practice-${frameVersions.practice}`}
                className="workspace-beta-frame"
                name="studyapp-workspace-practice"
                onLoad={(event) => wirePanelInfoLinks(event.currentTarget)}
                src={panelRoutes.practice}
                title={text("Functional Practice & Mastery panel", "Λειτουργικό πάνελ Εξάσκησης & Εμπέδωσης")}
              />
            </div>
          </section>

          {renderDivider(
            2,
            "Resize Practice & Mastery and AI Studio",
            "Αλλαγή πλάτους Εξάσκησης & Εμπέδωσης και AI Studio",
          )}

          <section
            className={"workspace-beta-panel workspace-beta-panel-studio workspace-beta-functional-panel" + (collapsedPanels.includes("ai") ? " is-collapsed" : "")}
            aria-labelledby="workspace-studio-title"
          >
            <div className="workspace-beta-panel-header workspace-beta-functional-panel-header">
              <button
                className="workspace-beta-column-toggle"
                aria-label={text(collapsedPanels.includes("ai") ? "Show AI Studio column" : "Hide AI Studio column", collapsedPanels.includes("ai") ? "Εμφάνιση στήλης" : "Απόκρυψη στήλης")}
                title={text(collapsedPanels.includes("ai") ? "Show column" : "Hide column", collapsedPanels.includes("ai") ? "Εμφάνιση στήλης" : "Απόκρυψη στήλης")}
                aria-expanded={!collapsedPanels.includes("ai")}
                onClick={() => togglePanelVisibility("ai")}
                type="button"
              ><span aria-hidden="true" className="workspace-beta-column-symbol" /></button>
              <div>
                <p className="workspace-beta-panel-kicker">04</p>
                <h2 id="workspace-studio-title">AI Studio</h2>
              </div>
              <div className="workspace-beta-panel-tools">
                <button type="button" onClick={(event) => openInfoModal("/ai-assistant-comparison", event.currentTarget)}>
                  {text("Compare AI options", "Σύγκριση επιλογών AI")}
                </button>
                <button className="workspace-beta-back-action" onClick={() => {
                  if (!localChatReady) {
                    resetPanel("ai");
                  } else if (localAiOptionsVisible) {
                    setLocalAiOptionsVisible(false);
                  } else {
                    resetPanel("ai");
                    setLocalAiOptionsVisible(true);
                  }
                }} type="button">
                  {localEdition && localChatReady && localAiOptionsVisible
                    ? text("Return to ChatGPT conversation", "Επιστροφή στη συνομιλία ChatGPT")
                    : text("Back to AI Options", "Πίσω στις επιλογές AI")}
                </button>
              </div>
            </div>
            {localEdition ? (
              <div className="workspace-local-connection-controls">
                <LocalChatGptConnectionControls connection={localConnection} onRemoved={afterLocalDisconnect} />
              </div>
            ) : null}
            {localChatReady ? (
              <div className="workspace-beta-local-chat-container" hidden={localAiOptionsVisible}>
                <WorkspaceLocalChat key={chatGptPlanConnection?.connectionId ?? "existing-connection"} />
              </div>
            ) : null}
            {!localChatReady || localAiOptionsVisible ? (
              <div aria-label={text("StudyApp AI Assistant", "Βοηθός AI του StudyApp")} className="workspace-beta-ai-launch-row" role="img" />
            ) : null}
            {!localChatReady || localAiOptionsVisible ? <div className="workspace-beta-frame-wrap">
              <iframe
                key={`ai-${frameVersions.ai}`}
                className="workspace-beta-frame"
                name="studyapp-workspace-ai"
                onLoad={(event) => wirePanelInfoLinks(event.currentTarget)}
                src={panelRoutes.ai}
                title={text("Functional AI Studio panel", "Λειτουργικό πάνελ AI Studio")}
              />
            </div> : null}
          </section>
        </div>
      </main>
      <footer className="workspace-beta-global-footer" aria-label={text("Workspace footer", "Υποσέλιδο χώρου εργασίας")}>
        <span>© 2026 Markellos Markides. {text("All rights reserved.", "Με επιφύλαξη παντός δικαιώματος.")}</span>
        <span>{text("Your data stays under your control.", "Τα δεδομένα σου παραμένουν υπό τον έλεγχό σου.")}</span>
        <span className="workspace-beta-footer-version">StudyApp BETA · {__APP_BUILD_ID__}</span>
      </footer>

      {materialPanel !== null ? <WorkspaceMaterialManager panel={materialPanel as MaterialPanel} onClose={() => setMaterialPanel(null)} /> : null}
      {infoModalRoute ? (
        <div
          className="workspace-beta-info-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeInfoModal();
          }}
        >
          <section
            aria-labelledby="workspace-beta-info-modal-title"
            aria-modal="true"
            className="workspace-beta-info-modal"
            onKeyDown={trapParentModalFocus}
            ref={modalRef}
            role="dialog"
          >
            <header className="workspace-beta-info-modal-header">
              <div>
                <p>{infoModalKicker}</p>
                <h2 id="workspace-beta-info-modal-title">{infoModalTitle}</h2>
              </div>
              <button
                aria-label={text("Close", "Κλείσιμο")}
                onClick={() => closeInfoModal()}
                ref={modalCloseButtonRef}
                type="button"
              >
                {text("Close", "Κλείσιμο")}
              </button>
            </header>
            <iframe
              className="workspace-beta-info-modal-frame"
              name="studyapp-workspace-info-modal"
              onLoad={(event) => wireModalFrame(event.currentTarget)}
              ref={modalFrameRef}
              src={`/#${infoModalRoute}`}
              title={infoModalTitle}
            />
          </section>
        </div>
      ) : null}
    </div>
  ) : null}</>);
}
