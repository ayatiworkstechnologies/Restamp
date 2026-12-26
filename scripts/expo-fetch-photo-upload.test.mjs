// Regression: photo uploads through Expo SDK 58's global fetch, which rejects
// React Native's {uri,name,type} FormData parts before sending any request.
// Uses the installed Expo multipart encoder and a throwaway loopback server.
// Run with: node scripts/expo-fetch-photo-upload.test.mjs
import { createServer } from "node:http";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { stageRoleDeps, applyRoleImports, stageApiClient } from "./lib/stageRoleDeps.mjs";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..");
const OWNER = join(APP, "src", "features", "owner");
const tmp = mkdtempSync(join(tmpdir(), "expo-fetch-photo-upload-"));

let failures = 0;
function check(name, cond, extra) {
  if (!cond) failures += 1;
  console.log(`${cond ? "ok" : "FAIL"} - ${name}${!cond && extra !== undefined ? " :: " + JSON.stringify(extra) : ""}`);
}

// --- Loopback upload endpoint, idempotent on client_upload_id like the API ---
const stored = new Map();
const requests = [];
const failOnce = new Set();
const server = createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const form = await new Response(Buffer.concat(chunks), {
    headers: { "content-type": req.headers["content-type"] },
  }).formData();
  const file = form.get("file");
  const key = form.get("client_upload_id");
  requests.push({ path: req.url, key, auth: req.headers.authorization, name: file.name, type: file.type });
  const reply = (status, body) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  if (failOnce.delete(key)) return reply(422, { detail: "rejected for test" });
  const replayed = stored.has(key);
  if (!replayed) {
    stored.set(key, { id: stored.size + 1, bytes: Buffer.from(await file.arrayBuffer()), category: form.get("category") });
  }
  return reply(replayed ? 200 : 201, { id: stored.get(key).id, url: `/media/11/${key}.jpg`, replayed });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
process.env.EXPO_PUBLIC_API_BASE_URL = `http://127.0.0.1:${server.address().port}`;
globalThis.__DEV__ = true;

// --- Expo's real encoder behind a fetch shaped like expo/fetch ---
writeFileSync(
  join(tmp, "convertFormData.mts"),
  readFileSync(join(APP, "node_modules/expo/src/winter/fetch/convertFormData.ts"), "utf8")
    .replace(/import \{ blobToArrayBufferAsync \}.*\n/, "const blobToArrayBufferAsync = (b: any) => b.arrayBuffer();\n")
    .replace(/import type .*\n/, "type ExpoFormDataValue = any;\n")
);
const { convertFormDataAsync } = await import(pathToFileURL(join(tmp, "convertFormData.mts")).href);
const nodeFetch = globalThis.fetch;
globalThis.FormData = class {
  _parts = [];
  append(k, v) { this._parts.push([k, v]); }
  entries() { return this._parts; }
};
globalThis.fetch = async (url, init = {}) => {
  const { body, boundary } = await convertFormDataAsync(init.body);
  return nodeFetch(url, {
    ...init,
    body,
    headers: { ...init.headers, "Content-Type": `multipart/form-data; boundary=${boundary}` },
  });
};

// --- The app's real client + owner API ---
stageRoleDeps(tmp);
stageApiClient(tmp);
copyFileSync(join(APP, "src/shared/api/mappers.js"), join(tmp, "mappers.js"));
writeFileSync(
  join(tmp, "owner.js"),
  readFileSync(join(OWNER, "api/owner.js"), "utf8")
    .replace(/from "[^"]*client(\.js)?"/g, 'from "./client.js"')
    .replace(/from "[^"]*mappers(\.js)?"/g, 'from "./mappers.js"')
);
applyRoleImports(tmp, ["owner.js"]);
const client = await import(pathToFileURL(join(tmp, "client.js")).href);
const owner = await import(pathToFileURL(join(tmp, "owner.js")).href);
client.setAuthToken("owner-token");
owner.__setUploadRetryDelayMs(0);

