import { createSignal, onSettled } from "solid-js";

/** 操作結果の短いメッセージ。通常の通知は5秒で消え、エラーは次の操作まで残す。 */
export function createStatus() {
  const [message, setMessage] = createSignal("");
  const [error, setError] = createSignal(false);
  let timer: ReturnType<typeof setTimeout> | undefined;

  const show = (text: string, failed = false) => {
    clearTimeout(timer);
    setMessage(text);
    setError(failed);
    if (text && !failed) timer = setTimeout(() => setMessage(""), 5000);
  };
  onSettled(() => () => clearTimeout(timer));

  return { message, error, show, clear: () => show("") };
}
