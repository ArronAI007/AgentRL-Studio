# Compose deployment

The local deployment lives at the repository root so `docker compose up` works
without an extra path argument. It starts PostgreSQL, MinIO, the Control API,
the outbox publisher, Pi Worker, the Python verifier worker, and the Web UI.

GPU model servers and training backends are intentionally separate profiles:
connect a vLLM/SGLang endpoint first, then point `model_endpoints` at it.

