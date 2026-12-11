FROM node:24-alpine
WORKDIR /app
COPY services/telegram-kp-bot/server.mjs ./server.mjs
ENV PORT=3000
EXPOSE 3000
CMD ["node", "server.mjs"]
