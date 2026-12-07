export interface SubmissionDeadlineConfig {
  enabled: boolean;
  dateStr: string; // YYYY-MM-DD
  timeStr: string; // HH:mm
  deadlineTimestamp: number;
  updatedAt?: string;
}

export const DEADLINE_EXPIRED_MESSAGE =
  "Maaf, segala bentuk Tugas dan Ujian sudah tidak bisa lagi dikumpulkan atau dikerjakan karena nilai sudah dimasukan ke aplikasi erapor.";

export function parseDeadlineTimestamp(dateStr: string, timeStr: string): number {
  const cleanDate = String(dateStr || "").trim();
  const cleanTime = String(timeStr || "23:59").trim() || "23:59";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) return 0;
  const normalizedTime = /^\d{2}:\d{2}(:\d{2})?$/.test(cleanTime) ? cleanTime : "23:59";
  const dt = new Date(`${cleanDate}T${normalizedTime.length === 5 ? `${normalizedTime}:00` : normalizedTime}`);
  const ts = dt.getTime();
  return Number.isFinite(ts) ? ts : 0;
}

export function normalizeDeadlineConfig(raw: any): SubmissionDeadlineConfig | null {
  if (!raw || typeof raw !== "object") return null;
  const enabled = Boolean(raw.enabled);
  const dateStr = String(raw.dateStr || "").trim();
  const timeStr = String(raw.timeStr || "23:59").trim() || "23:59";
  const parsedFromStrings = dateStr ? parseDeadlineTimestamp(dateStr, timeStr) : 0;
  const deadlineTimestamp =
    Number(raw.deadlineTimestamp) > 0 ? Number(raw.deadlineTimestamp) : parsedFromStrings;

  return {
    enabled: enabled && deadlineTimestamp > 0,
    dateStr,
    timeStr,
    deadlineTimestamp,
    updatedAt: raw.updatedAt ? String(raw.updatedAt) : undefined,
  };
}

export function formatIndonesianDeadline(config: SubmissionDeadlineConfig | null): string {
  if (!config || !config.deadlineTimestamp) return "-";
  const dateObj = new Date(config.deadlineTimestamp);
  if (isNaN(dateObj.getTime())) return "-";

  const dayDateStr = dateObj.toLocaleDateString("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const timePart =
    config.timeStr && /^\d{2}:\d{2}/.test(config.timeStr)
      ? config.timeStr.slice(0, 5)
      : dateObj.toLocaleTimeString("id-ID", {
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        });

  return `${dayDateStr} • Pukul ${timePart} WIB`;
}

export function getCountdownParts(deadlineTimestamp: number, nowMs: number) {
  const diff = deadlineTimestamp - nowMs;
  if (!deadlineTimestamp || diff <= 0) {
    return {
      isExpired: true,
      totalRemainingMs: 0,
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
    };
  }

  const totalSeconds = Math.floor(diff / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return {
    isExpired: false,
    totalRemainingMs: diff,
    days,
    hours,
    minutes,
    seconds,
  };
}
