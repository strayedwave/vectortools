import { type ComponentProps, createUniqueId, omit, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { Dropdown, NumberSlider, SettingRow, TextArea as TkTextArea, TextField } from "@strayedwave/tsumiki";

/** Tsumiki の `Dropdown` を、行のマスとして置くための外枠（`.select-box`）。 */
export function SelectBox(props: ComponentProps<typeof Dropdown>) {
  return (
    <div class="select-box">
      <Dropdown {...props} />
    </div>
  );
}

/**
 * 数値の入力。範囲（min・max）があれば Tsumiki の数値欄＋スライダー（値の位置まで塗る）、
 * なければ数値欄だけ。入力途中の文字は保ち、範囲内の有限値だけを通知する。
 */
export function NumberField(props: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: (value: number) => void;
}) {
  const ranged = () => props.min !== undefined && props.max !== undefined;
  return (
    <Show
      when={ranged()}
      fallback={
        <TextField
          type="number"
          aria-label={props.label}
          step={props.step ?? 1}
          value={props.value}
          onInput={(event) => {
            const value = event.currentTarget.valueAsNumber;
            if (Number.isFinite(value)) props.onChange(value);
          }}
          onBlur={(event) => {
            event.currentTarget.value = String(props.value);
          }}
        />
      }
    >
      <NumberSlider
        layout="row"
        label={props.label}
        min={props.min!}
        max={props.max!}
        step={props.step ?? 1}
        value={props.value}
        onInput={props.onChange}
      />
    </Show>
  );
}
/** 複数行の入力欄（Tsumiki の TextArea）。 */
export function TextArea(props: {
  label: string;
  value: string;
  rows?: number;
  maxLength?: number;
  onChange: (value: string) => void;
}) {
  return (
    <TkTextArea
      aria-label={props.label}
      rows={props.rows ?? 5}
      maxlength={props.maxLength}
      value={props.value}
      onInput={(event) => props.onChange(event.currentTarget.value)}
    />
  );
}

/** 「ラベル（左）＋操作（右）」の1行。Tsumiki の `SettingRow` を使い、`children` には入力欄の id を渡す。 */
export function Labeled(props: { label: string; children: (id: string) => JSX.Element }) {
  const id = createUniqueId();
  return <SettingRow label={props.label}>{props.children(id)}</SettingRow>;
}
/** 設定カードの中の、左右の余白を持つ1行分の枠。 */
export function CardRow(
  props: { children: JSX.Element; class?: string } & Omit<
    JSX.HTMLAttributes<HTMLDivElement>,
    "class" | "children"
  >,
) {
  const rest = omit(props, "class", "children");
  return <div {...rest} class={["card-row", props.class]}>{props.children}</div>;
}
