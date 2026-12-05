/** SVG（px 単位のまま）をクリップボードへ。リッチ形式が書けなければ、SVG のソースをテキストで書く。 */
export async function copySvg(svg: string): Promise<void> {
  const text = `<?xml version="1.0" encoding="UTF-8"?>\n${svg}`;
  if (navigator.clipboard?.write && "ClipboardItem" in globalThis) {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/plain": new Blob([text], { type: "text/plain" }),
          "text/html": new Blob([`<html><body>${svg}</body></html>`], { type: "text/html" }),
        }),
      ]);
      return;
    } catch { /* SVGのソースをテキストとして書き込む。 */ }
  }
  if (!navigator.clipboard?.writeText) throw new Error("クリップボードを利用できません。");
  await navigator.clipboard.writeText(text);
}
