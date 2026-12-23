import assert from "node:assert/strict";
import test from "node:test";
import { parseImageAttachments } from "./image-attachments";

const url = "/api/images/00000000-0000-4000-8000-000000000000";

test("图片附件只接受已上传的系统图片并保留顺序", () => {
  assert.deepEqual(parseImageAttachments([{ url, name: "  对比图.png  " }, { url }]), [
    { url, name: "对比图.png" },
    { url, name: null },
  ]);
  assert.equal(parseImageAttachments([{ url: "data:image/png;base64,test" }]), null);
  assert.equal(parseImageAttachments([{ url: "/api/images/not-an-id" }]), null);
  assert.equal(parseImageAttachments(Array.from({ length: 21 }, () => ({ url }))), null);
});
