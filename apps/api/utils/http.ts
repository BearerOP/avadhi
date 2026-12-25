import type { Request, RequestHandler, Response } from "express";

/** A refusal with its status, and the form field it belongs to when there is one. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly field?: string
  ) {
    super(message);
    this.name = "HttpError";
  }
}

/**
 * A route's body. What it returns is sent as `data`; an HttpError becomes its
 * status and message, and anything else is logged and answered with a 500.
 */
export const handle =
  (work: (req: Request, res: Response) => Promise<unknown>, status = 200): RequestHandler =>
  async (req, res) => {
    try {
      const data = await work(req, res);
      if (!res.headersSent) res.status(status).json({ data: data ?? null });
    } catch (error) {
      if (error instanceof HttpError) {
        res.status(error.status).json({ message: error.message, field: error.field });
        return;
      }
      console.error(`${req.method} ${req.baseUrl}${req.route?.path ?? ""} failed:`, error);
      res.status(500).json({ message: "Internal server error" });
    }
  };

/** Turns the { error } of the validators into a refusal. */
export function valid<T extends object>(result: T | { error: string }, field?: string): T {
  if ("error" in result) throw new HttpError(400, (result as { error: string }).error, field);
  return result as T;
}
