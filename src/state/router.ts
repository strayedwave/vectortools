import { createSignal } from "solid-js";
import { TOOL_IDS } from "../lib/workspace_storage.js";
import { flushWorkspace, updateWorkspace, workspace } from "./workspace";

export type PageId = "copyright" | "bauhaus-pattern" | "colors" | "gradient" | "metamorph" | "blur" | "object-study" | "holo";

export const PAGES: Array<{ value: PageId; label: string }> = [
  { value: "copyright", label: "Copyright" },
  { value: "bauhaus-pattern", label: "Bauhaus Pattern" },
  { value: "colors", label: "Colors" },
  { value: "gradient", label: "Gradient" },
  { value: "metamorph", label: "Metamorph" },
  { value: "blur", label: "Blur" },
  { value: "object-study", label: "Abstract" },
  { value: "holo", label: "Holo" },
];

const isPage = (value: string): value is PageId => TOOL_IDS.includes(value);

/** URLのハッシュを優先し、なければ前回開いていたツールを開く。 */
function initialPage(): PageId {
  const hash = location.hash.slice(1);
  if (isPage(hash)) return hash;
  if (hash) return "copyright";
  return isPage(workspace.activePage) ? workspace.activePage : "copyright";
}

const [page, setPage] = createSignal<PageId>(initialPage());
export { page };

/** 直前に開いていたツール（なければ、Copyright）。読み込みをキャンセルしたときの戻り先。 */
let previousPage: PageId = "copyright";

/** 直前のツールへ戻る。 */
export function goBack(): void {
  navigate(previousPage === page() ? "copyright" : previousPage);
}

/** ツールを切り替える（URLのハッシュを変えると、履歴にも残る）。 */
export function navigate(next: string): void {
  if (isPage(next)) location.hash = next;
}

/** ハッシュの変更を監視する。戻り値で解除。 */
export function startRouter(): () => void {
  if (location.hash !== `#${page()}`) history.replaceState(null, "", `#${page()}`);
  const onHashChange = () => {
    flushWorkspace();
    const hash = location.hash.slice(1);
    const next = isPage(hash) ? hash : "copyright";
    if (location.hash !== `#${next}`) history.replaceState(null, "", `#${next}`);
    updateWorkspace("activePage", next);
    flushWorkspace();
    previousPage = page();
    setPage(next);
  };
  addEventListener("hashchange", onHashChange);
  return () => removeEventListener("hashchange", onHashChange);
}
