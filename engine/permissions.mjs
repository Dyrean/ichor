// What Pi may do without asking. This guards against accidents, not against a program that means harm: a test Pi may run
// can still do anything. Whatever isn't known to be harmless is asked about.
//
//   ask    only looking is free
//   edit   also changing files in the session's folder, and everyday commands such as tests and builds
//   full   everything
import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";
import { bool, obj, opt, str } from "@earendil-works/pi-schema";
import { defineExtension, defineSignal, hook, ToolTask } from "@earendil-works/pi-durable";
import { simpleCommands } from "./shell.mjs";

export const MODES = ["ask", "edit", "full"];

const words = (text) => new Set(text.trim().split(/\s+/));
/** Programs that only look, whatever they are given. */
const LOOKS = words(`ls cat head tail wc rg grep egrep fgrep uniq cut tr diff cmp file stat du df pwd echo printf date whoami uname which type
  jq tree realpath readlink basename dirname test [ true false : sleep seq nl tac column less more xxd od hexdump md5sum sha1sum sha256sum b2sum
  cksum ps pgrep id hostname uptime free lsof ss cd pushd popd read wait exit return break continue shift local declare typeset set shopt
  export unset strings comm join paste fold rev expand printenv nproc lscpu locale tput clear man help shellcheck cloc tokei bat eza fd-find`);
/** Everyday programs of a project: they build, test and format it. */
const WORKS = words(`node deno bun python python3 ruby php perl go cargo rustc blood make cmake ninja meson tsc tsx ts-node eslint prettier biome oxlint
  vitest jest mocha playwright pytest ruff mypy pyright black isort dotnet mvn gradle ./gradlew javac java kotlinc swift swiftc zig gcc g++ clang
  clang++ cc c++ clang-format clang-tidy vite esbuild rollup webpack next astro svelte-check vue-tsc turbo nx phpunit composer rspec rubocop
  bundle elixir mix flutter dart godot npm pnpm yarn uv poetry mkdir touch gofmt golangci-lint stylelint knip attw publint`);
const INTERPRETERS = words("node deno bun python python3 ruby php perl");
/**
 * Signs that code written into a command does more than compute, look or change files here: it deletes, starts programs,
 * uses the network, hides what it runs, or names a path elsewhere. Pi may also write a script and run it, so this only
 * catches what is worth a look; it isn't what keeps Pi in.
 */
const RISKY_CODE = new RegExp([
  "child_process|subprocess|\\bpopen|\\bspawn|\\bexec\\w*\\s*\\(|\\bsystem\\s*\\(|\\bpty\\b|Bun\\.\\$|Deno\\.(Command|run)|%x|`[^`$]*`\\s*$",
  "\\bunlink|\\brm(Sync|dir|tree)?\\s*\\(|\\brmdir|\\bremove\\s*\\(|\\btruncate|\\bdelete_|\\bkill\\b",
  "https?:|\\bfetch\\s*\\(|\\brequests\\b|\\burllib|\\bsocket|\\bhttpx\\b|\\baxios\\b|\\bnet\\b\\.|\\bsmtplib",
  "\\beval\\b|\\bFunction\\s*\\(|__import__|importlib|\\batob\\b|b64decode|fromCharCode",
  "homedir|expanduser|Path\\.home|environ|process\\.env|[\"'`]~\\/|[\"'`]\\.\\.\\/|[\"'`]\\/(?!tmp\\/|dev\\/null)\\w",
].join("|"), "i");
const SHELLS = words("sh bash zsh dash ksh fish");
const PACKAGE_MANAGERS = words("npm pnpm yarn bun");
/** Their subcommands that run what the project already has. */
const PACKAGE_LOOKS = words("ls list view info why outdated audit explain config help pkg root prefix bin version --version -v");
const PACKAGE_WORKS = words("test t tst run run-script start build lint check format typecheck dev");
const OTHER_WORKS = { // of tools whose other subcommands install, publish or delete things
  cargo: words("build b check c test t run r clippy fmt bench doc tree metadata fix nextest --version"),
  go: words("build test run vet fmt list doc env version mod tool"),
  uv: words("run tree version --version"), poetry: words("run show check version --version"),
  composer: words("show validate test run run-script"), bundle: words("exec list show"),
  dotnet: words("build test run format restore --version --info"), deno: words("run test check fmt lint task bench"),
  mix: words("test compile format"), flutter: words("test analyze build"), dart: words("test analyze format run"), swift: words("build test run"),
};
const GIT_LOOKS = words(`status diff log show blame describe shortlog rev-parse ls-files ls-tree ls-remote cat-file grep reflog rev-list merge-base
  name-rev count-objects check-ignore whatchanged diff-tree diff-index for-each-ref var version --version help`);
