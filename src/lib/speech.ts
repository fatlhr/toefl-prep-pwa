export interface SpeechRecorderSession {
  stop: () => Promise<{ audioBlob: Blob | null; audioUrl: string | null; transcript: string }>;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function isWebSpeechSupported(): boolean {
  const w = window as unknown as Record<string, unknown>;
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

function mapSpeechError(code: string): string {
  switch (code) {
    case "network":
      return "Transkripsi otomatis gagal (error jaringan ke server speech browser). Pastikan online & gunakan Google Chrome/Edge, atau ketik transkrip manual.";
    case "not-allowed":
    case "service-not-allowed":
      return "Izin mikrofon atau layanan speech ditolak browser. Izinkan mikrofon di browser atau ketik manual.";
    case "audio-capture":
      return "Mikrofon tidak terdeteksi atau sedang dipakai aplikasi lain.";
    case "no-speech":
      return "Belum ada suara yang terdeteksi — coba bicara lebih dekat ke mikrofon.";
    default:
      return `Transkripsi otomatis terkendala (${code}). Kamu tetap bisa mengetik/edit transkrip manual.`;
  }
}

export async function startRecordingWithTranscript(
  onTranscriptUpdate: (text: string) => void,
  onStatusUpdate?: (status: { type: "listening" | "warn"; message: string }) => void,
): Promise<SpeechRecorderSession> {
  let finalTranscript = "";
  let latestFullTranscript = "";
  let isRecording = true;
  let fatalSpeechError = false;
  let recognition: SpeechRecognitionLike | null = null;
  let recognitionEndedResolver: (() => void) | null = null;

  // 1. Start SpeechRecognition synchronously inside the click gesture FIRST
  const w = window as unknown as Record<string, new () => SpeechRecognitionLike>;
  const SpeechRec = w.SpeechRecognition || w.webkitSpeechRecognition;

  if (SpeechRec) {
    try {
      recognition = new SpeechRec();
      recognition.lang = "en-US";
      recognition.continuous = true;
      recognition.interimResults = true;

      recognition.onstart = () => {
        onStatusUpdate?.({
          type: "listening",
          message: "Mendengarkan suara (Bahasa Inggris)...",
        });
      };

      recognition.onresult = (event) => {
        let interim = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const res = event.results[i];
          if (res.isFinal) {
            finalTranscript += res[0].transcript + " ";
          } else {
            interim += res[0].transcript;
          }
        }
        latestFullTranscript = (finalTranscript + interim).trim();
        if (latestFullTranscript) {
          onTranscriptUpdate(latestFullTranscript);
        }
      };

      recognition.onerror = (ev) => {
        const err = ev?.error || "unknown";
        if (err === "aborted") return;
        if (err === "not-allowed" || err === "service-not-allowed" || err === "network" || err === "audio-capture") {
          fatalSpeechError = true;
        }
        onStatusUpdate?.({
          type: "warn",
          message: mapSpeechError(err),
        });
      };

      recognition.onend = () => {
        if (isRecording && !fatalSpeechError && recognition) {
          // Chrome stops recognition after silence; auto-restart while still recording
          try {
            recognition.start();
            return;
          } catch {
            // ignore restart error
          }
        }
        recognitionEndedResolver?.();
        recognitionEndedResolver = null;
      };

      recognition.start();
    } catch {
      recognition = null;
      onStatusUpdate?.({
        type: "warn",
        message: "Transkripsi otomatis tidak bisa dimulai di browser ini. Ketik transkrip manual.",
      });
    }
  } else {
    onStatusUpdate?.({
      type: "warn",
      message: "Browser ini tidak mendukung Web Speech API. Gunakan Chrome/Edge atau ketik manual.",
    });
  }

  // 2. Start MediaRecorder for local audio playback
  let mediaRecorder: MediaRecorder | null = null;
  const chunks: BlobPart[] = [];
  let stream: MediaStream | null = null;

  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    mediaRecorder = new MediaRecorder(stream);
    mediaRecorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    mediaRecorder.start();
  } catch (err) {
    isRecording = false;
    try {
      recognition?.stop();
    } catch {
      // ignore
    }
    throw new Error(
      `Tidak dapat mengakses mikrofon: ${err instanceof Error ? err.message : "Permission denied"}`,
    );
  }

  return {
    stop: async () => {
      isRecording = false;

      // Wait briefly for SpeechRecognition to flush its final result
      const speechFlushPromise = recognition
        ? new Promise<void>((resolve) => {
            const timer = window.setTimeout(resolve, 700);
            recognitionEndedResolver = () => {
              window.clearTimeout(timer);
              resolve();
            };
            try {
              recognition?.stop();
            } catch {
              window.clearTimeout(timer);
              resolve();
            }
          })
        : Promise.resolve();

      const audioPromise = new Promise<{ audioBlob: Blob | null; audioUrl: string | null }>(
        (resolve) => {
          if (!mediaRecorder || mediaRecorder.state === "inactive") {
            stream?.getTracks().forEach((t) => t.stop());
            resolve({ audioBlob: null, audioUrl: null });
            return;
          }
          mediaRecorder.onstop = () => {
            const blob = new Blob(chunks, { type: mediaRecorder?.mimeType || "audio/webm" });
            const audioUrl = URL.createObjectURL(blob);
            stream?.getTracks().forEach((t) => t.stop());
            resolve({ audioBlob: blob, audioUrl });
          };
          mediaRecorder.stop();
        },
      );

      const [, audio] = await Promise.all([speechFlushPromise, audioPromise]);
      const finalText = (latestFullTranscript || finalTranscript).trim();
      return {
        audioBlob: audio.audioBlob,
        audioUrl: audio.audioUrl,
        transcript: finalText,
      };
    },
  };
}
