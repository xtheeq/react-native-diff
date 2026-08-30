import { describe, expect, test } from "vite-plus/test";

import { parseDiffFromFile } from "../src/from-content";
import type { ChangeBlock, DiffFile } from "../src/model";

// parseDiffFromFile pairs change-block lines by similarity: the diff library
// orders every deleted line before every added line in a block, and split view
// pairs block lines positionally, so without realignment a blank line inserted
// above an edited line renders across from the old text while the edited line
// faces a gap. Ported from the reference suite's realignChangeContent tests.

const CONTEXT = "alpha\nbravo\ncharlie\ndelta\n";

function parse(oldMiddle: string, newMiddle: string): DiffFile {
  return parseDiffFromFile(
    { name: "a.ts", contents: CONTEXT + oldMiddle + CONTEXT },
    { name: "a.ts", contents: CONTEXT + newMiddle + CONTEXT },
  );
}

function changeBlocks(diff: DiffFile): ChangeBlock[] {
  return diff.hunks.flatMap((hunk) =>
    hunk.hunkContent.filter((content): content is ChangeBlock => content.type === "change"),
  );
}

describe("change-block realignment by similarity", () => {
  test("a blank line inserted above an edited line becomes its own insert block", () => {
    const diff = parse(
      "  const user = await db.users.findUnique({\n",
      "\n  const user = await db.users.findUniques({\n",
    );
    expect(changeBlocks(diff)).toEqual([
      {
        type: "change",
        deletions: 0,
        additions: 1,
        deletionLineIndex: 4,
        additionLineIndex: 4,
      },
      {
        type: "change",
        deletions: 1,
        additions: 1,
        deletionLineIndex: 4,
        additionLineIndex: 5,
      },
    ]);
  });

  test("a blank line inserted below an edited line keeps the single block", () => {
    const diff = parse(
      "  const user = await db.users.findUnique({\n",
      "  const user = await db.users.findUniques({\n\n",
    );
    expect(changeBlocks(diff)).toEqual([
      {
        type: "change",
        deletions: 1,
        additions: 2,
        deletionLineIndex: 4,
        additionLineIndex: 4,
      },
    ]);
  });

  test("a blank line removed above an edited line becomes its own delete block", () => {
    const diff = parse(
      "\n  const user = await db.users.findUnique({\n",
      "  const user = await db.users.findUniques({\n",
    );
    expect(changeBlocks(diff)).toEqual([
      {
        type: "change",
        deletions: 1,
        additions: 0,
        deletionLineIndex: 4,
        additionLineIndex: 4,
      },
      {
        type: "change",
        deletions: 1,
        additions: 1,
        deletionLineIndex: 5,
        additionLineIndex: 4,
      },
    ]);
  });

  test("whitespace-only differences pair as the same line", () => {
    const diff = parse("<div>\n  <img />\n</div>\n", "<img />\n");
    expect(changeBlocks(diff)).toEqual([
      {
        type: "change",
        deletions: 1,
        additions: 0,
        deletionLineIndex: 4,
        additionLineIndex: 4,
      },
      {
        type: "change",
        deletions: 1,
        additions: 1,
        deletionLineIndex: 5,
        additionLineIndex: 4,
      },
      {
        type: "change",
        deletions: 1,
        additions: 0,
        deletionLineIndex: 6,
        additionLineIndex: 5,
      },
    ]);
  });

  test("near-tie similarity keeps the canonical positional pairing", () => {
    const diff = parse(
      "import Header from './Header';\n",
      "import HeaderSimple from '../components/HeaderSimple';\nimport Hero from '../components/Hero';\n",
    );
    expect(changeBlocks(diff)).toEqual([
      {
        type: "change",
        deletions: 1,
        additions: 2,
        deletionLineIndex: 4,
        additionLineIndex: 4,
      },
    ]);
  });

  test("several inserted lines above an edited pair split at the right offset", () => {
    const diff = parse(
      "function work() {\n  return compute(value);\n}\n",
      "// note\n// more\nfunction work() {\n  return compute(values);\n}\n",
    );
    const blocks = changeBlocks(diff);
    for (const block of blocks) {
      if (block.deletions > 0 && block.additions > 0) {
        expect(block.additionLineIndex - block.deletionLineIndex).toBe(2);
      }
    }
    expect(diff.additionLines[4]).toBe("// note\n");
  });
});

describe("blank-run slide canonicalization", () => {
  test("a blank inserted beside an existing blank slides up to the change above", () => {
    const diff = parse("const a = 1;\n\nrest\n", "const a = 2;\n\n\nrest\n");
    expect(changeBlocks(diff)).toEqual([
      {
        type: "change",
        deletions: 1,
        additions: 1,
        deletionLineIndex: 4,
        additionLineIndex: 4,
      },
      {
        type: "change",
        deletions: 0,
        additions: 1,
        deletionLineIndex: 5,
        additionLineIndex: 5,
      },
    ]);
  });

  test("a blank removed beside an existing blank slides up", () => {
    const diff = parse("const a = 1;\n\n\nrest\n", "const a = 2;\n\nrest\n");
    expect(changeBlocks(diff)).toEqual([
      {
        type: "change",
        deletions: 1,
        additions: 1,
        deletionLineIndex: 4,
        additionLineIndex: 4,
      },
      {
        type: "change",
        deletions: 1,
        additions: 0,
        deletionLineIndex: 5,
        additionLineIndex: 5,
      },
    ]);
  });

  test("identical non-blank lines never slide", () => {
    const diff = parse("function a() {\n}\n", "function a() {\n}\nfunction b() {\n}\n");
    expect(changeBlocks(diff)).toEqual([
      {
        type: "change",
        deletions: 0,
        additions: 2,
        deletionLineIndex: 6,
        additionLineIndex: 6,
      },
    ]);
  });

  test("whitespace-only but unequal lines do not slide", () => {
    const diff = parse("x = 1;\n \nrest\n", "x = 2;\n \n\nrest\n");
    expect(changeBlocks(diff)).toEqual([
      {
        type: "change",
        deletions: 1,
        additions: 1,
        deletionLineIndex: 4,
        additionLineIndex: 4,
      },
      {
        type: "change",
        deletions: 0,
        additions: 1,
        deletionLineIndex: 6,
        additionLineIndex: 6,
      },
    ]);
  });

  test("slides to the top of a multi-blank run", () => {
    const diff = parse("head;\n\n\n\ntail;\n", "head!;\n\n\n\n\ntail;\n");
    expect(changeBlocks(diff)).toEqual([
      {
        type: "change",
        deletions: 1,
        additions: 1,
        deletionLineIndex: 4,
        additionLineIndex: 4,
      },
      {
        type: "change",
        deletions: 0,
        additions: 1,
        deletionLineIndex: 5,
        additionLineIndex: 5,
      },
    ]);
  });

  test("keeps the bottom-of-run anchor when the slide stops at a hunk edge", () => {
    const oldContents = "first\n" + "\n".repeat(9) + "last\n";
    const newContents = "changed\n" + "\n".repeat(10) + "last\n";
    const diff = parseDiffFromFile(
      { name: "blank-run.ts", contents: oldContents },
      { name: "blank-run.ts", contents: newContents },
    );
    expect(diff.hunks).toHaveLength(2);
    expect(changeBlocks(diff)).toEqual([
      {
        type: "change",
        deletions: 1,
        additions: 1,
        deletionLineIndex: 0,
        additionLineIndex: 0,
      },
      {
        type: "change",
        deletions: 0,
        additions: 1,
        deletionLineIndex: 10,
        additionLineIndex: 10,
      },
    ]);
  });
});
