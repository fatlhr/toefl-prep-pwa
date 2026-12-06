import { useRef, useState } from "react";
import type { AttemptRecord, SectionKind } from "../types";
import { roundHalf } from "../lib/scoring";
import { exportAttemptsCsv, exportBackupJson, importBackupJson } from "../lib/backup";
import {
  BarChart3,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Printer,
  Upload,
  AlertTriangle,
} from "lucide-react";

interface Props {
  attempts: AttemptRecord[];
  targetBand: number;
  onRestored: (attempts: AttemptRecord[]) => void;
}

export function ProgressView({ attempts, targetBand, onRestored }: Props) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const sections: SectionKind[] = ["reading", "listening", "speaking", "writing"];

  const sectionStats = sections.map((sec) => {
    const list = attempts.filter((a) => a.section === sec);
    const latest = list[0]?.bandScore;
    const avg =
      list.length > 0
        ? list.reduce((sum, a) => sum + a.bandScore, 0) / list.length
        : undefined;
    return { sec, count: list.length, latest, avg };
  });

  const latestBands = sectionStats
    .map((s) => s.latest)
    .filter((v): v is number => v !== undefined);
  const overallBand =
    latestBands.length > 0
      ? roundHalf(latestBands.reduce((a, b) => a + b, 0) / latestBands.length)
      : null;

  const categoryTotals: Record<string, { correct: number; total: number }> = {};
  for (const att of attempts) {
    if (!att.categoryBreakdown) continue;
    for (const [cat, val] of Object.entries(att.categoryBreakdown)) {
      if (!categoryTotals[cat]) categoryTotals[cat] = { correct: 0, total: 0 };
      categoryTotals[cat].correct += val.correct;
      categoryTotals[cat].total += val.total;
    }
  }
  const categories = Object.entries(categoryTotals).sort(
    (a, b) => a[1].correct / Math.max(1, a[1].total) - b[1].correct / Math.max(1, b[1].total),
  );

  async function handleFileImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const res = await importBackupJson(file);
      onRestored(res.attempts);
      setNotice({
        ok: true,
        text: `Berhasil memulihkan ${res.importedCount} riwayat latihan dari file backup.`,
      });
    } catch (err) {
      setNotice({
        ok: false,
        text: err instanceof Error ? err.message : "Gagal membaca file backup.",
      });
    } finally {
      e.target.value = "";
    }
  }

  return (
    <div className="report-wrap">
      {/* Report Header & Export Actions */}
      <section className="card report-header-card">
        <div className="report-header-top">
          <div>
            <span className="pill">Laporan Progres</span>
            <h2 style={{ margin: "0.35rem 0 0.2rem" }}>TOEFL iBT Study &amp; Score Report</h2>
            <p className="muted small" style={{ margin: 0 }}>
              Dicetak / diekspor pada {new Date().toLocaleDateString("id-ID", { dateStyle: "long" })}
            </p>
          </div>

          <div className="report-actions no-print">
            <button
              type="button"
              className="btn primary small"
              onClick={() => window.print()}
              disabled={attempts.length === 0}
            >
              <Printer size={15} /> Cetak / PDF
            </button>
            <button
              type="button"
              className="btn secondary small"
              onClick={() => exportAttemptsCsv(attempts)}
              disabled={attempts.length === 0}
            >
              <FileSpreadsheet size={15} /> Export CSV
            </button>
            <button
              type="button"
              className="btn secondary small"
              onClick={() => void exportBackupJson()}
            >
              <Download size={15} /> Backup (.json)
            </button>
            <button
              type="button"
              className="btn secondary small"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={15} /> Restore (.json)
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              style={{ display: "none" }}
              onChange={handleFileImport}
            />
          </div>
        </div>

        {notice && (
          <div className={`status-banner ${notice.ok ? "ok" : "err"}`} style={{ marginTop: "0.9rem" }}>
            {notice.ok ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
            <span>{notice.text}</span>
          </div>
        )}

        {/* Executive KPI Strip */}
        <div className="report-kpi-grid">
          <div className="report-kpi">
            <span className="muted small">Overall Band (Estimasi)</span>
            <strong className="tabular kpi-val">
              {overallBand !== null ? overallBand.toFixed(1) : "—"}
            </strong>
          </div>
          <div className="report-kpi">
            <span className="muted small">Target Band</span>
            <strong className="tabular kpi-val">{targetBand.toFixed(1)}</strong>
          </div>
          <div className="report-kpi">
            <span className="muted small">Total Sesi Selesai</span>
            <strong className="tabular kpi-val">{attempts.length}</strong>
          </div>
          <div className="report-kpi">
            <span className="muted small">Seksi Tercapai Target</span>
            <strong className="tabular kpi-val">
              {sectionStats.filter((s) => s.latest !== undefined && s.latest >= targetBand).length} / 4
            </strong>
          </div>
        </div>
      </section>

      {/* Section Breakdown */}
      <section className="card">
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.9rem" }}>
          <BarChart3 size={19} style={{ color: "var(--bp-blue)" }} />
          <h3 style={{ margin: 0 }}>Ringkasan Performa per Seksi</h3>
        </div>

        <div className="bank-grid" style={{ marginBottom: 0 }}>
          {sectionStats.map((st) => {
            const pct = st.latest ? Math.min(100, (st.latest / 6) * 100) : 0;
            const meetsTarget = st.latest !== undefined && st.latest >= targetBand;
            return (
              <div key={st.sec} className="report-sec-box">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span className="pill">{st.sec}</span>
                  <span className="muted small tabular">{st.count} sesi</span>
                </div>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "baseline",
                    margin: "0.55rem 0 0.35rem",
                  }}
                >
                  <strong style={{ fontSize: "1.35rem" }} className="tabular">
                    {st.latest !== undefined ? `Band ${st.latest.toFixed(1)}` : "—"}
                  </strong>
                  {st.latest !== undefined && (
                    <span className={`small ${meetsTarget ? "text-teal" : "text-amber"}`}>
                      {meetsTarget ? "Tercapai" : "Di bawah target"}
                    </span>
                  )}
                </div>
                <div className="progress-track">
                  <div
                    className={`progress-fill ${meetsTarget ? "teal" : ""}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <div className="muted small tabular" style={{ marginTop: "0.35rem" }}>
                  {st.avg !== undefined
                    ? `Rata-rata: ${st.avg.toFixed(1)} • Target: ${targetBand.toFixed(1)}`
                    : `Target: ${targetBand.toFixed(1)}`}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Category Accuracy */}
      <section className="card">
        <h3 style={{ marginTop: 0 }}>Akurasi per Kategori Soal</h3>
        {categories.length === 0 ? (
          <p className="muted small">
            Belum ada rincian kategori. Selesaikan minimal 1 latihan Reading, Listening, atau
            Writing.
          </p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
            {categories.map(([cat, val]) => {
              const pct = val.total > 0 ? Math.round((val.correct / val.total) * 100) : 0;
              return (
                <div key={cat}>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: "0.9rem",
                      marginBottom: "0.25rem",
                    }}
                  >
                    <strong>{cat}</strong>
                    <span className="tabular muted">
                      {val.correct}/{val.total} ({pct}%)
                    </span>
                  </div>
                  <div className="progress-track">
                    <div
                      className={`progress-fill ${pct >= 75 ? "teal" : pct < 50 ? "amber" : ""}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Detailed Report Table */}
      <section className="card">
        <h3 style={{ marginTop: 0 }}>Tabel Riwayat Skor Lengkap</h3>
        {attempts.length === 0 ? (
          <p className="muted small">Belum ada data latihan untuk ditampilkan.</p>
        ) : (
          <div className="table-scroll">
            <table className="report-table">
              <thead>
                <tr>
                  <th>Tanggal</th>
                  <th>Seksi</th>
                  <th>Paket Soal</th>
                  <th>Detail</th>
                  <th>Band</th>
                </tr>
              </thead>
              <tbody>
                {attempts.map((a) => (
                  <tr key={a.id}>
                    <td className="tabular muted small">
                      {new Date(a.createdAt).toLocaleString("id-ID")}
                    </td>
                    <td>
                      <span className="pill">{a.section}</span>
                    </td>
                    <td>
                      <strong>{a.title}</strong>
                    </td>
                    <td className="muted small">{a.summaryText || "—"}</td>
                    <td>
                      <span className="band-pill tabular">{a.bandScore.toFixed(1)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
