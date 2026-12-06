import { defineConfig } from "@playwright/test";
const port = 8019;
const baseURL = `http://127.0.0.1:${port}`;
export default defineConfig({
  testDir: "tests",
  use: { channel: "chrome", baseURL },
  webServer: {
    command: `uv run --no-project --with-requirements backend/requirements.txt uvicorn backend.main:app --port ${port}`,
    cwd: "..",
    url: baseURL,
    reuseExistingServer: false,
  },
});
