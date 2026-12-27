import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";

const apiUrl = process.env.AGENTRL_API_URL ?? "http://127.0.0.1:4000";
const webUrl = process.env.AGENTRL_WEB_URL ?? "http://127.0.0.1:3000";
const apiToken = process.env.AGENTRL_API_TOKEN ?? "agentrl-local-api-token";

function apiHeaders() {
  return {
    authorization: `Bearer ${apiToken}`,
    "content-type": "application/json",
  };
}

async function signIn(page: Page) {
  await page.goto("/");
  await page.getByLabel("API token").fill(apiToken);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(
    page.getByRole("navigation", { name: "Studio sections" }),
  ).toBeVisible();
}

async function createOtherProject(request: APIRequestContext) {
  const suffix = `${Date.now()}_${Math.random().toString(16).slice(2)}`;
  const projectId = `prj_e2e_${suffix}`;
  const experimentId = `exp_e2e_${suffix}`;
  const project = await request.post(`${apiUrl}/v1/projects`, {
    headers: apiHeaders(),
    data: {
      id: projectId,
      name: "E2E isolation project",
      createdBy: "playwright",
    },
  });
  expect(project.status()).toBe(201);
  const experiment = await request.post(`${apiUrl}/v1/experiments`, {
    headers: apiHeaders(),
    data: {
      id: experimentId,
      projectId,
      name: "E2E isolation experiment",
      description: "Verifies project-scoped web calls",
      createdBy: "playwright",
    },
  });
  expect(experiment.status()).toBe(201);
  return { projectId, experimentId };
}

test("requires a user session for pages and Web API routes", async ({
  page,
  request,
}) => {
  expect((await request.get(`${webUrl}/api/overview`)).status()).toBe(401);
  expect(
    (
      await request.post(`${webUrl}/api/rollouts`, {
        data: {},
      })
    ).status(),
  ).toBe(401);

  await page.goto("/tasks");
  await expect(page).toHaveURL(`${webUrl}/`);
  await expect(page.getByLabel("API token")).toBeVisible();
});

test("keeps project resources isolated", async ({ page, request }) => {
  const other = await createOtherProject(request);
  await signIn(page);

  const project = page.getByLabel("Project");
  await expect(project).toHaveValue(other.projectId);
  await expect(page.getByText("No task registered")).toBeVisible();

  await project.selectOption("prj_local");
  await expect(page.getByText("exp_calculator_local_v1", { exact: true })).toBeVisible();
  await expect(page.getByText(other.experimentId, { exact: true })).toHaveCount(0);
  await expect(page.getByText("tsk_calculator_v1", { exact: true }).first()).toBeVisible();
});

test("creates a rollout, streams events and opens its trajectory", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await signIn(page);
  await page.getByLabel("Project").selectOption("prj_local");
  const run = page.getByRole("button", { name: "Run rollout" });
  await expect(run).toBeEnabled();

  const createdResponse = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/rollouts") &&
      response.request().method() === "POST",
  );
  await run.click();
  const response = await createdResponse;
  expect(response.status()).toBe(201);
  const requestBody = response.request().postDataJSON() as Record<string, string>;
  expect(requestBody).toMatchObject({
    projectId: "prj_local",
    experimentId: "exp_calculator_local_v1",
    taskVersionId: "tsk_calculator_v1",
    modelEndpointId: "mdl_local_openai_v1",
  });
  const rollout = (await response.json()) as { id: string };

  const row = page.locator("tbody tr").filter({ hasText: rollout.id });
  await expect(row).toContainText("Succeeded", { timeout: 105_000 });
  await expect(page.getByText("rollout.succeeded", { exact: true })).toBeVisible({
    timeout: 10_000,
  });

  await page.getByRole("link", { name: /Trajectories/ }).click();
  await expect(page).toHaveURL(/\/rollouts\?projectId=prj_local/);
  const rolloutCard = page.locator("article").filter({ hasText: rollout.id });
  await rolloutCard.getByRole("link", { name: "Inspect" }).click();
  await expect(page).toHaveURL(new RegExp(`/rollouts/${rollout.id}`));
  await expect(page.getByRole("heading", { name: "Final episode" })).toBeVisible();
  await expect(page.getByText("Standard trajectory")).toBeVisible();
});

test("navigates tasks, experiments, details and framework comparison", async ({
  page,
}) => {
  await signIn(page);
  await page.getByLabel("Project").selectOption("prj_local");
  const sections = page.getByRole("navigation", { name: "Studio sections" });

  await sections.getByRole("link", { name: "02 Tasks" }).click();
  await expect(page).toHaveURL(/\/tasks\?projectId=prj_local/);
  await expect(page.getByRole("heading", { name: "Tasks" })).toBeVisible();
  const taskRow = page.locator("tbody tr").filter({ hasText: "tsk_calculator_v1" });
  await taskRow.getByRole("link", { name: "Inspect" }).click();
  await expect(page).toHaveURL(/\/tasks\/tsk_calculator_v1\?projectId=prj_local/);
  await expect(page.getByRole("heading", { name: "Fix calculator edge cases" })).toBeVisible();

  await sections.getByRole("link", { name: "03 Experiments" }).click();
  await expect(page).toHaveURL(/\/experiments\?projectId=prj_local/);
  const experimentCard = page
    .locator("article")
    .filter({ hasText: "exp_calculator_local_v1" });
  await experimentCard.getByRole("link", { name: "Open experiment" }).click();
  await expect(page).toHaveURL(/\/experiments\/exp_calculator_local_v1/);
  await expect(
    page.getByRole("link", { name: "Compare frameworks" }),
  ).toBeVisible();

  await sections.getByRole("link", { name: "05 Compare" }).click();
  await expect(page).toHaveURL(/\/compare\?projectId=prj_local/);
  await expect(page.getByRole("heading", { name: "Compare" })).toBeVisible();
  await expect(page.getByText("Calculator baseline")).toBeVisible();
});

test("marks data stale while polling fails and recovers", async ({ page }) => {
  await signIn(page);
  await page.getByLabel("Project").selectOption("prj_local");
  await expect(page.getByText(/Updated /)).toBeVisible();

  await page.route("**/api/overview*", (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({
        error: { code: "offline", message: "overview unavailable" },
      }),
    }),
  );

  const stale = page
    .getByRole("alert")
    .filter({ hasText: "Control API connection interrupted" });
  await expect(stale).toBeVisible({ timeout: 6_000 });
  await expect(stale).toContainText("Retrying every two seconds");
  await expect(stale).toContainText("Showing data from");

  await page.unroute("**/api/overview*");
  await expect(stale).toHaveCount(0, { timeout: 8_000 });
});
