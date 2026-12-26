# AgentRL Studio

AgentRL Studio 是 Agent、环境、Reward、轨迹和训练框架之间的控制层与数据层。
当前仓库已经完成阶段一至阶段三，并完成阶段四平台化 MVP：团队权限、私有资源、
托管执行策略、Reward 完整性检测、Kubernetes/Slurm Worker 模板和插件清单注册。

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
| 控制面 | Fastify REST、RBAC 令牌边界、Harbor 原子导入、Rollout 状态机、SSE |
| 持久化 | Drizzle schema、SQL migration、PostgreSQL、事务 outbox、pg-boss 队列 |
| 存储 | 本地文件系统与 S3/MinIO 两种内容寻址 Adapter |
| Pi Worker | Pi 1.12 JSON 事件、模型配置注入、Docker per-rollout Sandbox、真实 Session、最终状态归档 |
| Python Worker | 下载状态、防路径穿越解包、运行确定性命令 Verifier、上传 Reward |
| 环境与数据 | Harbor 本地任务包导入、Episode/Reward schema、带血缘的确定性 JSONL 导出 |
| 训练适配层 | Agent Lightning 1.0.4 官方 client/schema、Gateway Bridge、独立 Training Worker |
| 阶段二 | Dataset 导出、TrainingRun 租约/指标、EvaluationRun、before/after comparison |
| 阶段三 | rLLM / verl / SkyRL / AReaL 隔离适配、NeMo Gym、能力矩阵、跨框架比较 |
| 阶段四 | Teams、私有资源、托管执行、Reward Hacking 防护、K8s/Slurm Worker 与插件清单 |
| Web | 真实 API 驱动的 Rollout ledger、证据栏、SSE 事件流和 Rollout 提交 |
| CLI | Harbor 导入、实验创建、Rollout 创建/查询/等待/取消、端到端 smoke |

Agent Lightning Gateway、Proxy 与 Local Controller 已可运行；GPU verl/vLLM
权重更新保留在独立 CUDA 训练环境，不在 CPU Compose profile 中伪造。

## 本地启动

要求 Node.js 22.19+、pnpm 9、Python 3.12、Docker Compose。

```bash
cp .env.example .env
# 设置 AGENTRL_SANDBOX_HOST_ROOT 为当前仓库的绝对路径
docker compose up --build
```

打开 <http://localhost:3000>。默认种子任务执行
`examples/tasks/calculator`，模型端点指向 `host.docker.internal:8000/v1`；
请先启动 vLLM 或 SGLang 的 OpenAI-compatible endpoint。

可以显式使用 `pi-coding-agent` 1.12，也可以在没有 GPU 时切换到兼容事件协议的
smoke harness。smoke harness 只用于验证平台闭环：

```bash
export AGENTRL_PI_EXECUTABLE=node
export AGENTRL_PI_ARGS_JSON='["/opt/agentrl/pi-compatible-smoke.mjs"]'
export AGENTRL_SANDBOX_NETWORK=none
docker compose up --build -d

export AGENTRL_API_URL=http://localhost:4000
export AGENTRL_API_TOKEN=agentrl-local-api-token
export AGENTRL_PYTHON=python3
pnpm smoke:stage1
```

macOS Docker Desktop 若使用用户级 socket，请在 `.env` 中设置
`AGENTRL_DOCKER_SOCKET`。

`smoke:stage1` 会原子导入 `examples/harbor-tasks/fix-calculator`，创建 Rollout，
等待 Worker 完成，并下载最终 Episode 断言确定性 Reward 为 1。设置自定义
`AGENTRL_SMOKE_MODEL_ENDPOINT` 可切换模型端点。

## CLI

```bash
export AGENTRL_API_URL=http://localhost:4000
export AGENTRL_API_TOKEN=agentrl-local-api-token

pnpm agentrl health
pnpm agentrl harbor import examples/harbor-tasks/fix-calculator --project prj_local
pnpm agentrl experiment create \
  --id exp_harbor_smoke \
  --project prj_local \
  --name "Harbor smoke experiment"
pnpm agentrl rollout create \
  --task tsk_harbor_calculator_v1 \
  --experiment exp_harbor_smoke \
  --model mdl_local_openai_v1
pnpm agentrl rollout watch <rollout-id>
```

