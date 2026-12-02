FROM alpine:3.23
RUN apk add --no-cache postgresql17-client age rclone tzdata bash \
    && cp /usr/share/zoneinfo/Asia/Jakarta /etc/localtime \
    && echo "Asia/Jakarta" > /etc/timezone
ENV TZ=Asia/Jakarta
COPY backup.sh restore.sh retention.sh retention-test.sh healthcheck.sh /usr/local/bin/
RUN chmod +x /usr/local/bin/*.sh \
    && echo "0 2 * * * /usr/local/bin/backup.sh" > /etc/crontabs/root
# crond ignores exit codes, so failures are surfaced by BACKUP_HEARTBEAT_URL (dead-man's switch) and this
# HEALTHCHECK (unhealthy when no successful backup for 26 h; no-file grace = 26 h after container start).
HEALTHCHECK --interval=30m --timeout=10s --start-period=1m --retries=1 CMD ["/usr/local/bin/healthcheck.sh"]
# Daily at 02:00 Asia/Jakarta via busybox crond (log to stdout so EasyPanel shows it).
# One-off run: override the command with `backup.sh`.
CMD ["sh", "-c", "date +%s > /tmp/started; exec crond -f -l 8"]
