import type { AttemptRecord } from "../types";
import { listAttempts, loadSettings, saveAttempt, saveSettings } from "./storage";

export interface ToeflBackupPayload {
  version: 1;
  exportedAt: string;
  targetBand: number;
  attempts: AttemptRecord[];
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function exportBackupJson(): Promise<void> {
  const attempts = await listAttempts();
  const settings = loadSettings();
  const payload: ToeflBackupPayload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    targetBand: settings.targetBand,
    attempts,
  };
  const dateStr = new Date().toISOString().slice(0, 10);
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json",
  });
  downloadBlob(blob, `toefl-prep-backup-${dateStr}.json`);
}

export async function importBackupJson(file: File): Promise<{
  importedCount: number;
  attempts: AttemptRecord[];
}> {
  const text = await file.text();
  const parsed = JSON.parse(text) as Partial<ToeflBackupPayload>;
  if (!parsed || !Array.isArray(parsed.attempts)) {
    throw new Error("Format file backup tidak valid.");
  }

  let count = 0;
  for (const att of parsed.attempts) {
    if (att && typeof att.id === "string" && typeof att.bandScore === "number") {
      await saveAttempt(att);
      count++;
    }
  }

  if (typeof parsed.targetBand === "number" && parsed.targetBand >= 1 && parsed.targetBand <= 6) {
    const cur = loadSettings();
    saveSettings({ ...cur, targetBand: parsed.targetBand });
  }

  const all = await listAttempts();
  return { importedCount: count, attempts: all };
}

function csvEscape(val: string | number | undefined): string {
  const s = String(val ?? "");
  if (/[",\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportAttemptsCsv(attempts: AttemptRecord[]): void {
  const headers = ["Tanggal", "Seksi", "Judul Paket", "Skor Mentah", "Maksimal", "Band", "Ringkasan"];
  const rows = attempts.map((a) => [
    csvEscape(new Date(a.createdAt).toLocaleString("id-ID")),
    csvEscape(a.section.toUpperCase()),
    csvEscape(a.title),
    csvEscape(a.rawScore),
    csvEscape(a.maxScore),
    csvEscape(a.bandScore.toFixed(1)),
    csvEscape(a.summaryText || ""),
  ]);
  const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
  const dateStr = new Date().toISOString().slice(0, 10);
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  downloadBlob(blob, `toefl-progress-report-${dateStr}.csv`);
}
