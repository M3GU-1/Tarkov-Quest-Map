import type {
  EftLogInsightsResult,
  FleaRatingEvent,
  MailExpiryAttachment,
  MailExpiryCategory,
  MailExpiryItem,
  QuestLogModeFilter,
  RaidHistoryEntry,
} from "../types/tarkov";
import { detectGameModeFromBackendText } from "./questLogParser";

const HEX24_RE = /^[0-9a-f]{24}$/;
const GOT_NOTIF_MARKER = "|push-notifications|Got notification |";

export const RUB_TPL = "5449016a4bdc2d6f028b456f";
export const USD_TPL = "5696686a4bdc2da3298b456a";
export const EUR_TPL = "569668774bdc2da2298b4568";

export function normalizeEftMapKey(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let s = raw.trim().toLowerCase();
  const slashIdx = Math.max(s.lastIndexOf("/"), s.lastIndexOf("\\"));
  if (slashIdx >= 0) {
    s = s.slice(slashIdx + 1);
  }
  if (s.endsWith(".scenespreset.asset")) {
    s = s.slice(0, -".scenespreset.asset".length);
  }
  if (s.endsWith(".bundle")) {
    s = s.slice(0, -".bundle".length);
  }
  if (s.endsWith("_preset")) {
    s = s.slice(0, -"_preset".length);
  }
  const clean = s.trim();
  switch (clean) {
    case "factory4_day":
    case "factory4_night":
    case "factory_day":
    case "factory_night":
    case "factory":
      return "factory";
    case "bigmap":
    case "customs":
      return "customs";
    case "woods":
      return "woods";
    case "lighthouse":
      return "lighthouse";
    case "shoreline":
      return "shoreline";
    case "rezervbase":
    case "rezerv_base":
    case "reserve":
    case "reserve_base":
    case "rezerv":
      return "reserve";
    case "interchange":
    case "shopping_mall":
      return "interchange";
    case "tarkovstreets":
    case "streets":
    case "city":
    case "streets-of-tarkov":
      return "streets-of-tarkov";
    case "laboratory":
    case "lab":
    case "labs":
    case "the-lab":
      return "the-lab";
    case "sandbox":
    case "sandbox_high":
    case "sandbox_start":
    case "sandbox_sl":
    case "ground-zero":
    case "groundzero":
      return "ground-zero";
    case "terminal":
      return "terminal";
    case "labyrinth":
    case "the-labyrinth":
      return "the-labyrinth";
    case "icebreaker":
      return "icebreaker";
    default:
      return null;
  }
}

export function parseServerRegion(sid: string): {
  serverHost: string | null;
  serverRegion: string | null;
} {
  const trimmed = sid.trim();
  if (!trimmed) return { serverHost: null, serverRegion: null };
  const host = trimmed.split("_")[0]?.trim() ?? "";
  if (!host) return { serverHost: null, serverRegion: null };
  const lower = host.toLowerCase();
  let region = host;
  if (lower.startsWith("jp-tk")) region = "JP Tokyo";
  else if (lower.startsWith("jp-")) region = "JP";
  else if (lower.startsWith("kr-")) region = "KR Seoul";
  else if (lower.startsWith("sg-")) region = "SG Singapore";
  else if (lower.startsWith("hk-")) region = "HK Hong Kong";
  else if (lower.startsWith("us-")) region = "US";
  else if (lower.startsWith("eu-")) region = "EU";
  else if (lower.startsWith("ru-")) region = "RU";
  else if (lower.startsWith("au-")) region = "AU";
  else {
    const prefix = lower.split("-")[0] ?? "";
    if (prefix && prefix.length <= 4) {
      region = prefix.toUpperCase();
    }
  }
  return { serverHost: host, serverRegion: region };
}

export function detectGameModeFromApplicationText(
  content: string,
): "pve" | "pvp" | "unknown" {
  for (const line of content.split(/\r?\n/)) {
    const idx = line.indexOf("Session mode:");
    if (idx === -1) continue;
    const val = line.slice(idx + "Session mode:".length).trim().toLowerCase();
    if (val === "pve") return "pve";
    if (val === "regular" || val === "pvp") return "pvp";
  }
  return "unknown";
}

function parseLogTsSecs(ts: string): number | null {
  const trimmed = ts.trim();
  if (trimmed.length < 19) return null;
  const y = Number(trimmed.slice(0, 4));
  const m = Number(trimmed.slice(5, 7));
  const d = Number(trimmed.slice(8, 10));
  const hh = Number(trimmed.slice(11, 13));
  const mm = Number(trimmed.slice(14, 16));
  const ss = Number(trimmed.slice(17, 19));
  if (
    !Number.isInteger(y) ||
    !Number.isInteger(m) ||
    !Number.isInteger(d) ||
    !Number.isInteger(hh) ||
    !Number.isInteger(mm) ||
    !Number.isInteger(ss)
  ) {
    return null;
  }
  if (m < 1 || m > 12 || d < 1 || d > 31 || hh < 0 || hh > 23 || mm < 0 || mm > 59 || ss < 0 || ss > 59) {
    return null;
  }
  return Math.floor(Date.UTC(y, m - 1, d, hh, mm, ss) / 1000);
}