const GIT_WORKS = words("add commit fetch mv apply init");
/** Never offered as "always allow": each use deserves a look. */
const EVERY_TIME = words("rm rmdir dd mkfs sudo doas su shred truncate chown kill pkill killall reboot shutdown poweroff eval source .");
/** Scripts and targets that usually reach beyond the project. */
const REACHES_OUT = /(^|[:_-])(deploy|publish|release|push|prod|production|migrate|reset|drop|destroy|wipe|nuke|seed)($|[:_-])/i;
/** What makes a program that only looks run another one, write a file or change the system. */
const NOT_LOOKING = {
  rg: /^--(pre|hostname-bin)(=|$)/, man: /^(-\w*[PH]|--(pager|html))/, bat: /^--pager/, less: /^(\+|-\w*[oOk]|--(log-file|lesskey))/i, more: /^\+/,
  sort: /^--compress-program/, ss: /^(-\w*K|--kill)/, date: /^(-\w*s|--set)/, hostname: /^([^-]|-\w*[Fb]|--(file|boot))/, find: /^-(delete|fprint0?|fprintf|fls)$/,
};
const RISKY_SETTINGS = /^(PATH|LD_|DYLD_|NODE_OPTIONS|PYTHONSTARTUP|BASH_ENV|ENV|GIT_SSH|GIT_CONFIG|GIT_EXEC_PATH|IFS)/;

const real = (path) => { // of the part that exists, so a link can't lead out of the folder
  let head = path;
  let tail = "";
  for (;;) {
    try { return join(realpathSync(head), tail); } catch {}
    const up = dirname(head);
    if (up === head) return path;
    tail = join(basename(head), tail);
    head = up;
  }
};
const within = (path, root) => path === root || path.startsWith(root + sep);

/** Where a path leads: `inside` the folder or a temporary one, `git` for a repository's own files, or `outside`. */
export function place(path, cwd, root = cwd) {
  const clean = path.replace(/^@/, "").replace(/^~(?=\/|$)/, homedir());
  const full = real(isAbsolute(clean) ? clean : resolve(cwd, clean));
  if (/^\/dev\/(null|stdout|stderr|tty|fd\/\d+)$/.test(clean)) return "inside";
  const home = real(root);
  if (within(full, home)) return full.slice(home.length).split(sep).includes(".git") ? "git" : "inside";
  return within(full, real(tmpdir())) || within(full, real("/tmp")) ? "inside" : "outside";
}

const LEVEL = { look: 0, work: 1, ask: 2 };
const look = { level: "look" };
const work = { level: "work" };
const ask = (why, rule) => ({ level: "ask", why, rule });

function git(args) {
  let i = 0;
  while (args[i]?.startsWith("-")) {
    if (args[i] === "-C" || args[i] === "--git-dir" || args[i] === "--work-tree") i += 2;
    else if (["--no-pager", "--version", "--literal-pathspecs", "--no-optional-locks"].includes(args[i])) { if (args[i] === "--version") return look; i++; } else return ask(`uses git ${args[i]}`, `git ${args[i]}`);
  }
  const [sub, ...rest] = args.slice(i);
  // These name a program that git starts, also for a repository in this folder.
  if (rest.some((a) => /^--(upload-pack|receive-pack|exec)(=|$)/.test(a))) return ask(`makes git ${sub} start another program`);
  const has = (...flags) => rest.some((a) => flags.includes(a));
  if (sub === undefined || GIT_LOOKS.has(sub)) return has("--output") || rest.some((a) => /^(--output=|-O|--open-files-in-pager)/.test(a)) ? ask("makes git write a file or open a program") : has("--ext-diff") ? work : look;
  const plain = rest.filter((a) => !a.startsWith("-"));
  if (sub === "branch") return has("-d", "-D", "--delete", "-f", "--force") ? ask("deletes or moves a branch") : has("-m", "-M", "-c", "-C") || plain.length ? work : look;
  if (sub === "tag") return has("-d", "--delete", "-f", "--force") ? ask("deletes or moves a tag") : plain.length && !has("-l", "--list") ? work : look;
  if (sub === "remote" || sub === "worktree" || sub === "submodule" || sub === "stash" || sub === "config") {
    if (["list", "show", "get-url", "status", "-v"].includes(rest[0]) || (sub === "remote" && !rest.length) || (sub === "config" && has("--get", "--list", "-l", "--get-all"))) return look;
    return ask(`runs git ${sub}`, `git ${sub}`);
  }
  if (sub === "switch") return has("--discard-changes", "-f", "--force", "-C") ? ask("throws away changes") : work;
  if (sub === "checkout") return rest[0] === "-b" && plain.length <= 2 ? work : ask("can throw away changes");
  if (sub === "commit" && has("--no-verify", "-n", "--amend")) return ask("changes the last commit or skips checks");
  if (GIT_WORKS.has(sub)) return work;
  if (["reset", "restore", "clean", "rm", "rebase", "filter-branch", "gc", "prune", "update-ref"].includes(sub)) return ask("can throw away work");
  if (sub === "push") return has("-f", "--force", "--force-with-lease", "--delete", "-d", "--mirror") || rest.some((a) => /^[+:]/.test(a)) ? ask("overwrites or deletes something on the server") : ask("sends commits to the server", "git push");
  return ask(`runs git ${sub}`, `git ${sub}`);
}

