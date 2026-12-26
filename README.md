# AgentRL Studio

AgentRL Studio 是 Agent、环境、Reward、轨迹和训练框架之间的控制层与数据层。
当前仓库提供阶段一的可运行 MVP：可复现 Rollout、标准 `Episode`、确定性
Verifier、内容寻址产物、PostgreSQL outbox、pg-boss 和独立 Pi / Python Worker。

## 架构

```mermaid
flowchart LR
    Web["Next.js ↗ Web UI"] --> API["Fastify Control API"]
    API --> DB[(PostgreSQL)]
    API --> Store[(MinIO / S3)]
    API --> Outbox["Outbox + pg-boss"]
    Outbox --> Pi["Pi Worker"]
    Outbox --> Py["Python Verifier Worker"]
    Pi --> Sandbox["Per-rollout Docker Sandbox"]
    Pi --> Store
    Py --> Store
    Py --> Reward["Deterministic Reward"]
```

边界固定如下：

- TypeScript 拥有 UI、Control API、Pi Worker 和通用 Harness 进程运行时。
- Python 拥有轨迹模型、Verifier、数据集导出和训练后端适配器。
- Worker 不连接 Control DB；通过带内部令牌的 HTTP 租约领取任务并上传回执。
- Control Worker 只发布事务 outbox，使用 `singletonKey` 保证重复投递幂等。
- 大对象写入内容寻址的本地存储或 S3/MinIO；数据库只保存 URI、类型、大小和 SHA-256。
- Pi Session / stdout 是原始证据；`agentrl.episode/v1` 是平台训练数据。

`.proto` 是版本化协议源；阶段一内部载荷使用同形 JSON，后续可直接生成
ConnectRPC 客户端而不改变领域对象。

## 已实现范围

| 层 | 已实现 |
|---|---|
| 控制面 | Fastify REST、RBAC 令牌边界、项目/任务/实验/模型/Verifier 注册、Rollout 状态机、SSE |
| 持久化 | Drizzle schema、SQL migration、PostgreSQL、事务 outbox、pg-boss 队列 |
| 存储 | 本地文件系统与 S3/MinIO 两种内容寻址 Adapter |
| Pi Worker | HTTP 租约、Docker per-rollout Sandbox、事件归一到 Episode、原始 Session、最终状态归档 |
| Python Worker | 下载状态、防路径穿越解包、运行确定性命令 Verifier、上传 Reward |
| 环境与数据 | Harbor 本地任务包导入、Episode/Reward schema、带血缘的确定性 JSONL 导出 |
| 训练适配层 | 能力声明、`TrainerBackend` 接口、库级 `AgentLightningBridge`；未安装时 fail closed |
| Web | 真实 API 驱动的 Rollout ledger、证据栏、SSE 事件流和 Rollout 提交 |

Agent Lightning 的实际训练桥接、Harbor CLI 导入和 GPU 模型服务属于下一阶段；
当前不会把未安装的后端伪装成可用。

## 本地启动

要求 Node.js 22、pnpm 9、Python 3.12、Docker Compose。

```bash
cp .env.example .env
# 设置 AGENTRL_SANDBOX_HOST_ROOT 为当前仓库的绝对路径
docker compose up --build
```

打开 <http://localhost:3000>。默认种子任务执行
`examples/tasks/calculator`，模型端点指向 `host.docker.internal:8000/v1`；
请先启动 vLLM 或 SGLang 的 OpenAI-compatible endpoint。

没有模型服务时，可以运行仓库自带的 Pi-compatible smoke harness。它只用于
验证控制面、Sandbox、轨迹和 Verifier 闭环：

```bash
export AGENTRL_PI_EXECUTABLE=node
export AGENTRL_PI_ARGS_JSON='["/opt/agentrl/pi-compatible-smoke.mjs"]'
export AGENTRL_SANDBOX_NETWORK=none
docker compose up --build
```

macOS Docker Desktop 若使用用户级 socket，请在 `.env` 中设置
`AGENTRL_DOCKER_SOCKET`。

## 开发与测试

```bash
pnpm install
pnpm typecheck
pnpm test

uv sync --all-packages
uv run pytest python/tests
uv run ruff check python
```

不启动服务也可验证 Python 轨迹与数据集工具：

```bash
PYTHONPATH=python python -m agentrl.cli validate-episode \
  examples/episodes/calculator-sample.episode.json

PYTHONPATH=python python -m agentrl.cli export-episodes \
  --output /tmp/calculator.dataset.jsonl \
  examples/episodes/calculator-sample.episode.json

PYTHONPATH=python python -m agentrl.cli import-harbor \
  examples/tasks/calculator \
  --project-id prj_local \
  --id env_calculator \
  --version 1.0.0 \
  --created-by operator \
  --source examples/tasks/calculator
```

## 关键目录

```text
apps/api/                 Control API、数据库 schema 与 SQL migrations
apps/control-worker/      Outbox → pg-boss 发布器
apps/web/                 Next.js Swiss 风格观测界面
services/pi-worker/       Pi Harness、Docker Sandbox、Episode 归一化
services/harness-worker/  通用子进程运行器
packages/domain/          TypeScript 领域模型与内容哈希
packages/adapter-api/     Adapter / Worker 协议
packages/job-queue/       pg-boss Adapter
python/agentrl/           轨迹、Reward、数据集和训练适配边界
proto/agentrl/v1/         固定内部协议
```

## 明确暂缓

本阶段不引入 Kubernetes、Ray、Temporal、ClickHouse、多区域对象存储、
Chord/Cordis 或万能训练 YAML。训练后端保持各自原生配置和独立 Python 环境。
