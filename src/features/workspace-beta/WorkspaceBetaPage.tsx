import { isDirectApiProvider, directApiProviders, directApiProviderNames, reportedDesktopPlatform } from "../../infrastructure/local-companion/localCompanionClient";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { Link } from "react-router-dom";
import { WorkspaceAiSummary, type WorkspaceAiSummaryAction } from "./WorkspaceAiSummary";
import { useLanguage } from "../../i18n/LanguageContext";
import { LanguageSwitcher } from "../../shared/components/LanguageSwitcher";
import { LocalUpdateNotice } from "../appearance/LocalUpdateNotice";
import { useAppearanceSettings } from "../appearance/useAppearanceSettings";
import { WorkspacePlugins } from "./WorkspacePlugins";
import { WorkspaceUnderConsideration } from "./WorkspaceUnderConsideration";
import { WorkspaceSourceGuide } from "./WorkspaceSourceGuide";
import { pluginEnabled, savePluginEnabled, type OptionalPlugin, pluginPreferenceKey } from "./pluginPreferences";
import { useLocalProviderStatus } from "./useLocalProviderStatus";
import { WorkspaceLocalHeaderControls } from "./WorkspaceLocalHeaderControls";
import { useMoodleConnector } from "./WorkspaceCloudImports";
import { WorkspaceAiQuiz } from "./WorkspaceAiQuiz";
import { WorkspaceThemeToggle } from "./WorkspaceThemeToggle";
import { WorkspaceMenuIcon, type WorkspaceMenuIconName } from "./WorkspaceMenuIcon";
import { WorkspaceHoverMenu } from "./WorkspaceHoverMenu";
import { StudyAppLocalWindowsZipLink } from "../../shared/components/StudyAppReleaseZipLinks";
import { getStudyAppAssistantUrl } from "../assistant/assistantDestination";
import { WorkspaceAddMaterial, WorkspaceStudyMaterial, type WorkspaceMaterial } from "./WorkspaceStudyMaterial";
import { WorkspaceAiFlashcards } from "./WorkspaceAiFlashcards";
import { WorkspaceStudyRoadmap } from "./WorkspaceStudyRoadmap";
import { WorkspacePriorities } from "./WorkspacePriorities";
import { WorkspaceTalkBar, type TalkDestination } from "./WorkspaceTalkBar";
import { WorkspaceLocalStudyTools, WorkspacePdfSearch, WorkspaceStudyConversation } from "./WorkspaceLocalStudy";
import { OpenAiApiSettings } from "./OpenAiApiSettings";
import { useLocalStudyTalk } from "./useLocalStudyTalk";
import "./workspaceLocalStudy.css";
import { WorkspaceAiKeyPoints } from "./WorkspaceAiKeyPoints";
import { WorkspaceReleaseArchive } from "./WorkspaceReleaseArchive";
import { LocalChatGptConnectionControls } from "../assistant/LocalChatGptConnectionControls";
import { useLocalChatGptConnection } from "../assistant/useLocalChatGptConnection";
import { WorkspaceAiLearningGoals } from "./WorkspaceAiLearningGoals";
import {
  isStudyAppLocalEdition,
} from "../../infrastructure/local-companion/localCompanionClient";

import { WorkspaceAiImportantTerms } from "./WorkspaceAiImportantTerms";
import { WorkspaceWriterLauncher } from "./WorkspaceWriterLauncher";

type WorkspacePanelId = "sources" | "knowledge" | "practice" | "ai";
type PhaseOneDivider = 0 | 1;
type PhaseOnePanelWidths = [number, number, number];
type WorkspaceInfoRoute = "/appearance" | "/ai-assistant-comparison" | "/instructions" | "/important-info" | "/local-installation-guide";
type WorkspaceSourcePopupRoute = "/library" | "/study/theory" | "/tools" | "/summary" | "/progress";
type WorkspaceModalRoute = WorkspaceInfoRoute | WorkspaceSourcePopupRoute;
type WorkspaceView = "plugins" | "writer" | "pdf-search" | "empty" | "add-material" | "material" | "local" | "learning-goals" | "key-points" | "important-terms" | "summary" | "flashcards" | "review" | "quiz" | "progress" | "roadmap";

interface PhaseOneResizeDragState {
  divider: PhaseOneDivider;
  pointerId: number;
  startX: number;
  startWidths: PhaseOnePanelWidths;
}

