FROM python:3.11-slim
RUN apt-get update && apt-get install -y --no-install-recommends libglib2.0-0 && rm -rf /var/lib/apt/lists/*
WORKDIR /omr
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY omr_core.py app.py ./
EXPOSE 8001
CMD ["gunicorn", "-b", "0.0.0.0:8001", "-w", "2", "app:app"]
