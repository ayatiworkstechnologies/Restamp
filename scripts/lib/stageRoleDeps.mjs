// Test-harness helper for the flat tmp-copy test scripts.
//
// src/features/owner/api/owner.js imports shared/api/users.js (setMyRole, for its
// OWNER-role recovery) and shared/constants/features.js (PARTNER_LABEL);
// shared/api/visits.js imports features.js too. Harnesses that copy owner.js /
// visits.js into a flat tmp directory must stage those REAL modules beside them,
// or the import fails with ERR_MODULE_NOT_FOUND.
//
// stageRoleDeps(dir) writes, with imports rewritten to flat "./x.js" names:
//   features.js, users.js, roleSwitchCore.js, buyerMode.js, buyerModeCore.js,
//   propertyLocationCore.js
// All are the real source files. The ONLY substitution is the framework package
// "react-native" (users.js uses Alert from it), replaced by the same one-line
// stub notifications-role.test.mjs uses; plain node cannot load react-native.
// users.js shares the harness's ./client.js, so one client (auth token, fetch
// stub) serves every module.
//
// Options:
//   buyerModeFile  file name the real buyerMode.js is written to (default
//                  "buyerMode.js"). A harness that deliberately stubs
//                  ./buyerMode.js for other modules passes another name, so
//                  users.js still gets the real role-switch chain.
//
// rewriteRoleImports(text) points users.js / features.js imports at the flat copies.
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "src");
const read = (p) => readFileSync(join(SRC, p), "utf8");

export function rewriteRoleImports(text) {
  return text
    .replace(/from "[^"]*\/shared\/api\/users(\.js)?"/g, 'from "./users.js"')
    .replace(/from "[^"]*\/constants\/features(\.js)?"/g, 'from "./features.js"')
    .replace(/from "[^"]*\/utils\/propertyLocationCore(\.js)?"/g, 'from "./propertyLocationCore.js"')
    .replace(/from "[^"]*\/utils\/reraCore(\.js)?"/g, 'from "./reraCore.js"');
}

/** Rewrite users.js / features.js imports, in place, in already-staged tmp files. */
export function applyRoleImports(dir, files) {
  for (const f of files) {
    const p = join(dir, f);
    writeFileSync(p, rewriteRoleImports(readFileSync(p, "utf8")));
  }
}

export function stageApiClient(dir, { defaultBaseUrl = "https://api.example.invalid" } = {}) {
  if (defaultBaseUrl && !process.env.EXPO_PUBLIC_API_BASE_URL) {
    process.env.EXPO_PUBLIC_API_BASE_URL = defaultBaseUrl;
  }
  writeFileSync(join(dir, "api.js"), read("config/api.js"));
  writeFileSync(
    join(dir, "client.js"),
    read("shared/api/client.js").replace(
      /from "\.\.\/\.\.\/config\/api(\.js)?"/g,
      'from "./api.js"'
    )
  );
}

export function stageRoleDeps(dir, { buyerModeFile = "buyerMode.js" } = {}) {
  const put = (name, text) => writeFileSync(join(dir, name), text);
  put("rn-stub.js", "export const Alert = { alert() {} };\n");
  put("features.js", read("shared/constants/features.js"));
  // owner.js / buyer listings.js import the pure property-location helpers.
  put("propertyLocationCore.js", read("shared/utils/propertyLocationCore.js"));
  // owner.js / buyer listings.js import the pure RERA helpers.
  put("reraCore.js", read("shared/utils/reraCore.js"));
  put(
    "loginRouting.js",
    read("features/auth/loginRouting.js").replace(
      /from "[^"]*constants\/features(\.js)?"/g,
      'from "./features.js"'
    )
  );
  put("roleSwitchCore.js", read("shared/api/roleSwitchCore.js"));
  put("buyerModeCore.js", read("features/buyer/api/buyerModeCore.js"));
  put(
    buyerModeFile,
    read("features/buyer/api/buyerMode.js")
      .replace(/from "[^"]*\/client(\.js)?"/g, 'from "./client.js"')
      .replace(/from "\.\/buyerModeCore(\.js)?"/g, 'from "./buyerModeCore.js"')
  );
  put(
    "users.js",
    read("shared/api/users.js")
      .replace(/from "react-native"/g, 'from "./rn-stub.js"')
      .replace(/from "\.\/client(\.js)?"/g, 'from "./client.js"')
      .replace(/from "\.\/roleSwitchCore(\.js)?"/g, 'from "./roleSwitchCore.js"')
      .replace(/from "[^"]*\/loginRouting(\.js)?"/g, 'from "./loginRouting.js"')
      .replace(/from "[^"]*constants\/features(\.js)?"/g, 'from "./features.js"')
      .replace(/from "[^"]*\/buyerMode(\.js)?"/g, `from "./${buyerModeFile}"`)
  );
}
