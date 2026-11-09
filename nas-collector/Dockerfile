FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 TZ=Asia/Taipei
WORKDIR /app
COPY requirements.txt /app/requirements.txt
RUN apt-get update && apt-get install -y --no-install-recommends tzdata ca-certificates && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir --disable-pip-version-check -r /app/requirements.txt && mkdir -p /app/data && chown 1026:100 /app/data
COPY main.py /app/main.py
COPY config.example.json /app/config.json
COPY sectors.example.json /app/sectors.json
COPY daily-publisher/daily_publish_v036.sh /app/daily-publisher/daily_publish_v036.sh
RUN chmod 755 /app && chmod 644 /app/main.py /app/config.json /app/sectors.json /app/daily-publisher/daily_publish_v036.sh
USER 1026:100
ENTRYPOINT ["python", "/app/main.py", "--config", "/app/config.json"]
CMD ["--help"]
