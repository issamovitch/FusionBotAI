/**
 * Self-hosted widget fonts (Style tab).
 *
 * Single source of truth for the font catalog: add a font here and drop its
 * `.woff2` files into `public/fonts/`. Nothing is fetched from Google Fonts or
 * any other CDN at runtime. The widget only emits `@font-face` rules for the
 * selected font; the Style tab picker declares all of them so each option can
 * render its own name (browsers still fetch a face only when it is used).
 */

export const WIDGET_FONT_GROUPS = [
  { value: "clean", label: "Clean" },
  { value: "friendly", label: "Friendly" },
  { value: "elegant", label: "Elegant" },
  { value: "arabic", label: "Arabic + Latin" },
] as const;

export type WidgetFontGroup = (typeof WIDGET_FONT_GROUPS)[number]["value"];

export type WidgetFontFile = {
  /** Public path under `/fonts/`. */
  file: string;
  /** A single weight (`"400"`) or a variable range (`"400 700"`). */
  weight: string;
  unicodeRange?: string;
};

export type WidgetFontOptionConfig = {
  value: string;
  label: string;
  group: WidgetFontGroup;
  stack: string;
  files: readonly WidgetFontFile[];
};

/** Latin subset unicode range shipped by the self-hosted font files. */
const LATIN_RANGE =
  "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD";

/** Arabic subset unicode range for the Arabic + Latin fonts. */
const ARABIC_RANGE =
  "U+0600-06FF, U+0750-077F, U+0870-0891, U+0897-08E1, U+08E3-08FF, U+200C-200E, U+2010-2011, U+204F, U+2E41, U+FB50-FDFF, U+FE70-FE74, U+FE76-FEFC, U+102E0-102FB, U+10E60-10E7E, U+10EC2-10EC7, U+10EC9-10EEE, U+10EF0-10EFF, U+1EE00-1EE03, U+1EE05-1EE1F, U+1EE21-1EE22, U+1EE24, U+1EE27, U+1EE29-1EE32, U+1EE34-1EE37, U+1EE39, U+1EE3B, U+1EE42, U+1EE47, U+1EE49, U+1EE4B, U+1EE4D-1EE4F, U+1EE51-1EE52, U+1EE54, U+1EE57, U+1EE59, U+1EE5B, U+1EE5D, U+1EE5F, U+1EE61-1EE62, U+1EE64, U+1EE67-1EE6A, U+1EE6C-1EE72, U+1EE74-1EE77, U+1EE79-1EE7C, U+1EE7E, U+1EE80-1EE89, U+1EE8B-1EE9B, U+1EEA1-1EEA3, U+1EEA5-1EEA9, U+1EEAB-1EEBB, U+1EEF0-1EEF1";

function variableLatin(id: string): readonly WidgetFontFile[] {
  return [
    {
      file: `/fonts/${id}-latin-400.woff2`,
      weight: "400 700",
      unicodeRange: LATIN_RANGE,
    },
  ];
}

function staticLatin(id: string, weights: string[]): readonly WidgetFontFile[] {
  return weights.map((weight) => ({
    file: `/fonts/${id}-latin-${weight}.woff2`,
    weight,
    unicodeRange: LATIN_RANGE,
  }));
}

function staticArabicAndLatin(
  id: string,
  weights: string[],
): readonly WidgetFontFile[] {
  return weights.flatMap((weight) => [
    {
      file: `/fonts/${id}-arabic-${weight}.woff2`,
      weight,
      unicodeRange: ARABIC_RANGE,
    },
    {
      file: `/fonts/${id}-latin-${weight}.woff2`,
      weight,
      unicodeRange: LATIN_RANGE,
    },
  ]);
}

function variableArabicAndLatin(id: string): readonly WidgetFontFile[] {
  return [
    {
      file: `/fonts/${id}-arabic-400.woff2`,
      weight: "400 700",
      unicodeRange: ARABIC_RANGE,
    },
    {
      file: `/fonts/${id}-latin-400.woff2`,
      weight: "400 700",
      unicodeRange: LATIN_RANGE,
    },
  ];
}

