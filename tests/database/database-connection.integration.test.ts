```typescript
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
} from "vitest";

import {
  initializeDatabase,
  getDatabase,
  closeDatabase,
} from "../../src/database/connection.js";

const databaseConfigured = Boolean(process.env.DATABASE_URL);

describe.skipIf(!databaseConfigured)(
  "BEAST 3.0 database integration",
  () => {
    beforeAll(async () => {
      await initializeDatabase();
    });

    afterAll(async () => {
      await closeDatabase();
    });

    it("initializes the database connection", () => {
      const database = getDatabase();

      expect(database).toBeDefined();
      expect(typeof database.healthCheck).toBe("function");
    });

    it("successfully checks database connectivity", async () => {
      const database = getDatabase();

      const healthy = await database.healthCheck();

      expect(healthy).toBe(true);
    });

    it("executes a basic database query", async () => {
      const database = getDatabase();

      const result = await database.query(
        "SELECT 1 AS connection_test",
      );

      expect(result.rows).toHaveLength(1);
      expect(result.rows[0]).toEqual({
        connection_test: 1,
      });
    });
  },
);
```
