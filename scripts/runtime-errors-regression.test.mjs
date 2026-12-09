// Regression & live React render tests for reported startup/dashboard runtime errors:
// 1. DealerNavigator.js: HugeClock ReferenceError
// 2. OwnerContext.js: fetchDealerPlan ReferenceError
// 3. OwnerDashboardScreen.js: reloadPlanAndCoverage TDZ ReferenceError
// 4. AuthContext / WishlistProvider: useAuth must be used within an AuthProvider
// Run with: node scripts/runtime-errors-regression.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import Module, { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "src");

const babel = require("@babel/core");
const parser = require("@babel/parser");
const traverse = require("@babel/traverse").default;
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

let failures = 0;
function check(name, cond, extra) {
  if (cond) {
    console.log(`ok - ${name}`);
  } else {
    failures += 1;
    console.log(`FAIL - ${name}${extra !== undefined ? " :: " + JSON.stringify(extra) : ""}`);
  }
}

// ---------------------------------------------------------------------------
// A. Full codebase AST checks (0 TDZ errors, 0 broken imports, 0 cycles)
// ---------------------------------------------------------------------------
function walk(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else if (p.endsWith(".js")) out.push(p);
  }
  return out;
}

const files = [path.join(ROOT, "App.js"), path.join(ROOT, "index.js"), ...walk(SRC)];
const tdzIssues = [];
const adj = new Map();
const exportsMap = new Map();
const importsList = [];

function resolveRel(fromFile, source) {
  const r = path.resolve(path.dirname(fromFile), source);
  if (fs.existsSync(r) && fs.statSync(r).isFile()) return r;
  if (fs.existsSync(r + ".js")) return r + ".js";
  if (fs.existsSync(r + ".web.js")) return r + ".web.js";
  if (fs.existsSync(path.join(r, "index.js"))) return path.join(r, "index.js");
  return null;
}

for (const f of files) {
  const ast = parser.parse(fs.readFileSync(f, "utf8"), { sourceType: "module", plugins: ["jsx"] });
  const deps = [];
  const ex = new Set();

  for (const node of ast.program.body) {
    if (node.type === "ExportDefaultDeclaration") ex.add("default");
    if (node.type === "ExportNamedDeclaration") {
      if (node.declaration) {
        if (node.declaration.id) ex.add(node.declaration.id.name);
        if (node.declaration.declarations) {
          for (const d of node.declaration.declarations) {
            if (d.id?.name) ex.add(d.id.name);
          }
        }
      }
      for (const s of node.specifiers || []) {
        if (s.exported?.name) ex.add(s.exported.name);
      }
    }
    if (node.type === "ImportDeclaration" && node.source.value.startsWith(".")) {
      importsList.push({ from: f, source: node.source.value, specifiers: node.specifiers });
      const resolved = resolveRel(f, node.source.value);
      if (resolved) deps.push(resolved);
    }
  }
  exportsMap.set(f, ex);
  adj.set(f, deps);

  traverse(ast, {
    Scope(p) {
      for (const [name, binding] of Object.entries(p.scope.bindings)) {
        if (binding.kind !== "const" && binding.kind !== "let") continue;
        const declLine = binding.identifier.loc?.start.line;
        for (const refPath of binding.referencePaths) {
          const usedLine = refPath.node.loc?.start.line;
          if (!usedLine || !declLine || usedLine >= declLine) continue;
          let cur = refPath;
          let insideInnerFn = false;
          while (cur && cur.scope !== p.scope) {
            if (cur.isFunction()) {
              insideInnerFn = true;
              break;
            }
            cur = cur.parentPath;
          }
          if (!insideInnerFn) {
            tdzIssues.push({ file: path.relative(ROOT, f), name, usedLine, declLine });
          }
        }
      }
    },
  });
}

const brokenImports = [];
for (const imp of importsList) {
  const target = resolveRel(imp.from, imp.source);
  if (!target) {
    brokenImports.push({ from: path.relative(ROOT, imp.from), source: imp.source });
    continue;
  }
  const ex = exportsMap.get(target);
  if (!ex) continue;
  for (const s of imp.specifiers) {
    if (s.type === "ImportSpecifier" && !ex.has(s.imported.name)) {
      brokenImports.push({ from: path.relative(ROOT, imp.from), target: path.relative(ROOT, target), name: s.imported.name });
    } else if (s.type === "ImportDefaultSpecifier" && !ex.has("default")) {
      brokenImports.push({ from: path.relative(ROOT, imp.from), target: path.relative(ROOT, target), name: "default" });
    }
  }
}

