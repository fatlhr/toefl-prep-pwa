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
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  start: () => void;
  stop: () => void;
}

export function isWebSpeechSupported(): boolean {
  const w = window as unknown as Record<string, unknown>;
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export async function startRecordingWithTranscript(
  onTranscriptUpdate: (text: string) => void,
): Promise<SpeechRecorderSession> {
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
    throw new Error(
      `Tidak dapat mengakses mikrofon: ${err instanceof Error ? err.message : "Permission denied"}`,
    );
  }

  let finalTranscript = "";
  let recognition: SpeechRecognitionLike | null = null;

  const w = window as unknown as Record<string, new () => SpeechRecognitionLike>;
  const SpeechRec = w.SpeechRecognition || w.webkitSpeechRecognition;

  if (SpeechRec) {
    try {
      recognition = new SpeechRec();
      recognition.lang = "en-US";
      recognition.continuous = true;
      recognition.interimResults = true;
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
        onTranscriptUpdate((finalTranscript + interim).trim());
      };
      recognition.onerror = () => {
        // Ignore transient speech API errors; user can still edit transcript manually
      };
      recognition.start();
    } catch {
      recognition = null;
    }
  }

  return {
    stop: () =>
      new Promise((resolve) => {
        if (recognition) {
          try {
            recognition.stop();
          } catch {
            // ignore
          }
        }
        if (!mediaRecorder) {
          resolve({ audioBlob: null, audioUrl: null, transcript: finalTranscript.trim() });
          return;
        }
        mediaRecorder.onstop = () => {
          const blob = new Blob(chunks, { type: mediaRecorder?.mimeType || "audio/webm" });
          const audioUrl = URL.createObjectURL(blob);
          stream?.getTracks().forEach((t) => t.stop());
          resolve({
            audioBlob: blob,
            audioUrl,
            transcript: finalTranscript.trim(),
          });
        };
        mediaRecorder.stop();
      }),
  };
}
