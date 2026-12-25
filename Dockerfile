FROM python:3.13-slim

WORKDIR /app
ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    HOST=0.0.0.0 \
    PORT=3000 \
    MOVIELIST_DB_PATH=/data/movielist.db

COPY server.py ./
COPY movielist ./movielist
COPY static ./static
RUN mkdir -p /data/uploads \
    && rm -rf /app/static/assets/uploads \
    && ln -s /data/uploads /app/static/assets/uploads

EXPOSE 3000
CMD ["python3", "server.py"]
