# Cloudflare Worker Proxy untuk DeepSeek + PIN

Worker ini menyimpan `DEEPSEEK_API_KEY` dan `ACCESS_PIN` dengan aman di server Cloudflare (tier gratis: 100.000 request/hari).

## Cara Deploy (Sekali Saja)

1. Install Wrangler CLI (atau pakai `npx wrangler`):
   ```bash
   cd worker
   npx wrangler login
   ```
2. Set secret API Key DeepSeek dan Access PIN untuk teman-temanmu:
   ```bash
   npx wrangler secret put DEEPSEEK_API_KEY
   npx wrangler secret put ACCESS_PIN
   ```
3. (Opsional) Edit `ALLOWED_ORIGIN` di `wrangler.toml` ke URL GitHub Pages kamu, misalnya:
   ```toml
   ALLOWED_ORIGIN = "https://username.github.io"
   ```
4. Deploy:
   ```bash
   npx wrangler deploy
   ```
5. Salin URL Worker yang muncul (misal `https://toefl-deepseek-proxy.username.workers.dev`) dan masukkan di menu **Settings** aplikasi PWA bersama **Access PIN**-nya.
