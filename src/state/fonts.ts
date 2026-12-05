import { createSignal } from "solid-js";
import {
  type FontOption,
  importFontFiles,
  importLocalFonts,
  listFonts,
  localFontsGranted,
  localFontsSupported,
  registerBundledFonts,
} from "../lib/fonts";

/** 使えるフォントの一覧。同梱フォントは即時、ローカルフォントは許可済みなら続けて取り込む。 */
const [fonts, setFonts] = createSignal<FontOption[]>(registerBundledFonts());
const [fontsReady, setFontsReady] = createSignal(false);

export { fonts, fontsReady };
export { localFontsSupported };

let starting: Promise<void> | undefined;

/** 初回だけ実行する。許可済みのローカルフォントがあれば、操作なしで取り込む。 */
export function startFonts(): Promise<void> {
  starting ??= (async () => {
    try {
      if (await localFontsGranted()) {
        await importLocalFonts();
        setFonts(listFonts());
      }
    } catch {
      // ローカルフォントが読めなくても、同梱フォントで続けられる。
    } finally {
      setFontsReady(true);
    }
  })();
  return starting;
}

/** 端末のフォントを取り込む（許可ダイアログが出る）。取り込んだ数を返す。 */
export async function addLocalFonts(): Promise<number> {
  const before = listFonts().length;
  await importLocalFonts();
  setFonts(listFonts());
  return listFonts().length - before;
}

/** 選んだフォントファイルを取り込む。取り込んだ数を返す。 */
export async function addFontFiles(files: Iterable<File>): Promise<number> {
  const before = listFonts().length;
  await importFontFiles(files);
  setFonts(listFonts());
  return listFonts().length - before;
}
