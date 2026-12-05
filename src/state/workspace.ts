import { createEffect, createSignal, onSettled, type Accessor } from "solid-js";
import { readWorkspace, writeWorkspace } from "../lib/workspace_storage.js";

/**
 * 作業状態（各ツールの入力・表示位置）をブラウザーの localStorage へ自動保存する。
 * 状態の実体は通常のオブジェクトで持ち、保存エラーだけをシグナルで通知する。
 */

const storage = {
  getItem: (key: string) => localStorage.getItem(key),
  setItem: (key: string, value: string) => localStorage.setItem(key, value),
};

const loaded = readWorkspace(storage);
export const workspace = loaded.data as {
  version: number;
  activePage: string;
  // deno-lint-ignore no-explicit-any
  tools: Record<string, any>;
};

let error: string = loaded.error;
let timer: ReturnType<typeof setTimeout> | undefined;
let dirty = false;
const listeners = new Set<(message: string) => void>();

export function flushWorkspace(): void {
  clearTimeout(timer);
  if (!dirty) return;
  const next = writeWorkspace(storage, workspace);
  dirty = Boolean(next);
  if (error !== next) {
    error = next;
    for (const listener of listeners) listener(error);
  }
}

export function updateWorkspace(page: string, value: unknown): void {
  if (page === "activePage") workspace.activePage = value as string;
  else workspace.tools[page] = value;
  dirty = true;
  clearTimeout(timer);
  timer = setTimeout(flushWorkspace, 300);
}

addEventListener("pagehide", flushWorkspace);

/**
 * `value()` が変わるたびに、そのページの作業状態として保存する。
 * 戻り値は保存に失敗したときのメッセージ（空文字なら正常）。
 */
export function createWorkspaceSave(
  page: string,
  value: () => unknown,
): Accessor<string> {
  const [saveError, setSaveError] = createSignal(error);
  onSettled(() => {
    listeners.add(setSaveError);
    return () => {
      listeners.delete(setSaveError);
      flushWorkspace();
    };
  });
  createEffect(
    () => JSON.stringify(value()),
    (text) => updateWorkspace(page, JSON.parse(text)),
  );
  return saveError;
}