function splitLogBody(line: string): { ts: string; body: string } {
  let pipeCount = 0;
  let firstPipe = -1;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === "|") {
      if (firstPipe === -1) firstPipe = i;
      pipeCount += 1;
      if (pipeCount === 4) {
        return {
          ts: firstPipe >= 0 ? line.slice(0, firstPipe).trim() : "",
          body: line.slice(i + 1).trim(),
        };
      }
    }
  }
  return {
    ts: firstPipe >= 0 ? line.slice(0, firstPipe).trim() : "",
    body: line.trim(),
  };
}

function extractAfterKey(s: string, key: string, delims: string[]): string | null {
  const idx = s.indexOf(key);
  if (idx === -1) return null;
  const rest = s.slice(idx + key.length).trimStart();
  let end = rest.length;
  for (let i = 0; i < rest.length; i++) {
    if (delims.includes(rest[i])) {
      end = i;
      break;
    }
  }
  const val = rest.slice(0, end).trim();
  return val || null;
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

function parsePushNotificationsForInsights(
  content: string,
  gameMode: string,
  sourceFile: string,
): {
  mails: MailExpiryItem[];
  matchOvers: { sid: string; ts: string }[];
  fleaRatings: FleaRatingEvent[];
} {
  const lines = content.split(/\r?\n/);
  const mails: MailExpiryItem[] = [];
  const matchOvers: { sid: string; ts: string }[] = [];
  const fleaRatings: FleaRatingEvent[] = [];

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
    i = j;

    if (state.depth !== 0) continue;

    try {
      const parsed = JSON.parse(jsonLines.join("\n")) as Record<string, unknown>;
      const topType = parsed.type;
      if (topType === "userMatchOver" && typeof parsed.sid === "string" && parsed.sid.trim()) {
        if (logTimestamp) {
          matchOvers.push({ sid: parsed.sid.trim(), ts: logTimestamp });
        }
        continue;
      }
      if (topType === "RagfairNewRating" && typeof parsed.rating === "number" && Number.isFinite(parsed.rating)) {
        const isRatingGrowing =
          typeof parsed.isRatingGrowing === "boolean" ? parsed.isRatingGrowing : true;
        const id =
          (typeof parsed.eventId === "string" && parsed.eventId) ||
          `${sourceFile}:${logTimestamp}:${parsed.rating}`;
        fleaRatings.push({
          id,
          rating: parsed.rating,
          isRatingGrowing,
          logTimestamp,
          gameMode,
          sourceFile,
        });
        continue;
      }
      if (topType !== "new_message" || !parsed.message || typeof parsed.message !== "object") {
        continue;
      }

      const msg = parsed.message as Record<string, unknown>;
      const hasRewards = Boolean(msg.hasRewards);
      const dt = typeof msg.dt === "number" && Number.isFinite(msg.dt) ? Math.floor(msg.dt) : 0;
      const maxStorageTime =
        typeof msg.maxStorageTime === "number" && Number.isFinite(msg.maxStorageTime)
          ? Math.floor(msg.maxStorageTime)
          : 0;
      const msgType = typeof msg.type === "number" ? Math.floor(msg.type) : 0;

      // Never emit type === 2 (insurance dispatch / MIA-KIA proxy)
      if (!hasRewards || dt <= 0 || maxStorageTime <= 0 || msgType === 2) {
        continue;
      }

      const tplStr = typeof msg.templateId === "string" ? msg.templateId.trim() : "";
      const sysData =
        msg.systemData && typeof msg.systemData === "object"
          ? (msg.systemData as Record<string, unknown>)
          : null;

      const traderId =
        (typeof msg.uid === "string" && msg.uid) ||
        (typeof parsed.dialogId === "string" && parsed.dialogId) ||
        "";

      let category: MailExpiryCategory = "system";
      if (msgType === 8) category = "insurance";
      else if (msgType === 4) {
        const hasSold = Boolean(sysData && typeof sysData.soldItem === "string");
        category =
          hasSold || tplStr.startsWith("5bdabfb886f7743e152e867e") ? "flea_sale" : "flea_return";
      } else if (msgType === 10 || msgType === 12) {
        category = "quest_reward";
      } else if (msgType === 15 || traderId === "656f0f98d80a697f855d34b1") {
        category = "btr_delivery";
      }

      let taskId: string | null = null;
      if (category === "quest_reward") {
        const tok = tplStr.split(/\s+/)[0] ?? "";
        if (HEX24_RE.test(tok)) taskId = tok;
      }

      const itemsData: MailExpiryAttachment[] = [];
      const itemsObj =
        msg.items && typeof msg.items === "object" ? (msg.items as Record<string, unknown>) : null;
      if (itemsObj && Array.isArray(itemsObj.data)) {
        for (const rawItem of itemsObj.data) {
          if (!rawItem || typeof rawItem !== "object") continue;
          const obj = rawItem as Record<string, unknown>;
          if (typeof obj._tpl !== "string" || !obj._tpl) continue;
          const upd =
            obj.upd && typeof obj.upd === "object" ? (obj.upd as Record<string, unknown>) : null;
          const count =
            upd && typeof upd.StackObjectsCount === "number" && Number.isFinite(upd.StackObjectsCount)
              ? Math.max(1, Math.floor(upd.StackObjectsCount))
              : 1;
          const foundInRaid = Boolean(upd && upd.SpawnedInSession === true);
          const rep =
            upd && upd.Repairable && typeof upd.Repairable === "object"
              ? (upd.Repairable as Record<string, unknown>)
              : null;
          itemsData.push({
            tpl: obj._tpl,
            count,
            foundInRaid,
            durability:
              rep && typeof rep.Durability === "number" ? rep.Durability : null,
            maxDurability:
              rep && typeof rep.MaxDurability === "number" ? rep.MaxDurability : null,
            slotId: typeof obj.slotId === "string" ? obj.slotId : null,
            parentId: typeof obj.parentId === "string" ? obj.parentId : null,
            itemId: typeof obj._id === "string" ? obj._id : null,
          });
        }
      }

      const id =
        (typeof msg._id === "string" && msg._id) ||
        (typeof parsed.eventId === "string" && parsed.eventId) ||
        `${sourceFile}:${dt}:${msgType}`;

      mails.push({
        id,
        messageType: msgType,
        category,
        traderId,
        dt,
        maxStorageTime,
        expiresAtMs: (dt + maxStorageTime) * 1000,
        logTimestamp,
        gameMode,
        sourceFile,
        taskId,
        buyerNickname:
          sysData && typeof sysData.buyerNickname === "string" ? sysData.buyerNickname : null,
        soldItemTpl: sysData && typeof sysData.soldItem === "string" ? sysData.soldItem : null,
        soldItemCount:
          sysData && typeof sysData.itemCount === "number" ? sysData.itemCount : null,
        locationRaw: sysData && typeof sysData.location === "string" ? sysData.location : null,
        items: itemsData,
      });
    } catch {
      // ignore malformed JSON
    }
  }

  return { mails, matchOvers, fleaRatings };
}

