/**
 * Presigned S3 URLs (AWS SigV4, query-string auth) for R2, with no SDK.
 *
 * A presigned URL is a bearer link: whoever holds it can perform that one
 * method on that one object until it expires (at most 7 days). We use it for
 * both halves of trace sharing: a PUT to upload from CI, a GET for the link.
 *
 * Signing follows https://docs.aws.amazon.com/AmazonS3/latest/API/sigv4-query-string-auth.html;
 * the test checks it against the worked example on that page. R2 accepts the
 * region "auto".
 */
import { createHash, createHmac } from "node:crypto";

/** The longest a SigV4 presigned URL may live. */
export const MAX_EXPIRES = 7 * 24 * 60 * 60;

const sha256 = (s) => createHash("sha256").update(s).digest("hex");
const hmac = (key, s) => createHmac("sha256", key).update(s).digest();

/** RFC 3986 encoding, as SigV4 wants it (encodeURIComponent leaves !'()* alone). */
const encode = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/**
 * Sign `method` on the object at `url` (e.g. https://<account>.r2.cloudflarestorage.com/<bucket>/<key>).
 * Returns the URL with the X-Amz-* query parameters added.
 */
export function presign({ method, url, accessKeyId, secretAccessKey, expires = MAX_EXPIRES, region = "auto", now = new Date() }) {
  if (expires < 1 || expires > MAX_EXPIRES) throw new Error(`expires must be 1..${MAX_EXPIRES} seconds`);
  const u = new URL(url);
  const amzDate = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const day = amzDate.slice(0, 8);
  const scope = `${day}/${region}/s3/aws4_request`;

  const params = {
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${accessKeyId}/${scope}`,
    "X-Amz-Date": amzDate,
    "X-Amz-Expires": String(expires),
    "X-Amz-SignedHeaders": "host",
  };
  const query = Object.keys(params)
    .sort()
    .map((k) => `${encode(k)}=${encode(params[k])}`)
    .join("&");
  const path = u.pathname.split("/").map((seg) => encode(decodeURIComponent(seg))).join("/");
  const canonical = [method, path, query, `host:${u.host}\n`, "host", "UNSIGNED-PAYLOAD"].join("\n");
  const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonical)].join("\n");

  let key = hmac(`AWS4${secretAccessKey}`, day);
  for (const part of [region, "s3", "aws4_request"]) key = hmac(key, part);
  const signature = createHmac("sha256", key).update(toSign).digest("hex");

  return `${u.origin}${path}?${query}&X-Amz-Signature=${signature}`;
}
