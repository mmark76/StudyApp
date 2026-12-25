import { expect, test, type FrameLocator } from "@playwright/test";
import { openAppMenu, openAbout, openConnections } from "./workspace-dashboard";

function luminance(rgb: string): number {
  const values = rgb.match(/[\d.]+/gu)?.slice(0, 3).map(Number);
  if (!values || values.length !== 3) throw new Error("Unsupported color " + rgb);
  const c = values.map(value => { const s = value / 255; return s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4; });
  return .2126 * c[0] + .7152 * c[1] + .0722 * c[2];
}
function contrast(a: string, b: string) {
  const l = [luminance(a), luminance(b)].sort((x,y) => y-x);
  return (l[0]+.05)/(l[1]+.05);
}
async function expectInformationScale(frame: FrameLocator, selector: string) {
  const sizes = await frame.locator(selector).evaluateAll(elements => {
    const root = getComputedStyle(document.documentElement);
    const active = root.fontFamily;
    const body = parseFloat(root.fontSize)*.72;
    return elements.map(el => ({ family: getComputedStyle(el).fontFamily, size: parseFloat(getComputedStyle(el).fontSize), body, active }));
  });
  expect(sizes.length).toBeGreaterThan(0);
  for (const s of sizes) {
    expect(s.family).toBe(s.active);
    expect(s.size).toBeCloseTo(s.body, 1);
  }
}
for (const [language, theme, width] of [["en","dark",1917],["el","light",390]] as const) {
  test(`Information guides use shared typography, including table at ${width}px (${language})`, async ({page}) => {
    await page.setViewportSize({width,height:900});
    await page.addInitScript(({language,theme}) => {
      localStorage.setItem("studyapp.language.v1", language);
      localStorage.setItem("studyapp-workspace-theme", theme);
    }, {language,theme});
    await page.goto("/#/workspace-beta");
    await openAppMenu(page);
    await page.getByRole("link",{name:language==="en"?"Installation & Update Guide":"Οδηγός εγκατάστασης και ενημέρωσης",exact:true}).click();
    const frame=page.frameLocator('iframe[name="studyapp-workspace-info-modal"]');
    await expect(frame.locator(".local-installation-guide-server-notice")).toBeVisible();
    await expect(frame.locator("html")).toHaveAttribute("data-workspace-theme",theme);
    await expectInformationScale(frame, ".local-installation-guide-server-notice :is(p,strong), .local-installation-guide-steps :is(h4,p), .local-installation-guide .instructions-case > p");
    await page.getByRole("button",{name:language==="en"?"Close":"Κλείσιμο",exact:true}).click();
    await openAppMenu(page);
    await page.getByRole("link",{name:language==="en"?"User Guide":"Οδηγός χρήσης",exact:true}).click();
    await expect(frame.locator(".important-info-limits-table")).toBeAttached();
    await expectInformationScale(frame,".important-info-limits-table :is(th,td)");
    const metrics=await frame.locator(".important-info-limits-table").evaluate(el=>{
      const table=el.querySelector("table")!;
      const first=table.querySelector("th")!;
      return {table:table.getBoundingClientRect().width,first:first.getBoundingClientRect().width,wrap:getComputedStyle(first).overflowWrap,word:getComputedStyle(first).wordBreak,scroll:el.scrollWidth,client:el.clientWidth,documentWidth:document.documentElement.scrollWidth,viewport:document.documentElement.clientWidth};
    });
    expect(metrics.wrap).toBe("normal");
    expect(metrics.word).toBe("normal");
    expect(metrics.first/metrics.table).toBeCloseTo(.2,1);
    expect(metrics.documentWidth).toBeLessThanOrEqual(metrics.viewport+1);
    if(width===390) expect(metrics.scroll).toBeGreaterThan(metrics.client);
    else expect(metrics.scroll).toBeLessThanOrEqual(metrics.client+1);
  });
}

