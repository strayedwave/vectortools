import { Show } from "solid-js";
import { Button } from "@strayedwave/tsumiki";

/**
 * 3D の画面を開いたときの、読み込み中の表示（プレビューに重ねる）。キャンセルして、前のツールへ戻れる。
 * すぐ読み込めたときは、ちらつかないように、少し遅れて出る（CSS の遅延）。
 */
export function StageLoading(props: {
  state: "loading" | "failed";
  onCancel: () => void;
}) {
  return (
    <div class="stage-loading" role="status" aria-live="polite">
      <div class="stage-loading-card">
        <Show
          when={props.state === "loading"}
          fallback={<span>3D表示を開始できませんでした。接続とWebGL 2の設定をご確認ください。</span>}
        >
          <span class="stage-loading-spinner" aria-hidden="true" />
          <span>3D を読み込み中…</span>
        </Show>
        <Button onClick={props.onCancel}>{props.state === "loading" ? "キャンセル" : "戻る"}</Button>
      </div>
    </div>
  );
}