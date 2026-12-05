import { createEffect, createMemo, createSignal, Show } from "solid-js";
import { Portal } from "@solidjs/web";
import { Button, ColorWheel, TextField } from "@strayedwave/tsumiki";
import { type Hsv, HEX_PATTERN, hexToHsv, hsvToHex, normalizeHex } from "../lib/color";

/**
 * hex の値を HSV として編集するためのモデル。灰色（彩度0）でも選んでいた色相を覚え、
 * 値が外から変わったときだけ hex から求め直す。
 */
export function createHsv(value: () => string, onChange: (hex: string) => void) {
  const [local, setLocal] = createSignal<{ hex: string; hsv: Hsv }>();
  const hsv = createMemo(() => {
    const last = local();
    return last && last.hex === value().toLowerCase() ? last.hsv : hexToHsv(value());
  });
  function commit(next: Hsv) {
    const hex = hsvToHex(next);
    setLocal({ hex, hsv: next });
    onChange(hex);
  }
  return { hsv, commit };
}

const POPOVER_WIDTH = 252;
const POPOVER_HEIGHT = 340;

/**
 * 色のスウォッチ。押すと Tsumiki のカラーサークル（色相環 + 彩度・明度）が開く。
 * 値は `#rrggbb`。灰色（彩度0）でも、選んでいた色相を覚えておく。
 */
export function ColorPicker(props: {
  value: string;
  /** スウォッチの名前（スクリーンリーダー用） */
  label: string;
  size?: "sm" | "lg";
  onChange: (hex: string) => void;
}) {
  let trigger: HTMLButtonElement | undefined;
  let popover: HTMLDivElement | undefined;
  const [open, setOpen] = createSignal(false);
  const [position, setPosition] = createSignal({ top: 0, left: 0 });
  const { hsv, commit } = createHsv(() => props.value, props.onChange);

  function toggle() {
    if (open()) return setOpen(false);
    const box = trigger!.getBoundingClientRect();
    const below = box.bottom + 6;
    const top = below + POPOVER_HEIGHT > innerHeight && box.top - 6 - POPOVER_HEIGHT > 0
      ? box.top - 6 - POPOVER_HEIGHT
      : below;
    setPosition({
      top: Math.max(8, top),
      left: Math.max(8, Math.min(box.left, innerWidth - POPOVER_WIDTH - 8)),
    });
    setOpen(true);
  }
  const close = () => {
    setOpen(false);
    trigger?.focus();
  };

  createEffect(
    () => open(),
    (isOpen) => {
      if (!isOpen) return;
      const outside = (event: PointerEvent) => {
        const target = event.target as Node;
        if (!popover?.contains(target) && !trigger?.contains(target)) setOpen(false);
      };
      const escape = (event: KeyboardEvent) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          close();
        }
      };
      document.addEventListener("pointerdown", outside, true);
      document.addEventListener("keydown", escape, true);
      return () => {
        document.removeEventListener("pointerdown", outside, true);
        document.removeEventListener("keydown", escape, true);
      };
    },
  );

  return (
    <>
      <button
        ref={(element) => (trigger = element)}
        type="button"
        class={["color-trigger", props.size === "lg" && "is-large"]}
        style={{ background: props.value }}
        aria-label={`${props.label}（${props.value}）`}
        aria-haspopup="dialog"
        aria-expanded={open() ? "true" : "false"}
        onClick={toggle}
      />
      <Show when={open()}>
        <Portal mount={document.body}>
          <div
            ref={(element) => {
              popover = element;
              queueMicrotask(() => element.querySelector<HTMLElement>("[role=slider]")?.focus());
            }}
            class="color-popover"
            role="dialog"
            aria-label={`${props.label}の色を選択`}
            style={{ top: `${position().top}px`, left: `${position().left}px` }}
          >
            <ColorWheel
              hue={hsv().h}
              saturation={hsv().s}
              value={hsv().v}
              planeLabel="彩度と明度"
              onHueChange={(h) => commit({ ...hsv(), h })}
              onPlaneChange={(s, v) => commit({ ...hsv(), s, v })}
            />
            <TextField
              aria-label="カラーコード"
              spellcheck={false}
              maxlength={7}
              value={props.value}
              onInput={(event) => {
                const text = event.currentTarget.value;
                if (HEX_PATTERN.test(text.trim())) commit(hexToHsv(normalizeHex(text)));
              }}
              onBlur={(event) => {
                event.currentTarget.value = props.value;
              }}
            />
            <Button onClick={close}>閉じる</Button>
          </div>
        </Portal>
      </Show>
    </>
  );
}
