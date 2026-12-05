import { createEffect, onSettled, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { AppShell, Button, Dropdown, IconButton, StatusBar, TitleBar } from "@strayedwave/tsumiki";
import { messages } from "../lib/messages";
import { navigate, PAGES, page } from "../state/router";
import { AlertIcon, CopyIcon, DownloadIcon, ResetIcon } from "./icons";
import { MOTION } from "./motion";

/**
 * 設定パネル（タイトルバー・ツール選択・スクロールする設定・ステータスバー）とプレビューを並べる、
 * 各ツール共通の枠。パネルは Tsumiki の AppShell に積む（区切り線とスクロールバーは AppShell が持つ）。
 */
/**
 * 設定欄の下に「続きがある」ことを示すフェードの出し分け。
 * スクロールできて、まだ下に残りがあるときだけ `data-more` を付ける。
 */
function watchScrollMore(wrap: HTMLElement, scroller: HTMLElement): () => void {
  const update = () => {
    const rest = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
    wrap.toggleAttribute("data-more", rest > 1);
  };
  const resize = new ResizeObserver(update);
  const observeChildren = () => {
    resize.disconnect();
    resize.observe(scroller);
    for (const child of scroller.children) resize.observe(child);
    update();
  };
  const mutation = new MutationObserver(observeChildren);
  mutation.observe(scroller, { childList: true });
  scroller.addEventListener("scroll", update, { passive: true });
  observeChildren();
  return () => {
    resize.disconnect();
    mutation.disconnect();
    scroller.removeEventListener("scroll", update);
  };
}

export function ToolShell(props: {
  /** スクロールする設定欄の中身（`Section` を並べる） */
  controls: JSX.Element;
  /** ツール選択の直下に固定する行（スクロールしない）。レイアウトの切り替えなど */
  toolbar?: JSX.Element;
  /** スクロール領域の下（ステータスバーの上）に固定する行。書き出し形式の切り替えなど */
  bottombar?: JSX.Element;
  /** パネル下端のステータスバー（`ActionBar`） */
  footer: JSX.Element;
  preview: JSX.Element;
  busy?: boolean;
}) {
  let panel: HTMLElement | undefined;
  // 続きのフェードは、AppShell の本体（スクロールする領域）と、その外枠に付ける
  onSettled(() => {
    const wrap = panel?.querySelector<HTMLElement>(".tk-app-main");
    const scroller = panel?.querySelector<HTMLElement>(".tk-app-body");
    return wrap && scroller ? watchScrollMore(wrap, scroller) : undefined;
  });
  return (
    <div class="tool">
      <section
        class="tool-panel"
        aria-label="設定"
        aria-busy={props.busy ? "true" : "false"}
        ref={(element) => (panel = element)}
      >
        <AppShell
          class="tool-shell"
          header={
            <>
              <TitleBar icon={<span class="brand-mark" aria-hidden="true">V</span>} title={messages.ui.brand}>
                <Dropdown
                  label={messages.ui.services}
                  value={page()}
                  options={PAGES}
                  onChange={navigate}
                  class="tool-switcher"
                />
              </TitleBar>
              {props.toolbar}
            </>
          }
          footer={
            <>
              {props.bottombar}
              {props.footer}
            </>
          }
        >
          {props.controls}
        </AppShell>
      </section>
      {props.preview}
    </div>
  );
}

/** 状態の1行表示（左）と、コピー・保存・リセットのアイコンボタン（右）。 */
export function ActionBar(props: {
  onCopy: () => void;
  onSave: () => void;
  onReset: () => void;
  copyLabel?: string;
  saveLabel?: string;
  disabled?: boolean;
  /** 操作の結果（保存しました、など）。あれば `message` より優先して表示する */
  status?: string;
  statusError?: boolean;
  /** 生成状態などの常時表示 */
  message?: string;
  messageError?: boolean;
  onRetry?: () => void;
}) {
  const text = () => props.status || props.message || "";
  const isError = () => (props.status ? props.statusError : props.messageError) ?? false;
  let bar: HTMLDivElement | undefined;
  // 文言が変わるたびに、状態の表示を短く浮かび上がらせる（動きを減らす設定では何もしない）
  createEffect(
    () => text(),
    () => {
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      bar?.querySelector(".tk-status > span")?.animate(
        [{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }],
        { duration: 220, easing: "cubic-bezier(0.2, 0, 0, 1)" },
      );
    },
    { defer: true },
  );
  return (
    <div class="action-bar" ref={(element) => (bar = element)} role="status" aria-live="polite">
      <StatusBar
        text={text()}
        title={text()}
        kind={isError() ? "error" : "info"}
        icon={isError() ? <AlertIcon /> : undefined}
      >
        <Show when={isError() && props.onRetry}>
          <Button onClick={() => props.onRetry?.()}>再試行</Button>
        </Show>
        <IconButton
          animate={MOTION.copy}
          label={props.copyLabel ?? "コピー"}
          showTitle
          disabled={props.disabled}
          onClick={props.onCopy}
        >
          <CopyIcon />
        </IconButton>
        <IconButton
          animate={MOTION.save}
          label={props.saveLabel ?? "SVGを保存"}
          showTitle
          disabled={props.disabled}
          onClick={props.onSave}
        >
          <DownloadIcon />
        </IconButton>
        <IconButton animate={MOTION.reset} label="リセット" showTitle onClick={props.onReset}>
          <ResetIcon />
        </IconButton>
      </StatusBar>
    </div>
  );
}
