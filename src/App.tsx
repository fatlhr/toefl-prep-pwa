import { useEffect, useMemo, useState } from "react";
import type { AppSettings, AttemptRecord, SectionKind, SetManifestEntry } from "./types";
import { clearAttempts, listAttempts, loadSettings, saveSettings } from "./lib/storage";
import { roundHalf } from "./lib/scoring";
import { isAiModeActive } from "./lib/aiClient";
import {
  clearActiveSession,
  loadActiveSession,
  type SavedExamSession,
} from "./lib/sessionStore";
import { SettingsModal } from "./components/SettingsModal";
import { BlueprintExam, type AnySet } from "./components/BlueprintExam";
import { ProgressView } from "./components/ProgressView";
import {
  BarChart3,
  BookOpen,
  CheckCircle2,
  Download,
  Library,
  Lock,
  Play,
  RotateCcw,
  Settings,
  Trash2,
  X,
} from "lucide-react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const RECENT_SIM_KEY = "toefl_pwa_recent_sim_sets_v1";

function pickUnseenSet(
  pool: SetManifestEntry[],
  recentIds: string[],
): SetManifestEntry | undefined {
  if (pool.length === 0) return undefined;
  const fresh = pool.filter((p) => !recentIds.includes(p.id));
  const candidates = fresh.length > 0 ? fresh : pool;
  return candidates[Math.floor(Math.random() * candidates.length)];
}

