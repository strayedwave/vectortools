import { Button, TextField } from "@strayedwave/tsumiki";
import { CardRow, SelectBox } from "./fields";
import { Section } from "./Section";
import { SaveIcon, TrashIcon } from "./icons";
import { MOTION } from "./motion";

export interface PresetChoice {
  value: string;
  label: string;
  disabled?: boolean;
}

/** プリセットの選択・名前を付けて保存・削除。保存先（localStorage など）は呼び出し側が管理する。 */
export function PresetPanel(props: {
  title: string;
  selectLabel: string;
  nameLabel: string;
  emptyLabel?: string;
  options: PresetChoice[];
  value: string | undefined;
  name: string;
  deleteDisabled?: boolean;
  onSelect: (id: string) => void;
  onNameChange: (name: string) => void;
  onSave: () => void;
  onDelete: () => void;
}) {
  return (
    <Section title={props.title}>
      <CardRow>
        <SelectBox
          label={props.selectLabel}
          placeholder={props.options.length ? props.selectLabel : props.emptyLabel ?? props.selectLabel}
          value={props.value ?? ""}
          options={props.options}
          onChange={props.onSelect}
        />
      </CardRow>
      <CardRow>
        <TextField
          aria-label={props.nameLabel}
          placeholder={props.nameLabel}
          value={props.name}
          maxlength={100}
          onInput={(event) => props.onNameChange(event.currentTarget.value)}
        />
      </CardRow>
      <CardRow class="button-row">
        <Button animate={MOTION.save} icon={<SaveIcon />} onClick={props.onSave}>保存</Button>
        <Button animate={MOTION.remove} variant="danger" icon={<TrashIcon />} disabled={props.deleteDisabled} onClick={props.onDelete}>
          削除
        </Button>
      </CardRow>
    </Section>
  );
}
