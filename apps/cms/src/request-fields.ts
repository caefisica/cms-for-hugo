import type { Context } from "hono";

/** The fields of a JSON request body. They come from outside, so each handler checks the ones it uses. */
export function requestFields(c: Context) {
	return c.req.json<Record<string, unknown>>();
}