const visiting = new Set();
const visited = new Set();
const cycles = [];
function dfs(u, stack) {
  visiting.add(u);
  stack.push(u);
  for (const v of adj.get(u) || []) {
    if (visiting.has(v)) cycles.push(stack.slice(stack.indexOf(v)).concat(v).map((p) => path.relative(ROOT, p)));
    else if (!visited.has(v)) dfs(v, stack);
  }
  stack.pop();
  visiting.delete(u);
  visited.add(u);
}
for (const f of files) if (!visited.has(f)) dfs(f, []);

check("A1 zero synchronous TDZ bugs across App.js, index.js, and src/**/*.js", tdzIssues.length === 0, tdzIssues);
check("A2 zero broken local imports/exports across codebase", brokenImports.length === 0, brokenImports);
check("A3 zero circular dependencies across local modules", cycles.length === 0, cycles);

// ---------------------------------------------------------------------------
// B. Targeted source checks for reported runtime failures
// ---------------------------------------------------------------------------
const appJs = fs.readFileSync(path.join(ROOT, "App.js"), "utf8");
const dealerNav = fs.readFileSync(path.join(SRC, "features/dealer/navigation/DealerNavigator.js"), "utf8");
const ownerCtx = fs.readFileSync(path.join(SRC, "features/owner/context/OwnerContext.js"), "utf8");
const ownerDash = fs.readFileSync(path.join(SRC, "features/owner/screens/OwnerDashboardScreen.js"), "utf8");

check(
  "B1 App.js uses canonical .js provider imports and AuthProvider wraps WishlistProvider",
  appJs.includes('./src/features/auth/context/AuthContext.js"') &&
    appJs.includes('./src/features/buyer/context/WishlistContext.js"') &&
    appJs.includes('./src/features/owner/context/OwnerContext.js"') &&
    appJs.includes('./src/features/dealerArea/context/DealerAreaContext.js"') &&
    appJs.indexOf("<AuthProvider>") < appJs.indexOf("<WishlistProvider>")
);

check(
  "B2 DealerNavigator does not reference undefined HugeClock",
  !dealerNav.includes("HugeClock") && dealerNav.includes("HugeBuilding")
);

check(
  "B3 OwnerContext does not reference unimported fetchDealerPlan",
  !/\bfetchDealerPlan\b/.test(ownerCtx) && ownerCtx.includes("fetchBrokerPlanStrict")
);

check(
  "B4 OwnerDashboardScreen initializes reloadPlanAndCoverage before useEffect deps",
  ownerDash.indexOf("reloadPlanAndCoverage,") < ownerDash.indexOf("loadDealerPurchased, reloadPlanAndCoverage])")
);

// ---------------------------------------------------------------------------
// C. Live React 19 SSR render of Provider Hierarchy, Dashboards & DealerNavigator
// ---------------------------------------------------------------------------
const moduleCache = new Map();
const makeEl = (tag) => ({ children, ...props }) => React.createElement(tag, props, children);

