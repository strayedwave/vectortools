/** 試しに使えるサンプル画像（夜景風）。点光源（ボケ）と、くっきりした線・文字（ぼかしの効きが分かる）を含む。 */
export function createSampleImage(width = 1600, height = 1000): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d")!;

  const sky = context.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, "#0b1230");
  sky.addColorStop(0.55, "#1b2a5a");
  sky.addColorStop(1, "#0a0d1c");
  context.fillStyle = sky;
  context.fillRect(0, 0, width, height);

  // 決まった乱数（開くたびに同じ絵になるように）
  let seed = 20260723;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // 遠くの街の灯り（点光源）
  const palette = ["#ffd9a0", "#ffb35c", "#fff3d6", "#8fd3ff", "#ff7a7a", "#b8ff9a"];
  for (let i = 0; i < 260; i++) {
    const x = random() * width;
    const y = height * (0.45 + random() * 0.5);
    const r = 2 + random() * 5;
    context.fillStyle = palette[Math.floor(random() * palette.length)];
    context.globalAlpha = 0.6 + random() * 0.4;
    context.beginPath();
    context.arc(x, y, r, 0, Math.PI * 2);
    context.fill();
  }
  context.globalAlpha = 1;

  // ビルの影（くっきりした直線）
  context.fillStyle = "#04060e";
  for (let i = 0; i < 12; i++) {
    const w = 70 + random() * 90;
    const h = 120 + random() * 260;
    context.fillRect(i * (width / 12) + random() * 20, height - h, w, h);
  }

  // 文字と細い線
  context.fillStyle = "#ffffff";
  context.font = "700 220px sans-serif";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText("BLUR", width / 2, height * 0.3);
  context.strokeStyle = "#ffffff";
  context.lineWidth = 3;
  context.strokeRect(width * 0.18, height * 0.12, width * 0.64, height * 0.36);
  for (let i = 0; i < 9; i++) {
    context.beginPath();
    context.moveTo(width * 0.1, height * 0.62 + i * 14);
    context.lineTo(width * 0.9, height * 0.62 + i * 14);
    context.lineWidth = 1 + (i % 3);
    context.stroke();
  }
  return canvas;
}
