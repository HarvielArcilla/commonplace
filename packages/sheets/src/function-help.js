// What to put in a function, and what it's for, shown while a formula is
// typed. [brackets]: can be left out; …: as many as you like.

import { $t } from '@commonplace/words'
import { FUNCTION_NAMES } from './formula.js'

const HELP = {
  SUM: ['value1, [value2], …', $t('Adds numbers.')],
  AVERAGE: ['value1, [value2], …', $t('The average of numbers.')],
  COUNT: ['value1, [value2], …', $t('Counts the cells that contain numbers.')],
  COUNTA: ['value1, [value2], …', $t('Counts the cells that aren’t empty.')],
  COUNTBLANK: ['range', $t('Counts empty cells.')],
  MIN: ['value1, [value2], …', $t('The smallest number.')],
  MAX: ['value1, [value2], …', $t('The largest number.')],
  MEDIAN: ['value1, [value2], …', $t('The middle value of a set of numbers.')],
  PRODUCT: ['value1, [value2], …', $t('Multiplies numbers.')],
  SUMIF: ['range, criterion, [sum_range]', $t('Adds the numbers that meet a condition, such as ">100".')],
  SUMIFS: ['sum_range, range1, criterion1, …', $t('Adds the numbers that meet several conditions.')],
  COUNTIF: ['range, criterion', $t('Counts the cells that meet a condition.')],
  COUNTIFS: ['range1, criterion1, …', $t('Counts the rows that meet several conditions.')],
  AVERAGEIF: ['range, criterion, [average_range]', $t('The average of the numbers that meet a condition.')],
  AVERAGEIFS: ['average_range, range1, criterion1, …', $t('The average of the numbers that meet several conditions.')],
  MINIFS: ['min_range, range1, criterion1, …', $t('The smallest number that meets the conditions.')],
  MAXIFS: ['max_range, range1, criterion1, …', $t('The largest number that meets the conditions.')],
  SUMPRODUCT: ['range1, [range2], …', $t('Multiplies matching cells and adds the results.')],
  SUBTOTAL: ['function_number, range1, …', $t('A total that ignores rows hidden by a filter.')],
  ROUND: ['number, [digits]', $t('Rounds a number.')],
  ROUNDUP: ['number, [digits]', $t('Rounds a number up, away from zero.')],
  ROUNDDOWN: ['number, [digits]', $t('Rounds a number down, toward zero.')],
  INT: ['number', $t('Rounds down to a whole number.')],
  MOD: ['number, divisor', $t('The remainder after a division.')],
  ABS: ['number', $t('A number without its sign.')],
  SQRT: ['number', $t('The square root of a number.')],
  POWER: ['number, exponent', $t('Raises a number to a power.')],
  RAND: ['', $t('A random number between 0 and 1.')],
  RANDBETWEEN: ['low, high', $t('A random whole number between two numbers.')],
  IF: ['condition, value_if_true, [value_if_false]', $t('One value if a condition is true and another if it isn’t.')],
  IFS: ['condition1, value1, …', $t('The value for the first condition that’s true.')],
  IFERROR: ['value, value_if_error', $t('Replaces an error with another value.')],
  IFNA: ['value, value_if_na', $t('Replaces #N/A with another value.')],
  SWITCH: ['value, case1, result1, …, [otherwise]', $t('The result for the first case that matches a value.')],
  AND: ['condition1, [condition2], …', $t('Whether every condition is true.')],
  OR: ['condition1, [condition2], …', $t('Whether any condition is true.')],
  NOT: ['condition', $t('Reverses true and false.')],
  XLOOKUP: ['key, lookup_range, result_range, [if_missing], [match_mode], [search_mode]', $t('Finds a value in one range and returns the matching value from another.')],
  VLOOKUP: ['key, range, column_number, [sorted]', $t('Finds a value in the first column of a range and returns the value from another column.')],
  HLOOKUP: ['key, range, row_number, [sorted]', $t('Finds a value in the first row of a range and returns the value from another row.')],
  INDEX: ['range, row, [column]', $t('The value at a position in a range.')],
  MATCH: ['key, range, [match_type]', $t('The position of a value in a range.')],
  XMATCH: ['key, range, [match_mode], [search_mode]', $t('The position of a value in a range.')],
  CHOOSE: ['number, value1, …', $t('Selects from a list of values by position.')],
  OFFSET: ['cell, rows, columns, [height], [width]', $t('A range at a distance from a cell.')],
  INDIRECT: ['text', $t('The cell or range that a text names.')],
  FILTER: ['range, condition, [if_empty]', $t('The rows of a range that meet a condition.')],
  SORT: ['range, [column_number], [order]', $t('Sorts a range. The order is 1 for ascending and -1 for descending.')],
  SORTBY: ['range, by_range1, [order1], …', $t('Sorts a range by the values in other ranges.')],
  UNIQUE: ['range', $t('The distinct rows of a range.')],
  SEQUENCE: ['rows, [columns], [start], [step]', $t('A list of consecutive numbers.')],
  TRANSPOSE: ['range', $t('Turns rows into columns.')],
  TAKE: ['range, rows, [columns]', $t('The first rows of a range, or the last ones for a negative number.')],
  DROP: ['range, rows, [columns]', $t('A range without its first rows, or its last ones for a negative number.')],
  CHOOSECOLS: ['range, column1, …', $t('Selected columns of a range.')],
  CHOOSEROWS: ['range, row1, …', $t('Selected rows of a range.')],
  VSTACK: ['range1, …', $t('Places ranges below each other.')],
  HSTACK: ['range1, …', $t('Places ranges next to each other.')],
  LET: ['name1, value1, …, calculation', $t('Names the parts of a calculation.')],
  LAMBDA: ['[name1], …, calculation', $t('A calculation to use in MAP, REDUCE, BYROW and similar functions.')],
  MAP: ['range1, …, lambda', $t('Applies a calculation to each cell.')],
  REDUCE: ['start, range, lambda', $t('Combines the cells of a range into one value.')],
  BYROW: ['range, lambda', $t('Applies a calculation to each row.')],
  BYCOL: ['range, lambda', $t('Applies a calculation to each column.')],
  CONCAT: ['value1, [value2], …', $t('Joins text.')],
  TEXTJOIN: ['separator, ignore_empty, value1, …', $t('Joins text with a separator between the parts.')],
  TEXTSPLIT: ['text, column_separator, [row_separator]', $t('Splits text into several cells.')],
  TEXTBEFORE: ['text, separator, [occurrence]', $t('The text before a separator.')],
  TEXTAFTER: ['text, separator, [occurrence]', $t('The text after a separator.')],
  LEFT: ['text, [count]', $t('The first characters of a text.')],
  RIGHT: ['text, [count]', $t('The last characters of a text.')],
  MID: ['text, start, count', $t('Characters from the middle of a text.')],
  LEN: ['text', $t('The number of characters in a text.')],
  TRIM: ['text', $t('Removes extra spaces.')],
  UPPER: ['text', $t('Converts text to uppercase.')],
  LOWER: ['text', $t('Converts text to lowercase.')],
  PROPER: ['text', $t('Capitalizes each word.')],
  FIND: ['search_for, text, [start]', $t('The position of a text within another, matching case.')],
  SEARCH: ['search_for, text, [start]', $t('The position of a text within another, ignoring case.')],
  SUBSTITUTE: ['text, old_text, new_text, [occurrence]', $t('Replaces part of a text.')],
  TEXT: ['number, format', $t('Formats a number as text, such as "0.00" or "yyyy-mm-dd".')],
  VALUE: ['text', $t('Converts text to a number.')],
  TODAY: ['', $t('Today’s date.')],
  NOW: ['', $t('The current date and time.')],
  DATE: ['year, month, day', $t('A date from its parts.')],
  YEAR: ['date', $t('The year of a date.')],
  MONTH: ['date', $t('The month of a date, from 1 to 12.')],
  DAY: ['date', $t('The day of a date, from 1 to 31.')],
  WEEKDAY: ['date, [type]', $t('The day of the week, as a number.')],
  WEEKNUM: ['date, [type]', $t('The week of the year.')],
  EDATE: ['date, months', $t('A date some months before or after another.')],
  EOMONTH: ['date, months', $t('The last day of a month.')],
  DATEDIF: ['start, end, unit', $t('The time between two dates, in days "D", months "M" or years "Y".')],
  NETWORKDAYS: ['start, end, [holidays]', $t('The number of working days between two dates.')],
  WORKDAY: ['start, days, [holidays]', $t('The date a number of working days away.')],
  LARGE: ['range, k', $t('The kth largest number.')],
  SMALL: ['range, k', $t('The kth smallest number.')],
  RANK: ['number, range, [ascending]', $t('The position of a number in a sorted list.')],
  STDEV: ['value1, [value2], …', $t('The standard deviation of a sample.')],
  VAR: ['value1, [value2], …', $t('The variance of a sample.')],
  PERCENTILE: ['range, k', $t('The value below which a share of the numbers falls, from 0 to 1.')],
  CORREL: ['range1, range2', $t('How closely two sets of numbers are related, from -1 to 1.')],
  PMT: ['rate, periods, present_value, [future_value], [due]', $t('The regular payment on a loan.')],
  PV: ['rate, periods, payment, [future_value], [due]', $t('The present value of regular payments.')],
  FV: ['rate, periods, payment, [present_value], [due]', $t('The future value of regular payments.')],
  NPV: ['rate, value1, …', $t('The net present value of a series of cash flows.')],
  IRR: ['values, [guess]', $t('The internal rate of return of a series of cash flows.')],
  ISBLANK: ['value', $t('Whether a cell is empty.')],
  ISNUMBER: ['value', $t('Whether a value is a number.')],
  ISERROR: ['value', $t('Whether a value is an error.')],
  HYPERLINK: ['address, [label]', $t('A link with a label.')]
}

