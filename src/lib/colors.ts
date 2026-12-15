export const QUEST_PALETTE = [
  "#f59e0b",
  "#38bdf8",
  "#fb7185",
  "#a78bfa",
  "#f97316",
  "#34d399",
  "#f472b6",
  "#2dd4bf",
  "#facc15",
  "#818cf8",
];

export const TRADER_COLORS: Record<string, string> = {
  prapor: "#e07a3c",
  therapist: "#e15b64",
  fence: "#8c96a5",
  skier: "#5ca4ea",
  peacekeeper: "#38bdf8",
  mechanic: "#f59e0b",
  ragman: "#c084fc",
  jaeger: "#4ade80",
  lightkeeper: "#facc15",
  ref: "#f472b6",
  "btr-driver": "#fb923c",
};

export function getQuestColor(index: number): string {
  const safeIndex = ((index % QUEST_PALETTE.length) + QUEST_PALETTE.length) % QUEST_PALETTE.length;
  return QUEST_PALETTE[safeIndex];
}

export function getTraderColor(traderIdOrSlug?: string): string {
  if (!traderIdOrSlug) return "#9aa8b8";
  return TRADER_COLORS[traderIdOrSlug.toLowerCase()] ?? "#9aa8b8";
}
