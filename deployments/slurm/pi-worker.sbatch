#!/bin/bash
#SBATCH --job-name=agentrl-pi-worker
#SBATCH --nodes=1
#SBATCH --ntasks=1
#SBATCH --cpus-per-task=4
#SBATCH --mem=8G
#SBATCH --time=24:00:00
#SBATCH --output=agentrl-pi-worker-%j.log

set -euo pipefail

: "${AGENTRL_API_URL:?AGENTRL_API_URL is required}"
: "${AGENTRL_INTERNAL_TOKEN:?AGENTRL_INTERNAL_TOKEN is required}"
: "${AGENTRL_ENVIRONMENTS_ROOT:?AGENTRL_ENVIRONMENTS_ROOT is required}"

export AGENTRL_EXECUTION_RUNTIME=slurm
export AGENTRL_SANDBOX_MODE=local
export AGENTRL_SANDBOX_RUN_ROOT="${SLURM_TMPDIR:-/tmp}/agentrl-runs"
export AGENTRL_WORKER_ID="pi-slurm-${SLURM_JOB_ID}"
export AGENTRL_WORKER_POLL_MS="${AGENTRL_WORKER_POLL_MS:-1000}"

exec "${AGENTRL_NODE_COMMAND:-node}" \
  "${AGENTRL_REPOSITORY_ROOT:?AGENTRL_REPOSITORY_ROOT is required}/services/pi-worker/dist/main.js"