export const helpOf = (name) => { const [takes, about] = HELP[name] || []; return { name, takes: takes ?? null, about: about ?? '' } }

// Functions that start with what's been typed: the best known first.
const KNOWN = Object.keys(HELP)
export function functionsLike (typed, most = 8) {
  const q = typed.toUpperCase()
  const known = KNOWN.filter((n) => n.startsWith(q))
  return [...new Set([...(known.includes(q) ? [q] : []), ...known, ...FUNCTION_NAMES.filter((n) => n.startsWith(q))])].slice(0, most).map(helpOf)
}

// Where someone is in a formula, from what's before the cursor: { typing }
// a name, or { inside, arg } a function (arg: which of its parts).
export function whereIn (before) {
  if (!before.startsWith('=')) return null
  const open = [] // { name, arg }
  let word = ''
  let quoted = ''
  for (const ch of before.slice(1)) {
    if (quoted) { if (ch === quoted) quoted = ''; continue }
    if (ch === '"' || ch === "'") { quoted = ch; word = ''; continue }
    if (/[\p{L}\p{N}_.]/u.test(ch)) { word += ch; continue }
    if (ch === '(') open.push({ name: word.toUpperCase(), arg: 0 })
    else if (ch === '{') open.push({ name: '', arg: 0 })
    else if (ch === ')' || ch === '}') open.pop()
    else if (ch === ',' && open.length) open.at(-1).arg++
    word = ''
  }
  if (quoted) word = ''
  if (/^\p{L}[\p{L}\p{N}_.]*$/u.test(word)) return { typing: word, inside: open.at(-1)?.name || null, arg: open.at(-1)?.arg ?? 0 }
  const at = open.findLast((x) => x.name)
  return at ? { typing: '', inside: at.name, arg: at.arg } : null
}