export function App() {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [showSettings, setShowSettings] = useState(false);
  const [homeTab, setHomeTab] = useState<"simulation" | "bank" | "progress">("simulation");
  const [bankFilter, setBankFilter] = useState<"all" | SectionKind>("all");
  const [bankQuery, setBankQuery] = useState("");
  const [installDismissed, setInstallDismissed] = useState(false);

  const [manifest, setManifest] = useState<SetManifestEntry[]>([]);
  const [attempts, setAttempts] = useState<AttemptRecord[]>([]);
  const [savedSession, setSavedSession] = useState<SavedExamSession | null>(() =>
    loadActiveSession(),
  );
  const [loadingExam, setLoadingExam] = useState(false);
  const [activeExam, setActiveExam] = useState<{
    mode: "simulation" | "bank";
    sets: AnySet[];
    initialSession?: SavedExamSession | null;
  } | null>(null);

  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const proxy = params.get("proxy");
    const pin = params.get("pin");
    if (proxy || pin) {
      const next: AppSettings = {
        ...loadSettings(),
        ...(proxy ? { workerUrl: proxy.trim().replace(/\/+$/, "") } : {}),
        ...(pin ? { accessPin: pin.trim() } : {}),
      };
      saveSettings(next);
      setSettings(next);
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, []);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  useEffect(() => {
    fetch("./data/manifest.json")
      .then((r) => r.json())
      .then((data: SetManifestEntry[]) => setManifest(data))
      .catch(() => setManifest([]));

    listAttempts().then(setAttempts).catch(() => setAttempts([]));
  }, []);

  async function startRealSimulation() {
    if (manifest.length === 0) return;
    setLoadingExam(true);
    try {
      let recent: string[] = [];
      try {
        recent = JSON.parse(localStorage.getItem(RECENT_SIM_KEY) || "[]");
      } catch {
        recent = [];
      }

      const kinds: SectionKind[] = ["reading", "listening", "speaking", "writing"];
      const pickedEntries = kinds
        .map((k) => pickUnseenSet(manifest.filter((m) => m.kind === k), recent))
        .filter((e): e is SetManifestEntry => Boolean(e));

      const fetched = await Promise.all(
        pickedEntries.map((e) =>
          fetch(`./data/${e.file}`).then((r) => r.json() as Promise<AnySet>),
        ),
      );

      const nextRecent = [...pickedEntries.map((e) => e.id), ...recent].slice(0, 24);
      localStorage.setItem(RECENT_SIM_KEY, JSON.stringify(nextRecent));
      clearActiveSession();
      setSavedSession(null);

      setActiveExam({ mode: "simulation", sets: fetched });
    } finally {
      setLoadingExam(false);
    }
  }

  async function openBankSet(entry: SetManifestEntry) {
    setLoadingExam(true);
    try {
      const data = (await fetch(`./data/${entry.file}`).then((r) => r.json())) as AnySet;
      clearActiveSession();
      setSavedSession(null);
      setActiveExam({ mode: "bank", sets: [data] });
    } finally {
      setLoadingExam(false);
    }
  }

  function resumeSavedSession() {
    if (!savedSession) return;
    setActiveExam({
      mode: savedSession.mode,
      sets: savedSession.sets,
      initialSession: savedSession,
    });
  }

  async function handleInstallPwa() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === "accepted") setInstallPrompt(null);
  }

  const filteredBank = useMemo(() => {
    const q = bankQuery.trim().toLowerCase();
    return manifest.filter((m) => {
      if (bankFilter !== "all" && m.kind !== bankFilter) return false;
      if (
        q &&
        !m.title.toLowerCase().includes(q) &&
        !(m.subtitle || "").toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [manifest, bankFilter, bankQuery]);

  const latestBySection: Partial<Record<SectionKind, number>> = {};
  for (const att of attempts) {
    if (latestBySection[att.section] === undefined) {
      latestBySection[att.section] = att.bandScore;
    }
  }
  const sectionBands = Object.values(latestBySection);
  const overallBand =
    sectionBands.length > 0
      ? roundHalf(sectionBands.reduce((a, b) => a + b, 0) / sectionBands.length)
      : null;

  const aiReady = isAiModeActive(settings);

  if (activeExam) {
    return (
      <>
        <BlueprintExam
          mode={activeExam.mode}
          sets={activeExam.sets}
          initialSession={activeExam.initialSession}
          settings={settings}
          onExit={() => {
            setActiveExam(null);
            setSavedSession(loadActiveSession());
          }}
          onAttemptSaved={(att) => setAttempts((p) => [att, ...p])}
          onOpenSettings={() => setShowSettings(true)}
        />
        {showSettings && (
          <SettingsModal
            settings={settings}
            onSave={(next) => {
              saveSettings(next);
              setSettings(next);
            }}
            onClose={() => setShowSettings(false)}
          />
        )}
      </>
    );
  }

  const counts = {
    all: manifest.length,
    reading: manifest.filter((m) => m.kind === "reading").length,
    listening: manifest.filter((m) => m.kind === "listening").length,
    speaking: manifest.filter((m) => m.kind === "speaking").length,
    writing: manifest.filter((m) => m.kind === "writing").length,
  };

  return (
    <div className="app-shell">
      {/* Compact 1-row Topbar */}
      <header className="topbar">
        <button type="button" className="brand" onClick={() => setHomeTab("simulation")}>
          <span className="brand-mark">TOEFL</span>
          <span className="brand-text">
            <strong>TOEFL Prep</strong>
            <span className="brand-sub">Format 2026 • {manifest.length} Paket</span>
          </span>
        </button>

        <div className="topbar-actions">
          <button
            type="button"
            className={`status-chip ${aiReady ? "ok" : "warn"}`}
            onClick={() => setShowSettings(true)}
            title="Ubah Mode Akses (Guest / PIN)"
          >
            {aiReady ? <CheckCircle2 size={14} /> : <Lock size={14} />}
            <span className="desktop-only">{aiReady ? "Akses PIN (AI)" : "Guest Mode"}</span>
            <span className="mobile-only">{aiReady ? "AI" : "Guest"}</span>
          </button>
          <button
            type="button"
            className="icon-btn topbar-settings-btn"
            onClick={() => setShowSettings(true)}
            aria-label="Pengaturan"
          >
            <Settings size={18} />
          </button>
        </div>
      </header>

      <main className="main-container">
        {/* Optional Dismissible PWA Install Banner */}
        {installPrompt && !installDismissed && (
          <div className="install-banner no-print">
            <div className="install-banner-text">
              <Download size={16} />
              <span>Pasang sebagai aplikasi di HP/Desktop</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "0.35rem" }}>
              <button type="button" className="btn teal small" onClick={handleInstallPwa}>
                Install
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setInstallDismissed(true)}
                aria-label="Tutup banner install"
              >
                <X size={16} />
              </button>
            </div>
          </div>
        )}

        {/* Auto-Save Resume Banner */}
        {savedSession && (
          <div className="resume-banner no-print">
            <div>
              <strong>Lanjutkan Sesi Terakhir</strong>
              <div className="muted small">
                {savedSession.mode === "simulation" ? "Simulasi Real" : "Bank Soal"} •{" "}
                {savedSession.sets[savedSession.sectionIdx]?.kind.toUpperCase()} (No.{" "}
                {savedSession.stepIdx + 1})
              </div>
            </div>
            <div style={{ display: "flex", gap: "0.45rem" }}>
              <button
                type="button"
                className="btn secondary small"
                onClick={() => {
                  clearActiveSession();
                  setSavedSession(null);
                }}
              >
                Buang
              </button>
              <button type="button" className="btn primary small" onClick={resumeSavedSession}>
                <RotateCcw size={14} /> Lanjut
              </button>
            </div>
          </div>
        )}

        {/* Desktop Mode Switcher (Hidden on Mobile, replaced by Bottom Nav) */}
        <div className="home-tabs desktop-only" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={homeTab === "simulation"}
            className={`home-tab ${homeTab === "simulation" ? "active" : ""}`}
            onClick={() => setHomeTab("simulation")}
          >
            <Play size={15} /> Simulasi Real
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={homeTab === "bank"}
            className={`home-tab ${homeTab === "bank" ? "active" : ""}`}
            onClick={() => setHomeTab("bank")}
          >
            <Library size={15} /> Bank Soal ({manifest.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={homeTab === "progress"}
            className={`home-tab ${homeTab === "progress" ? "active" : ""}`}
            onClick={() => setHomeTab("progress")}
          >
            <BarChart3 size={15} /> Progress
          </button>
        </div>

        {homeTab === "simulation" && (
          <>
            {/* Compact Band Summary Strip */}
            <section className="score-strip">
              <div className="score-strip-item">
                <span className="muted small">Estimasi Band</span>
                <strong className="score-strip-val tabular">
                  {overallBand !== null ? overallBand.toFixed(1) : "—"}
                </strong>
              </div>
              <div className="score-strip-divider" />
              <div className="score-strip-item">
                <span className="muted small">Target</span>
                <strong className="score-strip-val tabular">{settings.targetBand.toFixed(1)}</strong>
              </div>
              <div className="score-strip-divider" />
              <div className="score-strip-item">
                <span className="muted small">Latihan</span>
                <strong className="score-strip-val tabular">{attempts.length}</strong>
              </div>
            </section>

            {/* Clean Real Simulation Card */}
            <section className="card hero-card">
              <div className="hero-left">
                <h1>Simulasi Real TOEFL iBT</h1>
                <p className="muted hero-desc">
                  Alur ujian 2026 berurutan dengan <strong>Adaptive 2-Stage</strong> (Reading &amp;
                  Listening) dan paket soal acak baru tiap sesi.
                </p>

                <div className="sim-flow-pills">
                  <span className="sim-step-pill">1. Reading</span>
                  <span className="sim-step-pill">2. Listening</span>
                  <span className="sim-step-pill">3. Speaking</span>
                  <span className="sim-step-pill">4. Writing</span>
                </div>

                <div className="hero-cta-row">
                  <button
                    type="button"
                    className="btn primary large hero-primary-btn"
                    disabled={loadingExam || manifest.length === 0}
                    onClick={startRealSimulation}
                  >
                    <Play size={16} />
                    {loadingExam ? "Menyiapkan Soal..." : "Mulai Simulasi Real"}
                  </button>

                  {!aiReady && (
                    <button
                      type="button"
                      className="btn secondary hero-secondary-btn"
                      onClick={() => setShowSettings(true)}
                    >
                      <Lock size={15} /> Aktifkan AI (PIN)
                    </button>
                  )}
                </div>
              </div>
            </section>
          </>
        )}

        {homeTab === "bank" && (
          <section style={{ marginBottom: "1.5rem" }}>
            <div className="bank-controls">
              <input
                type="search"
                className="search-input"
                placeholder="Cari topik atau kategori..."
                value={bankQuery}
                onChange={(e) => setBankQuery(e.target.value)}
              />

              <div className="filter-pills">
                {(
                  [
                    ["all", `Semua (${counts.all})`],
                    ["reading", `Reading (${counts.reading})`],
                    ["listening", `Listening (${counts.listening})`],
                    ["speaking", `Speaking (${counts.speaking})`],
                    ["writing", `Writing (${counts.writing})`],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className={`filter-pill ${bankFilter === key ? "active" : ""}`}
                    onClick={() => setBankFilter(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="bank-grid">
              {filteredBank.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  className="bank-card"
                  disabled={loadingExam}
                  onClick={() => openBankSet(entry)}
                >
                  <div>
                    <span className="pill">{entry.kind}</span>
                    <div className="bank-card-title" style={{ marginTop: "0.4rem" }}>
                      {entry.title}
                    </div>
                    {entry.subtitle && (
                      <div className="muted small" style={{ marginTop: "0.18rem" }}>
                        {entry.subtitle}
                      </div>
                    )}
                  </div>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      width: "100%",
                    }}
                  >
                    <span className="muted small">
                      <BookOpen size={13} style={{ verticalAlign: "middle" }} /> Belajar
                    </span>
                    <span className="go-label">Buka →</span>
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}

        {homeTab === "progress" && (
          <ProgressView
            attempts={attempts}
            targetBand={settings.targetBand}
            onRestored={(nextAttempts) => {
              setAttempts(nextAttempts);
              setSettings(loadSettings());
            }}
          />
        )}

        {/* Local History (shown on Simulation tab only to keep Bank & Progress focused) */}
        {homeTab === "simulation" && (
          <section className="card no-print">
            <div className="history-head">
              <h3>Riwayat Terbaru</h3>
              {attempts.length > 0 && (
                <button
                  type="button"
                  className="btn secondary small"
                  onClick={async () => {
                    await clearAttempts();
                    setAttempts([]);
                  }}
                >
                  <Trash2 size={14} /> Hapus
                </button>
              )}
            </div>

            {attempts.length === 0 ? (
              <p className="muted small" style={{ margin: 0 }}>
                Belum ada riwayat. Mulai <strong>Simulasi Real</strong> atau pelajari paket di{" "}
                <strong>Bank Soal</strong>.
              </p>
            ) : (
              <div className="history-list">
                {attempts.slice(0, 8).map((a) => (
                  <div key={a.id} className="history-row">
                    <div>
                      <span className="pill small">{a.section}</span> <strong>{a.title}</strong>
                      <div className="muted small">
                        {new Date(a.createdAt).toLocaleString("id-ID")} • {a.summaryText}
                      </div>
                    </div>
                    <div className="band-pill tabular">Band {a.bandScore.toFixed(1)}</div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </main>

      {/* Native-style Mobile Bottom Navigation Bar */}
      <nav className="mobile-bottom-nav no-print" aria-label="Navigasi Utama">
        <button
          type="button"
          className={`mbn-item ${homeTab === "simulation" ? "active" : ""}`}
          onClick={() => setHomeTab("simulation")}
        >
          <Play size={20} />
          <span>Simulasi</span>
        </button>
        <button
          type="button"
          className={`mbn-item ${homeTab === "bank" ? "active" : ""}`}
          onClick={() => setHomeTab("bank")}
        >
          <Library size={20} />
          <span>Bank Soal</span>
        </button>
        <button
          type="button"
          className={`mbn-item ${homeTab === "progress" ? "active" : ""}`}
          onClick={() => setHomeTab("progress")}
        >
          <BarChart3 size={20} />
          <span>Progress</span>
        </button>
      </nav>

      {showSettings && (
        <SettingsModal
          settings={settings}
          onSave={(next) => {
            saveSettings(next);
            setSettings(next);
          }}
          onClose={() => setShowSettings(false)}
        />
      )}
    </div>
  );
}
export default App;
