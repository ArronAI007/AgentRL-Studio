#!/bin/sh
set -eu

export COREPACK_HOME=/tmp/agentrl-corepack
corepack enable

attempt=1
while [ "$attempt" -le 5 ]; do
  if corepack install --global pnpm@9.15.4; then
    pnpm --version
    exit 0
  fi
  echo "pnpm download failed (attempt $attempt/5), retrying" >&2
  attempt=$((attempt + 1))
  sleep 5
done

echo "unable to install pnpm 9.15.4" >&2
exit 1

