```typescript
import { describe, expect, it, vi } from "vitest";
import { createHealthMonitor } from "../../src/operations/create-health-monitor.js";

describe("createHealthMonitor", () => {
  it("creates a health monitor using the supplied dependencies", () => {
    const check = vi.fn().mockResolvedValue({
      status: "healthy",
      message: "Service operational"
    });

    const monitor = createHealthMonitor({
      checks: [
        {
          name: "test-service",
          check
        }
      ]
    } as never);

    expect(monitor).toBeDefined();
    expect(typeof monitor.runAll).toBe("function");
  });

  it("does not execute checks merely by creating the monitor", () => {
    const check = vi.fn().mockResolvedValue({
      status: "healthy",
      message: "Service operational"
    });

    createHealthMonitor({
      checks: [
        {
          name: "test-service",
          check
        }
      ]
    } as never);

    expect(check).not.toHaveBeenCalled();
  });

  it("returns a monitor that can execute its health checks", async () => {
    const check = vi.fn().mockResolvedValue({
      status: "healthy",
      message: "Service operational"
    });

    const monitor = createHealthMonitor({
      checks: [
        {
          name: "test-service",
          check
        }
      ]
    } as never);

    const report = await monitor.runAll();

    expect(check).toHaveBeenCalledTimes(1);
    expect(report).toBeDefined();
  });
});
```
