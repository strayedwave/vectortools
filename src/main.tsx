import { render } from "@solidjs/web";
import App from "./App";
// Tsumiki のスタイルより後に読み込み、アプリ固有の調整を重ねる。
import "./styles/app.css";

// 入力欄以外では、ドラッグ操作（画像・リンク・選択範囲のドラッグ）を始めさせない。
// プレビュー上のドラッグ（ポインターイベント）は、これとは別に動く。
addEventListener("dragstart", (event) => {
  if (!(event.target instanceof Element) || !event.target.closest("input, textarea")) {
    event.preventDefault();
  }
});
addEventListener("selectstart", (event) => {
  const target = event.target instanceof Element ? event.target : (event.target as Node).parentElement;
  if (!target?.closest("input, textarea, select")) event.preventDefault();
});

render(() => <App />, document.getElementById("root")!);
