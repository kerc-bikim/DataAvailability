FROM python:3.12-alpine

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app ./app
COPY data ./seed

RUN mkdir -p /app/data

EXPOSE 8000

CMD ["sh", "-c", "if [ ! -f /app/data/station-groups.json ] && [ -f /app/seed/station-groups.json ]; then cp /app/seed/station-groups.json /app/data/station-groups.json; fi; exec python -m uvicorn app.main:app --host 0.0.0.0 --port 8000"]