export const WIDGET_FONT_OPTIONS = [
  {
    value: "system",
    label: "System",
    group: "clean",
    stack: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
    files: [],
  },
  {
    value: "inter",
    label: "Inter",
    group: "clean",
    stack: "'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif",
    files: variableLatin("inter"),
  },
  {
    value: "roboto",
    label: "Roboto",
    group: "clean",
    stack: "'Roboto', system-ui, -apple-system, 'Segoe UI', sans-serif",
    files: variableLatin("roboto"),
  },
  {
    value: "open-sans",
    label: "Open Sans",
    group: "clean",
    stack: "'Open Sans', system-ui, -apple-system, 'Segoe UI', sans-serif",
    files: variableLatin("open-sans"),
  },
  {
    value: "lato",
    label: "Lato",
    group: "clean",
    stack: "'Lato', system-ui, -apple-system, 'Segoe UI', sans-serif",
    files: staticLatin("lato", ["400", "700"]),
  },
  {
    value: "dm-sans",
    label: "DM Sans",
    group: "clean",
    stack: "'DM Sans', system-ui, -apple-system, 'Segoe UI', sans-serif",
    files: variableLatin("dm-sans"),
  },
  {
    value: "manrope",
    label: "Manrope",
    group: "clean",
    stack: "'Manrope', system-ui, -apple-system, 'Segoe UI', sans-serif",
    files: variableLatin("manrope"),
  },
  {
    value: "nunito",
    label: "Nunito",
    group: "friendly",
    stack: "'Nunito', system-ui, -apple-system, 'Segoe UI', sans-serif",
    files: variableLatin("nunito"),
  },
  {
    value: "poppins",
    label: "Poppins",
    group: "friendly",
    stack: "'Poppins', system-ui, -apple-system, 'Segoe UI', sans-serif",
    files: staticLatin("poppins", ["400", "500", "600", "700"]),
  },
  {
    value: "montserrat",
    label: "Montserrat",
    group: "friendly",
    stack: "'Montserrat', system-ui, -apple-system, 'Segoe UI', sans-serif",
    files: variableLatin("montserrat"),
  },
  {
    value: "quicksand",
    label: "Quicksand",
    group: "friendly",
    stack: "'Quicksand', system-ui, -apple-system, 'Segoe UI', sans-serif",
    files: variableLatin("quicksand"),
  },
  {
    value: "rubik",
    label: "Rubik",
    group: "friendly",
    stack: "'Rubik', system-ui, -apple-system, 'Segoe UI', sans-serif",
    files: variableLatin("rubik"),
  },
  {
    value: "playfair-display",
    label: "Playfair Display",
    group: "elegant",
    stack: "'Playfair Display', Georgia, 'Times New Roman', serif",
    files: variableLatin("playfair-display"),
  },
  {
    value: "merriweather",
    label: "Merriweather",
    group: "elegant",
    stack: "'Merriweather', Georgia, 'Times New Roman', serif",
    files: variableLatin("merriweather"),
  },
  {
    value: "cairo",
    label: "Cairo",
    group: "arabic",
    stack: "'Cairo', 'Segoe UI', Tahoma, system-ui, sans-serif",
    files: variableArabicAndLatin("cairo"),
  },
  {
    value: "tajawal",
    label: "Tajawal",
    group: "arabic",
    stack: "'Tajawal', 'Segoe UI', Tahoma, system-ui, sans-serif",
    files: staticArabicAndLatin("tajawal", ["400", "500", "700"]),
  },
  {
    value: "noto-sans-arabic",
    label: "Noto Sans Arabic",
    group: "arabic",
    stack: "'Noto Sans Arabic', 'Segoe UI', Tahoma, system-ui, sans-serif",
    files: variableArabicAndLatin("noto-sans-arabic"),
  },
] as const satisfies readonly WidgetFontOptionConfig[];

export type WidgetFont = (typeof WIDGET_FONT_OPTIONS)[number]["value"];

export function isWidgetFont(value: unknown): value is WidgetFont {
  return WIDGET_FONT_OPTIONS.some((option) => option.value === value);
}

export function getWidgetFontOption(
  font: WidgetFont,
): (typeof WIDGET_FONT_OPTIONS)[number] {
  return (
    WIDGET_FONT_OPTIONS.find((option) => option.value === font) ??
    WIDGET_FONT_OPTIONS[0]
  );
}

export function fontStack(font: WidgetFont): string {
  return getWidgetFontOption(font).stack;
}

/** `@font-face` rules for one font only. System emits nothing. */
export function fontFaceCss(font: WidgetFont): string {
  const option = getWidgetFontOption(font);
  return option.files
    .map(
      ({ file, weight, unicodeRange }) =>
        `@font-face{font-family:'${option.label}';font-style:normal;font-weight:${weight};font-display:swap;src:url('${file}') format('woff2');${
          unicodeRange ? `unicode-range:${unicodeRange};` : ""
        }}`,
    )
    .join("\n");
}

/**
 * `@font-face` rules for every configured font, used by the dashboard picker
 * so each name can render in its own font. The browser still downloads a file
 * only when that face is actually used.
 */
export function allFontFaceCss(): string {
  return WIDGET_FONT_OPTIONS.map((option) => fontFaceCss(option.value))
    .filter(Boolean)
    .join("\n");
}

export function fontsInGroup(
  group: WidgetFontGroup,
): ReadonlyArray<(typeof WIDGET_FONT_OPTIONS)[number]> {
  return WIDGET_FONT_OPTIONS.filter((option) => option.group === group);
}
