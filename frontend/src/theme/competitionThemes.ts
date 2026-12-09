export interface CompetitionTheme {
  id: string;
  label: string;
  shortLabel: string;
  category: "league" | "tournament" | "default";
  mode: "dark" | "light";
  canvas: string;
  surface: string;
  surface2: string;
  border: string;
  accent: string;
  accentInk: string;
  accentSoft: string;
  accentBorder: string;
  secondary: string;
  ambientGlow: string;
  pitchBase: string;
  pitchStripe: string;
  pitchAccent?: string;
  headerBg?: string;
  heatmapStops: [string, string, string, string];
}

export const COMPETITION_THEMES: Record<string, CompetitionTheme> = {
  DEFAULT: {
    id: "DEFAULT",
    label: "PitchScope",
    shortLabel: "ALL",
    category: "default",
    mode: "dark",
    canvas: "#09090b",
    surface: "#111114",
    surface2: "#18181c",
    border: "rgba(255, 255, 255, 0.08)",
    accent: "#c6f432",
    accentInk: "#09090b",
    accentSoft: "rgba(198, 244, 50, 0.13)",
    accentBorder: "rgba(198, 244, 50, 0.35)",
    secondary: "#38bdf8",
    ambientGlow: "rgba(198, 244, 50, 0.06)",
    pitchBase: "#0e1114",
    pitchStripe: "rgba(255, 255, 255, 0.015)",
    heatmapStops: ["rgba(88,28,135,0.5)", "#e11d48", "#f97316", "#ebfa78"],
  },

  // --- TOP 5 EUROPEAN LEAGUES ---
  SB_2: {
    id: "SB_2",
    label: "Premier League",
    shortLabel: "EPL",
    category: "league",
    mode: "light",
    canvas: "#f5f3f7",
    surface: "#ffffff",
    surface2: "#f0eaf4",
    border: "rgba(55, 0, 60, 0.14)",
    accent: "#37003c",
    accentInk: "#ffffff",
    accentSoft: "rgba(55, 0, 60, 0.09)",
    accentBorder: "rgba(55, 0, 60, 0.32)",
    secondary: "#ff2882",
    ambientGlow: "rgba(55, 0, 60, 0.08)",
    pitchBase: "#28002c",
    pitchStripe: "rgba(255, 255, 255, 0.032)",
    pitchAccent: "#00ff85",
    headerBg: "#37003c",
    heatmapStops: ["rgba(88,28,135,0.55)", "#ff2882", "#04f5ff", "#00ff85"],
  },
  SB_11: {
    id: "SB_11",
    label: "La Liga",
    shortLabel: "LALIGA",
    category: "league",
    mode: "dark",
    canvas: "#120808",
    surface: "#1c1010",
    surface2: "#261616",
    border: "rgba(255, 120, 110, 0.14)",
    accent: "#ff4b44",
    accentInk: "#ffffff",
    accentSoft: "rgba(255, 75, 68, 0.16)",
    accentBorder: "rgba(255, 75, 68, 0.45)",
    secondary: "#ffb085",
    ambientGlow: "rgba(255, 75, 68, 0.16)",
    pitchBase: "#170d0d",
    pitchStripe: "rgba(255, 75, 68, 0.028)",
    heatmapStops: ["rgba(127,29,29,0.55)", "#ff4b44", "#fb923c", "#fef08a"],
  },
  SB_9: {
    id: "SB_9",
    label: "1. Bundesliga",
    shortLabel: "BUNDESLIGA",
    category: "league",
    mode: "dark",
    canvas: "#0f090a",
    surface: "#191012",
    surface2: "#231719",
    border: "rgba(255, 255, 255, 0.1)",
    accent: "#e30613",
    accentInk: "#ffffff",
    accentSoft: "rgba(227, 6, 19, 0.17)",
    accentBorder: "rgba(227, 6, 19, 0.48)",
    secondary: "#f4f4f5",
    ambientGlow: "rgba(227, 6, 19, 0.16)",
    pitchBase: "#140e0f",
    pitchStripe: "rgba(255, 255, 255, 0.018)",
    heatmapStops: ["rgba(120,10,20,0.55)", "#e30613", "#f97316", "#fde047"],
  },
  SB_12: {
    id: "SB_12",
    label: "Serie A",
    shortLabel: "SERIE A",
    category: "league",
    mode: "dark",
    canvas: "#070c15",
    surface: "#0e1726",
    surface2: "#142238",
    border: "rgba(56, 189, 248, 0.15)",
    accent: "#00a8ff",
    accentInk: "#050b14",
    accentSoft: "rgba(0, 168, 255, 0.15)",
    accentBorder: "rgba(0, 168, 255, 0.42)",
    secondary: "#7dd3fc",
    ambientGlow: "rgba(0, 143, 215, 0.18)",
    pitchBase: "#0a1320",
    pitchStripe: "rgba(56, 189, 248, 0.025)",
    heatmapStops: ["rgba(12,74,110,0.55)", "#0284c7", "#38bdf8", "#e0f2fe"],
  },
  SB_7: {
    id: "SB_7",
    label: "Ligue 1",
    shortLabel: "LIGUE 1",
    category: "league",
    mode: "dark",
    canvas: "#070c18",
    surface: "#0f182e",
    surface2: "#162342",
    border: "rgba(147, 197, 253, 0.14)",
    accent: "#d4ff00",
    accentInk: "#070c18",
    accentSoft: "rgba(212, 255, 0, 0.14)",
    accentBorder: "rgba(212, 255, 0, 0.4)",
    secondary: "#60a5fa",
    ambientGlow: "rgba(37, 99, 235, 0.2)",
    pitchBase: "#0b1324",
    pitchStripe: "rgba(96, 165, 250, 0.025)",
    heatmapStops: ["rgba(30,58,138,0.55)", "#2563eb", "#84cc16", "#d4ff00"],
  },

  // --- MAJOR INTERNATIONAL TOURNAMENTS ---
  SB_55: {
    id: "SB_55",
    label: "UEFA Euro",
    shortLabel: "EURO",
    category: "tournament",
    mode: "dark",
    canvas: "#080d1c",
    surface: "#101a35",
    surface2: "#17254a",
    border: "rgba(250, 204, 21, 0.16)",
    accent: "#facc15",
    accentInk: "#080d1c",
    accentSoft: "rgba(250, 204, 21, 0.15)",
    accentBorder: "rgba(250, 204, 21, 0.42)",
    secondary: "#38bdf8",
    ambientGlow: "rgba(29, 78, 216, 0.22)",
    pitchBase: "#0c1428",
    pitchStripe: "rgba(250, 204, 21, 0.02)",
    heatmapStops: ["rgba(30,64,175,0.55)", "#2563eb", "#eab308", "#fef08a"],
  },
  SB_43: {
    id: "SB_43",
    label: "FIFA World Cup",
    shortLabel: "WORLD CUP",
    category: "tournament",
    mode: "dark",
    canvas: "#14070d",
    surface: "#220d17",
    surface2: "#2e1220",
    border: "rgba(232, 196, 104, 0.18)",
    accent: "#e8c468",
    accentInk: "#14070d",
    accentSoft: "rgba(232, 196, 104, 0.16)",
    accentBorder: "rgba(232, 196, 104, 0.45)",
    secondary: "#f43f5e",
    ambientGlow: "rgba(138, 21, 56, 0.28)",
    pitchBase: "#1a0a12",
    pitchStripe: "rgba(232, 196, 104, 0.024)",
    heatmapStops: ["rgba(138,21,56,0.6)", "#be123c", "#d97706", "#f5d78e"],
  },
  SB_223: {
    id: "SB_223",
    label: "Copa América 2024",
    shortLabel: "COPA AMÉRICA",
    category: "tournament",
    mode: "dark",
    canvas: "#080d1b",
    surface: "#111a33",
    surface2: "#192647",
    border: "rgba(255, 184, 0, 0.17)",
    accent: "#ffb800",
    accentInk: "#080d1b",
    accentSoft: "rgba(255, 184, 0, 0.15)",
    accentBorder: "rgba(255, 184, 0, 0.45)",
    secondary: "#ef4444",
    ambientGlow: "rgba(239, 68, 68, 0.16)",
    pitchBase: "#0d152a",
    pitchStripe: "rgba(255, 184, 0, 0.022)",
    heatmapStops: ["rgba(30,58,138,0.55)", "#ef4444", "#f97316", "#ffb800"],
  },
  SB_16: {
    id: "SB_16",
    label: "UEFA Champions League",
    shortLabel: "UCL",
    category: "tournament",
    mode: "dark",
    canvas: "#070a19",
    surface: "#0f1530",
    surface2: "#161f45",
    border: "rgba(96, 165, 250, 0.16)",
    accent: "#60a5fa",
    accentInk: "#070a19",
    accentSoft: "rgba(96, 165, 250, 0.16)",
    accentBorder: "rgba(96, 165, 250, 0.42)",
    secondary: "#e0f2fe",
    ambientGlow: "rgba(59, 130, 246, 0.2)",
    pitchBase: "#0b1026",
    pitchStripe: "rgba(147, 197, 253, 0.025)",
    heatmapStops: ["rgba(30,27,75,0.6)", "#2563eb", "#38bdf8", "#e0f2fe"],
  },

  // --- ADDITIONAL INTERNATIONAL TOURNAMENTS ---
  SB_1267: {
    id: "SB_1267",
    label: "African Cup of Nations",
    shortLabel: "AFCON",
    category: "tournament",
    mode: "dark",
    canvas: "#06110b",
    surface: "#0c1f15",
    surface2: "#132e20",
    border: "rgba(34, 197, 94, 0.18)",
    accent: "#22c55e",
    accentInk: "#05110a",
    accentSoft: "rgba(34, 197, 94, 0.15)",
    accentBorder: "rgba(34, 197, 94, 0.44)",
    secondary: "#facc15",
    ambientGlow: "rgba(22, 163, 74, 0.2)",
    pitchBase: "#091810",
    pitchStripe: "rgba(250, 204, 21, 0.024)",
    heatmapStops: ["rgba(20,83,45,0.6)", "#16a34a", "#eab308", "#fef08a"],
  },
  SB_72: {
    id: "SB_72",
    label: "FIFA Women's World Cup",
    shortLabel: "WOMEN'S WC",
    category: "tournament",
    mode: "dark",
    canvas: "#061217",
    surface: "#0c2029",
    surface2: "#132f3b",
    border: "rgba(45, 212, 191, 0.17)",
    accent: "#2dd4bf",
    accentInk: "#041217",
    accentSoft: "rgba(45, 212, 191, 0.15)",
    accentBorder: "rgba(45, 212, 191, 0.42)",
    secondary: "#fb7185",
    ambientGlow: "rgba(20, 184, 166, 0.2)",
    pitchBase: "#081921",
    pitchStripe: "rgba(45, 212, 191, 0.026)",
    heatmapStops: ["rgba(17,94,89,0.6)", "#14b8a6", "#f43f5e", "#fde047"],
  },
  SB_53: {
    id: "SB_53",
    label: "UEFA Women's Euro",
    shortLabel: "WOMEN'S EURO",
    category: "tournament",
    mode: "dark",
    canvas: "#0a0918",
    surface: "#14122b",
    surface2: "#1e1a3d",
    border: "rgba(244, 114, 182, 0.18)",
    accent: "#f472b6",
    accentInk: "#0a0918",
    accentSoft: "rgba(244, 114, 182, 0.16)",
    accentBorder: "rgba(244, 114, 182, 0.44)",
    secondary: "#38bdf8",
    ambientGlow: "rgba(236, 72, 153, 0.2)",
    pitchBase: "#100e24",
    pitchStripe: "rgba(244, 114, 182, 0.024)",
    heatmapStops: ["rgba(88,28,135,0.6)", "#ec4899", "#38bdf8", "#fef08a"],
  },

  // --- ADDITIONAL GLOBAL & WOMEN'S LEAGUES ---
  SB_44: {
    id: "SB_44",
    label: "Major League Soccer",
    shortLabel: "MLS",
    category: "league",
    mode: "dark",
    canvas: "#0c0a0d",
    surface: "#17131a",
    surface2: "#221c26",
    border: "rgba(239, 68, 68, 0.16)",
    accent: "#ef4444",
    accentInk: "#ffffff",
    accentSoft: "rgba(239, 68, 68, 0.16)",
    accentBorder: "rgba(239, 68, 68, 0.44)",
    secondary: "#f4f4f5",
    ambientGlow: "rgba(220, 38, 38, 0.18)",
    pitchBase: "#130f15",
    pitchStripe: "rgba(255, 255, 255, 0.02)",
    heatmapStops: ["rgba(127,29,29,0.6)", "#ef4444", "#f97316", "#fef08a"],
  },
  SB_1238: {
    id: "SB_1238",
    label: "Indian Super League",
    shortLabel: "ISL",
    category: "league",
    mode: "dark",
    canvas: "#070b16",
    surface: "#0f172b",
    surface2: "#162240",
    border: "rgba(251, 146, 60, 0.18)",
    accent: "#fb923c",
    accentInk: "#070b16",
    accentSoft: "rgba(251, 146, 60, 0.16)",
    accentBorder: "rgba(251, 146, 60, 0.45)",
    secondary: "#38bdf8",
    ambientGlow: "rgba(249, 115, 22, 0.18)",
    pitchBase: "#0b1224",
    pitchStripe: "rgba(251, 146, 60, 0.024)",
    heatmapStops: ["rgba(30,58,138,0.55)", "#3b82f6", "#fb923c", "#fef08a"],
  },
  SB_37: {
    id: "SB_37",
    label: "FA Women's Super League",
    shortLabel: "WSL",
    category: "league",
    mode: "dark",
    canvas: "#120814",
    surface: "#1f0f22",
    surface2: "#2c1630",
    border: "rgba(251, 113, 133, 0.17)",
    accent: "#fb7185",
    accentInk: "#120814",
    accentSoft: "rgba(251, 113, 133, 0.16)",
    accentBorder: "rgba(251, 113, 133, 0.44)",
    secondary: "#c084fc",
    ambientGlow: "rgba(225, 29, 72, 0.18)",
    pitchBase: "#190c1c",
    pitchStripe: "rgba(251, 113, 133, 0.024)",
    heatmapStops: ["rgba(88,28,135,0.6)", "#e11d48", "#fb7185", "#fde047"],
  },
  SB_182: {
    id: "SB_182",
    label: "Liga F",
    shortLabel: "LIGA F",
    category: "league",
    mode: "dark",
    canvas: "#080b18",
    surface: "#11172e",
    surface2: "#192242",
    border: "rgba(232, 121, 249, 0.18)",
    accent: "#e879f9",
    accentInk: "#080b18",
    accentSoft: "rgba(232, 121, 249, 0.16)",
    accentBorder: "rgba(232, 121, 249, 0.44)",
    secondary: "#38bdf8",
    ambientGlow: "rgba(192, 38, 211, 0.18)",
    pitchBase: "#0d1326",
    pitchStripe: "rgba(232, 121, 249, 0.024)",
    heatmapStops: ["rgba(74,4,78,0.6)", "#c026d3", "#e879f9", "#fef08a"],
  },
  SB_49: {
    id: "SB_49",
    label: "NWSL",
    shortLabel: "NWSL",
    category: "league",
    mode: "dark",
    canvas: "#070c17",
    surface: "#0f182c",
    surface2: "#172440",
    border: "rgba(248, 113, 113, 0.17)",
    accent: "#f87171",
    accentInk: "#070c17",
    accentSoft: "rgba(248, 113, 113, 0.16)",
    accentBorder: "rgba(248, 113, 113, 0.44)",
    secondary: "#60a5fa",
    ambientGlow: "rgba(239, 68, 68, 0.16)",
    pitchBase: "#0b1324",
    pitchStripe: "rgba(96, 165, 250, 0.024)",
    heatmapStops: ["rgba(30,58,138,0.6)", "#3b82f6", "#f87171", "#fde047"],
  },
  SB_135: {
    id: "SB_135",
    label: "Frauen-Bundesliga",
    shortLabel: "FRAUEN-BL",
    category: "league",
    mode: "dark",
    canvas: "#10090b",
    surface: "#1c1014",
    surface2: "#28171d",
    border: "rgba(251, 191, 36, 0.17)",
    accent: "#f43f5e",
    accentInk: "#ffffff",
    accentSoft: "rgba(244, 63, 94, 0.16)",
    accentBorder: "rgba(244, 63, 94, 0.45)",
    secondary: "#fbbf24",
    ambientGlow: "rgba(244, 63, 94, 0.18)",
    pitchBase: "#160d10",
    pitchStripe: "rgba(251, 191, 36, 0.022)",
    heatmapStops: ["rgba(136,19,55,0.6)", "#e11d48", "#f59e0b", "#fef08a"],
  },
};

