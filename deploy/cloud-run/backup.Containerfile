FROM docker.io/library/postgres:18-alpine
RUN apk add --no-cache curl jq
COPY backup.sh /usr/local/bin/portfolio-backup
ENTRYPOINT ["sh", "/usr/local/bin/portfolio-backup"]
