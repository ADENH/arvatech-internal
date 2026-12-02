FROM alpine:3.23
RUN apk add --no-cache postgresql17-client age rclone tzdata bash \
    && cp /usr/share/zoneinfo/Asia/Jakarta /etc/localtime \
    && echo "Asia/Jakarta" > /etc/timezone
ENV TZ=Asia/Jakarta
COPY backup.sh restore.sh /usr/local/bin/
RUN chmod +x /usr/local/bin/backup.sh /usr/local/bin/restore.sh \
    && echo "0 2 * * * /usr/local/bin/backup.sh" > /etc/crontabs/root
# Daily at 02:00 Asia/Jakarta via busybox crond (log to stdout so EasyPanel shows it).
# One-off run: override the command with `backup.sh`.
CMD ["crond", "-f", "-l", "8"]
