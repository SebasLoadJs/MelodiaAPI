# MelodiaAPI — Node.js API (Spotify/YouTube). Necesita chromium (puppeteer-core),
# ffmpeg y yt-dlp. Spotify Direct es opt-in; Zotify se provisiona externamente.
#
# Multi-stage: la etapa builder compila las deps nativas (iltorb/brotli vía node-gyp,
# que requieren python3 + toolchain); la imagen final no arrastra esas herramientas.

FROM node:24-bookworm-slim AS builder
RUN apt-get update && apt-get install -y --no-install-recommends \
        python3 make g++ ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /build
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# ---------- runtime ----------
FROM node:24-bookworm-slim
ENV NODE_ENV=production \
    PUPPETEER_SKIP_DOWNLOAD=true

# Runtime: chromium para puppeteer + ffmpeg para yt-dlp + fuentes/ca-certs.
RUN apt-get update && apt-get install -y --no-install-recommends \
        chromium \
        ffmpeg \
        libchromaprint-tools \
        poppler-utils \
        tesseract-ocr \
        tesseract-ocr-eng \
        tesseract-ocr-spa \
        espeak-ng \
        ca-certificates \
        curl \
        fonts-liberation \
    && curl -fsSL https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux \
        -o /usr/local/bin/yt-dlp \
    && chmod +x /usr/local/bin/yt-dlp \
    && apt-get purge -y curl && apt-get autoremove -y \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /home/MelodiaAPI

# node_modules ya compilado desde el builder
COPY --from=builder /build/node_modules ./node_modules
# Código de la app (.env y data/ se montan como volumen)
COPY . .

ENV PORT=4000 \
    YTDLP_BIN=/usr/local/bin/yt-dlp \
    YTDLP_IP_FAMILY=4

EXPOSE 4000

CMD ["node", "--no-deprecation", "index.js"]