CLI 输出稳定 JSON，适合脚本消费；`rollout list`、`get` 和 `cancel` 使用相同 API。

## 阶段二：Agent Lightning

启动官方 Agent Lightning 1.0.4 Gateway、Local Controller 和独立 Training Worker：

```bash
docker compose --profile agent-lightning up --build -d
```

导出 Dataset 并创建 TrainingRun：

```bash
pnpm agentrl dataset export \
  --id ds_harbor_v1 \
  --project prj_local \
  --experiment exp_harbor_smoke

pnpm agentrl training create \
  --id trn_harbor_v1 \
  --project prj_local \
  --experiment exp_harbor_smoke \
  --dataset ds_harbor_v1 \
  --base-model mdl_local_openai_v1 \
  --trained-model mdl_local_openai_v1 \
  --backend agent-lightning \
  --backend-version 1.0.4 \
  --backend-config '{
    "serverUrl":"http://agent-lightning:8080",
    "modelName":"qwen2.5-coder",
    "upstreamEndpoint":"http://host.docker.internal:8000/v1",
    "maxExamples":1,
    "defaultReward":1
  }'

pnpm agentrl training watch trn_harbor_v1
```

Training Worker 使用 Agent Lightning 官方 `AgentLightningSyncClient` 和 schema
注册 vLLM endpoint、排队 Rollout；Local Controller 启动 Agent，Proxy 捕获
`model_request` 与 `reward`。通过 `evaluation create` 和 `experiment compare`
创建训练前后 `EvaluationRun` 并汇总 Reward/通过率差值。

CPU profile 验证 Gateway、Controller、Proxy、数据集和状态回传；实际
`agentlightning.verl` + verl + vLLM GPU 权重更新需要独立 CUDA profile 和模型权重。

## 阶段三：多后端与跨框架比较

```bash
pnpm agentrl adapters
pnpm agentrl nemo-gym import examples/nemo-gym/calculator --project prj_local
pnpm agentrl experiment compare-frameworks exp_harbor_smoke \
  --training-runs trn_agent,trn_rllm
```

rLLM、verl、SkyRL Train 和 AReaL 以固定版本 Adapter + `FrameworkBridge`
接入，各自运行在独立 Python/CUDA 环境，不共享控制面依赖。默认 Compose 中
未安装对应 Bridge 时会 fail closed，不会伪造训练成功。完整边界见
[`docs/stage3.md`](docs/stage3.md)。

## 阶段四：平台控制

```bash
pnpm agentrl team create --id team_alpha --project prj_local --name Alpha
pnpm agentrl policy set --project prj_local \
  --runtime docker --network bridge --max-active 8
pnpm agentrl plugin list --project prj_local
```

私有 Environment/Verifier 仅对所属 Team 和管理员可见；Rollout、Task 和
EvaluationRun 创建时会验证资源权限和项目并发策略。Verifier Worker 核对受保护
测试文件、哈希与模块遮蔽，控制面再次强制执行完整性结果。Kubernetes/Slurm
模板位于 `deployments/`，完整说明见 [`docs/stage4.md`](docs/stage4.md)。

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
services/agent-lightning/ Agent Lightning 1.0.4 Gateway / Local Controller
services/agent-lightning-worker/ 独立 Training Worker 环境
examples/nemo-gym/       NeMo Gym 环境清单适配样例
examples/plugins/        内容寻址环境包与插件清单样例
deployments/kubernetes/  Kubernetes PI Worker 模板
deployments/slurm/       Slurm PI Worker 模板
packages/domain/          TypeScript 领域模型与内容哈希
packages/adapter-api/     Adapter / Worker 协议
packages/job-queue/       pg-boss Adapter
python/agentrl/           轨迹、Reward、数据集和训练适配边界
apps/cli/                 TypeScript CLI、阶段一至阶段四 smoke runner
proto/agentrl/v1/         固定内部协议
```

## 明确暂缓

本地 Compose 不内嵌 Kubernetes、Slurm、Ray、Temporal 或 ClickHouse；Kubernetes
和 Slurm 以独立 Worker 部署模板接入。训练后端保持各自原生配置和独立 Python
环境。
