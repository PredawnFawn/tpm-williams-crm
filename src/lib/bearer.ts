import { timingSafeEqual } from "node:crypto";

/** True when the request carries `Authorization: Bearer <secret>`. Always false if the secret is unset. */
export function hasBearer(req: Request, secret: string | undefined) {
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer /i, "");
  const a = Buffer.from(given), b = Buffer.from(secret ?? "");
  return b.length > 0 && a.length === b.length && timingSafeEqual(a, b);
}