function getRelativeDirKey(file: File): string {
  const rel = file.webkitRelativePath || file.name;
  const slashIdx = rel.lastIndexOf("/");
  return slashIdx >= 0 ? rel.slice(0, slashIdx) : "__root__";
}

function getSessionFolderLabel(dirKey: string): string {
  if (dirKey === "__root__") return "Logs";
  const slashIdx = dirKey.lastIndexOf("/");
  return slashIdx >= 0 ? dirKey.slice(slashIdx + 1) : dirKey;
}

export async function parseUploadedLogInsights(
  files: File[],
  modeFilter: QuestLogModeFilter = "all",
): Promise<EftLogInsightsResult> {
  interface SessionBucket {
    dirKey: string;
    application: File[];
    backend: File[];
    networkConnection: File[];
    pushNotifications: File[];
  }

  const buckets = new Map<string, SessionBucket>();
  for (const file of files) {
    const lower = file.name.toLowerCase();
    if (!lower.endsWith(".log")) continue;
    const dirKey = getRelativeDirKey(file);
    let bucket = buckets.get(dirKey);
    if (!bucket) {
      bucket = {
        dirKey,
        application: [],
        backend: [],
        networkConnection: [],
        pushNotifications: [],
      };
      buckets.set(dirKey, bucket);
    }
    if (lower.includes("application")) bucket.application.push(file);
    else if (lower.includes("backend_")) bucket.backend.push(file);
    else if (lower.includes("network-connection")) bucket.networkConnection.push(file);
    else if (lower.includes("push-notifications")) bucket.pushNotifications.push(file);
  }

  const sortedDirs = Array.from(buckets.values()).sort((a, b) =>
    a.dirKey.localeCompare(b.dirKey),
  );

  let sessionsScanned = 0;
  const detectedModes = new Set<string>();
  const allRaids: RaidHistoryEntry[] = [];
  const mailsById = new Map<string, MailExpiryItem>();
  const ratingsById = new Map<string, FleaRatingEvent>();

  for (const bucket of sortedDirs) {
    if (bucket.application.length === 0 && bucket.pushNotifications.length === 0) {
      continue;
    }

    bucket.application.sort((a, b) => a.name.localeCompare(b.name));
    bucket.backend.sort((a, b) => a.name.localeCompare(b.name));
    bucket.networkConnection.sort((a, b) => a.name.localeCompare(b.name));
    bucket.pushNotifications.sort((a, b) => a.name.localeCompare(b.name));

    const appTexts = await Promise.all(bucket.application.map((f) => f.text()));
    const beTexts = await Promise.all(bucket.backend.map((f) => f.text()));

    let gameMode: "pve" | "pvp" | "unknown" = "unknown";
    for (const txt of appTexts) {
      const m = detectGameModeFromApplicationText(txt);
      if (m !== "unknown") {
        gameMode = m;
        break;
      }
    }
    if (gameMode === "unknown") {
      let pve = 0;
      let pvp = 0;
      for (const txt of beTexts) {
        const m = detectGameModeFromBackendText(txt);
        if (m === "pve") pve += 1;
        else if (m === "pvp") pvp += 1;
      }
      if (pve > 0 && pve >= pvp) gameMode = "pve";
      else if (pvp > 0) gameMode = "pvp";
    }

    if (modeFilter !== "all" && gameMode !== modeFilter) {
      continue;
    }

    sessionsScanned += 1;
    detectedModes.add(gameMode);
    const sessionFolder = getSessionFolderLabel(bucket.dirKey);

    // 1. local/end timestamps
    const localEnds: { ep: number; ts: string }[] = [];
    for (const txt of beTexts) {
      for (const line of txt.split(/\r?\n/)) {
        if (line.includes("---> Request HTTPS") && line.includes("/client/match/local/end")) {
          const ts = line.split("|")[0]?.trim() ?? "";
          const ep = parseLogTsSecs(ts);
          if (ep !== null) localEnds.push({ ep, ts });
        }
      }
    }
    localEnds.sort((a, b) => a.ep - b.ep);

    // 2. network-connection disconnects & RTT stats
    const ncDisconnects = new Map<string, { ep: number; ts: string }[]>();
    const ncStats = new Map<string, { ep: number; rtt: number; lose: number }[]>();
    const ncTexts = await Promise.all(bucket.networkConnection.map((f) => f.text()));
    for (const txt of ncTexts) {
      for (const line of txt.split(/\r?\n/)) {
        const { ts, body } = splitLogBody(line);
        const ep = parseLogTsSecs(ts);
        if (ep === null) continue;
        if (body.startsWith("Statistics (")) {
          const addr = extractAfterKey(body, "address:", [",", ")"]);
          if (!addr) continue;
          const rttRaw = Number(extractAfterKey(body, "rtt:", [",", ")"]));
          const loseRaw = Number(extractAfterKey(body, "lose:", [",", ")"]));
          const rtt = Number.isFinite(rttRaw) ? rttRaw : 0;
          const lose = Number.isFinite(loseRaw) ? Math.max(0, loseRaw) : 0;
          const list = ncStats.get(addr) ?? [];
          list.push({ ep, rtt, lose });
          ncStats.set(addr, list);
        } else if (body.startsWith("Disconnect (")) {
          const addr = extractAfterKey(body, "address:", [",", ")"]);
          if (!addr) continue;
          const list = ncDisconnects.get(addr) ?? [];
          list.push({ ep, ts });
          ncDisconnects.set(addr, list);
        }
      }
    }
    for (const list of ncDisconnects.values()) list.sort((a, b) => a.ep - b.ep);
    for (const list of ncStats.values()) list.sort((a, b) => a.ep - b.ep);

    // 3. push-notifications mail expiry items & userMatchOver
    const matchOvers = new Map<string, { ep: number; ts: string }[]>();
    for (const pf of bucket.pushNotifications) {
      const txt = await pf.text();
      const label = pf.webkitRelativePath || pf.name;
      const parsed = parsePushNotificationsForInsights(txt, gameMode, label);
      for (const mail of parsed.mails) {
        mailsById.set(mail.id, mail);
      }
      for (const rating of parsed.fleaRatings) {
        ratingsById.set(rating.id, rating);
      }
      for (const ov of parsed.matchOvers) {
        const ep = parseLogTsSecs(ov.ts);
        if (ep !== null) {
          const list = matchOvers.get(ov.sid) ?? [];
          list.push({ ep, ts: ov.ts });
          matchOvers.set(ov.sid, list);
        }
      }
    }

    // 4. Parse application raids
    interface PendingRaid {
      loadEpoch: number | null;
      mapKey: string | null;
      rawLocation: string;
      raidMode: "Local" | "Online";
      isGroup: boolean;
      addr: string | null;
      sid: string | null;
      shortId: string | null;
      transitChain: string[];
    }
    interface RawRaid {
      entry: RaidHistoryEntry;
      startedEpoch: number;
      fallbackEndEpoch: number | null;
      fallbackEndStr: string | null;
      addr: string | null;
      sid: string | null;
    }

    const sessionRaids: RawRaid[] = [];
    let pending: PendingRaid | null = null;
    let groupActive = false;

    for (const txt of appTexts) {
      for (const line of txt.split(/\r?\n/)) {
        const { ts, body } = splitLogBody(line);
        const tsEp = parseLogTsSecs(ts);

        if (body.startsWith("Matching with group id:")) {
          groupActive = body.slice("Matching with group id:".length).trim().length > 0;
          continue;
        }

        if (body.includes("scene preset path:")) {
          const rcid = extractAfterKey(body, "rcid:", [" ", "\t"]);
          const bundle = extractAfterKey(body, "scene preset path:", [" ", "\t"]);
          const mapKey = normalizeEftMapKey(rcid) ?? normalizeEftMapKey(bundle);
          pending = {
            loadEpoch: tsEp,
            mapKey,
            rawLocation: rcid ?? bundle ?? "",
            raidMode: "Local",
            isGroup: groupActive,
            addr: null,
            sid: null,
            shortId: null,
            transitChain: [],
          };
        } else if (pending) {
          if (
            body.includes("Network game matching cancelled") ||
            body.includes("Local game matching cancelled") ||
            body.includes("Network game matching aborted")
          ) {
            pending = null;
            groupActive = false;
          } else if (body.includes("TRACE-NetworkGameCreate profileStatus:")) {
            pending.raidMode = "Online";
            const loc = extractAfterKey(body, "Location:", [",", "'"]);
            if (loc) {
              pending.rawLocation = loc;
              const mk = normalizeEftMapKey(loc);
              if (mk) pending.mapKey = mk;
            }
            const ip = extractAfterKey(body, "Ip:", [",", "'"]);
            const port = extractAfterKey(body, "Port:", [",", "'"]);
            if (ip && port) pending.addr = `${ip}:${port}`;
            const sid = extractAfterKey(body, "Sid:", [",", "'"]);
            if (sid) pending.sid = sid;
            const sh = extractAfterKey(body, "shortId:", [",", "'"]);
            if (sh) pending.shortId = sh;
          } else if (body.includes("[Transit] Flag:") && body.includes("Locations:")) {
            const locStart = body.indexOf("Locations:") + "Locations:".length;
            const locs = body
              .slice(locStart)
              .split("->")
              .map((s) => s.trim())
              .filter(Boolean);
            pending.transitChain = locs.map((l) => normalizeEftMapKey(l) ?? l);
            const lastLoc = locs[locs.length - 1];
            if (lastLoc) {
              pending.rawLocation = lastLoc;
              const mk = normalizeEftMapKey(lastLoc);
              if (mk) pending.mapKey = mk;
            }
          } else if (body.startsWith("GameStarted:")) {
            const cur = pending;
            pending = null;
            groupActive = false;
            if (cur.mapKey && tsEp !== null) {
              const loadingSec =
                cur.loadEpoch !== null && tsEp - cur.loadEpoch >= 0 && tsEp - cur.loadEpoch <= 1800
                  ? tsEp - cur.loadEpoch
                  : null;
              const { serverHost, serverRegion } = cur.sid
                ? parseServerRegion(cur.sid)
                : { serverHost: null, serverRegion: null };
              const id = cur.sid ?? `${sessionFolder}:${ts}:${cur.mapKey}`;
              sessionRaids.push({
                entry: {
                  id,
                  mapKey: cur.mapKey,
                  rawLocation: cur.rawLocation,
                  gameMode,
                  raidMode: cur.raidMode,
                  isGroup: cur.isGroup,
                  startedAt: ts,
                  endedAt: null,
                  durationSec: null,
                  loadingSec,
                  serverHost,
                  serverRegion,
                  shortId: cur.shortId,
                  rttMs: null,
                  packetLoss: null,
                  transitChain: cur.transitChain,
                  sessionFolder,
                },
                startedEpoch: tsEp,
                fallbackEndEpoch: null,
                fallbackEndStr: null,
                addr: cur.addr,
                sid: cur.sid,
              });
            }
          }
        }

        if (body.startsWith("PrepareSelectedProfileLocally") && sessionRaids.length > 0 && tsEp !== null) {
          const last = sessionRaids[sessionRaids.length - 1];
          if (last.fallbackEndEpoch === null && tsEp > last.startedEpoch + 5) {
            last.fallbackEndEpoch = tsEp;
            last.fallbackEndStr = ts;
          }
        }
      }
    }

    let usedLocalIdx = 0;
    for (let idx = 0; idx < sessionRaids.length; idx++) {
      const r = sessionRaids[idx];
      const nextStart = idx + 1 < sessionRaids.length ? sessionRaids[idx + 1].startedEpoch : null;
      const upper = Math.min(nextStart ?? r.startedEpoch + 10_800, r.startedEpoch + 10_800);

      let resolvedEnd: { ep: number; ts: string } | null = null;
      if (r.entry.raidMode === "Local") {
        while (usedLocalIdx < localEnds.length && localEnds[usedLocalIdx].ep < r.startedEpoch) {
          usedLocalIdx += 1;
        }
        if (usedLocalIdx < localEnds.length && localEnds[usedLocalIdx].ep <= upper) {
          resolvedEnd = localEnds[usedLocalIdx];
          usedLocalIdx += 1;
        }
      } else {
        if (r.addr) {
          const dcs = ncDisconnects.get(r.addr);
          if (dcs) {
            resolvedEnd = dcs.find((d) => d.ep >= r.startedEpoch && d.ep <= upper) ?? null;
          }
          const stats = ncStats.get(r.addr);
          if (stats) {
            const foundSt = stats.find((s) => s.ep >= r.startedEpoch && s.ep <= upper);
            if (foundSt) {
              r.entry.rttMs = foundSt.rtt;
              r.entry.packetLoss = foundSt.lose;
            }
          }
        }
        if (!resolvedEnd && r.sid) {
          const overs = matchOvers.get(r.sid);
          if (overs) {
            resolvedEnd = overs.find((o) => o.ep >= r.startedEpoch && o.ep <= upper) ?? null;
          }
        }
      }

      if (!resolvedEnd && r.fallbackEndEpoch !== null && r.fallbackEndStr) {
        if (r.fallbackEndEpoch >= r.startedEpoch && r.fallbackEndEpoch <= upper) {
          resolvedEnd = { ep: r.fallbackEndEpoch, ts: r.fallbackEndStr };
        }
      }

      if (resolvedEnd) {
        const dur = resolvedEnd.ep - r.startedEpoch;
        if (dur > 0 && dur <= 10_800) {
          r.entry.endedAt = resolvedEnd.ts;
          r.entry.durationSec = dur;
        }
      }

      allRaids.push(r.entry);
    }
  }

  allRaids.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  const mails = Array.from(mailsById.values()).sort(
    (a, b) => a.expiresAtMs - b.expiresAtMs || a.id.localeCompare(b.id),
  );
  const fleaRatings = Array.from(ratingsById.values()).sort(
    (a, b) => a.logTimestamp.localeCompare(b.logTimestamp) || a.id.localeCompare(b.id),
  );

  return {
    resolvedPath: `선택한 로그 (${sessionsScanned}개 세션)`,
    sessionsScanned,
    raids: allRaids,
    mails,
    fleaRatings,
    detectedModes: Array.from(detectedModes).sort(),
    latestRaidAt: allRaids.length > 0 ? allRaids[0].startedAt : null,
  };
}

