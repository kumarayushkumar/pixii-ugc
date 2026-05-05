# Deploying Pixie UGC to a DigitalOcean droplet

The pipeline is too long-running for serverless (~5–10 min per video), so the demo runs on a single Docker container on a droplet. HTTP Basic Auth gates access so the GCP free credit isn't burned by random visitors.

## 1. Provision the droplet

- **Size:** Basic, $24/mo, 4 GB RAM / 2 vCPU. FFmpeg + Veo polling + the Next.js server fit comfortably. The 1 GB tier OOMs during the keyframe step.
- **Image:** Ubuntu 24.04 LTS x64.
- **Region:** Pick whatever's closest to you for SSH latency. Veo runs on `us-central1` regardless.
- **SSH key:** Add yours during creation.

After it spins up, note the public IPv4. SSH in:

```sh
ssh root@<droplet-ip>
```

## 2. Install Docker

```sh
curl -fsSL https://get.docker.com | sh
# Optional: run docker as non-root
sudo usermod -aG docker $USER
# Re-login or `newgrp docker` to pick up the group.
```

Verify:

```sh
docker --version
docker compose version
```

## 3. Get the code

```sh
git clone <your-repo-url> pixie
cd pixie
```

## 4. Create `.env.production`

This file is loaded by `docker-compose.yml`. Don't commit it.

```ini
# Storyboard + keyframes (Gemini)
GEMINI_API_KEY=...

# Veo 3 — service account JSON pasted as a single-line string.
# The container materializes it to a temp file on startup; no JSON file needed on disk.
GOOGLE_APPLICATION_CREDENTIALS_JSON={"type":"service_account","project_id":"...","private_key":"-----BEGIN PRIVATE KEY-----\\n...\\n-----END PRIVATE KEY-----\\n", ...}
GCP_PROJECT_ID=pixii-ugc
GCP_LOCATION=us-central1

# Voiceover
ELEVENLABS_API_KEY=...
ELEVENLABS_VOICE_ID=21m00Tcm4TlvDq8ikWAM

# (Optional) Whisper word-level captions — currently disabled in pipeline.
# OPENAI_API_KEY=...

# HTTP Basic Auth — leave both blank to disable auth.
ACCESS_USER=reviewer
ACCESS_PASS=<long-random-string>
```

> **Tip:** to flatten a service-account JSON into one line:
> ```sh
> jq -c . your-service-account.json
> ```
> Wrap the result in quotes when assigning.

## 5. Build and start

```sh
docker compose up -d --build
docker compose logs -f pixie
```

First build takes a few minutes (FFmpeg + node_modules). Subsequent rebuilds reuse cached layers.

## 6. Verify

```sh
# Health check (bypasses Basic Auth)
curl http://<droplet-ip>:3000/api/health
# → {"ok":true,"ts":...}

# Browser → http://<droplet-ip>:3000
# Basic Auth popup → log in with ACCESS_USER / ACCESS_PASS → upload a product photo
```

If the page sits silent, `docker compose logs -f pixie` will show the pipeline stepping through storyboard → keyframes → video → voiceover → stitch.

## 7. Updating

```sh
git pull
docker compose up -d --build
```

The `outputs` Docker volume persists previously-generated MP4s across rebuilds.

## 8. (Optional) HTTPS via nginx + certbot

Required only if you want a custom domain. Skip for IP-based demos.

```sh
sudo apt-get install -y nginx certbot python3-certbot-nginx
# /etc/nginx/sites-available/pixie
server {
    listen 80;
    server_name your-domain.com;
    client_max_body_size 25M;
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 900s;
    }
}
sudo ln -s /etc/nginx/sites-available/pixie /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d your-domain.com
```

Then point the droplet to your domain via an A-record and access at `https://your-domain.com`.

## Troubleshooting

- **"GOOGLE_APPLICATION_CREDENTIALS missing"** — JSON env var is set but didn't reach the container. Quote it correctly in `.env.production` (single-line JSON, escaped newlines in `private_key`).
- **`docker compose` hangs on healthcheck** — first request triggers a Next.js compile pass; healthcheck has a 20s `start-period`, but slow droplets may need longer. Check `docker compose logs pixie`.
- **Veo "blocked by safety filter"** — this is upstream content moderation. The pipeline already retries with a safe prompt and falls back to a static keyframe if Veo refuses both attempts.
- **`ElevenLabs 401 detected_unusual_activity`** — free tier blocks suspected-VPN IPs (DigitalOcean IPs commonly flagged). The Starter plan ($5/mo) bypasses this. The pipeline auto-falls-back to GCP TTS otherwise.
