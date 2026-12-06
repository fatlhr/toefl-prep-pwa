export interface Env {
  DEEPSEEK_API_KEY: string;
  ACCESS_PIN: string;
  ALLOWED_ORIGIN?: string;
  DEEPSEEK_MODEL?: string;
}

interface EvaluateBody {
  kind: "writing" | "speaking";
  taskType: string;
  prompt: string;
  responseText: string;
  referenceSentence?: string;
}

function corsHeaders(origin: string | null, allowedOrigin = "*"): Record<string, string> {
  if (allowedOrigin === "*") {
    return {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, X-Access-Pin",
      "Access-Control-Max-Age": "86400",
    };
  }
  const allowedList = allowedOrigin
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const matched = origin && allowedList.some((a) => origin === a || origin.startsWith(a));
  const allow = matched && origin ? origin : allowedList[0] || "*";
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Access-Pin",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function jsonResponse(
  data: unknown,
  status: number,
  cors: Record<string, string>,
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...cors,
    },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get("Origin");
    const cors = corsHeaders(origin, env.ALLOWED_ORIGIN || "*");

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }

    const url = new URL(request.url);

    // Health & PIN verification endpoint
    if (url.pathname === "/health" && request.method === "GET") {
      const pin = request.headers.get("X-Access-Pin") || "";
      const pinValid = Boolean(env.ACCESS_PIN) && pin === env.ACCESS_PIN;
      return jsonResponse(
        {
          ok: true,
          hasApiKey: Boolean(env.DEEPSEEK_API_KEY),
          pinValid,
        },
        pinValid ? 200 : 401,
        cors,
      );
    }

    if (url.pathname === "/evaluate" && request.method === "POST") {
      const pin = request.headers.get("X-Access-Pin") || "";
      if (!env.ACCESS_PIN || pin !== env.ACCESS_PIN) {
        return jsonResponse({ error: "Access PIN tidak valid." }, 401, cors);
      }

      if (!env.DEEPSEEK_API_KEY) {
        return jsonResponse(
          { error: "DEEPSEEK_API_KEY belum diset di Cloudflare Worker." },
          500,
          cors,
        );
      }

      let body: EvaluateBody;
      try {
        body = (await request.json()) as EvaluateBody;
      } catch {
        return jsonResponse({ error: "Body JSON tidak valid." }, 400, cors);
      }

      if (!body.responseText || !body.responseText.trim()) {
        return jsonResponse({ error: "Jawaban tidak boleh kosong." }, 400, cors);
      }

      const systemPrompt =
        body.kind === "speaking"
          ? `You are an official TOEFL iBT (2026 format) Speaking examiner.
Evaluate the user's transcribed spoken response fairly on a 0 to 5 scale (increments of 0.5).
Note: This is a speech-to-text transcript, so focus on grammar, vocabulary, fluency/coherence, task completion, and relevance (ignore minor punctuation artifacts).
Respond ONLY with valid JSON matching this schema:
{
  "score": number (0 to 5, step 0.5),
  "summary": "ringkasan evaluasi singkat dalam Bahasa Indonesia (2-3 kalimat)",
  "strengths": ["poin kelebihan dalam Bahasa Indonesia"],
  "deductions": [
    { "quote": "kutipan teks jawaban user", "issue": "penjelasan kesalahan (Bahasa Indonesia)", "fix": "perbaikan yang lebih natural dalam Bahasa Inggris" }
  ],
  "modelRewrite": "contoh jawaban versi perbaikan yang natural dalam Bahasa Inggris berdasarkan ide user"
}`
          : `You are an official TOEFL iBT (2026 format) Writing examiner.
Evaluate the user's written response fairly on a 0 to 5 scale (increments of 0.5) based on organization, grammar accuracy, vocabulary range, and task completion.
Respond ONLY with valid JSON matching this schema:
{
  "score": number (0 to 5, step 0.5),
  "summary": "ringkasan evaluasi singkat dalam Bahasa Indonesia (2-3 kalimat)",
  "strengths": ["poin kelebihan dalam Bahasa Indonesia"],
  "deductions": [
    { "quote": "kutipan kalimat user", "issue": "penjelasan kesalahan (Bahasa Indonesia)", "fix": "perbaikan kalimat dalam Bahasa Inggris" }
  ],
  "modelRewrite": "contoh esai/email versi perbaikan dalam Bahasa Inggris yang mempertahankan ide utama user"
}`;

      const userContent = [
        `Task Type: ${body.taskType}`,
        `Prompt:\n${body.prompt}`,
        body.referenceSentence ? `Target Sentence (Listen & Repeat): ${body.referenceSentence}` : "",
        `User Response:\n${body.responseText}`,
      ]
        .filter(Boolean)
        .join("\n\n");

      const dsRes = await fetch("https://api.deepseek.com/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${env.DEEPSEEK_API_KEY}`,
        },
        body: JSON.stringify({
          model: env.DEEPSEEK_MODEL || "deepseek-chat",
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userContent },
          ],
          response_format: { type: "json_object" },
          temperature: 0.2,
        }),
      });

      if (!dsRes.ok) {
        const errText = await dsRes.text();
        return jsonResponse(
          { error: `DeepSeek API error (${dsRes.status}): ${errText}` },
          502,
          cors,
        );
      }

      const dsJson = (await dsRes.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const rawContent = dsJson.choices?.[0]?.message?.content;
      if (!rawContent) {
        return jsonResponse({ error: "Respons kosong dari DeepSeek." }, 502, cors);
      }

      try {
        const parsed = JSON.parse(rawContent);
        return jsonResponse(parsed, 200, cors);
      } catch {
        return jsonResponse({ error: "Gagal parse JSON dari DeepSeek.", rawContent }, 502, cors);
      }
    }

    if (url.pathname === "/explain" && request.method === "POST") {
      const pin = request.headers.get("X-Access-Pin") || "";
      if (!env.ACCESS_PIN || pin !== env.ACCESS_PIN) {
        return jsonResponse({ error: "Access PIN tidak valid." }, 401, cors);
      }
      if (!env.DEEPSEEK_API_KEY) {
        return jsonResponse(
          { error: "DEEPSEEK_API_KEY belum diset di Cloudflare Worker." },
          500,
          cors,
        );
      }

      let body: {
        section: string;
        stimulus?: string;
        question: string;
        options?: Array<{ id: string; text: string }>;
        correctAnswer: string;
        userAnswer?: string;
      };
      try {
        body = await request.json();
      } catch {
        return jsonResponse({ error: "Body JSON tidak valid." }, 400, cors);
      }

      const optsText = (body.options || [])
        .map((o) => `${o.id.toUpperCase()}. ${o.text}`)
        .join("\n");

      const dsRes = await fetch("https://api.deepseek.com/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${env.DEEPSEEK_API_KEY}`,
        },
        body: JSON.stringify({
          model: env.DEEPSEEK_MODEL || "deepseek-chat",
          messages: [
            {
              role: "system",
              content:
                "Kamu adalah tutor TOEFL iBT. Jelaskan dengan singkat, jelas, dan ramah dalam Bahasa Indonesia mengapa jawaban benar itu tepat dan mengapa pilihan lain (terutama pilihan user jika salah) kurang tepat. Maksimal 4-5 kalimat.",
            },
            {
              role: "user",
              content: [
                `Seksi: ${body.section}`,
                body.stimulus ? `Konteks/Teks:\n${body.stimulus.slice(0, 1500)}` : "",
                `Pertanyaan: ${body.question}`,
                optsText ? `Pilihan:\n${optsText}` : "",
                `Jawaban Benar: ${body.correctAnswer}`,
                body.userAnswer ? `Jawaban User: ${body.userAnswer}` : "",
              ]
                .filter(Boolean)
                .join("\n\n"),
            },
          ],
          temperature: 0.2,
        }),
      });

      if (!dsRes.ok) {
        const errText = await dsRes.text();
        return jsonResponse({ error: `DeepSeek error (${dsRes.status}): ${errText}` }, 502, cors);
      }
      const dsJson = (await dsRes.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const explanation = dsJson.choices?.[0]?.message?.content?.trim() || "";
      return jsonResponse({ explanation }, 200, cors);
    }

    return jsonResponse({ error: "Not found" }, 404, cors);
  },
};