// Map Understat codes & competition names seamlessly to the exact same broadcast themes
const ALIAS_MAP: Record<string, string> = {
  EPL: "SB_2",
  LA_LIGA: "SB_11",
  BUNDESLIGA: "SB_9",
  SERIE_A: "SB_12",
  LIGUE_1: "SB_7",
  EURO_2024: "SB_55",
  WC_2022: "SB_43",
  COPA_2024: "SB_223",
  UCL: "SB_16",
};

export function resolveCompetitionTheme(
  competitionCode?: string | null,
  competitionName?: string | null
): CompetitionTheme {
  if (competitionCode) {
    const upper = competitionCode.toUpperCase();
    if (COMPETITION_THEMES[upper]) return COMPETITION_THEMES[upper];
    if (ALIAS_MAP[upper] && COMPETITION_THEMES[ALIAS_MAP[upper]]) {
      return COMPETITION_THEMES[ALIAS_MAP[upper]];
    }
  }
  const lower = (competitionName || "").toLowerCase();
  if (lower.includes("women's super league")) return COMPETITION_THEMES.SB_37;
  if (lower.includes("women's world cup")) return COMPETITION_THEMES.SB_72;
  if (lower.includes("women's euro")) return COMPETITION_THEMES.SB_53;
  if (lower.includes("frauen")) return COMPETITION_THEMES.SB_135;
  if (lower.includes("liga f")) return COMPETITION_THEMES.SB_182;
  if (lower.includes("nwsl")) return COMPETITION_THEMES.SB_49;
  if (lower.includes("major league soccer")) return COMPETITION_THEMES.SB_44;
  if (lower.includes("indian super")) return COMPETITION_THEMES.SB_1238;
  if (lower.includes("african cup")) return COMPETITION_THEMES.SB_1267;
  if (lower.includes("premier league")) return COMPETITION_THEMES.SB_2;
  if (lower.includes("la liga")) return COMPETITION_THEMES.SB_11;
  if (lower.includes("bundesliga")) return COMPETITION_THEMES.SB_9;
  if (lower.includes("serie a")) return COMPETITION_THEMES.SB_12;
  if (lower.includes("ligue 1")) return COMPETITION_THEMES.SB_7;
  if (lower.includes("euro")) return COMPETITION_THEMES.SB_55;
  if (lower.includes("world cup")) return COMPETITION_THEMES.SB_43;
  if (lower.includes("copa")) return COMPETITION_THEMES.SB_223;
  if (lower.includes("champions league")) return COMPETITION_THEMES.SB_16;
  return COMPETITION_THEMES.DEFAULT;
}

