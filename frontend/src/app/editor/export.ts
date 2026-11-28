import { DrawElement } from '../core/models';
import { unionBounds } from './geometry';

const FONTS = [
  { family: 'Bangers', weight: 400, url: '/fonts/bangers-latin-400-normal.woff2' },
  { family: 'Comic Neue', weight: 400, url: '/fonts/comic-neue-latin-400-normal.woff2' },
  { family: 'Comic Neue', weight: 700, url: '/fonts/comic-neue-latin-700-normal.woff2' },
];
const BACKGROUND = '#ffffff';
const PNG_SCALE = 2;

let fontCss: Promise<string> | null = null;

// An SVG rendered as an image cannot load external resources, so fonts are inlined as data URLs.
function embeddedFonts(): Promise<string> {
  fontCss ??= Promise.all(
    FONTS.map(async (f) => {
      const res = await fetch(f.url);
      const dataUrl = await blobToDataUrl(await res.blob());
      return `@font-face{font-family:'${f.family}';font-weight:${f.weight};src:url(${dataUrl}) format('woff2');}`;
    }),
  )
    .then((rules) => rules.join(''))
    .catch(() => {
      fontCss = null;
      return '';
    });
  return fontCss;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function buildSvg(content: SVGGElement, elements: readonly DrawElement[]): Promise<{ svg: string; width: number; height: number } | null> {
  const box = unionBounds(elements, true);
  if (!box) return null;
  const maxStroke = Math.max(...elements.map((el) => el.style.strokeWidth));
  const pad = 24 + maxStroke + 6;
  const x = Math.floor(box.x - pad);
  const y = Math.floor(box.y - pad);
  const width = Math.ceil(box.width + pad * 2);
  const height = Math.ceil(box.height + pad * 2);
  const body = new XMLSerializer().serializeToString(content.cloneNode(true));
  const css = await embeddedFonts();
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${x} ${y} ${width} ${height}">` +
    `<style>${css}</style>` +
    `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${BACKGROUND}"/>` +
    body +
    `</svg>`;
  return { svg, width, height };
}

export async function exportSvg(content: SVGGElement, elements: readonly DrawElement[], name: string): Promise<boolean> {
  const out = await buildSvg(content, elements);
  if (!out) return false;
  download(new Blob([out.svg], { type: 'image/svg+xml' }), `${name}.svg`);
  return true;
}

export async function exportPng(content: SVGGElement, elements: readonly DrawElement[], name: string): Promise<boolean> {
  const out = await buildSvg(content, elements);
  if (!out) return false;
  const url = URL.createObjectURL(new Blob([out.svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = out.width * PNG_SCALE;
    canvas.height = out.height * PNG_SCALE;
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;
    ctx.scale(PNG_SCALE, PNG_SCALE);
    ctx.drawImage(img, 0, 0, out.width, out.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) return false;
    download(blob, `${name}.png`);
    return true;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function fileName(title: string): string {
  return title.trim().replace(/[^\w\- ]+/g, '').replace(/\s+/g, '-').slice(0, 80) || 'board';
}

function download(blob: Blob, name: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
