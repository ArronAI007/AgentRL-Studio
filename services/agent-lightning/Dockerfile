FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1
WORKDIR /app

COPY python /app/python
RUN pip install --no-cache-dir "/app/python[agent-lightning]"
COPY deployments/agent-lightning/ /app/config/

EXPOSE 8080
CMD ["python", "-m", "agentlightning.server", "--config-path", "/app/config", "--config-name", "server"]