export function applyCompetitionThemeToRoot(theme: CompetitionTheme): void {
  const root = document.documentElement;
  root.dataset.themeMode = theme.mode;
  root.dataset.themeId = theme.id;
  root.style.setProperty("--theme-canvas", theme.canvas);
  root.style.setProperty("--theme-surface", theme.surface);
  root.style.setProperty("--theme-surface-2", theme.surface2);
  root.style.setProperty("--theme-border", theme.border);
  root.style.setProperty("--theme-accent", theme.accent);
  root.style.setProperty("--theme-accent-ink", theme.accentInk);
  root.style.setProperty("--theme-accent-soft", theme.accentSoft);
  root.style.setProperty("--theme-accent-border", theme.accentBorder);
  root.style.setProperty("--theme-secondary", theme.secondary);
  root.style.setProperty("--theme-ambient", theme.ambientGlow);
  root.style.setProperty("--theme-pitch-base", theme.pitchBase);
  root.style.setProperty("--theme-pitch-stripe", theme.pitchStripe);
  root.style.setProperty("--theme-pitch-accent", theme.pitchAccent ?? theme.accent);
  root.style.setProperty("--theme-header-bg", theme.headerBg ?? theme.canvas);
}

export const COMPETITION_ORDER = [
  "SB_2",    // Premier League
  "SB_11",   // La Liga
  "SB_9",    // 1. Bundesliga
  "SB_12",   // Serie A
  "SB_7",    // Ligue 1
  "SB_16",   // UEFA Champions League
  "SB_55",   // UEFA Euro
  "SB_43",   // FIFA World Cup
  "SB_223",  // Copa América
  "SB_1267", // AFCON
  "SB_72",   // FIFA Women's World Cup
  "SB_53",   // UEFA Women's Euro
  "SB_44",   // MLS
  "SB_1238", // Indian Super League
  "SB_37",   // FA Women's Super League
  "SB_182",  // Liga F
  "SB_49",   // NWSL
  "SB_135",  // Frauen-Bundesliga
];
