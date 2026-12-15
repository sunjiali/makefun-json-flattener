// Fastest Nested JSON Flattener to Dotted CSV.
//
// Algorithm, in one pass over the parsed value plus one emission pass:
//   1. JSON.parse the whole input once (native, and it decodes every
//      string escape and resolves __proto__/constructor as plain keys).
//   2. Walk each row recursively, flattening plain objects into dotted
//      column names. Column names are interned in a null-prototype
//      object (so "__proto__" and "constructor" are ordinary keys) that
//      maps name -> discovery index. Each row is kept as a flat sparse
//      list [columnIndex, finishedCell, columnIndex, finishedCell, ...],
//      where finishedCell is already in its final CSV form (quoted if
//      needed), so emission never re-inspects a value.
//   3. Sort the column names with JavaScript's default string sort
//      (UTF-16 code-unit order, exactly as specified) and build the
//      discovery-index -> sorted-position remap once.
//   4. Emit: scatter each row's sparse cells into one reused dense
//      array at their sorted positions, join with commas (a native
//      loop), then clear only the positions that were set. Header and
//      rows accumulate as string pieces joined once at the end.
//
// Arrays are never flattened: they become compact JSON.stringify text.
// Null still names its column but renders as an empty cell; an empty
// object names no column at all.

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

// A field is quoted exactly when it holds a comma, a double quote, an
// LF or a CR; no locale, no trimming, spaces/tabs never force quotes.
// Short fields (the overwhelming majority) take an indexOf chain,
// which measured faster than a regex test on the practice input; long
// fields take one native regex scan instead of up to four indexOf
// passes over the whole text.
const NEEDS_QUOTES = /[",\r\n]/;
const DOUBLE_QUOTE = /"/g;

function quoteField(text) {
  if (text.length > 64) {
    if (!NEEDS_QUOTES.test(text)) return text;
    if (text.indexOf('"') === -1) return '"' + text + '"';
    return '"' + text.replace(DOUBLE_QUOTE, '""') + '"';
  }
  const hasQuote = text.indexOf('"') !== -1;
  if (
    !hasQuote &&
    text.indexOf(',') === -1 &&
    text.indexOf('\n') === -1 &&
    text.indexOf('\r') === -1
  ) {
    return text;
  }
  // Only pay for the doubling pass when a quote is actually present.
  if (!hasQuote) return '"' + text + '"';
  return '"' + text.replace(DOUBLE_QUOTE, '""') + '"';
}

// Column interning state, shared by the recursive walk.
const columnIndex = Object.create(null); // name -> discovery index
const columnNames = []; // discovery index -> name

function internColumn(name) {
  let index = columnIndex[name];
  if (index === undefined) {
    index = columnNames.length;
    columnIndex[name] = index;
    columnNames.push(name);
  }
  return index;
}

// Flatten one object into `cells` (flat [index, cell, ...] pairs).
// `prefix` is either '' at the top level or ends with '.' below it, so
// building a column name costs a single concatenation. Keys are used
// verbatim: a key holding a dot names the same column as the nested
// path it spells out, which falls out of interning by full name.
function flattenInto(object, prefix, cells) {
  for (const key in object) {
    const name = prefix + key;
    const value = object[key];
    // Strings first: they are the most common leaf in these tables.
    if (typeof value === 'string') {
      cells.push(internColumn(name), quoteField(value));
    } else if (value === null) {
      cells.push(internColumn(name), '');
    } else if (typeof value === 'object') {
      if (Array.isArray(value)) {
        cells.push(internColumn(name), quoteField(JSON.stringify(value)));
      } else {
        flattenInto(value, name + '.', cells);
      }
    } else {
      // Number or boolean: String() spells both exactly as
      // JSON.stringify does (1e+21, 1e-7, 0.000001, -2.5, true, false),
      // and neither can contain a character that needs quoting.
      cells.push(internColumn(name), String(value));
    }
  }
}

function convert(rows) {
  const sparseRows = new Array(rows.length);
  for (let i = 0; i < rows.length; i++) {
    const cells = [];
    flattenInto(rows[i], '', cells);
    sparseRows[i] = cells;
  }

  const columnCount = columnNames.length;

  // No columns at all (empty input, or every row an empty object):
  // the output is just the empty header line plus one empty line per
  // row, so skip the sort and the scatter loop entirely.
  if (columnCount === 0) return '\n'.repeat(rows.length + 1);

  // Default sort: UTF-16 code-unit order over the whole dotted name.
  const sortedNames = columnNames.slice().sort();

  // Remap discovery index -> position in the sorted header.
  const sortedPosition = new Array(columnCount);
  const headerCells = new Array(columnCount);
  for (let i = 0; i < columnCount; i++) {
    const name = sortedNames[i];
    sortedPosition[columnIndex[name]] = i;
    headerCells[i] = quoteField(name);
  }

  // Header first (an empty line when there are no columns), then one
  // line per row in input order, every line LF-terminated.
  const pieces = [headerCells.join(','), '\n'];
  const dense = new Array(columnCount).fill('');
  for (let i = 0; i < sparseRows.length; i++) {
    const cells = sparseRows[i];
    for (let j = 0; j < cells.length; j += 2) {
      dense[sortedPosition[cells[j]]] = cells[j + 1];
    }
    pieces.push(dense.join(','), '\n');
    // Reset only the slots this row set, ready for the next row.
    for (let j = 0; j < cells.length; j += 2) {
      dense[sortedPosition[cells[j]]] = '';
    }
  }
  return pieces.join('');
}

// Grading contract: the only file in /input is <id>.in and the answer
// goes to /output/<id>.out; stdin is closed and stdout unread. When
// /input does not exist (local runs), fall back to stdin -> stdout so
// the same file can be exercised by hand.
let inputName = null;
try {
  const entries = readdirSync('/input');
  if (entries.length > 0) inputName = entries[0];
} catch {
  inputName = null;
}

if (inputName !== null) {
  const rows = JSON.parse(readFileSync('/input/' + inputName, 'utf8'));
  const outputName = inputName.endsWith('.in')
    ? inputName.slice(0, -3) + '.out'
    : inputName + '.out';
  writeFileSync('/output/' + outputName, convert(rows));
} else {
  const rows = JSON.parse(readFileSync(0, 'utf8'));
  writeFileSync(1, convert(rows));
}
