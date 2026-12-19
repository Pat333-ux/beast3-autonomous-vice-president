```typescript
import { Router, type RequestHandler } from "express";

import type {
  ProtectedRouteOptions,
} from "../middleware/protect-route.js";

import {
  mountProtectedDelete,
  mountProtectedGet,
  mountProtectedPatch,
  mountProtectedPost,
} from "./protected-router.js";

export interface DefectRouteHandlers {
  list: RequestHandler;
  getById: RequestHandler;
  create: RequestHandler;
  update: RequestHandler;
  remove: RequestHandler;
}

export interface DefectRouteSecurity {
  read: ProtectedRouteOptions;
  create: ProtectedRouteOptions;
  update: ProtectedRouteOptions;
  delete: ProtectedRouteOptions;
}

export interface DefectRouterOptions {
  handlers: DefectRouteHandlers;
  security: DefectRouteSecurity;
}

export function createDefectRouter(
  options: DefectRouterOptions,
): Router {
  const router = Router();

  mountProtectedGet(router, {
    path: "/",
    security: options.security.read,
    handler: options.handlers.list,
  });

  mountProtectedGet(router, {
    path: "/:defectId",
    security: options.security.read,
    handler: options.handlers.getById,
  });

  mountProtectedPost(router, {
    path: "/",
    security: options.security.create,
    handler: options.handlers.create,
  });

  mountProtectedPatch(router, {
    path: "/:defectId",
    security: options.security.update,
    handler: options.handlers.update,
  });

  mountProtectedDelete(router, {
    path: "/:defectId",
    security: options.security.delete,
    handler: options.handlers.remove,
  });

  return router;
}
```
