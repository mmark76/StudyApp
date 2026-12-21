import { createHashRouter, Navigate } from "react-router-dom";
import { AnalyticsChoicesPage } from "../features/analytics/AnalyticsChoicesPage";
import { AppearanceSettingsPage } from "../features/appearance/AppearanceSettingsPage";
import { AssistantComparisonPage } from "../features/assistant/AssistantComparisonPage";
import { AssistantGuidePage } from "../features/assistant/AssistantGuidePage";
import { LocalChatGptPlanPage } from "../features/assistant/LocalChatGptPlanPage";
import { ContentImportPage } from "../features/content-import/ContentImportPage";
import { FlashcardsPage } from "../features/flashcards/FlashcardsPage";
import { HomePage } from "../features/home/HomePage";
import { StudyAppInstructionsPage } from "../features/instructions/StudyAppInstructionsPage";
import { LocalInstallationGuidePage } from "../features/local-installation/LocalInstallationGuidePage";
import { LearnPage } from "../features/learn/LearnPage";
import { LegalPage } from "../features/legal/LegalPage";
import { legalPages, privacyAndAnalytics } from "../features/legal/legalPages";
import { LibraryPage } from "../features/library/LibraryPage";
import { ProgressPage } from "../features/progress/ProgressPage";
import { QuizPage } from "../features/quiz/QuizPage";
import { ReviewPage } from "../features/review/ReviewPage";
import { SourcesPage } from "../features/sources/SourcesPage";
import { SummaryPage } from "../features/summary/SummaryPage";
import { StudyLearnPage } from "../features/study/StudyLearnPage";
import { StudyTheoryPage } from "../features/study/StudyTheoryPage";
import { UnitsPage } from "../features/units/UnitsPage";
import { CoreKnowledgePage } from "../features/workspace-beta/CoreKnowledgePage";
import { WorkspaceBetaResponsivePage } from "../features/workspace-beta/WorkspaceBetaResponsivePage";
import { AppLayout } from "../shared/components/AppLayout";
import { isStudyAppLocalEdition } from "../infrastructure/local-companion/localCompanionClient";
import { createE2EStudyFailureInjectors } from "./e2eStudyFailureInjection";
import { createE2ELocalWriteFailureInjector } from "./e2eLocalWriteFailureInjection";

const e2eFailureInjectors =
  import.meta.env.MODE === "e2e" ? createE2EStudyFailureInjectors() : null;
const e2eLocalWriteFailureInjector =
  import.meta.env.MODE === "e2e"
    ? createE2ELocalWriteFailureInjector()
    : undefined;
const hideLegacyStudyRoutes = import.meta.env.MODE !== "e2e" && isStudyAppLocalEdition();
const workspaceRedirect = <Navigate replace to="/workspace-beta" />;

export const router = createHashRouter([
  {
    path: "/workspace-beta",
    element: <WorkspaceBetaResponsivePage />,
  },
  {
    path: "/",
    element: <AppLayout />,
    children: [
      { index: true, element: import.meta.env.MODE === "e2e" ? <HomePage /> : <Navigate replace to="/workspace-beta" /> },
      {
        path: "appearance",
        element: (
          <AppearanceSettingsPage
            failureInjector={e2eLocalWriteFailureInjector}
          />
        ),
      },
      { path: "ai-assistant-guide", element: <AssistantGuidePage /> },
      { path: "ai-assistant-comparison", element: <AssistantComparisonPage /> },
      { path: "local-chatgpt-plan", element: <LocalChatGptPlanPage /> },
      {
        path: "important-info",
        lazy: async () => {
          const { ImportantInfoPage } = await import("../features/important-info/ImportantInfoPage");
          return { Component: ImportantInfoPage };
        },
      },
      { path: "instructions", element: <StudyAppInstructionsPage /> },
      { path: "local-installation-guide", element: <LocalInstallationGuidePage /> },
      { path: "sources", element: hideLegacyStudyRoutes ? workspaceRedirect : <SourcesPage /> },
      { path: "summary", element: <SummaryPage /> },
      { path: "core-knowledge", element: <CoreKnowledgePage /> },
      { path: "study", element: hideLegacyStudyRoutes ? workspaceRedirect : <StudyLearnPage /> },
      { path: "study/theory", element: hideLegacyStudyRoutes ? workspaceRedirect : <StudyTheoryPage /> },
      {
        path: "learn",
        element: <LearnPage failureInjector={e2eLocalWriteFailureInjector} />,
      },
      { path: "library", element: hideLegacyStudyRoutes ? workspaceRedirect : <LibraryPage /> },
      { path: "units", element: <UnitsPage /> },
      {
        path: "flashcards",
        element: (
          <FlashcardsPage
            failureInjector={e2eFailureInjectors?.flashcards}
          />
        ),
      },
      {
        path: "review",
        element: (
          <ReviewPage failureInjector={e2eFailureInjectors?.review} />
        ),
      },
      {
        path: "quiz",
        element: <QuizPage failureInjector={e2eFailureInjectors?.quiz} />,
      },
      { path: "progress", element: <ProgressPage /> },
      { path: "import", element: <ContentImportPage /> },
      { path: "study-materials", element: <Navigate replace to="/library" /> },
      {
        path: "tools",
        lazy: async () => {
          const { ToolsPage } = await import("../features/tools/ToolsPage");
          return { Component: ToolsPage };
        },
      },
      { path: "legal/license", element: <LegalPage content={legalPages.license} /> },
      { path: "legal/privacy", element: <LegalPage content={privacyAndAnalytics} /> },
      { path: "legal/analytics", element: <AnalyticsChoicesPage /> },
      { path: "legal/copyright", element: <LegalPage content={legalPages.copyright} /> }
    ]
  }
]);
