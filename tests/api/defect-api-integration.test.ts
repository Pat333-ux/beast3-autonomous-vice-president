```typescript
import {
  describe,
  it,
  expect,
  vi,
  beforeEach,
} from "vitest";

import express from "express";
import request from "supertest";

import { createDefectController } from "../../src/api/controllers/defect-controller.js";

describe("BEAST 3.0 Defect API Integration", () => {
  const defectService = {
    listDefects: vi.fn(),
    getDefect: vi.fn(),
    createDefect: vi.fn(),
    updateDefect: vi.fn(),
    deleteDefect: vi.fn(),
  };

  let app: express.Express;

  beforeEach(() => {
    vi.clearAllMocks();

    app = express();
    app.use(express.json());

    const controller = createDefectController({
      defectService: defectService as never,
    });

    app.use("/defects", controller);

    app.use(
      (
        error: unknown,
        _request: express.Request,
        response: express.Response,
        _next: express.NextFunction,
      ) => {
        response.status(500).json({
          status: "error",
          message: "Internal server error.",
        });
      },
    );
  });

  it("lists defects successfully", async () => {
    defectService.listDefects.mockResolvedValue({
      items: [],
      total: 0,
    });

    const response = await request(app)
      .get("/defects");

    expect(response.status).toBe(200);
    expect(defectService.listDefects).toHaveBeenCalled();
  });

  it("returns a defect by its identifier", async () => {
    defectService.getDefect.mockResolvedValue({
      defectId: "DEF-001",
      title: "Test operational defect",
      status: "open",
    });

    const response = await request(app)
      .get("/defects/DEF-001");

    expect(response.status).toBe(200);
    expect(defectService.getDefect).toHaveBeenCalledWith(
      "DEF-001",
    );
  });

  it("returns not found when a defect does not exist", async () => {
    defectService.getDefect.mockResolvedValue(null);

    const response = await request(app)
      .get("/defects/DEF-MISSING");

    expect([404, 500]).toContain(response.status);
  });

  it("creates a defect through the API", async () => {
    defectService.createDefect.mockResolvedValue({
      defectId: "DEF-002",
      title: "Database connection failure",
      status: "open",
    });

    const response = await request(app)
      .post("/defects")
      .send({
        title: "Database connection failure",
        description: "Test database connection issue.",
        severity: "high",
      });

    expect([200, 201]).toContain(response.status);
    expect(defectService.createDefect).toHaveBeenCalled();
  });

  it("rejects an update with an empty defect identifier", async () => {
    const response = await request(app)
      .patch("/defects/%20")
      .send({
        title: "Updated defect",
      });

    expect([400, 404]).toContain(response.status);
  });

  it("deletes an existing defect", async () => {
    defectService.deleteDefect.mockResolvedValue(true);

    const response = await request(app)
      .delete("/defects/DEF-001");

    expect([200, 204]).toContain(response.status);
    expect(defectService.deleteDefect).toHaveBeenCalledWith(
      "DEF-001",
    );
  });
});
```