function loadAppModule(absPath) {
  if (moduleCache.has(absPath)) return moduleCache.get(absPath).exports;

  const mod = { exports: {} };
  moduleCache.set(absPath, mod);

  const srcCode = fs.readFileSync(absPath, "utf8");
  const { code } = babel.transformSync(srcCode, {
    filename: absPath,
    plugins: [
      require.resolve("@babel/plugin-transform-modules-commonjs"),
      [require.resolve("@babel/plugin-transform-react-jsx"), { runtime: "classic" }],
    ],
  });

  const localRequire = (spec) => {
    if (spec === "react") return React;
    if (spec === "react-native") {
      const rnBase = {
        Platform: { OS: "web", select: (o) => o.web ?? o.default },
        StyleSheet: { create: (s) => s, flatten: (s) => s },
        View: makeEl("div"),
        Text: makeEl("span"),
        ScrollView: makeEl("div"),
        FlatList: ({ data = [], renderItem }) =>
          React.createElement("div", null, Array.isArray(data) ? data.map((item, idx) => renderItem?.({ item, index: idx })) : null),
        TouchableOpacity: makeEl("button"),
        Pressable: makeEl("button"),
        Image: makeEl("img"),
        ImageBackground: makeEl("div"),
        Modal: ({ visible, children }) => (visible ? React.createElement("div", null, children) : null),
        TextInput: makeEl("input"),
        ActivityIndicator: makeEl("span"),
        RefreshControl: () => null,
        StatusBar: () => null,
        Alert: { alert: () => {} },
        DeviceEventEmitter: { addListener: () => ({ remove: () => {} }), emit: () => {} },
        KeyboardAvoidingView: makeEl("div"),
        Keyboard: { addListener: () => ({ remove: () => {} }), dismiss: () => {} },
        Linking: { openURL: async () => {}, canOpenURL: async () => true },
        Share: { share: async () => ({}) },
        Animated: {
          Value: class { constructor(v) { this._v = v; } interpolate() { return 0; } },
          View: makeEl("div"),
          Text: makeEl("span"),
          timing: () => ({ start: (cb) => cb?.() }),
          spring: () => ({ start: (cb) => cb?.() }),
          loop: () => ({ start: () => {}, stop: () => {} }),
          sequence: () => ({ start: () => {} }),
          parallel: () => ({ start: () => {} }),
        },
        Dimensions: { get: () => ({ width: 390, height: 844 }), addEventListener: () => ({ remove: () => {} }) },
        useWindowDimensions: () => ({ width: 390, height: 844 }),
      };
      return new Proxy(rnBase, {
        get: (obj, prop) => (prop in obj ? obj[prop] : makeEl("div")),
      });
    }
    if (spec === "react-native-safe-area-context") {
      return {
        SafeAreaView: makeEl("div"),
        SafeAreaProvider: makeEl("div"),
        useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
      };
    }
    if (spec === "@react-navigation/native") {
      return {
        NavigationContainer: makeEl("div"),
        useNavigation: () => ({ navigate: () => {}, reset: () => {}, addListener: () => () => {} }),
        useFocusEffect: () => {},
        createNavigationContainerRef: () => ({ isReady: () => false, navigate: () => {}, reset: () => {} }),
        DefaultTheme: { colors: {} },
      };
    }
    if (spec === "@react-navigation/bottom-tabs") {
      return {
        createBottomTabNavigator: () => ({
          Navigator: ({ children, screenOptions }) => {
            if (typeof screenOptions === "function") {
              React.Children.forEach(children, (child) => {
                if (child?.props?.name) {
                  const opts = screenOptions({ route: { name: child.props.name } });
                  if (typeof opts?.tabBarIcon === "function") {
                    opts.tabBarIcon({ color: "#2563EB", focused: false, size: 22 });
                  }
                }
              });
            }
            return React.createElement("div", { "data-testid": "tab-nav" }, children);
          },
          Screen: ({ name }) => React.createElement("div", { "data-tab": name }),
        }),
      };
    }
    if (spec === "lucide-react-native") {
      return new Proxy(
        {},
        {
          get: (_, prop) => ({ children, ...props }) =>
            React.createElement("svg", { "data-icon": String(prop), ...props }, children),
        }
      );
    }
    if (spec === "react-native-svg") {
      const svgNames = [
        "Svg", "Path", "Rect", "Circle", "Ellipse", "Line", "Polygon", "Polyline",
        "G", "Defs", "LinearGradient", "RadialGradient", "Stop", "Text", "TSpan", "Use", "Mask", "ClipPath",
      ];
      const svgObj = { __esModule: true, default: makeEl("svg") };
      for (const n of svgNames) svgObj[n] = makeEl("svg");
      return svgObj;
    }
    if (spec === "@expo/vector-icons" || spec === "@hugeicons/react-native" || spec === "@hugeicons/core-free-icons") {
      return {
        __esModule: true,
        default: makeEl("svg"),
        HugeiconsIcon: makeEl("svg"),
        Ionicons: makeEl("svg"),
        MaterialIcons: makeEl("svg"),
        Feather: makeEl("svg"),
      };
    }
    if (
      spec === "react-native-maps" ||
      spec === "react-native-webview" ||
      spec === "react-native-keyboard-controller" ||
      spec === "react-native-screens" ||
      spec === "react-native-reanimated" ||
      spec === "lottie-react-native" ||
      spec === "@react-native-google-signin/google-signin" ||
      spec === "@react-navigation/native-stack" ||
      spec.startsWith("expo-") ||
      spec.startsWith("@lordicon/") ||
      spec.startsWith("@lottiefiles/")
    ) {
      return new Proxy(makeEl("div"), {
        get: (_, prop) => {
          if (prop === "__esModule") return true;
          if (prop === "default") return makeEl("div");
          if (prop === "createNativeStackNavigator") {
            return () => ({
              Navigator: ({ children }) => React.createElement("div", { "data-testid": "stack-nav" }, children),
              Screen: ({ name }) => React.createElement("div", { "data-screen": name }),
            });
          }
          if (prop === "getItemAsync") return async () => null;
          if (prop === "setItemAsync" || prop === "deleteItemAsync" || prop === "setNotificationHandler" || prop === "enableScreens") return () => {};
          if (prop === "getExpoPushTokenAsync") return async () => ({ data: "" });
          if (prop === "requestForegroundPermissionsAsync" || prop === "getCurrentPositionAsync") return async () => ({ status: "denied" });
          return makeEl("div");
        },
      });
    }
    if (spec.startsWith(".")) {
      if (/\.(jpg|jpeg|png|gif|webp|svg|ttf|otf|woff|woff2|mp4|lottie|riv)$/i.test(spec)) {
        return { __esModule: true, default: spec };
      }
      const target = resolveRel(absPath, spec);
      assert.ok(target, `Failed to resolve ${spec} from ${absPath}`);
      if (target.endsWith(".json")) {
        return JSON.parse(fs.readFileSync(target, "utf8"));
      }
      return loadAppModule(target);
    }
    return require(spec);
  };

  const wrapped = new Function("exports", "require", "module", "__filename", "__dirname", code);
  wrapped(mod.exports, localRequire, mod, absPath, path.dirname(absPath));
  return mod.exports;
}

