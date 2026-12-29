import type { Response } from "express";

import { ApiError } from "../errors.js";
import type { AppRequest } from "../types.js";

export default async function del(
  req: AppRequest,
  _res: Response
): Promise<void> {
  if (req.blossom?.verb !== "delete") {
    throw new ApiError("Expected t tag value 'delete'", 401);
  }

  const keyParam = req.params["key"];
  const key = typeof keyParam === "string" ? keyParam : "";
  if (!key) {
    throw new ApiError("Missing key", 400);
  }

  const hash = /^([a-f0-9]{64})(?:\.[a-z0-9]+)?$/.exec(key)?.[1];
  if (!hash) {
    throw new ApiError("Invalid key", 400);
  }
  if (
    !req.blossom.auth.tags.some(
      ([name, value]) => name === "x" && value === hash
    )
  ) {
    throw new ApiError("Missing or mismatched x tag", 401);
  }

  // Public content-addressed URLs can be shared by multiple accounts and
  // signed events. A valid delete proof authorizes no global object deletion.
  throw new ApiError("Shared media requires operator-assisted removal", 409);
}
