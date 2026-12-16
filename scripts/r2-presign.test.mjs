import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_EXPIRES, presign } from "./r2-presign.mjs";

test("matches AWS's worked example for a presigned GET", () => {
  // https://docs.aws.amazon.com/AmazonS3/latest/API/sigv4-query-string-auth.html
  const url = presign({
    method: "GET",
    url: "https://examplebucket.s3.amazonaws.com/test.txt",
    accessKeyId: "AKIAIOSFODNN7EXAMPLE",
    secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
    expires: 86400,
    region: "us-east-1",
    now: new Date("2013-05-24T00:00:00Z"),
  });
  assert.equal(
    url,
    "https://examplebucket.s3.amazonaws.com/test.txt?X-Amz-Algorithm=AWS4-HMAC-SHA256" +
      "&X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request" +
      "&X-Amz-Date=20130524T000000Z&X-Amz-Expires=86400&X-Amz-SignedHeaders=host" +
      "&X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404",
  );
});

test("refuses lifetimes SigV4 does not allow", () => {
  const base = { method: "GET", url: "https://a.example/b/c", accessKeyId: "k", secretAccessKey: "s" };
  assert.throws(() => presign({ ...base, expires: MAX_EXPIRES + 1 }));
  assert.throws(() => presign({ ...base, expires: 0 }));
});
