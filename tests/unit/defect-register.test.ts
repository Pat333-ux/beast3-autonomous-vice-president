
import { describe, expect, it } from "vitest";
import { DefectRegister } from "../../src/validation/defect-register";
import { DefectRecord } from "../../src/validation/defect-types";

function createDefect(
  overrides: Partial<DefectRecord> = {},
): DefectRecord {
  return {
    id: "DEF-001",
    title: "Missing approval verification",
    description: "An approval record lacks verification evidence.",
    severity: "high",
    status: "open",
    createdAt: "2026-12-19T08:00:00.000Z",
    evidence: [
      {
        type: "document",
        reference: "approval-record-001",
        description: "Approval record requiring review.",
      },
    ],
    ...overrides,
  } as DefectRecord;
}

describe("DefectRegister", () => {
  it("adds a valid defect record", () => {
    const register = new DefectRegister();
    const result = register.add(createDefect());

    expect(result.success).toBe(true);
    expect(register.count).toBe(1);
  });

  it("rejects duplicate defect identifiers", () => {
    const register = new DefectRegister();

    register.add(createDefect());

    const result = register.add(
      createDefect({
        title: "A different defect",
      }),
    );

    expect(result.success).toBe(false);
    expect(register.count).toBe(1);
  });

  it("retrieves a defect by identifier", () => {
    const register = new DefectRegister();
    register.add(createDefect());

    const result = register.getById("DEF-001");

    expect(result?.id).toBe("DEF-001");
    expect(result?.title).toBe("Missing approval verification");
  });

  it("returns undefined for an unknown identifier", () => {
    const register = new DefectRegister();

    expect(register.getById("UNKNOWN")).toBeUndefined();
  });

  it("updates an existing defect", () => {
    const register = new DefectRegister();
    register.add(createDefect());

    const result = register.update("DEF-001", {
      status: "in_progress",
      title: "Approval verification under review",
    });

    expect(result.success).toBe(true);
    expect(register.getById("DEF-001")?.status).toBe(
      "in_progress",
    );
  });

  it("preserves the original ID and creation date", () => {
    const register = new DefectRegister();
    register.add(createDefect());

    const result = register.update("DEF-001", {
      id: "DEF-999",
      createdAt: "2030-01-01T00:00:00.000Z",
    } as Partial<Omit<DefectRecord, "id" | "createdAt">>);

    expect(result.success).toBe(true);

    const saved = register.getById("DEF-001");

    expect(saved?.id).toBe("DEF-001");
    expect(saved?.createdAt).toBe(
      "2026-12-19T08:00:00.000Z",
    );
  });

  it("rejects updates to nonexistent defects", () => {
    const register = new DefectRegister();

    const result = register.update("UNKNOWN", {
      title: "Updated title",
    });

    expect(result.success).toBe(false);
  });

  it("filters records by status", () => {
    const register = new DefectRegister();

    register.add(createDefect({ id: "DEF-001", status: "open" }));
    register.add(
      createDefect({ id: "DEF-002", status: "in_progress" }),
    );

    const results = register.list({ status: "open" });

    expect(results).toHaveLength(1);
    expect(results[0].id).toBe("DEF-001");
  });

  it("filters records by severity", () => {
    const register = new DefectRegister();

    register.add(createDefect({ id: "DEF-001", severity: "high" }));
    register.add(
      createDefect({ id: "DEF-002", severity: "low" }),
    );

    const results = register.list({ severity: "high" });

    expect(results).toHaveLength(1);
    expect(results[0].id).toBe("DEF-001");
  });

  it("removes an existing defect", () => {
    const register = new DefectRegister();
    register.add(createDefect());

    const result = register.remove("DEF-001");

    expect(result.success).toBe(true);
    expect(register.count).toBe(0);
    expect(register.getById("DEF-001")).toBeUndefined();
  });

  it("does not remove an unknown defect", () => {
    const register = new DefectRegister();

    const result = register.remove("UNKNOWN");

    expect(result.success).toBe(false);
  });

  it("returns copies rather than exposing stored records", () => {
    const register = new DefectRegister();
    register.add(createDefect());

    const retrieved = register.getById("DEF-001");

    if (retrieved) {
      retrieved.title = "Changed outside the register";
    }

    expect(register.getById("DEF-001")?.title).toBe(
      "Missing approval verification",
    );
  });

  it("clears all records", () => {
    const register = new DefectRegister();

    register.add(createDefect({ id: "DEF-001" }));
    register.add(createDefect({ id: "DEF-002" }));

    register.clear();

    expect(register.count).toBe(0);
    expect(register.list()).toHaveLength(0);
  });
});