export function mergeMailItems(
  existing: MailExpiryItem[],
  incoming: MailExpiryItem[],
): MailExpiryItem[] {
  const byId = new Map<string, MailExpiryItem>();
  for (const m of existing) byId.set(m.id, m);
  for (const m of incoming) byId.set(m.id, m);
  return Array.from(byId.values()).sort(
    (a, b) => a.expiresAtMs - b.expiresAtMs || a.id.localeCompare(b.id),
  );
}

export function mergeFleaRatings(
  existing: FleaRatingEvent[],
  incoming: FleaRatingEvent[],
): FleaRatingEvent[] {
  const byId = new Map<string, FleaRatingEvent>();
  for (const r of existing) byId.set(r.id, r);
  for (const r of incoming) byId.set(r.id, r);
  return Array.from(byId.values()).sort(
    (a, b) => a.logTimestamp.localeCompare(b.logTimestamp) || a.id.localeCompare(b.id),
  );
}

export function formatDurationKo(sec: number | null | undefined): string {
  if (sec == null || !Number.isFinite(sec) || sec <= 0) return "-";
  const whole = Math.floor(sec);
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = whole % 60;
  if (h > 0) {
    return `${h}시간 ${String(m).padStart(2, "0")}분`;
  }
  if (m > 0) {
    return `${m}분 ${String(s).padStart(2, "0")}초`;
  }
  return `${s}초`;
}