test("Legal pages open with the active theme and their Light/Dark switches synchronize tabs",async({page})=>{
  await page.setViewportSize({width:1440,height:900});
  await page.goto("/#/workspace-beta");
  await openAppMenu(page);
  await page.getByRole("button",{name:"Switch to dark mode"}).click();
  const tabs = [];
  for(const name of ["License","Privacy & Analytics","Copyright protected"]){
    await openAbout(page);
    const [tab]=await Promise.all([page.waitForEvent("popup"),page.getByRole("link",{name,exact:true}).click()]);
    tabs.push(tab);
    await expect(tab.getByRole("heading",{name,exact:true})).toBeVisible();
    await expect(tab.locator("html")).toHaveAttribute("data-workspace-theme","dark");
    const style=await tab.locator(".legal-page .content-panel").first().evaluate(el=>({bg:getComputedStyle(el).backgroundColor,fg:getComputedStyle(el).color}));
    expect(luminance(style.bg)).toBeLessThan(.1);
    expect(contrast(style.fg,style.bg)).toBeGreaterThanOrEqual(4.5);
    await expect(tab.getByRole("button",{name:"Switch to light mode"})).toBeVisible();
  }
  await tabs[0].getByRole("button",{name:"Switch to light mode"}).click();
  for(const tab of [page,...tabs]) await expect(tab.locator("html")).toHaveAttribute("data-workspace-theme","light");
  await tabs[2].getByRole("button",{name:"Switch to dark mode"}).press("Enter");
  for(const tab of [page,...tabs]) await expect(tab.locator("html")).toHaveAttribute("data-workspace-theme","dark");
  await tabs[1].reload();
  await expect(tabs[1].getByRole("button",{name:"Switch to light mode"})).toBeVisible();
  await expect(tabs[1].locator("html")).toHaveAttribute("data-workspace-theme","dark");
  for(const tab of tabs) await tab.close();
});

for (const [theme,width] of [["light",1440],["dark",1440],["dark",390]] as const) {
  test(`API key actions keep font and use restrained colors and compact targets (${theme} ${width})`, async ({page}) => {
    await page.setViewportSize({width,height:900});
    await page.addInitScript(theme=>localStorage.setItem("studyapp-workspace-theme",theme),theme);
    await page.route("**/api/chatgpt-plan/connection",route=>route.fulfill({json:{connected:false,connectionState:"disconnected",planUsageAuthorized:false,scope:"current-windows-user"}}));
    await page.route("**/api/qwen-api/status",route=>route.fulfill({json:{configured:true}}));
    await page.goto("/#/workspace-beta");
    await expect(page.locator("html")).toHaveAttribute("data-workspace-theme",theme);
    const menu=await openConnections(page);
    await menu.getByRole("button",{name:/^Qwen API ·/}).click();
    const actions=menu.getByRole("region",{name:"Qwen API"});
    const buttons=actions.locator("button[data-api-action]");
    await expect(buttons).toHaveCount(3);
    const sizes=await buttons.evaluateAll(elements=>elements.map(el=>({
      height:el.getBoundingClientRect().height,
      root:parseFloat(getComputedStyle(document.documentElement).fontSize),
      bg:getComputedStyle(el).backgroundColor,fg:getComputedStyle(el).color,
      font:getComputedStyle(el).fontFamily,rootFont:getComputedStyle(document.documentElement).fontFamily,
      size:parseFloat(getComputedStyle(el).fontSize),
      radius:getComputedStyle(el).borderTopLeftRadius,
    })));
    expect(new Set(sizes.map(m=>m.bg)).size).toBe(3);
    for(const m of sizes) {
      expect(m.font).toBe(m.rootFont);
      expect(m.size).toBeCloseTo(m.root*.72,1);
      expect(m.radius).toBe("3px");
      expect(contrast(m.fg,m.bg)).toBeGreaterThanOrEqual(4.5);
      if(theme==="dark") expect(luminance(m.bg)).toBeLessThan(.15);
      if(width===390) expect(m.height).toBeGreaterThanOrEqual(44);
      else expect(m.height).toBeCloseTo(m.root*1.28,0);
    }
  });
}
