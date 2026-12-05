import { createSignal, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { Disclosure } from "@strayedwave/tsumiki";
import { ChevronIcon } from "./icons";

/**
 * 設定の1セクション。ふだんは開閉しない見出し（上に区切り線）と本文。
 * `collapsible` を付けたときだけ、見出しを押して開閉できる（量の多い項目向け）。
 */
export function Section(props: {
  title: string;
  /** 開閉できるようにする */
  collapsible?: boolean;
  /** 開閉式のときの初期状態（既定: 開く） */
  defaultOpen?: boolean;
  children: JSX.Element;
}) {
  const [open, setOpen] = createSignal(props.defaultOpen ?? true);
  return (
    <Show
      when={props.collapsible}
      fallback={
        <section class="section">
          <h2 class="section-title">{props.title}</h2>
          <div class="section-body">{props.children}</div>
        </section>
      }
    >
      <Disclosure
        class="section"
        toggleClass="section-title section-toggle"
        bodyClass="section-body"
        label={props.title}
        open={open()}
        onToggle={() => setOpen(!open())}
        indicator={(isOpen) => <ChevronIcon open={isOpen} />}
      >
        {props.children}
      </Disclosure>
    </Show>
  );
}