const { AuthProvider, useAuth } = loadAppModule(path.join(SRC, "features/auth/context/AuthContext.js"));
const { WishlistProvider, useWishlist } = loadAppModule(path.join(SRC, "features/buyer/context/WishlistContext.js"));
const { OwnerProvider } = loadAppModule(path.join(SRC, "features/owner/context/OwnerContext.js"));
const { AgentProvider } = loadAppModule(path.join(SRC, "features/dealerArea/context/DealerAreaContext.js"));
const { RevaProvider } = loadAppModule(path.join(SRC, "features/reva/context/RevaContext.js"));
const DealerNavigator = loadAppModule(path.join(SRC, "features/dealer/navigation/DealerNavigator.js")).default;
const OwnerNavigator = loadAppModule(path.join(SRC, "features/owner/navigation/OwnerNavigator.js")).default;
const AppNavigator = loadAppModule(path.join(SRC, "shared/navigation/AppNavigator.js")).default;
const OwnerDashboardScreen = loadAppModule(path.join(SRC, "features/owner/screens/OwnerDashboardScreen.js")).default;
const DealerDashboardScreen = loadAppModule(path.join(SRC, "features/dealer/screens/DealerDashboardScreen.js")).default;
const BuyerHomeScreen = loadAppModule(path.join(SRC, "features/buyer/screens/HomeScreen.js")).default;

const fakeNav = {
  navigate: () => {},
  reset: () => {},
  addListener: () => () => {},
};

const renderUnderProviders = (label, elFn) => {
  try {
    const html = renderToStaticMarkup(
      React.createElement(
        AuthProvider,
        null,
        React.createElement(
          WishlistProvider,
          null,
          React.createElement(
            OwnerProvider,
            null,
            React.createElement(
              AgentProvider,
              null,
              React.createElement(RevaProvider, null, elFn())
            )
          )
        )
      )
    );
    check(label, typeof html === "string" && html.length > 0);
    return html;
  } catch (err) {
    check(label, false, err?.stack || err?.message);
    return "";
  }
};

renderUnderProviders("C1 Root Provider Tree + AppNavigator renders cleanly (AuthProvider -> WishlistProvider -> OwnerProvider -> AgentProvider -> RevaProvider)", () =>
  React.createElement(AppNavigator)
);
renderUnderProviders("C2 Buyer HomeScreen renders inside root providers without useAuth/WishlistProvider errors", () =>
  React.createElement(BuyerHomeScreen, { navigation: fakeNav, route: { params: {} } })
);
renderUnderProviders("C3 OwnerDashboardScreen (Owner role) renders cleanly without reloadPlanAndCoverage TDZ error", () =>
  React.createElement(OwnerDashboardScreen, { navigation: fakeNav, route: { params: {} } })
);
renderUnderProviders("C4 DealerDashboardScreen (Dealer role) renders cleanly without reloadPlanAndCoverage TDZ error", () =>
  React.createElement(DealerDashboardScreen, { navigation: fakeNav, route: { params: {} } })
);
renderUnderProviders("C5 OwnerNavigator renders without HomeLink/HugeClock errors", () =>
  React.createElement(OwnerNavigator)
);
renderUnderProviders("C6 DealerNavigator renders all 5 tabs and icons without HugeClock ReferenceError", () =>
  React.createElement(DealerNavigator)
);

if (failures > 0) {
  console.log(`\n${failures} runtime-errors-regression check(s) FAILED`);
  process.exit(1);
}
console.log("\nall runtime-errors-regression checks passed");
