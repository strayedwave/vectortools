import { createSignal, Show } from "solid-js";
import { ConfirmDialog } from "@strayedwave/tsumiki";

export interface ConfirmOptions {
  title: string;
  description: string;
  confirmText: string;
  cancelText?: string;
  danger?: boolean;
}

/**
 * `await confirm({...})` で確認でき、`true` なら実行、キャンセルや Escape は `false`。
 * `dialog()` をページのどこかに置く。
 */
export function createConfirm() {
  const [pending, setPending] = createSignal<
    { options: ConfirmOptions; resolve: (ok: boolean) => void } | undefined
  >();

  const confirm = (options: ConfirmOptions) =>
    new Promise<boolean>((resolve) => {
      setPending({ options, resolve });
    });

  const close = (ok: boolean) => {
    pending()?.resolve(ok);
    setPending(undefined);
  };

  const dialog = () => (
    <Show when={pending()}>
      {(current) => (
        <ConfirmDialog
          title={current().options.title}
          body={current().options.description}
          cancelLabel={current().options.cancelText ?? "キャンセル"}
          confirmLabel={current().options.confirmText}
          danger={current().options.danger}
          onCancel={() => close(false)}
          onConfirm={() => close(true)}
        />
      )}
    </Show>
  );

  return { confirm, dialog };
}
