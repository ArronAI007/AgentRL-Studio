INSERT INTO projects (id, name, created_by)
VALUES ('prj_local', 'Local workspace', 'system')
ON CONFLICT (id) DO NOTHING;

INSERT INTO environment_versions (
  id, project_id, version, digest, provider, source, spec, created_by
)
VALUES (
  'env_harbor_calculator_v1',
  'prj_local',
  '1.0.0',
  'sha256:934de14d2e8e979a835ccda7a7b043a95f8edc9991d7073a5f7b95e14d413699',
  'harbor',
  'examples/tasks/calculator',
  '{"taskFile":"task.toml","workspace":"workspace","testCommand":["python3","-m","unittest","discover","-s","tests","-p","test_*.py"]}'::jsonb,
  'system'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO harness_versions (
  id, project_id, version, digest, kind, executable, default_args,
  capability_manifest, created_by
)
VALUES (
  'har_pi_local_v1',
  'prj_local',
  '1.0.0',
  'sha256:a12b4a62eceb2b23c59f96a4944878bc08e9f1593084a11a451e22031dc67b45',
  'pi',
  'pi-coding-agent',
  '[]'::jsonb,
  '{"multiTurn":true,"tools":true}'::jsonb,
  'system'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO model_endpoints (
  id, project_id, version, digest, provider, base_url, model, created_by
)
VALUES (
  'mdl_local_openai_v1',
  'prj_local',
  '1.0.0',
  'sha256:53fae30c2b4969e30cd85dac4891ac63459095b70f393d9c863e6b2a71981800',
  'openai-compatible',
  'http://host.docker.internal:8000/v1',
  'qwen2.5-coder',
  'system'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO verifier_versions (
  id, project_id, version, digest, kind, config, created_by
)
VALUES (
  'ver_calculator_tests_v1',
  'prj_local',
  '1.0.0',
  'sha256:ab3448f19c6ab5a5f69f6d8c9bd8eaf05a307f0108a20573a17e1070d3ba7ec6',
  'command',
  '{"command":["python3","-m","unittest","discover","-s","tests","-p","test_*.py"],"timeoutSeconds":120,"rewardIfPassed":1.0,"rewardIfFailed":0.0}'::jsonb,
  'system'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO task_versions (
  id, project_id, version, digest, name, description,
  environment_id, harness_version_id, verifier_version_id,
  input_schema, metadata, created_by
)
VALUES (
  'tsk_calculator_v1',
  'prj_local',
  '1.0.0',
  'sha256:a120fb28c96d814ffe7eeada2fd0de2e87ae51dd3bb6a7d845b187ee824c9745',
  'Fix calculator edge cases',
  'Repair the calculator implementation until the deterministic tests pass.',
  'env_harbor_calculator_v1',
  'har_pi_local_v1',
  'ver_calculator_tests_v1',
  '{"type":"object","additionalProperties":false}'::jsonb,
  '{"demo":true,"source":"examples/tasks/calculator"}'::jsonb,
  'system'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO experiments (
  id, project_id, name, description, created_by
)
VALUES (
  'exp_calculator_local_v1',
  'prj_local',
  'Calculator baseline',
  'Local deterministic rollout used to verify the control-plane loop.',
  'system'
)
ON CONFLICT (id) DO NOTHING;
