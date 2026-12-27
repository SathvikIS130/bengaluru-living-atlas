FROM node:24-slim

WORKDIR /app
COPY package.json server.mjs stories.json ./
COPY public ./public

ENV HOST=0.0.0.0
ENV PORT=10000
ENV DATA_DIR=/var/data

EXPOSE 10000
CMD ["node", "server.mjs"]
