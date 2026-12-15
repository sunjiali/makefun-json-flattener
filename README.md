[![make.fun](https://make.fun/badge/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce.svg)](https://make.fun/bounty/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce)
[![rank](https://make.fun/badge/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce/sunjiali/makefun-json-flattener/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce/leaderboard)
[![reward](https://make.fun/badge/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce/sunjiali/makefun-json-flattener/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce)

# makefun-json-flattener

Entry for the make.fun bounty **Fastest Nested JSON Flattener to Dotted CSV**:
read a JSON array of objects from `/input/<id>.in`, flatten nested plain
objects into dotted column names, and write a deterministic CSV table to
`/output/<id>.out`. Least CPU time wins. `main.ts` is plain JavaScript that
Node.js 22 runs directly as `node main.ts` (no build step, standard library
only). When `/input` does not exist it falls back to stdin -> stdout, which
is how it was exercised locally; grading always uses the `/input` path.

## Algorithm

One pass over the parsed value, then one emission pass:

1. `JSON.parse` the whole input once. The native parser decodes every
   string escape and gives `__proto__` / `constructor` as ordinary own
   keys.
2. Walk each row recursively, flattening plain objects into dotted column
   names (the prefix travels with its trailing dot, so a column name costs
   one concatenation). Column names are interned in a **null-prototype
   object** mapping name -> discovery index, so prototype-shaped keys
   (`__proto__`, `constructor`, `toString`) can neither collide with
   built-ins nor be swallowed. Each row is kept as a flat sparse list
   `[columnIndex, finishedCell, ...]`, where the cell is already in its
   final CSV form, so emission never re-inspects a value.
3. Sort the column names with JavaScript's **default string sort**
   (`names.sort()`, UTF-16 code-unit order over the whole dotted name — no
   `localeCompare`, no case folding, no numeric collation, no per-segment
   comparison), then build the discovery-index -> sorted-position remap
   once.
4. Emit: scatter each row's sparse cells into one reused dense array at
   their sorted positions, `join(',')` natively, then clear only the slots
   that were set. Header and rows accumulate as string pieces joined once
   at the end and written in a single `writeFileSync`.

## Specification details handled

- **Keys are verbatim**, joined with `.` and never escaped: a key may hold
  a dot, comma, quote or spaces, and `{"a.b": 1}` names the same column as
  `{"a": {"b": 2}}` (interning by full name makes them one column).
- **Arrays are never flattened**: a cell holding an array is its compact
  `JSON.stringify` text, objects and arrays inside included (`[]` stays
  `[]`, `[7]` stays unquoted, `["x"]` is quoted with doubled quotes).
- **Null** names its column but renders as an empty cell; a missing field
  is an empty cell; an **empty object `{}` names no column** (a row of
  only empty objects is a line of empty cells).
- **Strings** are written decoded and untrimmed; **numbers** and
  **booleans** use `String(value)`, which spells them exactly as
  `JSON.stringify` does (`1e+21`, `1e-7`, `0.000001`, `-2.5`, `true`).
- **CSV quoting is minimal**: a field (header names included) is quoted
  exactly when it holds a comma, a double quote, an LF or a CR, with inner
  double quotes doubled. Empty fields and fields padded with spaces/tabs
  are not quoted. Short fields take an `indexOf` chain to decide; long
  fields (> 64 chars) take a single regex scan instead of four passes.
- **Line ends are LF**, including after the last line; no BOM. Input `[]`
  produces a single LF; a table with no columns produces an empty header
  line plus one empty line per row. Row order preserves input order.

## Local verification

Run against the kit's five public examples, output compared byte for byte
(`cmp`) with `examples/reference/*.out`:

- `ex1-brief` — byte-identical (58 bytes)
- `ex2-edges` — byte-identical (591 bytes)
- `ex3-empty` — byte-identical (1 byte)
- `ex4-no-columns` — byte-identical (3 bytes)
- `p1-practice` — byte-identical (1,465,386 bytes from the 812,271-byte
  input)

So **5/5 public examples byte-identical**. The `/input/<id>.in` ->
`/output/<id>.out` path was also exercised directly (edges example placed
in `/input`, output compared byte-identical). Practice timing locally
(Node v24, wall clock including Node startup, stdin/stdout): best of six
runs **239 ms**, typical runs 245–258 ms.

Ten hand-computed boundary self-tests also pass: `[]`, `[{}]`, rows with
no columns, `__proto__`/`constructor` keys across rows, comma/quote/
newline/CR cells, space-padded fields left unquoted, null vs missing,
array of objects, empty object vs empty array, deep nesting, dotted key
sharing a column with a nested path, exponent-form numbers, a header key
needing quotes, and long (> 64 char) plain and quoted strings.

## License

MIT — see [LICENSE](LICENSE).
