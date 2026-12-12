// PostCSS plugin: Metro does not copy files referenced by CSS url(). The shared web UI's
// Geist and Baskervville font faces point into node_modules, so serve them from
// public/fonts/<family> instead (copies of the installed @fontsource files).
const fontsourceFiles =
  /url\((["']?)[^"')]*@fontsource(?:-variable)?\/(geist|baskervville)\/files\/([^"')]+)\1\)/g;

export function rewriteGeistFontUrls(value) {
  return value.replace(
    fontsourceFiles,
    (_match, quote, family, file) => `url(${quote}/fonts/${family}/${file}${quote})`,
  );
}

export const geistFontUrls = {
  postcssPlugin: "personal-os-geist-font-urls",
  Declaration(declaration) {
    if (/@fontsource(?:-variable)?\/(?:geist|baskervville)\/files\//.test(declaration.value))
      declaration.value = rewriteGeistFontUrls(declaration.value);
  },
};
