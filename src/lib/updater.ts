import { getVersion } from "@tauri-apps/api/app";
import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { isTauriRuntime } from "./persistence";

export const APP_VERSION_FALLBACK = "0.3.0";
export const GITHUB_RELEASES_URL =
  "https://github.com/M3GU-1/Tarkov-Quest-Map/releases";

export type AppUpdateStatus =
  | "idle"
  | "checking"
  | "available"
  | "up-to-date"
  | "downloading"
  | "installing"
  | "error"
  | "unsupported";

export interface AppUpdateState {
  status: AppUpdateStatus;
  currentVersion: string;
  availableVersion: string | null;
  releaseNotes: string | null;
  releaseDate: string | null;
  downloadedBytes: number;
  totalBytes: number | null;
  progressPercent: number | null;
  error: string | null;
  checkedAtMs: number | null;
}

export const INITIAL_UPDATE_STATE: AppUpdateState = {
  status: "idle",
  currentVersion: APP_VERSION_FALLBACK,
  availableVersion: null,
  releaseNotes: null,
  releaseDate: null,
  downloadedBytes: 0,
  totalBytes: null,
  progressPercent: null,
  error: null,
  checkedAtMs: null,
};

let pendingUpdateHandle: Update | null = null;

async function releasePendingHandle(): Promise<void> {
  if (!pendingUpdateHandle) return;
  const prev = pendingUpdateHandle;
  pendingUpdateHandle = null;
  try {
    await prev.close();
  } catch {
    // Ignore already-closed resource errors
  }
}

export async function getCurrentAppVersion(): Promise<string> {
  if (!isTauriRuntime()) {
    return APP_VERSION_FALLBACK;
  }
  try {
    const v = await getVersion();
    return v || APP_VERSION_FALLBACK;
  } catch {
    return APP_VERSION_FALLBACK;
  }
}

export interface UpdateCheckResult {
  supported: boolean;
  update: {
    currentVersion: string;
    version: string;
    body: string | null;
    date: string | null;
  } | null;
}

export async function checkForAppUpdate(): Promise<UpdateCheckResult> {
  if (!isTauriRuntime()) {
    return { supported: false, update: null };
  }

  await releasePendingHandle();
  const update = await check({ timeout: 15000 });
  if (!update) {
    return { supported: true, update: null };
  }

  pendingUpdateHandle = update;
  return {
    supported: true,
    update: {
      currentVersion: update.currentVersion || APP_VERSION_FALLBACK,
      version: update.version,
      body: update.body ?? null,
      date: update.date ?? null,
    },
  };
}

export interface UpdateProgressInfo {
  phase: "downloading" | "installing";
  downloadedBytes: number;
  totalBytes: number | null;
  progressPercent: number | null;
}

export async function downloadAndInstallPendingUpdate(
  onProgress?: (info: UpdateProgressInfo) => void,
): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error("웹 프리뷰에서는 자동 업데이트 설치를 지원하지 않습니다.");
  }
  if (!pendingUpdateHandle) {
    const fresh = await check({ timeout: 15000 });
    if (!fresh) {
      throw new Error("현재 설치 가능한 새 버전이 없습니다.");
    }
    pendingUpdateHandle = fresh;
  }

  const target = pendingUpdateHandle;
  let downloadedBytes = 0;
  let totalBytes: number | null = null;

  await target.downloadAndInstall((event) => {
    switch (event.event) {
      case "Started": {
        totalBytes = event.data.contentLength ?? null;
        downloadedBytes = 0;
        onProgress?.({
          phase: "downloading",
          downloadedBytes,
          totalBytes,
          progressPercent: totalBytes ? 0 : null,
        });
        break;
      }
      case "Progress": {
        downloadedBytes += event.data.chunkLength;
        const pct =
          totalBytes && totalBytes > 0
            ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100))
            : null;
        onProgress?.({
          phase: "downloading",
          downloadedBytes,
          totalBytes,
          progressPercent: pct,
        });
        break;
      }
      case "Finished": {
        onProgress?.({
          phase: "installing",
          downloadedBytes,
          totalBytes,
          progressPercent: 100,
        });
        break;
      }
    }
  });

  pendingUpdateHandle = null;
  await relaunch();
}

export function formatBytesCompact(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}