const workspaceTools: ReadonlyArray<{
  id: Exclude<WorkspaceView, "plugins" | "writer" | "roadmap" | "pdf-search" | "empty" | "add-material" | "material" | "local">;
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
const phaseOneMinimumPanelWidths: PhaseOnePanelWidths = [180, 260, 180];
const defaultPhaseOnePanelWeights: PhaseOnePanelWidths = [20, 60, 20];
const defaultPhaseOnePanelWeightsWithSourcesCollapsed: PhaseOnePanelWidths = [0, 4, 3];
const phaseOneDividerWidth = 10;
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


export function WorkspaceBetaPage() {
  useAppearanceSettings();
  const { text } = useLanguage();
  const localEdition = isStudyAppLocalEdition();
  const [latestReleaseMetadata, setLatestReleaseMetadata] = useState<unknown>(null);
  const localConnection = useLocalChatGptConnection(localEdition);
  const chatGptPlanConnection = localConnection.status;
  const [stopState, setStopState] = useState<"idle" | "stopping" | "off" | "error">("idle");
  const serverConfirmed = localEdition && chatGptPlanConnection != null && stopState !== "off" && stopState !== "stopping";
  const providerStatus = useLocalProviderStatus(serverConfirmed);
  const moodle = useMoodleConnector(serverConfirmed);
  const [writerEnabled, setWriterEnabled] = useState(() => pluginEnabled("writer"));
  const [pdfEnabled, setPdfEnabled] = useState(() => pluginEnabled("pdf-split"));
  function togglePlugin(id: OptionalPlugin, enabled: boolean) {
    try {
      savePluginEnabled(id, enabled);
      (id === "writer" ? setWriterEnabled : setPdfEnabled)(enabled);
      return true;
    } catch { return false; }
  }
  useEffect(() => {
    const refreshPreferences = (event: StorageEvent) => {
      if (event.key === null || event.key === pluginPreferenceKey("writer")) setWriterEnabled(pluginEnabled("writer"));
      if (event.key === null || event.key === pluginPreferenceKey("pdf-split")) setPdfEnabled(pluginEnabled("pdf-split"));
    };
    window.addEventListener("storage", refreshPreferences);
    return () => window.removeEventListener("storage", refreshPreferences);
  }, []);

  const [toolSource, setToolSource] = useState<File[] | null>(null);
  const [toolMode, setToolMode] = useState<"manual" | "ai" | null>(null);
  const summaryAction = useRef<WorkspaceAiSummaryAction>(null);
  const toolDialog = useRef<HTMLDialogElement>(null);
  const toolHeading = useRef<HTMLHeadingElement>(null);
  const toolReturnFocus = useRef<HTMLElement | null>(null);
  const [workspaceView, setWorkspaceView] = useState<WorkspaceView>("empty");
  const [aiOptionsVisible, setAiOptionsVisible] = useState(false);
  const [ollamaAddModelRequest, setOllamaAddModelRequest] = useState(0);
  const [selectedMaterial, setSelectedMaterial] = useState<WorkspaceMaterial | null>(null);
  const [sourcesPanelExpanded, setSourcesPanelExpanded] = useState(true);
  const [toolsPanelExpanded, setToolsPanelExpanded] = useState(true);
  const [phaseOnePanelWeights, setPhaseOnePanelWeights] = useState<PhaseOnePanelWidths | null>(null);
  const [activePhaseOneDivider, setActivePhaseOneDivider] = useState<PhaseOneDivider | null>(null);
  const [infoModalRoute, setInfoModalRoute] = useState<WorkspaceModalRoute | null>(null);
  const [releaseArchiveOpen, setReleaseArchiveOpen] = useState(false);
  const phaseOneGridRef = useRef<HTMLDivElement>(null);
  const phaseOneResizeDragRef = useRef<PhaseOneResizeDragState | null>(null);
  const modalReturnFocusRef = useRef<HTMLElement | null>(null);
  const modalCloseButtonRef = useRef<HTMLButtonElement>(null);
  const modalFrameRef = useRef<HTMLIFrameElement>(null);
  const modalRef = useRef<HTMLElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const skipLinkRef = useRef<HTMLAnchorElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const aiOptionsTriggerRef = useRef<HTMLButtonElement>(null);

  // Preserve the reported native platform after stopping the server or a
  // transient connection failure; a POSIX page must never offer Windows Start.
  const [lastDesktopPlatform, setLastDesktopPlatform] = useState<"windows" | "linux" | "macos" | "unsupported">();
  const currentDesktopPlatform = reportedDesktopPlatform(chatGptPlanConnection);
  const desktopPlatform = currentDesktopPlatform ?? lastDesktopPlatform;
  const windowsFeatures = desktopPlatform === undefined || desktopPlatform === "windows";
  useEffect(() => {
    if (currentDesktopPlatform) setLastDesktopPlatform(currentDesktopPlatform);
  }, [currentDesktopPlatform]);
  const directApiSupported = Boolean(localEdition && desktopPlatform === "windows");
  const localChatReady = localEdition
    && chatGptPlanConnection?.connected
    && chatGptPlanConnection.planUsageAuthorized;
  const talk = useLocalStudyTalk(localEdition, Boolean(localChatReady), chatGptPlanConnection?.connectionId, directApiSupported);

  function openLocalChat() {
    talk.select("chatgpt");
    requestAnimationFrame(() => talk.composer.current?.focus());
  }

  function selectWorkspaceView(view: WorkspaceView, trigger?: HTMLElement) {
    if (trigger) toolReturnFocus.current = trigger.closest("details.workspace-beta-tools-menu")?.querySelector("summary") ?? trigger;
    setWorkspaceView(view);
    setAiOptionsVisible(false);
    setToolMode(null);
    if (view !== "empty") setSourcesPanelExpanded(true);
  }

  function openManualTool() {
    setToolMode("manual");
    toolHeading.current?.focus();
  }

  function closeTool() {
    selectWorkspaceView("empty");
    requestAnimationFrame(() => toolReturnFocus.current?.focus());
  }

  useEffect(() => {
    const dialog = toolDialog.current;
    if (!dialog) return;
    if (infoModalRoute || releaseArchiveOpen) {
      if (dialog.open) dialog.close();
    } else if (!dialog.open) {
      dialog.showModal();
      toolHeading.current?.focus();
    }
  }, [workspaceView, aiOptionsVisible, infoModalRoute, releaseArchiveOpen]);

  function handleTalkCommand(destination: TalkDestination, trigger: HTMLElement) {
    if (destination === "library") openInfoModal("/library", trigger);
    else selectWorkspaceView(destination, trigger);
  }

  function openAiOptions() {
    const trigger = aiOptionsTriggerRef.current;
    if (localEdition) {
      openInfoModal("/ai-assistant-comparison", trigger ?? undefined);
      return;
    }
    if (trigger) toolReturnFocus.current = trigger;
    setSourcesPanelExpanded(true);
    setAiOptionsVisible(true);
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

  function openInfoModal(route: WorkspaceModalRoute, returnFocusTarget?: HTMLElement) {
    if (localEdition && route === "/tools" && !pluginEnabled("pdf-split")) return;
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
          ? text("Installation & Update Guide", "Οδηγός εγκατάστασης και ενημέρωσης")
        : infoModalRoute === "/important-info"
          ? text("User Guide", "Οδηγός χρήσης")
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

  function renderPhaseOne() {
    const selectedTool = workspaceTools.find((tool) => tool.id === workspaceView) ?? null;
    const aiProps = { file: toolSource, provider: talk.provider, model: talk.providerSelected ? talk.model : "",
      connected: talk.providerSelected && (isDirectApiProvider(talk.provider) ? Boolean(talk.apiConfigured) : Boolean(localChatReady)), connectionId: chatGptPlanConnection?.connectionId };
    const usesStudySource = selectedTool && ["learning-goals", "summary", "key-points", "important-terms", "quiz", "flashcards"].includes(selectedTool.id);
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
          `max(${phaseOneMinimumPanelWidths[2]}px, calc(${availableWidth} * ${phaseOneWeights[2] / 100}))`,
        ]
      : [
          sourcesPanelExpanded ? panelTrack(0) : "3rem",
          dividerWidth,
          panelTrack(1),
          dividerWidth,
          toolsPanelExpanded ? panelTrack(2) : "3rem",
        ];
    const phaseOneGridStyle = { gridTemplateColumns: phaseOneTracks.join(" ") } satisfies CSSProperties;
    const renderWorkspaceTool = (tool: typeof workspaceTools[number]) => <button className={workspaceView === tool.id ? "is-selected" : undefined} key={tool.id} onClick={(event) => {
      selectWorkspaceView(tool.id, event.currentTarget);
      closeWorkspaceMenu(event.currentTarget);
    }} title={text(tool.descriptionEnglish, tool.descriptionGreek)} type="button"><WorkspaceMenuIcon name={tool.icon} /><span>{text(tool.english, tool.greek)}</span></button>;
    const knowledgeIds = new Set(["learning-goals", "key-points", "important-terms", "summary"]);
    const toolsBody = (
      <div className="workspace-beta-tools-body">
        <div className="workspace-beta-tools-grid workspace-beta-grouped-tools">
          <h4 className="workspace-beta-tool-group-heading" data-tool-group="sources">{text("Source & PDF Tools", "Εργαλεία πηγών και PDF")}</h4>
          <button type="button" title={text("Find excerpts in selected PDFs with LM Studio.", "Βρες αποσπάσματα σε επιλεγμένα PDF με LM Studio.")} onClick={(event) => {
            selectWorkspaceView("pdf-search", event.currentTarget);
            closeWorkspaceMenu(event.currentTarget);
          }}><WorkspaceMenuIcon name="document" /><span>{text("Search selected PDFs", "Αναζήτηση σε επιλεγμένα PDF")}</span></button>
          {(!localEdition || pdfEnabled) && <button className="workspace-beta-nav-link" onClick={(event) => {
            const trigger = event.currentTarget;
            const summary = trigger.closest("details")?.querySelector("summary");
            closeWorkspaceMenu(trigger);
            openInfoModal("/tools", summary ?? trigger);
          }} type="button"><WorkspaceMenuIcon name="split" /><span>{text("Split PDF Tool", "Εργαλείο χωρισμού PDF")}</span></button>}
          <h4 className="workspace-beta-tool-group-heading" data-tool-group="knowledge">{text("Study & Understanding", "Μελέτη και κατανόηση")}</h4>
          {workspaceTools.filter(tool => knowledgeIds.has(tool.id)).map(renderWorkspaceTool)}
          <button type="button" className={workspaceView === "roadmap" ? "is-selected" : undefined} onClick={(event) => {
            selectWorkspaceView("roadmap", event.currentTarget);
            closeWorkspaceMenu(event.currentTarget);
          }}><WorkspaceMenuIcon name="list" /><span>{text("Study Roadmaps", "Χάρτες μελέτης")}</span></button>
          <h4 className="workspace-beta-tool-group-heading" data-tool-group="practice">{text("Practice & Progress", "Εξάσκηση και πρόοδος")}</h4>
          {workspaceTools.filter(tool => !knowledgeIds.has(tool.id)).map(renderWorkspaceTool)}
          {(!localEdition || (writerEnabled && windowsFeatures)) && <>
            <h4 className="workspace-beta-tool-group-heading" data-tool-group="writing">{text("Writing", "Συγγραφή")}</h4>
            <button type="button" onClick={(event) => {
              selectWorkspaceView("writer", event.currentTarget);
              closeWorkspaceMenu(event.currentTarget);
            }}><WorkspaceMenuIcon name="edit" /><span>Writer &amp; Translator</span></button>
          </>}
        </div>
      </div>
    );

    const toolsMenu = (
      <WorkspaceHoverMenu className="workspace-beta-tools-menu">
                  <summary aria-label="Tools">
                    <strong>Tools</strong>
                    <svg aria-hidden="true" fill="none" height="20" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.6" viewBox="0 0 24 24" width="20">
                      <path d="m14 9-9 9a1.8 1.8 0 0 0 2.5 2.5l9-9a5 5 0 0 0 5.2-6.4l-3 3-2.5-2.5 3-3A5 5 0 0 0 14 9Z" />
                      <path d="m4 4 5.5 5.5M3 5l2-2m9 10.7 1.7 1.7m-.9.8 1.9-1.9 4.1 4.1a1.4 1.4 0 0 1-2 2Z" />
                    </svg>
                  </summary>
                  {toolsBody}
                </WorkspaceHoverMenu>
    );

    return (
      <div
        className={`workspace-beta-shell workspace-beta-functional-shell workspace-beta-phase-one studyapp-local-workspace${activePhaseOneDivider !== null ? " is-resizing" : ""}`}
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
          {localEdition && windowsFeatures && <LocalUpdateNotice metadata={latestReleaseMetadata} onOpenSettings={(target) => openInfoModal("/appearance", target)} />}
          <WorkspaceLocalHeaderControls moodle={moodle} selectedProvider={talk.providerSelected ? talk.provider : undefined} ollamaAddModelRequest={ollamaAddModelRequest} onOllamaModelsAdded={() => { if (talk.providerSelected && talk.provider === "ollama") talk.refreshModels(); }} windowsFeatures={windowsFeatures} directApiSupported={directApiSupported} apiConfiguration={talk.apiConfiguration} apiSettings={directApiSupported ? (provider, onVerified) => <OpenAiApiSettings provider={provider} configured={talk.apiConfiguration[provider]} onStatus={configured => talk.setApiConfigured(provider, configured)} onModels={models => talk.setApiModels(provider, models)} onVerified={onVerified} /> : undefined} connection={localConnection} localEdition={localEdition} providerStatus={providerStatus} webKeyConfigured={talk.webKeyConfigured} webProvider={talk.webProvider} onWebProvider={talk.selectWebProvider} webSearchPending={Boolean(talk.pending)} webDisconnected={talk.webDisconnected} onWebConnectionChange={talk.changeWebConnection} onWebKeyStatus={talk.updateWebReady} stopState={stopState} setStopState={setStopState} onOpenChat={localChatReady ? openLocalChat : undefined} onRemoved={(unconfirmed) => {
            if (workspaceView === "local") afterLocalDisconnect(unconfirmed);
          }} />
          {localEdition && <div className="workspace-beta-header-tool-actions">
            <button className="workspace-beta-nav-link workspace-beta-ai-options-trigger workspace-beta-header-ai-options" ref={aiOptionsTriggerRef}
              type="button" onClick={openAiOptions}>{text("AI options", "Επιλογές AI")}</button>
            <button className="workspace-beta-nav-link workspace-beta-header-plugins" type="button"
              onClick={(event) => selectWorkspaceView("plugins", event.currentTarget)}>{text("Plugins", "Πρόσθετα")}</button>
          </div>}
          {windowsFeatures ? <StudyAppLocalWindowsZipLink className="workspace-beta-local-download workspace-beta-windows-download" windowsLabel
            onReleaseChecked={localEdition ? setLatestReleaseMetadata : undefined} />
            : <a className="workspace-beta-local-download workspace-beta-windows-download" href={text("https://studyapp.markellosecosystem.com/", "https://studyapp.markellosecosystem.com/el/")} target="_blank" rel="noopener noreferrer">{text("Downloads", "Λήψεις")}</a>}
          <WorkspaceHoverMenu className="workspace-beta-info-menu workspace-beta-dashboard-menu">
            <summary aria-label={text("StudyApp menu", "Μενού StudyApp")}>⋯</summary>
            <div className="workspace-beta-info-popover">
              <nav aria-label={text("StudyApp actions", "Ενέργειες StudyApp")}>
                <Link className="workspace-beta-installation-guide-link" onClick={(event) => {
                  event.preventDefault();
                  openInfoModal("/local-installation-guide", event.currentTarget);
                }} to="/local-installation-guide"><WorkspaceMenuIcon name="book" />{text("Installation & Update Guide", "Οδηγός εγκατάστασης και ενημέρωσης")}</Link>
                <div className="workspace-beta-menu-language"><WorkspaceMenuIcon name="language" /><LanguageSwitcher /></div>
                {!localEdition ? <button className="workspace-beta-release-archive-trigger" onClick={(event) => openReleaseArchive(event.currentTarget)} type="button"><WorkspaceMenuIcon name="archive" />{text("ZIP versions", "Εκδόσεις ZIP")}</button> : null}
                <a className="workspace-beta-ecosystem-link" href="https://markellosecosystem.com/" rel="noopener noreferrer" target="_blank"><WorkspaceMenuIcon name="external" />{text("Back to markellosecosystem", "Πίσω στο markellosecosystem")}</a>
                <Link onClick={(event) => { event.preventDefault(); openInfoModal("/important-info", event.currentTarget); }} to="/important-info"><WorkspaceMenuIcon name="help" />{text("User Guide", "Οδηγός χρήσης")}</Link>
                <WorkspaceThemeToggle icon={<WorkspaceMenuIcon name="theme" />} />
                <WorkspaceHoverMenu className="workspace-beta-dashboard-about">
                  <summary>{text("About", "Σχετικά")}</summary>
                  <div>
                    <a href="mailto:markellos.markides@gmail.com?subject=StudyApp%20Feedback"><WorkspaceMenuIcon name="message" />{text("Feedback", "Σχόλια")}</a>
                    <span className="workspace-beta-info-separator" aria-hidden="true" />
                    <Link rel="noopener noreferrer" target="_blank" to="/legal/license"><WorkspaceMenuIcon name="document" />{text("License", "Άδεια")}</Link>
                    <Link rel="noopener noreferrer" target="_blank" to="/legal/privacy"><WorkspaceMenuIcon name="shield" />{text("Privacy & Analytics", "Απόρρητο & Analytics")}</Link>
                    <Link rel="noopener noreferrer" target="_blank" to="/legal/copyright"><WorkspaceMenuIcon name="copyright" />{text("Copyright protected", "Πνευματικά δικαιώματα")}</Link>
                    <div className="workspace-beta-info-meta">
                      <p>© 2026 Markellos Markides. {text("All rights reserved.", "Με επιφύλαξη παντός δικαιώματος.")}</p>
                      <p>{localEdition ? text("You choose where your study material is processed: on your device with local AI, or in the cloud with your explicit approval.", "Επιλέγεις πού γίνεται η επεξεργασία του υλικού μελέτης σου: στη συσκευή σου με τοπική AI ή στο cloud με τη ρητή έγκρισή σου.") : text("Use StudyApp Local to choose on-device AI or cloud AI.", "Χρησιμοποίησε το StudyApp Local για να επιλέξεις τοπική AI ή AI στο cloud.")}</p>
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
            <section className={`workspace-beta-panel workspace-beta-phase-sources${sourcesPanelExpanded ? "" : " is-collapsed"}`} aria-labelledby="workspace-sources-title">
              <div className="workspace-beta-panel-header workspace-beta-functional-panel-header">
                <div className="workspace-beta-static-title">
                  <h2 id="workspace-sources-title">{(localEdition ? text("Sources & Material", "Πηγές και υλικό") : text("Sources & Tools", "Πηγές και εργαλεία"))}</h2>
                </div>
                <div className="workspace-beta-side-header-actions">
                  {localEdition && sourcesPanelExpanded && <WorkspaceSourceGuide />}
                  <button
                    aria-controls={sourcesPanelExpanded ? "workspace-beta-sources-content" : undefined}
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
              {sourcesPanelExpanded && <div className={`workspace-beta-sources-body workspace-beta-left-work${localEdition ? " workspace-beta-left-split" : ""}`} id="workspace-beta-sources-content">
                <div className="workspace-beta-source-material">
                {localEdition
                  ? <WorkspaceLocalStudyTools moodle={moodle} talk={talk} status=""
                      source={toolSource} onSourceChange={setToolSource} />
                  : <section className="studyapp-left-tools" aria-label="Tools">
                    {toolsMenu}
                    <fieldset className="studyapp-talk-sources" aria-label={text("Sources and tools", "Πηγές και εργαλεία")}>
                      <button className="button secondary" type="button" onClick={(event) => selectWorkspaceView("add-material", event.currentTarget)}>{text("Choose files", "Επιλογή αρχείων")}</button>
                      <details><summary>{text("Saved materials", "Αποθηκευμένο υλικό")}</summary>
                        <button className="workspace-beta-nav-link" type="button" onClick={(event) => openInfoModal("/library", event.currentTarget)}>{text("Open Library", "Άνοιγμα Βιβλιοθήκης")}</button>
                        <button className="workspace-beta-nav-link" type="button" onClick={(event) => openInfoModal("/study/theory", event.currentTarget)}>{text("Structured Study", "Δομημένη μελέτη")}</button>
                      </details>
                    </fieldset>
                  </section>}
                {!localEdition && <button className="workspace-beta-nav-link workspace-beta-ai-options-trigger" ref={aiOptionsTriggerRef}
                  type="button" onClick={openAiOptions}>{text("AI options", "Επιλογές AI")}</button>}
                </div>
                {localEdition && <section className="workspace-beta-left-priorities" aria-labelledby="workspace-timeline-title"><WorkspacePriorities localLayout moodle={moodle} /></section>}
              </div>}
            </section>
            {renderPhaseOneDivider(0, "Resize Sources and Workspace", "Αλλαγή πλάτους Πηγών και Χώρου εργασίας")}
            <section className="workspace-beta-panel workspace-beta-phase-workspace workspace-beta-view-empty" aria-labelledby="workspace-studio-title">
              <div className="workspace-beta-panel-header workspace-beta-functional-panel-header">
                <div className="workspace-beta-static-title"><h2 id="workspace-studio-title">{text("Workspace", "Χώρος εργασίας")}</h2></div>
              </div>
              <div className="workspace-beta-workspace-body">
                <div className="workspace-beta-agent-split"><div className="workspace-beta-central-content">
                  <div className="workspace-beta-active-view">
                    {localEdition ? <WorkspaceStudyConversation talk={talk} />
                      : <section className="studyapp-talk-answers" aria-label={text("Answers in Workspace", "Απαντήσεις στον χώρο εργασίας")}>
                        <div className="studyapp-talk-conversation"><p>{text("In-app AI conversation requires StudyApp Local for Windows.", "Η συνομιλία AI μέσα στην εφαρμογή απαιτεί το StudyApp Local για Windows.")}</p></div>
                      </section>}
                  </div>
                </div></div>
                <WorkspaceTalkBar onNavigate={handleTalkCommand} talk={localEdition ? talk : undefined}
                  onAddOllamaModel={localEdition && windowsFeatures ? () => setOllamaAddModelRequest(current => current + 1) : undefined} />
              </div>
            </section>
            {renderPhaseOneDivider(1, localEdition ? "Resize Workspace and Tools" : "Resize Workspace and Timeline", localEdition ? "Αλλαγή πλάτους Χώρου εργασίας και Εργαλείων" : "Αλλαγή πλάτους Χώρου εργασίας και Χρονολογίου")}
            <section className={`workspace-beta-panel workspace-beta-phase-tools${toolsPanelExpanded ? "" : " is-collapsed"}`} aria-labelledby={localEdition ? "workspace-tools-title" : "workspace-timeline-title"}>
              <div className="workspace-beta-panel-header workspace-beta-functional-panel-header">
                {localEdition ? <div className="workspace-beta-static-title"><h2 id="workspace-tools-title">{text("Tools", "Εργαλεία")}</h2></div> : <WorkspacePriorities />}
                <div className="workspace-beta-side-header-actions">
                  <button
                    aria-expanded={toolsPanelExpanded}
                    aria-controls={localEdition && toolsPanelExpanded ? "workspace-beta-right-tools" : undefined}
                    aria-label={(localEdition ? text(toolsPanelExpanded ? "Hide Tools panel" : "Show Tools panel", toolsPanelExpanded ? "Απόκρυψη πάνελ εργαλείων" : "Εμφάνιση πάνελ εργαλείων") : text(toolsPanelExpanded ? "Hide Timeline panel" : "Show Timeline panel", toolsPanelExpanded ? "Απόκρυψη πάνελ χρονολογίου" : "Εμφάνιση πάνελ χρονολογίου"))}
                    className="workspace-beta-column-toggle workspace-beta-side-toggle"
                    onClick={() => setToolsPanelExpanded((expanded) => !expanded)}
                    title={(localEdition ? text(toolsPanelExpanded ? "Hide Tools panel" : "Show Tools panel", toolsPanelExpanded ? "Απόκρυψη πάνελ εργαλείων" : "Εμφάνιση πάνελ εργαλείων") : text(toolsPanelExpanded ? "Hide Timeline panel" : "Show Timeline panel", toolsPanelExpanded ? "Απόκρυψη πάνελ χρονολογίου" : "Εμφάνιση πάνελ χρονολογίου"))}
                    type="button"
                  >
                    <span aria-hidden="true" className="workspace-beta-column-symbol" />
                  </button>
                </div>
              </div>
              {localEdition && toolsPanelExpanded && <div className="studyapp-right-tools" id="workspace-beta-right-tools">{toolsBody}<WorkspaceUnderConsideration /></div>}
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
          <div className="workspace-beta-footer-identity">
            <span>© 2026 Markellos Markides. {text("All rights reserved.", "Με επιφύλαξη παντός δικαιώματος.")}</span>
            <span className="workspace-beta-footer-version">{__APP_BUILD_ID__.split("_")[0]}</span>
          </div>
          {localEdition && <p className="workspace-beta-footer-privacy">{text("You choose where your study material is processed: on your device with local AI, or in the cloud with your explicit approval.", "Επιλέγεις πού γίνεται η επεξεργασία του υλικού μελέτης σου: στη συσκευή σου με τοπική AI ή στο cloud με τη ρητή έγκρισή σου.")}</p>}
        </footer>
        {(workspaceView !== "empty" || aiOptionsVisible) && <dialog ref={toolDialog} data-workspace-view={workspaceView} className={`workspace-beta-tool-dialog${workspaceView === "plugins" && !aiOptionsVisible ? " workspace-beta-plugins-dialog" : ""}`}
          aria-labelledby="workspace-tool-title" onCancel={(event) => { event.preventDefault(); closeTool(); }}>
          <div className="workspace-beta-tool-body">
            <header className="workspace-beta-tool-heading">
              <h3 id="workspace-tool-title" tabIndex={-1} ref={toolHeading}>
                {aiOptionsVisible ? text("AI options", "Επιλογές AI") : selectedTool ? text(selectedTool.english, selectedTool.greek)
                  : workspaceView === "roadmap" ? text("Study Roadmaps", "Χάρτες μελέτης")
                  : workspaceView === "pdf-search" ? text("Search selected PDFs", "Αναζήτηση σε επιλεγμένα PDF")
                  : workspaceView === "local" ? text("ChatGPT connection", "Σύνδεση ChatGPT")
                  : workspaceView === "plugins" ? text("Plugins", "Πρόσθετα")
                  : workspaceView === "writer" ? "Writer & Translator"
                  : text("Sources and Material", "Πηγές και Υλικό")}
              </h3>
              <button className="button secondary" type="button" onClick={closeTool}>{text("Close tool", "Κλείσιμο εργαλείου")}</button>
            </header>
            {aiOptionsVisible ? <div id="workspace-beta-ai-options" className="workspace-beta-ai-options" aria-label={text("AI connection options", "Επιλογές σύνδεσης AI")}>
              <a className="workspace-beta-ai-option" href={getStudyAppAssistantUrl()} rel="noopener noreferrer" target="_blank"><strong>StudyApp AI Assistant</strong><p>{text("Open the dedicated assistant in ChatGPT. StudyApp does not send your material.", "Άνοιξε τον ειδικό βοηθό στο ChatGPT. Το StudyApp δεν στέλνει το υλικό σου.")}</p></a>
              <button className="workspace-beta-ai-option" type="button" onClick={() => selectWorkspaceView("local")}><strong>{text("Sign in with ChatGPT", "Σύνδεση με ChatGPT")}</strong><p>{localEdition && windowsFeatures ? text("Connect to use the Talk Bar.", "Συνδέσου για να χρησιμοποιήσεις την Talk Bar.") : text("Available in Windows Local only", "Διαθέσιμο μόνο στο Windows Local")}</p></button>
              {(!localEdition || directApiSupported) && directApiProviders.map(provider => <button key={provider} className="workspace-beta-ai-option" disabled type="button"><strong>{directApiProviderNames[provider]}</strong><p>{text("Available in Windows Local only", "Διαθέσιμο μόνο στο Windows Local")}</p></button>)}
              <button className="workspace-beta-nav-link" type="button" onClick={(event) => openInfoModal("/ai-assistant-comparison", event.currentTarget)}>{text("Compare AI options", "Σύγκριση επιλογών AI")}</button>
            </div> : workspaceView === "local" ? (localEdition
              ? <LocalChatGptConnectionControls connection={localConnection} onRemoved={afterLocalDisconnect} />
              : <div className="workspace-beta-local-only-notice"><p>{text("Available only in StudyApp Local for Windows", "Διαθέσιμο μόνο στο StudyApp Local για Windows")}</p>
                <p>{text("Run Start StudyApp Local.bat from the extracted Windows folder.", "Εκτέλεσε το Start StudyApp Local.bat από τον αποσυμπιεσμένο φάκελο Windows.")}</p>
                <button className="workspace-beta-nav-link" onClick={(event) => openInfoModal("/local-installation-guide", event.currentTarget)} type="button">{text("Installation & Update Guide", "Οδηγός εγκατάστασης και ενημέρωσης")}</button>
              </div>)
            : workspaceView === "plugins" && localEdition ? <WorkspacePlugins
                writerEnabled={writerEnabled} pdfEnabled={pdfEnabled} onToggle={togglePlugin} windowsFeatures={windowsFeatures}
                serverConfirmed={serverConfirmed} providers={providerStatus}
                onOpenWriter={() => selectWorkspaceView("writer")}
                onOpenPdf={() => openInfoModal("/tools")} />
            : workspaceView === "writer" ? <div className="workspace-beta-study-material">
              <p>{text("Writer & Translator is a separate Windows application. No study material is transferred.", "Ο Writer & Translator είναι ξεχωριστή εφαρμογή Windows. Δεν μεταφέρεται υλικό μελέτης.")}</p>
              {localEdition && windowsFeatures ? <WorkspaceWriterLauncher enabled={writerEnabled} />
                : <p>{text("Available in StudyApp Local for Windows.", "Διαθέσιμο στο StudyApp Local για Windows.")}</p>}
            </div>
            : workspaceView === "pdf-search" ? (localEdition ? <WorkspacePdfSearch />
              : <p>{text("This search uses LM Studio in StudyApp Local for Windows.", "Η αναζήτηση χρησιμοποιεί το LM Studio στο StudyApp Local για Windows.")}</p>)
            : workspaceView === "add-material" ? <WorkspaceAddMaterial onSaved={(material) => {
                setSelectedMaterial(material);
                setWorkspaceView((current) => current === "add-material" ? "material" : current);
              }} />
            : workspaceView === "material" && selectedMaterial ? <WorkspaceStudyMaterial material={selectedMaterial} />
            : workspaceView === "roadmap" ? <WorkspaceStudyRoadmap aiAvailable={localEdition} {...aiProps} visible onBack={closeTool} />
            : selectedTool ? <>
              {usesStudySource && toolMode !== "manual" && <p className="workspace-beta-ai-text-note" role="note">{text(
                "AI studies readable text only. Images and diagrams stay in the original PDF. Scanned text needs OCR; worked exercises are not generated.",
                "Το AI μελετά μόνο αναγνώσιμο κείμενο. Εικόνες και διαγράμματα παραμένουν στο πρωτότυπο PDF. Το σαρωμένο κείμενο χρειάζεται OCR· δεν παράγονται λυμένες ασκήσεις.")}</p>}
              {usesStudySource && toolMode === null && <div className="workspace-beta-tool-modes" role="group" aria-label={text("Tool mode", "Τρόπος χρήσης εργαλείου")}>
                <button className="button secondary" type="button" onClick={openManualTool}>{selectedTool.id === "flashcards" ? text("My flashcards", "Οι κάρτες μου") : text("Manual", "Χειροκίνητα")}</button>
                <button className="button secondary" type="button" onClick={() => {
                  setToolMode("ai");
                  toolHeading.current?.focus();
                  if (localEdition && workspaceView === "summary") summaryAction.current?.start();
                }}>{text("With AI", "Με AI")}</button>
              </div>}
              {/* Summary is pre-mounted only to preserve its explicit one-click start action. */}
              {usesStudySource && (toolMode === "ai" || (toolMode === null && workspaceView === "summary")) && <div hidden={toolMode !== "ai"}>{!localEdition
                ? <p>{text("AI for this tool runs in StudyApp Local for Windows.", "Το AI για αυτό το εργαλείο λειτουργεί στο StudyApp Local για Windows.")}</p>
                : <section aria-label={text("AI tool", "Εργαλείο AI")}>
                  {workspaceView === "learning-goals" && <WorkspaceAiLearningGoals {...aiProps} openGoals={openManualTool} />}
                  {workspaceView === "summary" && <WorkspaceAiSummary {...aiProps} actionRef={summaryAction} />}
                  {workspaceView === "key-points" && <WorkspaceAiKeyPoints {...aiProps} openKeyPoints={openManualTool} />}
                  {workspaceView === "important-terms" && <WorkspaceAiImportantTerms {...aiProps} openImportantTerms={openManualTool} />}
                  {workspaceView === "quiz" && <WorkspaceAiQuiz {...aiProps} openQuiz={openManualTool} />}
                  {workspaceView === "flashcards" && (toolSource
                    ? <WorkspaceAiFlashcards key={talk.provider + ":" + chatGptPlanConnection?.connectionId} file={toolSource}
                        provider={talk.provider} model={talk.providerSelected ? talk.model || undefined : undefined} connectionId={chatGptPlanConnection?.connectionId}
                        ready={talk.providerSelected && (talk.provider === "chatgpt" ? talk.chatReady : isDirectApiProvider(talk.provider) ? Boolean(talk.apiConfigured && talk.model) : (talk.provider === "ollama" || talk.provider === "lm-studio") && Boolean(talk.model))}
                        openFlashcards={openManualTool} />
                    : <p>{text("Choose one source file or more on the left to create flashcards.", "Επίλεξε ένα ή περισσότερα αρχεία πηγής αριστερά για να δημιουργήσεις κάρτες.")}</p>)}
                  </section>}</div>}
              {(!usesStudySource || toolMode === "manual") && <div className="workspace-beta-tool-frame"><iframe
                    key={workspaceView} className="workspace-beta-frame" name="studyapp-workspace-workspace"
                    onLoad={(event) => {
                      wirePanelInfoLinks(event.currentTarget);
                      event.currentTarget.contentDocument?.addEventListener("keydown", (keyEvent) => {
                        if (keyEvent.key === "Escape" && !keyEvent.defaultPrevented) closeTool();
                      });
                    }} src={selectedTool.route}
                    title={text(selectedTool.english + " workspace", selectedTool.greek + " χώρος εργασίας")} /></div>}
            </> : null}
          </div>
        </dialog>}
        {infoModalRoute ? <div className="workspace-beta-info-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) closeInfoModal(); }}><section aria-labelledby="workspace-beta-info-modal-title" aria-modal="true" className={`workspace-beta-info-modal${infoModalRoute === "/appearance" ? " workspace-beta-settings-modal" : ""}`} onKeyDown={trapParentModalFocus} ref={modalRef} role="dialog"><header className="workspace-beta-info-modal-header"><div><p>{infoModalKicker}</p><h2 id="workspace-beta-info-modal-title">{infoModalTitle}</h2></div><button aria-label={text("Close", "Κλείσιμο")} onClick={() => closeInfoModal()} ref={modalCloseButtonRef} type="button">{text("Close", "Κλείσιμο")}</button></header><iframe className="workspace-beta-info-modal-frame" name="studyapp-workspace-info-modal" onLoad={(event) => wireModalFrame(event.currentTarget)} ref={modalFrameRef} src={`/#${infoModalRoute}`} title={infoModalTitle} /></section></div> : null}
        {releaseArchiveOpen ? <div className="workspace-beta-info-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) closeActiveModal(); }}><section aria-labelledby="workspace-beta-release-archive-title" aria-modal="true" className="workspace-beta-release-archive-modal" onKeyDown={trapParentModalFocus} ref={modalRef} role="dialog"><header><h2 id="workspace-beta-release-archive-title">{text("Releases · GitHub", "Εκδόσεις · GitHub")}</h2><button aria-label={text("Close", "Κλείσιμο")} onClick={closeActiveModal} ref={modalCloseButtonRef} type="button">×</button></header><WorkspaceReleaseArchive /></section></div> : null}
      </div>
    );
  }

  return renderPhaseOne();
}
