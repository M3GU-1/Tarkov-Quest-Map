import type { TarkovTask } from "../types/tarkov";

const CHOSEONG_LIST = [
  "ㄱ",
  "ㄲ",
  "ㄴ",
  "ㄷ",
  "ㄸ",
  "ㄹ",
  "ㅁ",
  "ㅂ",
  "ㅃ",
  "ㅅ",
  "ㅆ",
  "ㅇ",
  "ㅈ",
  "ㅉ",
  "ㅊ",
  "ㅋ",
  "ㅌ",
  "ㅍ",
  "ㅎ",
];

const CHOSEONG_ONLY_RE = /^[ㄱ-ㅎ\s]+$/;

export function extractChoseong(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0xac00 && code <= 0xd7a3) {
      const idx = Math.floor((code - 0xac00) / 588);
      out += CHOSEONG_LIST[idx] ?? "";
    } else if (code >= 0x3131 && code <= 0x314e) {
      out += text[i];
    } else {
      out += text[i].toLowerCase();
    }
  }
  return out;
}

export function matchesKoreanQuery(
  rawQuery: string,
  fields: (string | undefined | null)[],
): boolean {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return true;
  const compactQuery = query.replace(/\s+/g, "");
  const isChoseongQuery = compactQuery.length > 0 && CHOSEONG_ONLY_RE.test(query);

  for (const field of fields) {
    if (!field) continue;
    const low = field.toLowerCase();
    if (low.includes(query)) return true;
    if (compactQuery && low.replace(/\s+/g, "").includes(compactQuery)) return true;
    if (isChoseongQuery) {
      const cho = extractChoseong(field);
      if (cho.includes(query) || cho.replace(/\s+/g, "").includes(compactQuery)) {
        return true;
      }
    }
  }
  return false;
}

export interface SearchTasksOptions {
  traderId?: string;
  mapKey?: string;
  limit?: number;
}

export function searchTasks(
  tasks: TarkovTask[],
  rawQuery: string,
  options: SearchTasksOptions = {},
): TarkovTask[] {
  const { traderId, mapKey, limit = 40 } = options;
  const query = rawQuery.trim().toLowerCase();
  const compactQuery = query.replace(/\s+/g, "");
  const isChoseongQuery = compactQuery.length > 0 && CHOSEONG_ONLY_RE.test(query);

  const scored: { task: TarkovTask; score: number }[] = [];

  for (const task of tasks) {
    if (traderId && task.traderId !== traderId) continue;
    if (mapKey && !task.maps.includes(mapKey)) continue;

    if (!query) {
      scored.push({
        task,
        score: (task.hasExactCoordinates ? 20 : 0) - task.minPlayerLevel * 0.1,
      });
      continue;
    }

    const koLower = task.nameKo.toLowerCase();
    const enLower = task.nameEn.toLowerCase();
    const traderKo = task.traderNameKo.toLowerCase();
    const traderEn = task.traderNameEn.toLowerCase();

    let score = 0;

    if (koLower === query || enLower === query) {
      score = 1000;
    } else if (koLower.startsWith(query) || enLower.startsWith(query)) {
      score = 700;
    } else if (koLower.includes(query) || enLower.includes(query)) {
      score = 450;
    } else if (
      koLower.replace(/\s+/g, "").includes(compactQuery) ||
      enLower.replace(/\s+/g, "").includes(compactQuery)
    ) {
      score = 380;
    } else if (isChoseongQuery) {
      const cho = extractChoseong(task.nameKo);
      const choCompact = cho.replace(/\s+/g, "");
      if (cho.startsWith(query) || choCompact.startsWith(compactQuery)) {
        score = 500;
      } else if (cho.includes(query) || choCompact.includes(compactQuery)) {
        score = 320;
      }
    }

    if (score === 0) {
      if (traderKo.includes(query) || traderEn.includes(query)) {
        score = 160;
      } else {
        const objMatch = task.objectives.some(
          (o) =>
            o.descriptionKo.toLowerCase().includes(query) ||
            o.descriptionEn.toLowerCase().includes(query),
        );
        if (objMatch) {
          score = 120;
        }
      }
    }

    if (score > 0) {
      if (task.hasExactCoordinates) score += 25;
      scored.push({ task, score });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.task.minPlayerLevel !== b.task.minPlayerLevel) {
      return a.task.minPlayerLevel - b.task.minPlayerLevel;
    }
    return a.task.nameEn.localeCompare(b.task.nameEn);
  });

  return scored.slice(0, limit).map((item) => item.task);
}
