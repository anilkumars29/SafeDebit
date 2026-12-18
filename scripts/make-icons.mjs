// Generates placeholder "SD" app icons into public/icons. Run: node scripts/make-icons.mjs
import sharp from "sharp";
import { mkdirSync } from "node:fs";

mkdirSync("public/icons", { recursive: true });

// maskable = full-bleed background (safe zone), regular = rounded square
const svg = (size, rounded) => `
<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#00BAF2"/>
      <stop offset="1" stop-color="#0090D6"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="${rounded ? 112 : 0}" fill="url(#g)"/>
  <text x="256" y="300" text-anchor="middle" font-family="Arial, Helvetica, sans-serif"
        font-weight="800" font-size="200" fill="#FFFFFF" letter-spacing="-6">SD</text>
  <rect x="156" y="344" width="200" height="18" rx="9" fill="#002E6E"/>
</svg>`;

const jobs = [
  ["icon-192.png", 192, true],
  ["icon-512.png", 512, true],
  ["icon-maskable-512.png", 512, false],
  ["apple-touch-icon.png", 180, false], // iOS applies its own rounding
];

for (const [name, size, rounded] of jobs) {
  await sharp(Buffer.from(svg(size, rounded))).png().toFile(`public/icons/${name}`);
  console.log("wrote", name);
}
