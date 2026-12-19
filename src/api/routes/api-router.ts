```typescript
import { Router } from "express";

import {
  createDefectRouter,
  type DefectRouteHandlers,
  type DefectRouteSecurity,
} from "./defect-routes.js";

export interface ApiRouterOptions {
  defectHandlers: DefectRouteHandlers;
  defectSecurity: DefectRouteSecurity;
}

export function createApiRouter(
  options: ApiRouterOptions,
): Router {
  const router = Router();

  const defectRouter = createDefectRouter({
    handlers: options.defectHandlers,
    security: options.defectSecurity,
  });

  router.use("/defects", defectRouter);

  return router;
}
```
