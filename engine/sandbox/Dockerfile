# Sandbox for agent-made explainer videos when the AI is not Claude Managed
# Agents (for example Gemini). One throwaway container per video: no secrets,
# no host files, a non-root user, and everything the video-explainer skill
# needs installed ahead of time.
#
# Build (from the engine folder):
#   docker build -t rindrow-explainer:1 -f sandbox/Dockerfile .
FROM node:22-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
      python3 python3-venv ffmpeg curl ca-certificates fonts-liberation fonts-noto-color-emoji \
      libnss3 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 libxkbcommon0 libxcomposite1 \
      libxdamage1 libxfixes3 libxrandr2 libgbm1 libasound2 libpango-1.0-0 libcairo2 \
    && rm -rf /var/lib/apt/lists/*

RUN useradd -m -s /bin/bash agent && mkdir -p /work/outputs && chown -R agent:agent /work
COPY --chown=root:root vendor/video-explainer /skill
RUN chmod -R a+rX /skill && chmod +x /skill/scripts/py /skill/scripts/setup.sh

USER agent
WORKDIR /work
# Pre-install what setup.sh would download: numpy venv, HyperFrames and its
# Chrome, and three.js, so runs start fast and need little network.
RUN python3 -m venv /home/agent/.cache/video-explainer/venv \
 && /home/agent/.cache/video-explainer/venv/bin/pip install -q --disable-pip-version-check numpy \
 && npx -y hyperframes@0.9.79 browser ensure \
 && mkdir -p /home/agent/.cache/video-explainer/vendor \
 && curl -fsSL https://cdn.jsdelivr.net/npm/three@0.149.0/build/three.min.js -o /home/agent/.cache/video-explainer/vendor/three.min.js \
 && /skill/scripts/setup.sh

CMD ["sleep", "infinity"]
