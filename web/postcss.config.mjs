// Tailwind v4: all theme config lives in src/app/globals.css (@theme), not in
// a tailwind.config.js. This file only wires the PostCSS plugin.
export default {
  plugins: { "@tailwindcss/postcss": {} },
};
