import type { AiEvaluationResult, AppSettings } from "../types";

export const BUILTIN_WORKER_URL = (
  import.meta.env.VITE_WORKER_URL || "https://toefl-deepseek-proxy.fatlhr.workers.dev"
)
  .trim()
  .replace(/\/+$/, "");

export function resolveWorkerUrl(settings: AppSettings): string {
  return (settings.workerUrl || BUILTIN_WORKER_URL).trim().replace(/\/+$/, "");
}

export function isAiModeActive(settings: AppSettings): boolean {
  return Boolean(resolveWorkerUrl(settings) && settings.accessPin.trim());
}

export async function checkWorkerHealth(
  workerUrl: string,
  accessPin: string,
): Promise<{ ok: boolean; message: string }> {
  const cleanUrl = (workerUrl || BUILTIN_WORKER_URL).trim().replace(/\/+$/, "");
  if (!cleanUrl) {
    return { ok: false, message: "URL Proxy Cloudflare belum tersedia." };
  }
  if (!accessPin.trim()) {
    return { ok: false, message: "Masukkan Access PIN terlebih dahulu." };
  }
  try {
    const res = await fetch(`${cleanUrl}/health`, {
      method: "GET",
      headers: { "X-Access-Pin": accessPin.trim() },
    });
    const data = (await res.json()) as {
      ok?: boolean;
      hasApiKey?: boolean;
      pinValid?: boolean;
    };
    if (res.status === 401 || !data.pinValid) {
      return { ok: false, message: "Access PIN salah." };
    }
    if (!data.hasApiKey) {
      return { ok: false, message: "Worker aktif, tapi DEEPSEEK_API_KEY belum diset." };
    }
    return { ok: true, message: "PIN valid! Mode Akses AI DeepSeek aktif." };
  } catch (err) {
    return {
      ok: false,
      message: `Gagal terhubung ke proxy: ${err instanceof Error ? err.message : "Network error"}`,
    };
  }
}

export async function evaluateWithDeepSeek(
  settings: AppSettings,
  payload: {
    kind: "writing" | "speaking";
    taskType: string;
    prompt: string;
    responseText: string;
    referenceSentence?: string;
  },
): Promise<AiEvaluationResult> {
  const cleanUrl = resolveWorkerUrl(settings);
  if (!cleanUrl || !settings.accessPin.trim()) {
    throw new Error("Mode AI belum aktif. Masukkan Access PIN di menu Akses.");
  }

  const res = await fetch(`${cleanUrl}/evaluate`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Access-Pin": settings.accessPin.trim(),
    },
    body: JSON.stringify(payload),
  });

  const data = (await res.json()) as AiEvaluationResult & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Server mengembalikan status ${res.status}`);
  }
  return data;
}

export async function explainQuestionWithDeepSeek(
  settings: AppSettings,
  payload: {
    section: string;
    stimulus?: string;
    question: string;
    options?: Array<{ id: string; text: string }>;
    correctAnswer: string;
    userAnswer?: string;
  },
): Promise<string> {
  const cleanUrl = resolveWorkerUrl(settings);
  if (!cleanUrl || !settings.accessPin.trim()) {
    throw new Error("Fitur penjelasan AI hanya aktif pada Mode PIN.");
  }

  const res = await fetch(`${cleanUrl}/explain`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Access-Pin": settings.accessPin.trim(),
    },
    body: JSON.stringify(payload),
  });

  const data = (await res.json()) as { explanation?: string; error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Server mengembalikan status ${res.status}`);
  }
  return data.explanation || "Tidak ada penjelasan.";
}
