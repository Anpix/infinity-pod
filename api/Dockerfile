FROM public.ecr.aws/docker/library/node:24-alpine

ENV NODE_ENV=production \
    PORT=8080 \
    HOST=0.0.0.0 \
    DATA_DIR=/data \
    NODE_OPTIONS=--max-old-space-size=64

WORKDIR /app
COPY package.json server.js ./
RUN mkdir -p /data && chown node:node /data

USER node
EXPOSE 8080
CMD ["node", "--disable-warning=ExperimentalWarning", "server.js"]
