
import {
  Router,
  Request,
  Response,
  NextFunction,
  RequestHandler
} from "express";

export interface GitHubRepositoryStatus {
  owner: string;
  name: string;
  defaultBranch: string;
  private: boolean;
  updatedAt: string;
  health: "HEALTHY" | "WARNING" | "CRITICAL" | "UNKNOWN";
}

export interface GitHubPullRequestSummary {
  number: number;
  title: string;
  state: "OPEN" | "CLOSED" | "MERGED";
  author: string;
  createdAt: string;
  updatedAt: string;
  reviewStatus: string;
}

export interface GitHubWorkflowSummary {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  branch: string;
  createdAt: string;
  updatedAt: string;
}

export interface GitHubReleaseSummary {
  id: number;
  tagName: string;
  name: string;
  draft: boolean;
  prerelease: boolean;
  publishedAt: string | null;
}

export interface GitHubRouteService {
  listRepositories(): Promise<GitHubRepositoryStatus[]>;

  getRepository(
    owner: string,
    repository: string
  ): Promise<GitHubRepositoryStatus | null>;

  listPullRequests(
    owner: string,
    repository: string,
    limit: number
  ): Promise<GitHubPullRequestSummary[]>;

  listWorkflowRuns(
    owner: string,
    repository: string,
    limit: number
  ): Promise<GitHubWorkflowSummary[]>;

  listReleases(
    owner: string,
    repository: string,
    limit: number
  ): Promise<GitHubReleaseSummary[]>;
}

export interface GitHubRouteOptions {
  service: GitHubRouteService;
  authenticate: RequestHandler;
  authorizeRead: RequestHandler;
}

function asyncHandler(
  handler: (
    req: Request,
    res: Response,
    next: NextFunction
  ) => Promise<void>
): RequestHandler {
  return (req, res, next) => {
    void handler(req, res, next).catch(next);
  };
}

function sendError(
  res: Response,
  status: number,
  code: string,
  message: string
): void {
  res.status(status).json({
    success: false,
    error: { code, message }
  });
}

function parseLimit(value: unknown, fallback = 25): number | null {
  if (value === undefined) return fallback;

  const parsed = Number(value);

  if (
    !Number.isInteger(parsed) ||
    parsed < 1 ||
    parsed > 100
  ) {
    return null;
  }

  return parsed;
}

function validGitHubSegment(value: string): boolean {
  return /^[A-Za-z0-9_.-]{1,100}$/.test(value) &&
    value !== "." &&
    value !== "..";
}

function repositoryParameters(
  req: Request,
  res: Response
): { owner: string; repository: string } | null {
  const owner = req.params.owner;
  const repository = req.params.repository;

  if (
    !owner ||
    !repository ||
    !validGitHubSegment(owner) ||
    !validGitHubSegment(repository)
  ) {
    sendError(
      res,
      400,
      "INVALID_REPOSITORY_IDENTIFIER",
      "A valid GitHub owner and repository are required."
    );
    return null;
  }

  return { owner, repository };
}

export function createGitHubRouter(
  options: GitHubRouteOptions
): Router {
  const router = Router();

  router.use(options.authenticate);
  router.use(options.authorizeRead);

  /**
   * GET /repositories
   * Lists repositories visible to the configured integration.
   */
  router.get(
    "/repositories",
    asyncHandler(async (_req, res) => {
      const repositories = await options.service.listRepositories();

      res.status(200).json({
        success: true,
        data: repositories
      });
    })
  );

  /**
   * GET /repositories/:owner/:repository
   * Retrieves repository status.
   */
  router.get(
    "/repositories/:owner/:repository",
    asyncHandler(async (req, res) => {
      const parameters = repositoryParameters(req, res);
      if (!parameters) return;

      const repository = await options.service.getRepository(
        parameters.owner,
        parameters.repository
      );

      if (!repository) {
        sendError(
          res,
          404,
          "REPOSITORY_NOT_FOUND",
          "The requested repository was not found or is not accessible."
        );
        return;
      }

      res.status(200).json({
        success: true,
        data: repository
      });
    })
  );

  /**
   * GET /repositories/:owner/:repository/pull-requests
   * Lists pull request summaries.
   */
  router.get(
    "/repositories/:owner/:repository/pull-requests",
    asyncHandler(async (req, res) => {
      const parameters = repositoryParameters(req, res);
      if (!parameters) return;

      const limit = parseLimit(req.query.limit);

      if (limit === null) {
        sendError(
          res,
          400,
          "INVALID_LIMIT",
          "Limit must be an integer between 1 and 100."
        );
        return;
      }

      const pullRequests = await options.service.listPullRequests(
        parameters.owner,
        parameters.repository,
        limit
      );

      res.status(200).json({
        success: true,
        data: pullRequests,
        limit
      });
    })
  );

  /**
   * GET /repositories/:owner/:repository/workflows
   * Lists GitHub Actions workflow runs.
   */
  router.get(
    "/repositories/:owner/:repository/workflows",
    asyncHandler(async (req, res) => {
      const parameters = repositoryParameters(req, res);
      if (!parameters) return;

      const limit = parseLimit(req.query.limit);

      if (limit === null) {
        sendError(
          res,
          400,
          "INVALID_LIMIT",
          "Limit must be an integer between 1 and 100."
        );
        return;
      }

      const workflows = await options.service.listWorkflowRuns(
        parameters.owner,
        parameters.repository,
        limit
      );

      res.status(200).json({
        success: true,
        data: workflows,
        limit
      });
    })
  );

  /**
   * GET /repositories/:owner/:repository/releases
   * Lists release summaries.
   */
  router.get(
    "/repositories/:owner/:repository/releases",
    asyncHandler(async (req, res) => {
      const parameters = repositoryParameters(req, res);
      if (!parameters) return;

      const limit = parseLimit(req.query.limit);

      if (limit === null) {
        sendError(
          res,
          400,
          "INVALID_LIMIT",
          "Limit must be an integer between 1 and 100."
        );
        return;
      }

      const releases = await options.service.listReleases(
        parameters.owner,
        parameters.repository,
        limit
      );

      res.status(200).json({
        success: true,
        data: releases,
        limit
      });
    })
  );

  return router;
}