function judge({ words: all, dynamic, writes, stdin, input }, where) {
  let i = 0;
  while (/^\w+\+?=/.test(all[i] ?? "")) { if (RISKY_SETTINGS.test(all[i])) return ask(`changes ${all[i].split("=")[0]}`); i++; }
  if (all[i] === "env" || all[i] === "command" || all[i] === "nohup" || all[i] === "timeout" || all[i] === "nice") {
    const wrapper = all[i++];
    if (wrapper === "command" && /^-[vV]$/.test(all[i] ?? "")) return look;
    while (/^(-|\w+=)/.test(all[i] ?? "")) { if (wrapper === "env" && /^(-[Su]|--(split-string|unset))/.test(all[i]) || RISKY_SETTINGS.test(all[i])) return ask(`changes the environment`); i++; }
    if (wrapper === "timeout") i++;
    return i >= all.length ? look : judge({ words: all.slice(i), dynamic: dynamic.slice(i), writes, stdin, input }, where);
  }
  let verdict = look;
  const raise = (v) => { if (LEVEL[v.level] > LEVEL[verdict.level]) verdict = v; };
  const target = (path, isDynamic, doing) => {
    if (isDynamic || where.lost) return raise(ask(`${doing} a file only known when it runs`));
    const at = place(path, where.cwd, where.root);
    raise(at === "inside" ? work : ask(at === "git" ? `${doing} git's own files` : `${doing} ${path}, outside this folder`));
  };
  for (const w of writes) if (!/^\/dev\/(null|stdout|stderr)$/.test(w.path)) target(w.path, w.dynamic, "writes to");
  if (i >= all.length) return verdict;

  const path = all[i];
  const args = all.slice(i + 1);
  if (dynamic[i]) return ask("runs a program only known when it runs");
  // `./x` and `/usr/bin/x` count as x only for system programs; a project's own script is its own thing.
  const name = /^\/(usr\/)?(local\/)?s?bin\//.test(path) ? basename(path) : path;
  const flags = args.filter((a) => a.startsWith("-"));
  const files = args.map((a, n) => [a, dynamic[i + 1 + n]]).filter(([a]) => !a.startsWith("-"));
  const always = (why, rule = name) => ask(why, EVERY_TIME.has(name) ? undefined : rule);

  const reach = WORKS.has(name) && files.find(([a]) => !a.includes("/") && REACHES_OUT.test(a));
  if (reach) raise(always(`runs "${reach[0]}"`, `${name} ${reach[0]}`));
  if (NOT_LOOKING[name] && args.some((a) => NOT_LOOKING[name].test(a))) return always(`can do more than look with ${name}`, undefined);
  if (["export", "declare", "typeset", "local", "readonly"].includes(name)) {
    const setting = args.find((a) => RISKY_SETTINGS.test(a) && a.includes("="));
    if (setting) return ask(`changes ${setting.split("=")[0]}`);
  }
  if (name === "cd" || name === "pushd") {
    if (!args.length || dynamic[i + 1] || args[0] === "-") where.lost = true;
    else where.cwd = resolve(where.cwd, args[0].replace(/^~(?=\/|$)/, homedir()));
    return verdict;
  }
  if (name === "popd") { where.lost = true; return verdict; }
  if (name === "git") raise(git(args));
  else if (SHELLS.has(name)) {
    const at = args.findIndex((a) => /^-\w*c$/.test(a));
    if (at >= 0 && args[at + 1] !== undefined && !dynamic[i + 2 + at]) raise(judgeCommand(args[at + 1], where.cwd, where.root));
    else if (files.length && !stdin && place(files[0][0], where.cwd, where.root) === "inside" && !files[0][1]) raise(ask(`runs the script ${files[0][0]}`, `${name} ${files[0][0]}`));
    else raise(ask("runs commands it gets from elsewhere"));
  } else if (name === "xargs") {
    const from = args.findIndex((a, n) => !a.startsWith("-") && !/^-[InPLsda]$/.test(args[n - 1] ?? ""));
    raise(from < 0 ? look : judge({ words: [...args.slice(from), "input"], dynamic: [...dynamic.slice(i + 1 + from), true], writes: [], stdin: false }, { ...where }));
  } else if (name === "find" || name === "fd") {
    const run = args.findIndex((a) => ["-exec", "-execdir", "-ok", "-okdir", "-x", "-X", "--exec", "--exec-batch"].includes(a));
    if (run >= 0) raise(judge({ words: args.slice(run + 1).filter((a) => a !== "+" && a !== ";"), dynamic: args.slice(run + 1).map((a) => a.includes("{}")), writes: [], stdin: false }, { ...where }));
  } else if (name === "sed") {
    if (flags.some((f) => /^(-\w*i|--in-place)/.test(f))) for (const [f, d] of files.slice(flags.some((x) => /^-\w*[ef]$/.test(x)) ? 0 : 1)) target(f, d, "changes");
    if (args.some((a) => /(^|[;}\s/])\d*[we]\s+\S|\/[gp]*[ew]\b/.test(a) && !a.startsWith("-"))) raise(always("may run commands or write files from sed"));
  } else if (name === "awk" || name === "gawk") {
    if (args.some((a) => /system\s*\(|\||>/.test(a))) raise(always("may run commands or write files from awk"));
  } else if (name === "sort" || name === "tree") {
    const at = args.findIndex((a) => /^(-\w*o|--output)/.test(a));
    if (at >= 0) target(args[at].replace(/^(-\w*?o|--output=?)/, "") || (args[at + 1] ?? ""), dynamic[i + 1 + at] || dynamic[i + 2 + at], "writes to");
  } else if (name === "uniq" || name === "xxd") {
    if (files.length > 1) target(...files.at(-1), "writes to");
  } else if (name === "tee" || name === "touch" || name === "mkdir") {
    for (const [f, d] of files) target(f, d, "writes to");
  } else if (name === "cp" || name === "mv" || name === "ln") {
    if (flags.some((f) => /^(-\w*t|--target-directory)/.test(f))) raise(ask(`${name}s into a folder named by an option`));
    const list = name === "mv" ? files : files.slice(-1);
    for (const [f, d] of list) target(f, d, name === "mv" ? "moves" : "writes to");
  } else if (name === "curl" || name === "wget") {
    const sends = flags.some((f) => /^(-\w*[XdFT]|--(request|data|form|upload|json|post|method|body))/.test(f));
    const saves = flags.some((f) => /^(-\w*[oOJK]|--(output|remote|config|cookie-jar))/.test(f)) || (name === "wget" && !flags.some((f) => /^-\w*O-?$/.test(f) && args.includes("-")));
    if (args.some((a) => a.includes("$()"))) raise(ask("sends the output of another command to a website"));
    raise(sends ? always("can send data to a website", `${name} sending`) : saves ? always("saves a download", `${name} saving`) : work);
  } else if (PACKAGE_MANAGERS.has(name) && (name !== "bun" || !/\.[cm]?[jt]sx?$/.test(args[0] ?? ""))) {
    const sub = files[0]?.[0] ?? args[0] ?? "";
    raise(PACKAGE_LOOKS.has(sub) ? look : PACKAGE_WORKS.has(sub) || (name !== "npm" && sub.includes(":")) ? work : always(sub === "" || /^(i|ci|install|add)$/.test(sub) ? "installs packages, which can run their code" : `runs ${name} ${sub}`, `${name} ${sub}`.trim()));
  } else if (/^python3?$/.test(name) && args[0] === "-m" && /^(pip|ensurepip|http\.server|webbrowser)$/.test(args[1] ?? "")) {
    raise(always(args[1] === "http.server" ? "lets others on the network read this folder" : `runs python -m ${args[1]}`, `python -m ${args[1]}`));
  } else if (INTERPRETERS.has(name) && (flags.some((f) => /^(-\w*[cepr]|--eval|--print)$/.test(f)) || (stdin && !files.length) || args.includes("-") || !args.length)) {
    const at = args.findIndex((f) => /^(-\w*[cepr]|--eval|--print)$/.test(f));
    const code = at >= 0 ? (dynamic[i + 2 + at] ? undefined : args[at + 1]) : input;
    // Without the code in sight, such as from a pipe, there is nothing to judge.
    raise(code !== undefined && !RISKY_CODE.test(code) ? work : always(code === undefined ? `runs code it gets from elsewhere with ${name}` : `runs ${name} code that may delete things, start programs or reach outside this folder`, `${name} with code`));
  } else if (OTHER_WORKS[name]) {
    const sub = args[0] ?? "";
    raise(!sub || OTHER_WORKS[name].has(sub) ? work : always(`runs ${name} ${sub}`, `${name} ${sub}`));
  } else if (LOOKS.has(name)) raise(look);
  else if (WORKS.has(name)) raise(work);
  else raise(always(EVERY_TIME.has(name) ? "can delete or change things for good" : `runs ${name}`));
  return verdict;
}

