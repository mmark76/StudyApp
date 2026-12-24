import { useEffect, useState } from "react";
import { getChatGptPlanConnection, isStudyAppLocalEdition, reportedDesktopPlatform, type DesktopPlatform } from "../../infrastructure/local-companion/localCompanionClient";

// This is the companion's local status only, not a provider request or key check.
// Fail closed until the installed desktop package identifies itself as Windows.
export function useWindowsCloudSupport(): boolean {
  const localEdition = isStudyAppLocalEdition();
  const [platform, setPlatform] = useState<DesktopPlatform>();
  useEffect(() => {
    if (!localEdition) return;
    let active = true;
    void getChatGptPlanConnection().then(status => {
      if (active) setPlatform(reportedDesktopPlatform(status));
    }).catch(() => { /* An unknown platform permits no direct cloud operations. */ });
    return () => { active = false; };
  }, [localEdition]);
  return localEdition && platform === "windows";
}
