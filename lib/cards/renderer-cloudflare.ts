import satori, { init } from "satori/standalone";
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import { getCloudflareContext } from "@opennextjs/cloudflare";

declare global {
  interface CloudflareEnv {
    layout: WebAssembly.Module;
    resvg: WebAssembly.Module;
  }
}

let ready: Promise<unknown> | undefined;

export async function drawSvg(...args: Parameters<typeof satori>) {
  const { layout, resvg } = getCloudflareContext().env;
  ready ??= Promise.all([init(layout), initWasm(resvg)]);
  await ready;
  return satori(...args);
}

export function rasterize(svg: string, scale: number) {
  const renderer = new Resvg(svg, { fitTo: { mode: "zoom", value: scale } });
  try {
    const image = renderer.render();
    try {
      return Buffer.from(image.asPng());
    } finally {
      image.free();
    }
  } finally {
    renderer.free();
  }
}