/** The most serious of a command's parts, with every rule that would have to be allowed for it to pass. */
export function judgeCommand(command, cwd, root = cwd) {
  let parts;
  try { parts = simpleCommands(command); } catch { return ask("is too complex to check"); }
  const where = { cwd, root, lost: false };
  const verdicts = parts.map((p) => judge(p, where));
  const asks = verdicts.filter((v) => v.level === "ask");
  if (asks.length) {
    // Offered as one choice only when each part may be allowed for good.
    const rules = asks.flatMap((v) => (v.rules ?? [v.rule]));
    return { level: "ask", why: asks[0].why, rules: rules.includes(undefined) ? [undefined] : [...new Set(rules)] };
  }
  return verdicts.some((v) => v.level === "work") ? work : look;
}

const LOOKING_TOOLS = words("read ls grep find tool_search list_helpers review_helper list_mcp_resources list_mcp_resource_templates read_mcp_resource bloodroam_plugin_list bloodroam_object_list list_documents read_document");
// What a script calls is asked about by itself. Documents belong to the session and touch no files.
const FREE_TOOLS = words("codemode stop_helper scout report_findings write_document edit_document propose_plan update_plan_step save_project_memory create_artifact update_artifact");

/** What a guest's Pi may run without asking: programs that can only show files named right there. */
const GUEST_LOOKS = words(`ls cat head tail wc rg grep egrep fgrep uniq cut tr diff cmp file stat du pwd echo printf date test [ true false sort nl tac column
  basename dirname realpath readlink tree cd find git`);
