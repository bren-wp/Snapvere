// Snapvere by Brendigo
import test from "node:test";
import assert from "node:assert/strict";
import {privacyKinds} from "../src/lib/ocrPrivacy.ts";
test("OCR text suggestions are local, conservative categories",()=>{
 assert.ok(privacyKinds("mail person@example.com").includes("Email address"));
 assert.ok(privacyKinds("https://example.com").includes("URL"));
 assert.ok(privacyKinds("api_key: abcdefghijklmnop").includes("Access token"));
 assert.ok(privacyKinds("4111 1111 1111 1111").includes("Possible card number"));
 assert.ok(!privacyKinds("4111 1111 1111 1112").includes("Possible card number"));
 assert.deepEqual(privacyKinds("ordinary words"),[]);
});
