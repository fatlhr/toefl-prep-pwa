import { useState } from "react";
import type { AppSettings } from "../types";
import { BUILTIN_WORKER_URL, checkWorkerHealth, isAiModeActive } from "../lib/aiClient";
import {
  X,
  ShieldCheck,
  Link2,
  CheckCircle2,
  AlertTriangle,
  UserCheck,
  Eye,
  EyeOff,
} from "lucide-react";

interface Props {
  settings: AppSettings;
  onSave: (next: AppSettings) => void;
  onClose: () => void;
}

export function SettingsModal({ settings, onSave, onClose }: Props) {
  const [workerUrl, setWorkerUrl] = useState(settings.workerUrl);
  const [accessPin, setAccessPin] = useState(settings.accessPin);
  const [showPin, setShowPin] = useState(false);
  const [targetBand, setTargetBand] = useState(settings.targetBand);
  const [status, setStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [testing, setTesting] = useState(false);

  const aiActive = isAiModeActive(settings);

  async function handleTestAndActivate() {
    setTesting(true);
    const res = await checkWorkerHealth(workerUrl, accessPin);
    setStatus(res);
    setTesting(false);
    if (res.ok) {
      onSave({
        workerUrl: workerUrl.trim().replace(/\/+$/, ""),
        accessPin: accessPin.trim(),
        targetBand,
      });
    }
  }

  function handleSwitchToGuest() {
    setAccessPin("");
    onSave({
      workerUrl: workerUrl.trim().replace(/\/+$/, ""),
      accessPin: "",
      targetBand,
    });
    setStatus({ ok: true, message: "Beralih ke Mode Guest (100% gratis tanpa AI)." });
  }

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    onSave({
      workerUrl: workerUrl.trim().replace(/\/+$/, ""),
      accessPin: accessPin.trim(),
      targetBand,
    });
    onClose();
  }

  function copyShareLink() {
    const url = new URL(window.location.href);
    const effectiveUrl = workerUrl.trim() || BUILTIN_WORKER_URL;
    if (effectiveUrl && !BUILTIN_WORKER_URL) url.searchParams.set("proxy", effectiveUrl);
    if (accessPin.trim()) url.searchParams.set("pin", accessPin.trim());
    navigator.clipboard.writeText(url.toString());
    setStatus({ ok: true, message: "Link akses otomatis berhasil disalin!" });
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>
            <ShieldCheck size={20} /> Mode Akses &amp; Pengaturan
          </h3>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Tutup">
            <X size={20} />
          </button>
        </div>

        <div className={`status-banner ${aiActive ? "ok" : ""}`} style={{ marginBottom: "0.75rem" }}>
          <UserCheck size={16} />
          <span>
            Status saat ini:{" "}
            <strong>{aiActive ? "Mode Akses PIN (AI Aktif)" : "Mode Guest (Tanpa AI)"}</strong>
          </span>
        </div>

        <form onSubmit={handleSave} className="settings-form">
          <div className="field">
            <label>Target Band TOEFL iBT (1.0 – 6.0)</label>
            <input
              type="number"
              step="0.5"
              min="1"
              max="6"
              value={targetBand}
              onChange={(e) => setTargetBand(Number(e.target.value))}
            />
          </div>

          <hr className="divider" />

          <div className="field">
            <label>Access PIN (untuk mengaktifkan AI DeepSeek)</label>
            <div className="input-with-toggle">
              <input
                type={showPin ? "text" : "password"}
                placeholder="Kosongkan jika ingin tetap di Mode Guest"
                value={accessPin}
                onChange={(e) => setAccessPin(e.target.value)}
              />
              <button
                type="button"
                className="input-toggle-btn"
                onClick={() => setShowPin((s) => !s)}
                aria-label={showPin ? "Sembunyikan PIN" : "Tampilkan PIN"}
                title={showPin ? "Sembunyikan PIN" : "Tampilkan PIN"}
              >
                {showPin ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
            <span className="muted small">
              Mode Guest tetap bisa menjalankan Reading, Listening, Adaptive Simulation, dan
              Word-Match Speaking gratis.
            </span>
          </div>

          {!BUILTIN_WORKER_URL ? (
            <div className="field">
              <label>URL Proxy Cloudflare Worker</label>
              <input
                type="url"
                placeholder="https://toefl-deepseek-proxy.username.workers.dev"
                value={workerUrl}
                onChange={(e) => setWorkerUrl(e.target.value)}
              />
            </div>
          ) : (
            <details className="transcript-box">
              <summary>Pengaturan Proxy Lanjutan (Sudah Built-in)</summary>
              <div className="field" style={{ marginTop: "0.5rem" }}>
                <label className="small">Override URL Proxy (opsional)</label>
                <input
                  type="url"
                  placeholder={BUILTIN_WORKER_URL}
                  value={workerUrl}
                  onChange={(e) => setWorkerUrl(e.target.value)}
                />
              </div>
            </details>
          )}

          {status && (
            <div className={`status-banner ${status.ok ? "ok" : "err"}`}>
              {status.ok ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
              <span>{status.message}</span>
            </div>
          )}

          <div className="modal-actions">
            {aiActive && (
              <button type="button" className="btn secondary" onClick={handleSwitchToGuest}>
                Pakai Mode Guest
              </button>
            )}
            <button
              type="button"
              className="btn secondary"
              onClick={handleTestAndActivate}
              disabled={testing}
            >
              {testing ? "Mengecek..." : "Verifikasi PIN"}
            </button>
            {accessPin.trim() && (
              <button type="button" className="btn secondary" onClick={copyShareLink}>
                <Link2 size={15} /> Salin Link Share
              </button>
            )}
            <button type="submit" className="btn primary">
              Simpan
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