const GUEST_GIT = words("status diff log show blame describe shortlog rev-parse ls-files grep branch");
/** For a guest: undefined when a call only looks inside this folder, else why someone else must decide. */
function beyondFolder(name, args, cwd, files) {
  const outside = "looks outside this folder, and a guest asked for this";
  if (["read", "ls", "grep", "find"].includes(name)) return args.path === undefined || place(args.path, cwd) === "inside" || (files && isAbsolute(args.path) && within(real(args.path), real(files))) ? undefined : outside;
  if (name === "bash") {
    const command = args.command ?? "";
    if (/(^|[\s"'=<(:,{])(\/(?!dev\/null)|~|\.\.)|\$|`/.test(command)) return outside;
    for (const { words: [program, ...rest] } of simpleCommands(command)) {
      if (!GUEST_LOOKS.has(program) || (program === "git" && !GUEST_GIT.has(rest[0]))) return `runs ${program}, and a guest asked for this`;
      // Names of files can hide in options, and in files that list names.
      if (rest.some((w) => (w.startsWith("-") ? /\/|from|^-(exec|ok)/.test(w) : place(w, cwd) !== "inside"))) return outside;
    }
    return undefined;
  }
  return ["tool_search", "list_helpers", "list_documents", "read_document", "codemode", "scout", "report_findings"].includes(name) ? undefined : `uses ${name}, and a guest asked for this`;
}

/**
 * Whether a tool call may run in `mode`: undefined, or why it needs a person and which rules would allow it. What a
 * `guest` asked for only looks, and only inside the folder; what was allowed before doesn't count for them.
 */
export function needsPerson({ mode, name, args, cwd, readOnly = false, allowed = new Set(), guest = false, files }) {
  if (guest) {
    const no = needsPerson({ mode: "ask", name, args, cwd, readOnly: false });
    const why = no?.why ?? beyondFolder(name, args, cwd, files);
    return why && { why };
  }
  if (mode === "full" || LOOKING_TOOLS.has(name) || FREE_TOOLS.has(name) || readOnly) return undefined;
  let verdict;
  if (name === "bash") verdict = judgeCommand(args.command ?? "", cwd);
  else if (name === "edit" || name === "write") {
    const at = place(args.path ?? "", cwd);
    verdict = at === "inside" ? work : { level: "ask", why: at === "git" ? "changes git's own files" : "is outside this folder", rules: [undefined] };
  } else if (name.startsWith("mcp__")) verdict = { level: "ask", why: `uses ${name.split("__")[1]}`, rules: [`tool ${name}`] };
  else verdict = work;

  if (verdict.level === "look" || (verdict.level === "work" && mode === "edit")) return undefined;
  const why = verdict.why ?? (name === "bash" ? "runs a command" : name === "edit" || name === "write" ? "changes a file" : `uses ${name}`);
  const rules = verdict.rules ?? [name === "bash" ? undefined : name === "edit" || name === "write" ? "changing files" : `tool ${name}`];
  if (!rules.includes(undefined) && rules.every((r) => allowed.has(r))) return undefined;
  return { why, rules: rules.includes(undefined) ? undefined : rules };
}

const Answer = defineSignal({ name: "bloodroam.permission", version: 1, schema: obj({ allow: bool(), message: opt(str()) }) });
const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 32);

/**
 * The gate every tool call passes. A call that needs a person sleeps in Pi Durable until someone answers, also across a
 * restart. `emit` tells browsers about requests, `remember(rules)` keeps what was allowed for the whole session.
 */
export function createPermissions({ cwd, files, mode, allowed = [], readOnly, emit, remember, signal, looksOnly = () => false, onLook = () => {} }) {
  const waiting = new Map(); // task id -> request
  const rules = new Set(allowed);
  const state = { mode, guest: false };

  const settle = (id) => { if (waiting.delete(id)) emit({ type: "permission_done", id }); };
  const extension = () => defineExtension({
    name: "permissions",
    hooks: [hook(ToolTask, {
      beforeTool: async (call, api, context) => {
        // Scouts and the reviewer have nobody to ask, and nothing they could be allowed.
        if (looksOnly(api.conversationId)) {
          const no = needsPerson({ mode: "ask", name: call.name, args: call.arguments, cwd, readOnly: readOnly(call.name), guest: state.guest, files });
          if (no) return { block: `You can only look, and this ${no.why}. Find another way or report without it.` };
          onLook(api.conversationId, call);
          return undefined;
        }
        const need = needsPerson({ mode: state.mode, name: call.name, args: call.arguments, cwd, readOnly: readOnly(call.name), allowed: rules, guest: state.guest, files });
        if (!need) { settle(api.taskId); return undefined; }
        // An answer counts only for exactly what was shown.
        const key = digest([call.name, call.arguments]);
        const answer = await api.readSignal(Answer, key, context);
        if (answer?.kind === "value") {
          settle(api.taskId);
          return answer.value.allow ? undefined : { block: `The person said no to this.${answer.value.message ? ` They wrote: ${answer.value.message}` : " Don't try another way around it; ask them or go on with something else."}` };
        }
        if (!waiting.has(api.taskId)) {
          const request = { id: api.taskId, tool: call.name, args: call.arguments, ...need };
          waiting.set(api.taskId, { request, key });
          emit({ type: "permission_request", request });
        }
        return { sleep: { signals: [Answer.key(key)] } };
      },
    })],
  });
  return {
    extension,
    mode: () => state.mode,
    allow(more) { for (const r of more) rules.add(r); },
    requests: () => [...waiting.values()].map((w) => w.request),
    clear() { for (const id of [...waiting.keys()]) settle(id); },
    setMode(next) { state.mode = next; },
    /** Whether the current work was asked for by a guest. */
    guest: () => state.guest,
    setGuest(on) { state.guest = on; },
    async answer({ id, allow, always, message }) {
      const w = waiting.get(id);
      if (!w) throw new Error("That was already answered.");
      if (allow && always && w.request.rules) {
        for (const r of w.request.rules) rules.add(r);
        await remember(w.request.rules);
      }
      const result = await signal(id, Answer, w.key, { allow: Boolean(allow), ...(message?.trim() && { message: message.trim() }) });
      if (result !== "delivered" && result?.kind !== "delivered") throw new Error("That was already answered.");
    },
  };
}
