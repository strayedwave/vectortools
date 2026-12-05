import { Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { IconButton, SegmentedControl } from "@strayedwave/tsumiki";
import { messages } from "../lib/messages";
import type { PreviewViewport } from "../state/viewport";
import { MinusIcon, PlusIcon, ResetIcon } from "./icons";
import { MOTION } from "./motion";

/**
 * プレビュー枠。背景（明/暗の市松）・倍率・表示リセットの操作欄と、操作方法のヘルプを持つ。
 * ホイールで拡大縮小、Alt + ドラッグで移動（`createPreviewViewport`）。
 */
export function PreviewPane(props: {
  viewport: PreviewViewport;
  /** 右下に出す短い文字（出力サイズなど） */
  caption?: string;
  /** 倍率の左隣に足す操作 */
  controls?: JSX.Element;
  help?: JSX.Element;
  busy?: boolean;
  onResetView?: () => void;
  children: JSX.Element;
}) {
  const viewport = props.viewport;
  return (
    <section class="preview" aria-label="プレビュー">
      <div
        class="preview-surface"
        data-mode={viewport.mode()}
        aria-busy={props.busy ? "true" : "false"}
        ref={viewport.setSurface}
      >
        <div class="preview-overlays">
          <div class="preview-controls" role="group" aria-label="プレビュー設定">
            <div class="control-group">
              <span class="control-label">{messages.ui.previewBackground}</span>
              <SegmentedControl
                ariaLabel={messages.ui.previewBackground}
                value={viewport.mode()}
                options={[
                  { value: "dark", label: messages.ui.black },
                  { value: "light", label: messages.ui.white },
                ]}
                onChange={viewport.setMode}
              />
            </div>
            {props.controls}
            <div class="zoom-controls" role="group" aria-label="倍率">
              <IconButton
                animate={MOTION.step}
                label="縮小"
                showTitle
                disabled={!viewport.canZoomOut()}
                onClick={viewport.zoomOut}
              >
                <MinusIcon />
              </IconButton>
              <output aria-label="倍率">{Math.round(viewport.zoom() * 100)}%</output>
              <IconButton
                animate={MOTION.step}
                label="拡大"
                showTitle
                disabled={!viewport.canZoomIn()}
                onClick={viewport.zoomIn}
              >
                <PlusIcon />
              </IconButton>
              <IconButton animate={MOTION.reset} label="表示をリセット" showTitle onClick={() => {
                viewport.reset();
                props.onResetView?.();
              }}>
                <ResetIcon />
              </IconButton>
            </div>
          </div>
          <div class="preview-help" lang="ja">{props.help}</div>
          <Show when={props.caption}>
            <div class="preview-caption">{props.caption}</div>
          </Show>
        </div>
        <div
          class="preview-canvas"
          data-panning={viewport.panning() ? "" : undefined}
          {...viewport.canvasHandlers}
        >
          {props.children}
        </div>
      </div>
    </section>
  );
}
