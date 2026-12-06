import type { AiEvaluationResult } from "../types";
import { CheckCircle2, AlertCircle, Sparkles } from "lucide-react";

export function AiReportCard({ report }: { report: AiEvaluationResult }) {
  return (
    <div className="card ai-report">
      <div className="ai-report-header">
        <div className="ai-badge">
          <Sparkles size={16} />
          <span>Evaluasi AI (DeepSeek)</span>
        </div>
        <div className="ai-score-pill">
          Skor: <strong>{report.score.toFixed(1)}</strong> / 5.0
        </div>
      </div>

      <p className="ai-summary">{report.summary}</p>

      {report.strengths?.length > 0 && (
        <div className="ai-section">
          <h4>
            <CheckCircle2 size={16} className="text-teal" /> Kelebihan
          </h4>
          <ul>
            {report.strengths.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ul>
        </div>
      )}

      {report.deductions?.length > 0 && (
        <div className="ai-section">
          <h4>
            <AlertCircle size={16} className="text-amber" /> Poin Perbaikan
          </h4>
          <div className="deduction-list">
            {report.deductions.map((d, i) => (
              <div key={i} className="deduction-item">
                {d.quote && <div className="deduction-quote">"{d.quote}"</div>}
                <div className="deduction-issue">{d.issue}</div>
                {d.fix && (
                  <div className="deduction-fix">
                    <strong>Saran:</strong> {d.fix}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {report.modelRewrite && (
        <div className="ai-section">
          <h4>Contoh Jawaban Lebih Natural (Model Rewrite)</h4>
          <blockquote className="model-rewrite">{report.modelRewrite}</blockquote>
        </div>
      )}
    </div>
  );
}
