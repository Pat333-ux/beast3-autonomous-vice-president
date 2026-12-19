```typescript
import { Router } from "express";

import type { RegisteredServices } from "../services/register-services.js";

import {
  createDefectController,
} from "./controllers/defect-controller.js";

import {
  createApiRouter,
} from "./routes/api-router.js";

import type {
  DefectRouteSecurity,
} from "./routes/defect-routes.js";

export interface ExecutiveApiOptions {
  services: RegisteredServices;
  defectSecurity: DefectRouteSecurity;
}

export interface ExecutiveApi {
  router: Router;
}

export function createExecutiveApi(
  options: ExecutiveApiOptions,
): ExecutiveApi {
  if (!options.services) {
    throw new Error(
      "Registered application services are required.",
    );
  }

  if (!options.services.defectService) {
    throw new Error(
      "The defect-management service is unavailable.",
    );
  }

  if (!options.defectSecurity) {
    throw new Error(
      "Defect route security configuration is required.",
    );
  }

  const defectHandlers = createDefectController({
    service: options.services.defectService,
  });

  const router = createApiRouter({
    defectHandlers,
    defectSecurity: options.defectSecurity,
  });

  return {
    router,
  };
}
```
