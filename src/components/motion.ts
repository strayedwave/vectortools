import type { AnimateSpec } from "@strayedwave/tsumiki/motion";

/**
 * ボタンを押したときの動き（Tsumiki の `animate`）。操作の意味に合わせて使い分ける。
 * - copy: アイコンが上へ浮き上がる / save: 下へ収まる（書き出し）
 * - reset・regenerate: 回る / remove: やわらかく明滅 / confirm: 押した面全体が明滅
 */
export const MOTION = {
  copy: { preset: "rise", direction: "up", duration: 450 },
  save: { preset: "rise", direction: "down", duration: 450 },
  add: { preset: "rise", direction: "up", distance: 6, duration: 350 },
  reset: { preset: "spin", duration: 600 },
  regenerate: { preset: "spin", duration: 700 },
  remove: { preset: "pulse", opacity: 0.2, duration: 400 },
  step: { preset: "pulse", opacity: 0.3, duration: 250 },
  confirm: { preset: "pulse", target: "button", opacity: 0.4, duration: 350 },
} satisfies Record<string, AnimateSpec>;