export function formatRemainingKo(remainingMs: number): string {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return "만료됨";
  const totalSec = Math.floor(remainingMs / 1000);
  const days = Math.floor(totalSec / 86_400);
  const hours = Math.floor((totalSec % 86_400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  if (days > 0) return `${days}일 ${hours}시간`;
  if (hours > 0) return `${hours}시간 ${mins}분`;
  if (mins > 0) return `${mins}분`;
  return "1분 미만";
}

export function formatCurrencyAmount(tpl: string, amount: number): string {
  const n = Math.round(amount).toLocaleString("ko-KR");
  if (tpl === USD_TPL) return `$${n}`;
  if (tpl === EUR_TPL) return `€${n}`;
  return `${n} ₽`;
}

export function isCurrencyTpl(tpl: string): boolean {
  return tpl === RUB_TPL || tpl === USD_TPL || tpl === EUR_TPL;
}

export interface RaidStatsSummary {
  totalRaids: number;
  localCount: number;
  onlineCount: number;
  groupCount: number;
  pveCount: number;
  pvpCount: number;
  totalDurationSec: number;
  durationSampleCount: number;
  avgDurationSec: number | null;
  avgLoadingSec: number | null;
  avgRttMs: number | null;
  topRegion: { region: string; count: number } | null;
  mapBreakdown: {
    mapKey: string;
    count: number;
    sharePct: number;
    avgDurationSec: number | null;
  }[];
  dailyTrend: {
    date: string;
    total: number;
    localCount: number;
    onlineCount: number;
  }[];
}

export function computeRaidStats(raids: RaidHistoryEntry[]): RaidStatsSummary {
  let localCount = 0;
  let onlineCount = 0;
  let groupCount = 0;
  let pveCount = 0;
  let pvpCount = 0;
  let totalDurationSec = 0;
  let durationSampleCount = 0;
  let totalLoadingSec = 0;
  let loadingCount = 0;
  let totalRtt = 0;
  let rttCount = 0;

  const regionCounts = new Map<string, number>();
  const mapAcc = new Map<
    string,
    { count: number; durSum: number; durCount: number }
  >();
  const dateAcc = new Map<
    string,
    { total: number; localCount: number; onlineCount: number }
  >();

  for (const r of raids) {
    if (r.raidMode === "Online") onlineCount += 1;
    else localCount += 1;
    if (r.isGroup) groupCount += 1;
    if (r.gameMode === "pve") pveCount += 1;
    else if (r.gameMode === "pvp") pvpCount += 1;

    if (typeof r.durationSec === "number" && r.durationSec > 0) {
      totalDurationSec += r.durationSec;
      durationSampleCount += 1;
    }
    if (typeof r.loadingSec === "number" && r.loadingSec >= 0) {
      totalLoadingSec += r.loadingSec;
      loadingCount += 1;
    }
    if (typeof r.rttMs === "number" && r.rttMs > 0) {
      totalRtt += r.rttMs;
      rttCount += 1;
    }
    if (r.serverRegion) {
      regionCounts.set(
        r.serverRegion,
        (regionCounts.get(r.serverRegion) ?? 0) + 1,
      );
    }

    const m = mapAcc.get(r.mapKey) ?? { count: 0, durSum: 0, durCount: 0 };
    m.count += 1;
    if (typeof r.durationSec === "number" && r.durationSec > 0) {
      m.durSum += r.durationSec;
      m.durCount += 1;
    }
    mapAcc.set(r.mapKey, m);

    const day = r.startedAt.slice(0, 10);
    if (day.length === 10) {
      const d = dateAcc.get(day) ?? {
        total: 0,
        localCount: 0,
        onlineCount: 0,
      };
      d.total += 1;
      if (r.raidMode === "Online") d.onlineCount += 1;
      else d.localCount += 1;
      dateAcc.set(day, d);
    }
  }

  let topRegion: { region: string; count: number } | null = null;
  for (const [region, count] of regionCounts.entries()) {
    if (!topRegion || count > topRegion.count) {
      topRegion = { region, count };
    }
  }

  const totalRaids = raids.length;
  const mapBreakdown = Array.from(mapAcc.entries())
    .map(([mapKey, m]) => ({
      mapKey,
      count: m.count,
      sharePct: totalRaids > 0 ? Math.round((m.count / totalRaids) * 1000) / 10 : 0,
      avgDurationSec: m.durCount > 0 ? Math.round(m.durSum / m.durCount) : null,
    }))
    .sort((a, b) => b.count - a.count);

  const dailyTrend = Array.from(dateAcc.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-14)
    .map(([date, d]) => ({ date, ...d }));

  return {
    totalRaids,
    localCount,
    onlineCount,
    groupCount,
    pveCount,
    pvpCount,
    totalDurationSec,
    durationSampleCount,
    avgDurationSec:
      durationSampleCount > 0
        ? Math.round(totalDurationSec / durationSampleCount)
        : null,
    avgLoadingSec:
      loadingCount > 0 ? Math.round(totalLoadingSec / loadingCount) : null,
    avgRttMs: rttCount > 0 ? Math.round((totalRtt / rttCount) * 10) / 10 : null,
    topRegion,
    mapBreakdown,
    dailyTrend,
  };
}

export function summarizeMailInbox(
  mails: MailExpiryItem[],
  dismissedIds: Set<string>,
  nowMs: number,
): {
  activeCount: number;
  urgentCount: number;
  currencyTotals: Record<string, number>;
} {
  let activeCount = 0;
  let urgentCount = 0;
  const currencyTotals: Record<string, number> = {};
  const urgentThresholdMs = 24 * 3600 * 1000;

  for (const m of mails) {
    if (dismissedIds.has(m.id)) continue;
    const rem = m.expiresAtMs - nowMs;
    if (rem <= 0) continue;
    activeCount += 1;
    if (rem <= urgentThresholdMs) urgentCount += 1;
    for (const att of m.items) {
      if (isCurrencyTpl(att.tpl)) {
        currencyTotals[att.tpl] = (currencyTotals[att.tpl] ?? 0) + att.count;
      }
    }
  }

  return { activeCount, urgentCount, currencyTotals };
}

export interface FleaReportEntry {
  id: string;
  kind: "sale" | "return";
  gameMode: string;
  dt: number;
  logTimestamp: string;
  itemTpl: string;
  itemCount: number;
  foundInRaid: boolean;
  buyerNickname: string | null;
  rub: number;
  usd: number;
  eur: number;
}

export interface FleaTopItemSummary {
  tpl: string;
  saleCount: number;
  totalQty: number;
  totalRub: number;
  totalUsd: number;
  totalEur: number;
}

export interface FleaDailySalesSummary {
  date: string;
  saleCount: number;
  returnCount: number;
  totalRub: number;
  totalUsd: number;
  totalEur: number;
}

export interface FleaReportStats {
  saleCount: number;
  returnCount: number;
  totalOffers: number;
  sellRatePct: number;
  totalRub: number;
  totalUsd: number;
  totalEur: number;
  avgRubPerSale: number | null;
  topItems: FleaTopItemSummary[];
  dailySales: FleaDailySalesSummary[];
  latestRating: FleaRatingEvent | null;
  firstRating: FleaRatingEvent | null;
  ratingDelta: number | null;
  ratingHistory: FleaRatingEvent[];
}

export function buildFleaReportEntries(mails: MailExpiryItem[]): FleaReportEntry[] {
  const out: FleaReportEntry[] = [];
  for (const m of mails) {
    if (m.category !== "flea_sale" && m.category !== "flea_return") continue;

    if (m.category === "flea_sale") {
      let rub = 0;
      let usd = 0;
      let eur = 0;
      for (const att of m.items) {
        if (att.tpl === RUB_TPL) rub += att.count;
        else if (att.tpl === USD_TPL) usd += att.count;
        else if (att.tpl === EUR_TPL) eur += att.count;
      }
      out.push({
        id: m.id,
        kind: "sale",
        gameMode: m.gameMode,
        dt: m.dt,
        logTimestamp: m.logTimestamp,
        itemTpl: m.soldItemTpl || "",
        itemCount: m.soldItemCount ?? 1,
        foundInRaid: false,
        buyerNickname: m.buyerNickname ?? null,
        rub,
        usd,
        eur,
      });
    } else {
      const firstAtt = m.items[0];
      const totalQty = m.items.reduce((acc, it) => acc + (isCurrencyTpl(it.tpl) ? 0 : it.count), 0);
      out.push({
        id: m.id,
        kind: "return",
        gameMode: m.gameMode,
        dt: m.dt,
        logTimestamp: m.logTimestamp,
        itemTpl: firstAtt?.tpl || m.soldItemTpl || "",
        itemCount: totalQty > 0 ? totalQty : firstAtt?.count ?? 1,
        foundInRaid: Boolean(firstAtt?.foundInRaid),
        buyerNickname: null,
        rub: 0,
        usd: 0,
        eur: 0,
      });
    }
  }

  out.sort((a, b) => b.dt - a.dt || b.logTimestamp.localeCompare(a.logTimestamp));
  return out;
}

export function computeFleaReportStats(
  entries: FleaReportEntry[],
  ratings: FleaRatingEvent[],
): FleaReportStats {
  let saleCount = 0;
  let returnCount = 0;
  let totalRub = 0;
  let totalUsd = 0;
  let totalEur = 0;
  let rubSaleCount = 0;

  const itemAcc = new Map<string, FleaTopItemSummary>();
  const dayAcc = new Map<string, FleaDailySalesSummary>();

  for (const e of entries) {
    const day =
      e.logTimestamp.length >= 10
        ? e.logTimestamp.slice(0, 10)
        : e.dt > 0
          ? new Date(e.dt * 1000).toISOString().slice(0, 10)
          : "";
    const dayRow = day
      ? dayAcc.get(day) ?? {
          date: day,
          saleCount: 0,
          returnCount: 0,
          totalRub: 0,
          totalUsd: 0,
          totalEur: 0,
        }
      : null;

    if (e.kind === "sale") {
      saleCount += 1;
      totalRub += e.rub;
      totalUsd += e.usd;
      totalEur += e.eur;
      if (e.rub > 0) rubSaleCount += 1;

      if (e.itemTpl) {
        const cur = itemAcc.get(e.itemTpl) ?? {
          tpl: e.itemTpl,
          saleCount: 0,
          totalQty: 0,
          totalRub: 0,
          totalUsd: 0,
          totalEur: 0,
        };
        cur.saleCount += 1;
        cur.totalQty += e.itemCount;
        cur.totalRub += e.rub;
        cur.totalUsd += e.usd;
        cur.totalEur += e.eur;
        itemAcc.set(e.itemTpl, cur);
      }

      if (dayRow) {
        dayRow.saleCount += 1;
        dayRow.totalRub += e.rub;
        dayRow.totalUsd += e.usd;
        dayRow.totalEur += e.eur;
      }
    } else {
      returnCount += 1;
      if (dayRow) {
        dayRow.returnCount += 1;
      }
    }

    if (day && dayRow) {
      dayAcc.set(day, dayRow);
    }
  }

  const totalOffers = saleCount + returnCount;
  const sellRatePct =
    totalOffers > 0 ? Math.round((saleCount / totalOffers) * 1000) / 10 : 0;

  const topItems = Array.from(itemAcc.values())
    .sort(
      (a, b) =>
        b.totalRub - a.totalRub ||
        b.totalUsd - a.totalUsd ||
        b.totalEur - a.totalEur ||
        b.saleCount - a.saleCount,
    )
    .slice(0, 8);

  const dailySales = Array.from(dayAcc.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-14);

  const sortedRatings = [...ratings].sort(
    (a, b) => a.logTimestamp.localeCompare(b.logTimestamp) || a.id.localeCompare(b.id),
  );
  const firstRating = sortedRatings.length > 0 ? sortedRatings[0] : null;
  const latestRating =
    sortedRatings.length > 0 ? sortedRatings[sortedRatings.length - 1] : null;
  const ratingDelta =
    firstRating && latestRating && sortedRatings.length >= 2
      ? Math.round((latestRating.rating - firstRating.rating) * 100) / 100
      : null;

  return {
    saleCount,
    returnCount,
    totalOffers,
    sellRatePct,
    totalRub,
    totalUsd,
    totalEur,
    avgRubPerSale: rubSaleCount > 0 ? Math.round(totalRub / rubSaleCount) : null,
    topItems,
    dailySales,
    latestRating,
    firstRating,
    ratingDelta,
    ratingHistory: sortedRatings,
  };
}
