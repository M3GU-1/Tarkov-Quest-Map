import type {
  QuestLogEvent,
  QuestLogEventKind,
  QuestLogModeFilter,
  QuestLogScanResult,
  TarkovTask,
} from "../types/tarkov";
import { detectGameModeFromApplicationText } from "./eftLogInsights";

const HEX24_RE = /^[0-9a-f]{24}$/;
const GOT_NOTIF_MARKER = "|push-notifications|Got notification |";

export function detectGameModeFromBackendText(
  content: string,
): "pve" | "pvp" | "unknown" {
  let pveCount = 0;
  let pvpCount = 0;

  let idx = 0;
  while (true) {
    const found = content.indexOf("gw-pve.escapefromtarkov.com", idx);
    if (found === -1) break;
    pveCount += 1;
    idx = found + 27;
  }

  idx = 0;
  while (true) {
    const found = content.indexOf("gw-pvp.escapefromtarkov.com", idx);
    if (found === -1) break;
    pvpCount += 1;
    idx = found + 27;
  }

  if (pveCount > 0 && pveCount >= pvpCount) return "pve";
  if (pvpCount > 0) return "pvp";
  return "unknown";
}

function advanceJsonDepth(
  line: string,
  state: { depth: number; inString: boolean; escaped: boolean },
): void {
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (state.escaped) {
      state.escaped = false;
      continue;
    }
    if (ch === "\\" && state.inString) {
      state.escaped = true;
      continue;
    }
    if (ch === '"') {
      state.inString = !state.inString;
      continue;
    }
    if (!state.inString) {
      if (ch === "{") state.depth += 1;
      else if (ch === "}") state.depth -= 1;
    }
  }
}

function classifyQuestNotification(
  msgType: number,
  suffix: string,
): QuestLogEventKind | null {
  if (msgType === 12 || suffix.startsWith("successMessageText")) {
    return "completed";
  }
  if (msgType === 11 || suffix.includes("failMessageText")) {
    return "failed";
  }
  if (
    msgType === 10 ||
    suffix === "description" ||
    suffix.includes("startedMessageText")
  ) {
    return "started";
  }
  return null;
}

export function parsePushNotificationsText(
  content: string,
  gameMode: string,
  sourceFile: string,
): QuestLogEvent[] {
  const lines = content.split(/\r?\n/);
  const events: QuestLogEvent[] = [];

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const markerIdx = line.indexOf(GOT_NOTIF_MARKER);
    if (markerIdx === -1) {
      i += 1;
      continue;
    }

    const pipeIdx = line.indexOf("|");
    const logTimestamp = pipeIdx > 0 ? line.slice(0, pipeIdx).trim() : "";
    const trailing = line.slice(markerIdx + GOT_NOTIF_MARKER.length).trim();

    let j = i + 1;
    let firstJsonLine: string | null = null;
    if (trailing.startsWith("{")) {
      firstJsonLine = trailing;
      j = i + 1;
    } else if (j < lines.length && lines[j].trimStart().startsWith("{")) {
      firstJsonLine = lines[j];
      j = i + 2;
    } else {
      i += 1;
      continue;
    }

    const state = { depth: 0, inString: false, escaped: false };
    advanceJsonDepth(firstJsonLine, state);
    const jsonLines = [firstJsonLine];

    while (j < lines.length && state.depth > 0) {
      jsonLines.push(lines[j]);
      advanceJsonDepth(lines[j], state);
      j += 1;
    }

    if (state.depth === 0) {
      try {
        const parsed = JSON.parse(jsonLines.join("\n")) as {
          type?: unknown;
          message?: {
            type?: unknown;
            dt?: unknown;
            templateId?: unknown;
          };
        };

        if (
          parsed &&
          parsed.type === "new_message" &&
          parsed.message &&
          typeof parsed.message === "object"
        ) {
          const msgType = parsed.message.type;
          const tpl = parsed.message.templateId;
          if (
            typeof msgType === "number" &&
            (msgType === 10 || msgType === 11 || msgType === 12) &&
            typeof tpl === "string"
          ) {
            const trimmedTpl = tpl.trim();
            const spaceMatch = /^([^\s]+)(?:\s+(.*))?$/.exec(trimmedTpl);
            if (spaceMatch && HEX24_RE.test(spaceMatch[1])) {
              const taskId = spaceMatch[1];
              const suffix = (spaceMatch[2] || "").trim();
              const kind = classifyQuestNotification(msgType, suffix);
              if (kind) {
                const dt =
                  typeof parsed.message.dt === "number" &&
                  Number.isFinite(parsed.message.dt)
                    ? Math.floor(parsed.message.dt)
                    : 0;
                events.push({
                  taskId,
                  kind,
                  dt,
                  logTimestamp,
                  gameMode,
                  sourceFile,
                  templateId: trimmedTpl,
                });
              }
            }
          }
        }
      } catch {
        // Ignore malformed partial JSON block
      }
    }

    i = j;
  }

  return events;
}

export function replayQuestEvents(events: QuestLogEvent[]): {
  sortedEvents: QuestLogEvent[];
  startedTaskIds: string[];
  completedTaskIds: string[];
  failedTaskIds: string[];
  latestEventAt: string | null;
} {
  const sortedEvents = [...events].sort((a, b) => {
    if (a.dt !== b.dt) return a.dt - b.dt;
    const tsCmp = a.logTimestamp.localeCompare(b.logTimestamp);
    if (tsCmp !== 0) return tsCmp;
    return a.sourceFile.localeCompare(b.sourceFile);
  });

  const finalState = new Map<string, QuestLogEventKind>();
  for (const ev of sortedEvents) {
    finalState.set(ev.taskId, ev.kind);
  }

  const startedTaskIds: string[] = [];
  const completedTaskIds: string[] = [];
  const failedTaskIds: string[] = [];

  for (const [tid, kind] of finalState.entries()) {
    if (kind === "completed") completedTaskIds.push(tid);
    else if (kind === "started") startedTaskIds.push(tid);
    else if (kind === "failed") failedTaskIds.push(tid);
  }

  const latest =
    sortedEvents.length > 0
      ? sortedEvents[sortedEvents.length - 1].logTimestamp || null
      : null;

  return {
    sortedEvents,
    startedTaskIds,
    completedTaskIds,
    failedTaskIds,
    latestEventAt: latest,
  };
}

