UPDATE harness_versions
SET
  executable = 'pi',
  digest = 'sha256:de23a92e957eda82d4e1d516d282c02362b5abd1ae87b65ee4ba808efaa08697'
WHERE id = 'har_pi_local_v1';

UPDATE task_versions
SET digest = 'sha256:540caa831e42771d582d12945fb172aedcb726a0fbc628b018bd366c25edccf3'
WHERE id = 'tsk_calculator_v1';