const JPEG = Buffer.from(
  "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAABAAEBAREA/8wABgAQEAX/2gAIAQEAAD8A0s8g/9k=",
  "base64"
);
const photo = (id, extra = {}) => ({
  uri: `file:///docs/restamp-pending-photos/${id}.jpg`,
  name: `${id}.jpg`,
  type: "image/jpeg",
  size: JPEG.length,
  category: "Exterior",
  clientUploadId: id,
  readBytes: async () => new Uint8Array(JPEG),
  ...extra,
});
const attempt = (p) => owner.uploadListingPhoto(11, p).then((value) => ({ value }), (error) => ({ error }));

try {
  const old = await attempt(photo("old", { readBytes: undefined }));
  check("E1 encoder failure is not reported as a connection problem or retried",
    old.error?.kind === "config" && !/No connection/.test(old.error.message) && requests.length === 0,
    { kind: old.error?.kind, message: old.error?.message, sent: requests.length });

  const one = await attempt(photo("single"));
  check("E2 single photo uploads with intact bytes, filename, MIME, category and auth",
    one.value?.id === 1 && stored.get("single")?.bytes.equals(JPEG) &&
      stored.get("single").category === "Exterior" &&
      requests[0].path === "/owner/listings/11/photos" && requests[0].name === "single.jpg" &&
      requests[0].type === "image/jpeg" && requests[0].auth === "Bearer owner-token",
    { error: one.error?.message, requests });

  // Three photos, one rejected; then retry exactly what the screen would.
  const photos = ["a", "b", "c"].map((id) => ({ id, url: `file:///docs/${id}.jpg` }));
  failOnce.add("b");
  const okIds = [];
  for (const p of photos) if ((await attempt(photo(p.id))).value) okIds.push(p.id);
  check("E3 multiple photos: only the rejected one fails", okIds.join() === "a,c", okIds);

  const pending = owner.pendingLocalPhotos(photos, okIds);
  const before = requests.length;
  for (const p of pending) await attempt(photo(p.id));
  check("E4 retry sends only the failed photo, to the same listing",
    requests.slice(before).map((r) => `${r.path}:${r.key}`).join() === "/owner/listings/11/photos:b",
    requests.slice(before));

  const count = stored.size;
  const again = await attempt(photo("b"));
  check("E5 re-sending a stored photo creates no duplicate", again.value?.replayed === true && stored.size === count);

  const sent = requests.length;
  const unreadable = await attempt(photo("gone", { readBytes: async () => { throw new Error("ENOENT"); } }));
  const empty = await attempt(photo("empty", { readBytes: async () => new Uint8Array(0) }));
  check("E6 unreadable and empty files give a local file error and send nothing",
    unreadable.error?.kind === "local_uri" && empty.error?.kind === "local_uri" && requests.length === sent);

  const part = await owner.toUploadableFile(photo("shape"));
  check("E7 part still looks like {uri,name,type} to React Native's own fetch",
    Object.keys(part).join() === "uri,name,type" && typeof part.bytes === "function");

  await new Promise((r) => { server.close(r); server.closeAllConnections(); });
  const offline = await attempt(photo("offline"));
  check("E8 a real connection failure still says so and keeps its cause",
    offline.error?.kind === "offline" && Boolean(offline.error.causeMessage));

  const screen = readFileSync(join(OWNER, "screens/OwnerAddPropertyScreen.js"), "utf8");
  const fsAdapter = readFileSync(join(OWNER, "utils/expoPhotoFs.js"), "utf8");
  check("E9 the screen passes the native byte reader",
    screen.includes("readBytes: nativeFs?.readBytesAsync") && fsAdapter.includes("readBytesAsync:"));
} finally {
  server.close();
  rmSync(tmp, { recursive: true, force: true });
}
if (failures) {
  console.log(`${failures} FAILURE(S)`);
  process.exit(1);
}
console.log("all Expo fetch photo upload tests passed");