function getRelativeDirKey(file: File): string {
  const rel = file.webkitRelativePath || file.name;
  const slashIdx = rel.lastIndexOf("/");
  return slashIdx >= 0 ? rel.slice(0, slashIdx) : "__root__";
}

export async function parseUploadedLogFiles(
  files: File[],
  modeFilter: QuestLogModeFilter = "all",
): Promise<QuestLogScanResult> {
  const dirModeMap = new Map<string, "pve" | "pvp" | "unknown">();
  const pushFiles: { file: File; dirKey: string; label: string }[] = [];
  const backendFiles: { file: File; dirKey: string }[] = [];
  const appFiles: { file: File; dirKey: string }[] = [];

  for (const file of files) {
    const lowerName = file.name.toLowerCase();
    if (!lowerName.endsWith(".log")) continue;
    const dirKey = getRelativeDirKey(file);
    const label = file.webkitRelativePath || file.name;

    if (lowerName.includes("push-notifications")) {
      pushFiles.push({ file, dirKey, label });
    } else if (lowerName.includes("backend_")) {
      backendFiles.push({ file, dirKey });
    } else if (lowerName.includes("application")) {
      appFiles.push({ file, dirKey });
    }
  }

  for (const af of appFiles) {
    if (dirModeMap.has(af.dirKey)) continue;
    const text = await af.file.text();
    const detected = detectGameModeFromApplicationText(text);
    if (detected !== "unknown") {
      dirModeMap.set(af.dirKey, detected);
    }
  }

  const dirCounts = new Map<string, { pve: number; pvp: number }>();
  for (const bf of backendFiles) {
    if (dirModeMap.has(bf.dirKey)) continue;
    const text = await bf.file.text();
    const detected = detectGameModeFromBackendText(text);
    const acc = dirCounts.get(bf.dirKey) ?? { pve: 0, pvp: 0 };
    if (detected === "pve") acc.pve += 1;
    else if (detected === "pvp") acc.pvp += 1;
    dirCounts.set(bf.dirKey, acc);
  }

  for (const [dirKey, counts] of dirCounts.entries()) {
    if (dirModeMap.has(dirKey)) continue;
    if (counts.pve > 0 && counts.pve >= counts.pvp) {
      dirModeMap.set(dirKey, "pve");
    } else if (counts.pvp > 0) {
      dirModeMap.set(dirKey, "pvp");
    } else {
      dirModeMap.set(dirKey, "unknown");
    }
  }

  const allEvents: QuestLogEvent[] = [];
  const sessions = new Set<string>();
  const detectedModes = new Set<string>();
  let filesScanned = 0;

  for (const pf of pushFiles) {
    const gameMode = dirModeMap.get(pf.dirKey) ?? "unknown";
    if (modeFilter !== "all" && gameMode !== modeFilter) {
      continue;
    }
    sessions.add(pf.dirKey);
    detectedModes.add(gameMode);
    filesScanned += 1;
    const text = await pf.file.text();
    const parsed = parsePushNotificationsText(text, gameMode, pf.label);
    allEvents.push(...parsed);
  }

  const replayed = replayQuestEvents(allEvents);

  return {
    resolvedPath: `선택한 파일 (${filesScanned}개 push-notifications 로그)`,
    sessionsScanned: sessions.size,
    filesScanned,
    totalEvents: replayed.sortedEvents.length,
    startedTaskIds: replayed.startedTaskIds,
    completedTaskIds: replayed.completedTaskIds,
    failedTaskIds: replayed.failedTaskIds,
    events: replayed.sortedEvents,
    detectedModes: Array.from(detectedModes),
    latestEventAt: replayed.latestEventAt,
  };
}

export interface QuestLogDatasetSummary {
  knownCompletedIds: string[];
  knownActiveIds: string[];
  knownFailedIds: string[];
  knownEvents: QuestLogEvent[];
  ignoredUnknownCount: number;
}

export function summarizeScanAgainstDataset(
  scan: QuestLogScanResult,
  tasksById: Record<string, TarkovTask>,
): QuestLogDatasetSummary {
  const knownCompletedIds = scan.completedTaskIds.filter((id) =>
    Boolean(tasksById[id]),
  );
  const completedSet = new Set(knownCompletedIds);
  const knownActiveIds = scan.startedTaskIds.filter(
    (id) => Boolean(tasksById[id]) && !completedSet.has(id),
  );
  const knownFailedIds = scan.failedTaskIds.filter(
    (id) => Boolean(tasksById[id]) && !completedSet.has(id),
  );

  const knownEvents = scan.events.filter((ev) => Boolean(tasksById[ev.taskId]));
  const knownUniqueTasks = new Set(knownEvents.map((e) => e.taskId));
  const totalUniqueTasks = new Set([
    ...scan.completedTaskIds,
    ...scan.startedTaskIds,
    ...scan.failedTaskIds,
  ]);

  return {
    knownCompletedIds,
    knownActiveIds,
    knownFailedIds,
    knownEvents,
    ignoredUnknownCount: totalUniqueTasks.size - knownUniqueTasks.size,
  };
}
