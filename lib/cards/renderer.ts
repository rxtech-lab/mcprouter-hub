import sharp from "sharp";
export { default as drawSvg } from "satori";

export function rasterize(svg: string, scale: number) {
  return sharp(Buffer.from(svg), { density: 72 * scale }).png().toBuffer();
}
