/**
 * Clean an AI-designed SVG before it is stored. The app only ever shows these through an <img>
 * (where browsers do not run scripts or load other files), so this is a second layer: it removes
 * anything active or external and keeps the drawing.
 */
export function sanitizeSvg(input: string) {
  let s = input.trim();
  const start = s.indexOf("<svg");
  const end = s.lastIndexOf("</svg>");
  if (start === -1 || end === -1) return null;
  s = s.slice(start, end + 6);
  s = s
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|foreignObject|iframe|object|embed|image|audio|video|style)\b[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<(script|foreignObject|iframe|object|embed|image|audio|video|style)\b[^>]*\/?>/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/\s(?:xlink:)?href\s*=\s*("(?!#)[^"]*"|'(?!#)[^']*')/gi, "")
    .replace(/url\(\s*(['"]?)(?!#)[^)]*\)/gi, "none");
  if (!/\sxmlns=/.test(s.slice(0, s.indexOf(">")))) s = s.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"');
  return s.length > 200_000 ? null : s;
}

export function svgDataUrl(svg: string) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
