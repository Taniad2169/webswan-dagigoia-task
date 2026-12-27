// Opens one file from an email button. Read-only; no schedule.
import { getEmailFile } from "../lib/email-files.mjs";

export default async (req) => {
  const f = await getEmailFile(new URL(req.url).searchParams.get("id"));
  if (!f) return new Response("This file is no longer available.", { status: 404 });
  return new Response(f.data, { headers: {
    "Content-Type": f.type, "Content-Disposition": "inline; filename*=UTF-8''" + encodeURIComponent(f.name),
    "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex", "Cache-Control": "private, max-age=3600"
  } });
};
