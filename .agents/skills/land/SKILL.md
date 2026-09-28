---
name: land
description: >-
  Lands the change from this thread into this repository's main branch: commits
  any pending work, runs the repository's own verification gates, fast-forwards
  main in the project checkout, and confirms the result there. Use this only
  when the user has explicitly asked to land, merge, or ship the change — for
  example by choosing Land Changes or invoking /land — not for reviews, checks,
  or preparation on their own.
metadata:
  delta-action: land
---

# Land changes

Land the current thread's change into this repository's `main` branch.

A Land Changes click, a `/land` invocation, or an affirmative reply to "shall I
land this?" is already an explicit landing request. Do not ask whether the user
wants to land, and do not stop at preparing the change: prepare, verify, land,
and confirm the destination. Stop only for a genuine blocker (see _Stop
instead of guessing_).

## The destination

This repository is **local-only**: in the project checkout there are no remotes
(`git remote -v` is empty) and no CI configuration (no `.github/workflows`, no
other pipeline file). So:

- There is no pull request, no review service, and no remote to push to.
- "Landed" means the project's own `main` branch contains the change.
- The repository's own gates are the required checks, because nothing else runs
  them.

The project checkout is reachable from this worktree through the `local` remote.
Resolve it rather than assuming a path:

```sh
primary=$(dirname "$(git remote get-url local)")   # .../react-native-diff/.git -> .../react-native-diff
git -C "$primary" rev-parse --show-toplevel         # confirm it is the checkout
```

On this machine that resolves to `/home/atheeq/projects/react-native-diff`.
If `local` is missing or resolves somewhere unexpected, stop and report.

## Workflow

### 1. Scope the change

```sh
primary=$(dirname "$(git remote get-url local)")
git status --short                      # anything uncommitted is part of the change?
git log --oneline "$(git -C "$primary" rev-parse main)"..HEAD
git merge-base --is-ancestor "$(git -C "$primary" rev-parse main)" HEAD && echo fast-forwardable
```

Read the commits to make sure they are the intended change. If `HEAD` is not a
descendant of the destination's `main`, neither a fast-forward nor an automatic
merge is available: stop and report the divergence.

If this worktree and the destination share a checkout that also holds other Delta
worktrees, exclude them from the suite (`vp test --exclude '**/.delta/**'`);
otherwise the default globs collect their tests too.

### 2. Commit what is pending

Any uncommitted work in this worktree is part of the change (including this skill
file on first landing). Commit it before verifying, so the gates run on exactly
what will land. The repository's commit hooks run `vp check --fix` over staged
files (`vite.config.ts` → `staged`), so expect formatting to be applied.

```sh
git add -A && git status --short          # review what is about to be committed
git commit -m "<message describing the change>"
```

Leave the worktree clean afterwards. If the uncommitted work looks unrelated to
the landing request, ask instead of committing it.

### 3. Verify on the commits that will land

The gates are defined in this repository, not invented here:
`package.json` scripts `check` (`vp check`), `test` (`vp test`) and `build`
(`vp pack`), with formatting/lint/pack configuration in `vite.config.ts`, and
the example app's `typecheck` script in `example-expo/package.json`.

```sh
vp install
vp check            # format + lint + type-check
vp test             # vitest suite
vp pack             # library build (both entries)
cd example-expo && ./node_modules/.bin/tsc --noEmit && cd ..
```

Run `tsc` through its binary: `vp exec tsc` inside `example-expo` hangs in this
environment even when the typecheck has finished.

All of these must pass on the exact commits being landed. A failing, pending or
unverifiable gate means the change is **not** landed — report that and stop.
There is no remote check to wait for, so a green local run is the whole
verification.

### 4. Prepare the destination

```sh
primary=$(dirname "$(git remote get-url local)")
git -C "$primary" status --short
git -C "$primary" rev-parse --abbrev-ref HEAD    # must be main
```

- `main` must still be the commit this worktree branched from. If it moved, stop
  and report: it is no longer a clean fast-forward.
- The landing rewrites `package.json` and `pnpm-lock.yaml`. The user has already
  authorised discarding uncommitted changes to those two files in the
  destination, because a fast-forward cannot proceed over them:

  ```sh
  git -C "$primary" restore --worktree -- package.json pnpm-lock.yaml
  ```

- If **any other** file is dirty in the destination, do not touch it: stop and
  report which files are in the way. Never discard unrelated work.

### 5. Land it

An object from this worktree is not in the destination's database yet, so fetch
first and fast-forward. Do not push to the destination's `main`: it is a
checked-out branch in a non-bare repository, and the push will be refused.

```sh
git -C "$primary" fetch "$(git rev-parse --show-toplevel)" main
git -C "$primary" merge --ff-only FETCH_HEAD
```

If `--ff-only` fails, the destination has moved or has obstructing local
changes. Stop, report the conflict, and leave the change unlanded — do not
resolve conflicts, force anything, or create a merge commit on the user's
behalf.

### 6. Confirm the destination

The landing is not done until the destination itself is verified. The
checkout's `node_modules` predates the new `@legendapp/list` dependency, so
reinstall before checking it:

```sh
git -C "$primary" rev-parse HEAD                 # equals the commit you landed
git -C "$primary" status --short                 # clean
cd "$primary" && vp install && vp check
vp test --exclude '**/.delta/**'                 # see the note below
```

Exclude the nested worktrees. Delta keeps its worktrees **inside** this checkout
(`.delta/worktrees/<id>/react-native-diff`), and vitest's default globs collect
their `tests/**` as well, so a plain `vp test` in the destination reports dozens
of unrelated failures. With `.delta/**` excluded the destination runs the
repository's own suite — 23 files, 225 tests — which is the signal that matters.
(`vp check` and `vp pack` are unaffected: their globs do not reach `.delta`.)

The destination runs no Git hooks — its `core.hooksPath` points at an
unpopulated `.vite-hooks/_` — so this verification is explicit rather than
hook-enforced. If the destination's checks fail, say so plainly: the commit is
present but the checkout is not healthy.

### 7. Report the outcome

- In a subthread with `report_subthread_status` available, report there with
  `success` only after step 6 confirms the destination, and `failure` for a
  blocker or a failed verification. Keep the title to a few sentence-case words
  and the description to one short line, linking the commit by short SHA.
- Otherwise report in the conversation.

## Stop instead of guessing

Stop and report the blocker — with the change left unlanded — when:

- a required gate fails or cannot be run on the commits being landed;
- the destination is not `main`, has moved, or has unrelated dirty files;
- the fast-forward is refused for any reason;
- the change to land is not what the user asked for.

## Never

- Force-push, rewrite history, or delete branches.
- Create a merge commit, or merge into any branch other than `main`.
- Discard work outside the authorised `package.json` / `pnpm-lock.yaml` in the
  destination.
- Report success before the destination is verified — a prepared commit, a
  pushed branch, or a passing build is not a landed change.
