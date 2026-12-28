# Formula reference

commonSheets supports 274 functions, compatible with Excel. Formula columns in commonTables use the same ones, with column names in braces instead of cells.

In the tables below, arguments in `[brackets]` are optional, and `…` means that you can add more.

## Write a formula

| Write | Meaning |
|---|---|
| `=B2+C2` | Cells are recalculated when they change |
| `=$B$2` | `$` keeps the column or row fixed when you copy the formula |
| `=SUM(B2:B12)` | A range of cells |
| `=Costs!B4` | A cell on another sheet |
| `=SUM(Costs)` | A named range |
| `="Total: "&B2` | `&` joins text |
| `=SUMIF(A2:A9, ">100")` | Conditions are text, with `>`, `<`, `>=`, `<=` or `<>`, and `*` for any characters |

Function names can be typed in lowercase.

## Totals and counting

| Function | What it returns |
|---|---|
| `SUM(value1, [value2], …)` | Adds numbers |
| `AVERAGE(value1, [value2], …)` | The average of numbers |
| `COUNT(value1, [value2], …)` | Counts the cells that contain numbers |
| `COUNTA(value1, [value2], …)` | Counts the cells that aren’t empty |
| `COUNTBLANK(range)` | Counts empty cells |
| `MIN(value1, [value2], …)` | The smallest number |
| `MAX(value1, [value2], …)` | The largest number |
| `PRODUCT(value1, [value2], …)` | Multiplies numbers |
| `SUBTOTAL(function_number, range1, …)` | A total that ignores rows hidden by a filter |
| `AGGREGATE(function_number, options, range1, …)` | A total that can ignore errors and hidden rows |
| `AVERAGEA(value1, …)` | The average, counting text as 0 and TRUE as 1 |
| `MAXA(value1, …)` | The largest value, counting text as 0 and TRUE as 1 |
| `MINA(value1, …)` | The smallest value, counting text as 0 and TRUE as 1 |
| `SUMPRODUCT(range1, [range2], …)` | Multiplies matching cells and adds the results |
| `SUMSQ(value1, …)` | Adds the squares of numbers |

## Conditions

| Function | What it returns |
|---|---|
| `SUMIF(range, criterion, [sum_range])` | Adds the numbers that meet a condition, such as ">100" |
| `SUMIFS(sum_range, range1, criterion1, …)` | Adds the numbers that meet several conditions |
| `COUNTIF(range, criterion)` | Counts the cells that meet a condition |
| `COUNTIFS(range1, criterion1, …)` | Counts the rows that meet several conditions |
| `AVERAGEIF(range, criterion, [average_range])` | The average of the numbers that meet a condition |
| `AVERAGEIFS(average_range, range1, criterion1, …)` | The average of the numbers that meet several conditions |
| `MINIFS(min_range, range1, criterion1, …)` | The smallest number that meets the conditions |
| `MAXIFS(max_range, range1, criterion1, …)` | The largest number that meets the conditions |

## Logic

| Function | What it returns |
|---|---|
| `IF(condition, value_if_true, [value_if_false])` | One value if a condition is true and another if it isn’t |
| `IFS(condition1, value1, …)` | The value for the first condition that’s true |
| `SWITCH(value, case1, result1, …, [otherwise])` | The result for the first case that matches a value |
| `IFERROR(value, value_if_error)` | Replaces an error with another value |
| `IFNA(value, value_if_na)` | Replaces #N/A with another value |
| `AND(condition1, [condition2], …)` | Whether every condition is true |
| `OR(condition1, [condition2], …)` | Whether any condition is true |
| `NOT(condition)` | Reverses true and false |
| `XOR(condition1, …)` | Whether an odd number of conditions are true |
| `TRUE()` | The value TRUE |
| `FALSE()` | The value FALSE |

## Lookup and references

| Function | What it returns |
|---|---|
| `XLOOKUP(key, lookup_range, result_range, [if_missing], [match_mode], [search_mode])` | Finds a value in one range and returns the matching value from another |
| `VLOOKUP(key, range, column_number, [sorted])` | Finds a value in the first column of a range and returns the value from another column |
| `HLOOKUP(key, range, row_number, [sorted])` | Finds a value in the first row of a range and returns the value from another row |
| `LOOKUP(key, lookup_range, [result_range])` | Finds a value in a sorted range |
| `INDEX(range, row, [column])` | The value at a position in a range |
| `MATCH(key, range, [match_type])` | The position of a value in a range |
| `XMATCH(key, range, [match_mode], [search_mode])` | The position of a value in a range |
| `CHOOSE(number, value1, …)` | Selects from a list of values by position |
| `OFFSET(cell, rows, columns, [height], [width])` | A range at a distance from a cell |
| `INDIRECT(text)` | The cell or range that a text names |
| `ADDRESS(row, column, [type], [a1], [sheet])` | A cell’s address as text |
| `ROW([cell])` | The row number of a cell |
| `ROWS(range)` | The number of rows in a range |
| `COLUMN([cell])` | The column number of a cell |
| `COLUMNS(range)` | The number of columns in a range |
| `HYPERLINK(address, [label])` | A link with a label |

## Lists and ranges

| Function | What it returns |
|---|---|
| `FILTER(range, condition, [if_empty])` | The rows of a range that meet a condition |
| `SORT(range, [column_number], [order])` | Sorts a range. The order is 1 for ascending and -1 for descending |
| `SORTBY(range, by_range1, [order1], …)` | Sorts a range by the values in other ranges |
| `UNIQUE(range)` | The distinct rows of a range |
| `SEQUENCE(rows, [columns], [start], [step])` | A list of consecutive numbers |
| `TRANSPOSE(range)` | Turns rows into columns |
| `TAKE(range, rows, [columns])` | The first rows of a range, or the last ones for a negative number |
| `DROP(range, rows, [columns])` | A range without its first rows, or its last ones for a negative number |
| `CHOOSECOLS(range, column1, …)` | Selected columns of a range |
| `CHOOSEROWS(range, row1, …)` | Selected rows of a range |
| `VSTACK(range1, …)` | Places ranges below each other |
| `HSTACK(range1, …)` | Places ranges next to each other |
| `EXPAND(range, rows, [columns], [pad_with])` | Extends a range to a given size |
| `TOCOL(range, [ignore], [by_column])` | Puts a range into one column |
| `TOROW(range, [ignore], [by_column])` | Puts a range into one row |
| `WRAPCOLS(range, count, [pad_with])` | Arranges a list in columns of a given length |
| `WRAPROWS(range, count, [pad_with])` | Arranges a list in rows of a given length |
| `FREQUENCY(values, limits)` | Counts how many values fall between limits |
| `MMULT(range1, range2)` | Multiplies two matrices |

## Named steps and custom calculations

| Function | What it returns |
|---|---|
| `LET(name1, value1, …, calculation)` | Names the parts of a calculation |
| `LAMBDA([name1], …, calculation)` | A calculation to use in MAP, REDUCE, BYROW and similar functions |
| `MAP(range1, …, lambda)` | Applies a calculation to each cell |
| `REDUCE(start, range, lambda)` | Combines the cells of a range into one value |
| `SCAN(start, range, lambda)` | Like REDUCE, showing each step |
| `BYROW(range, lambda)` | Applies a calculation to each row |
| `BYCOL(range, lambda)` | Applies a calculation to each column |
| `MAKEARRAY(rows, columns, lambda)` | A range calculated from row and column numbers |

## Text

| Function | What it returns |
|---|---|
| `CONCAT(value1, [value2], …)` | Joins text |
| `TEXTJOIN(separator, ignore_empty, value1, …)` | Joins text with a separator between the parts |
| `CONCATENATE(text1, …)` | Joins text. CONCAT also accepts ranges |
| `TEXTSPLIT(text, column_separator, [row_separator])` | Splits text into several cells |
| `TEXTBEFORE(text, separator, [occurrence])` | The text before a separator |
| `TEXTAFTER(text, separator, [occurrence])` | The text after a separator |
| `LEFT(text, [count])` | The first characters of a text |
| `RIGHT(text, [count])` | The last characters of a text |
| `MID(text, start, count)` | Characters from the middle of a text |
| `LEN(text)` | The number of characters in a text |
| `TRIM(text)` | Removes extra spaces |
| `UPPER(text)` | Converts text to uppercase |
| `LOWER(text)` | Converts text to lowercase |
| `PROPER(text)` | Capitalizes each word |
| `FIND(search_for, text, [start])` | The position of a text within another, matching case |
| `SEARCH(search_for, text, [start])` | The position of a text within another, ignoring case |
| `SUBSTITUTE(text, old_text, new_text, [occurrence])` | Replaces part of a text |
| `REPLACE(text, start, count, new_text)` | Replaces characters at a position |
| `REPT(text, count)` | Repeats text |
| `EXACT(text1, text2)` | Whether two texts are identical, including case |
| `CLEAN(text)` | Removes characters that can’t be printed |
| `CHAR(number)` | The character with a code |
| `CODE(text)` | The code of the first character |
| `UNICHAR(number)` | The character with a Unicode number |
| `UNICODE(text)` | The Unicode number of the first character |
| `T(value)` | The value if it’s text, otherwise nothing |
| `TEXT(number, format)` | Formats a number as text, such as "0.00" or "yyyy-mm-dd" |
| `VALUE(text)` | Converts text to a number |
| `NUMBERVALUE(text, [decimal], [group])` | Converts text to a number with given separators |
| `FIXED(number, [digits], [no_commas])` | A number as text with fixed decimals |
| `DOLLAR(number, [digits])` | A number as text in currency format |

## Dates and times

| Function | What it returns |
|---|---|
| `TODAY()` | Today’s date |
| `NOW()` | The current date and time |
| `DATE(year, month, day)` | A date from its parts |
| `TIME(hour, minute, second)` | A time of day |
| `DATEVALUE(text)` | Converts text to a date |
| `TIMEVALUE(text)` | Converts text to a time |
| `YEAR(date)` | The year of a date |
| `MONTH(date)` | The month of a date, from 1 to 12 |
| `DAY(date)` | The day of a date, from 1 to 31 |
| `HOUR(time)` | The hour of a time |
| `MINUTE(time)` | The minute of a time |
| `SECOND(time)` | The second of a time |
| `WEEKDAY(date, [type])` | The day of the week, as a number |
| `WEEKNUM(date, [type])` | The week of the year |
| `ISOWEEKNUM(date)` | The ISO week number |
| `EDATE(date, months)` | A date some months before or after another |
| `EOMONTH(date, months)` | The last day of a month |
| `DATEDIF(start, end, unit)` | The time between two dates, in days "D", months "M" or years "Y" |
| `DAYS(end, start)` | The number of days between two dates |
| `DAYS360(start, end, [european])` | Days between dates in a 360-day year |
| `YEARFRAC(start, end, [basis])` | The fraction of a year between two dates |
| `NETWORKDAYS(start, end, [holidays])` | The number of working days between two dates |
| `WORKDAY(start, days, [holidays])` | The date a number of working days away |
| `NETWORKDAYS.INTL(start, end, [weekend], [holidays])` | Working days between dates, with your own weekend |
| `WORKDAY.INTL(start, days, [weekend], [holidays])` | A date some working days away, with your own weekend |

## Rounding

| Function | What it returns |
|---|---|
| `ROUND(number, [digits])` | Rounds a number |
| `ROUNDUP(number, [digits])` | Rounds a number up, away from zero |
| `ROUNDDOWN(number, [digits])` | Rounds a number down, toward zero |
| `INT(number)` | Rounds down to a whole number |
| `TRUNC(number, [digits])` | Removes decimals without rounding |
| `MROUND(number, multiple)` | Rounds to the nearest multiple |
| `CEILING(number, multiple)` | Rounds up to a multiple |
| `CEILING.MATH(number, [multiple], [mode])` | Rounds up to a multiple, with a choice for negative numbers |
| `ISO.CEILING(number, [multiple])` | Rounds up to a multiple, whatever the sign |
| `FLOOR(number, multiple)` | Rounds down to a multiple |
| `FLOOR.MATH(number, [multiple], [mode])` | Rounds down to a multiple, with a choice for negative numbers |
| `EVEN(number)` | Rounds away from zero to an even number |
| `ODD(number)` | Rounds away from zero to an odd number |

## Math

| Function | What it returns |
|---|---|
| `ABS(number)` | A number without its sign |
| `SIGN(number)` | 1, 0 or -1, for the sign of a number |
| `SQRT(number)` | The square root of a number |
| `POWER(number, exponent)` | Raises a number to a power |
| `EXP(number)` | e raised to a power |
| `LN(number)` | The natural logarithm |
| `LOG(number, [base])` | The logarithm, in base 10 by default |
| `LOG10(number)` | The base-10 logarithm |
| `MOD(number, divisor)` | The remainder after a division |
| `QUOTIENT(number, divisor)` | The whole part of a division |
| `GCD(number1, …)` | The greatest common divisor |
| `LCM(number1, …)` | The least common multiple |
| `FACT(number)` | The factorial |
| `COMBIN(number, chosen)` | The number of combinations |
| `PERMUT(number, chosen)` | The number of permutations |
| `PI()` | The number π |
| `RAND()` | A random number between 0 and 1 |
| `RANDBETWEEN(low, high)` | A random whole number between two numbers |
| `RANDARRAY([rows], [columns], [low], [high], [whole])` | A range of random numbers |

## Trigonometry

| Function | What it returns |
|---|---|
| `SIN(angle)` | The sine of an angle in radians |
| `COS(angle)` | The cosine |
| `TAN(angle)` | The tangent |
| `ASIN(number)` | The angle with a sine |
| `ACOS(number)` | The angle with a cosine |
| `ATAN(number)` | The angle with a tangent |
| `ATAN2(x, y)` | The angle to a point |
| `SINH(number)` | The hyperbolic sine |
| `COSH(number)` | The hyperbolic cosine |
| `TANH(number)` | The hyperbolic tangent |
| `DEGREES(angle)` | Converts radians to degrees |
| `RADIANS(angle)` | Converts degrees to radians |

## Statistics

| Function | What it returns |
|---|---|
| `MEDIAN(value1, [value2], …)` | The middle value of a set of numbers |
| `MODE(value1, …)` | The most frequent number |
| `MODE.SNGL(value1, …)` | The same as MODE |
| `LARGE(range, k)` | The kth largest number |
| `SMALL(range, k)` | The kth smallest number |
| `RANK(number, range, [ascending])` | The position of a number in a sorted list |
| `RANK.EQ(number, range, [order])` | The same as RANK |
| `RANK.AVG(number, range, [order])` | The rank, averaged for ties |
| `PERCENTILE(range, k)` | The value below which a share of the numbers falls, from 0 to 1 |
| `PERCENTILE.INC(range, k)` | The same as PERCENTILE |
| `PERCENTILE.EXC(range, k)` | A percentile that excludes both ends |
| `PERCENTRANK(range, value)` | The rank of a value as a percentage |
| `PERCENTRANK.INC(range, value)` | The same as PERCENTRANK |
| `QUARTILE(range, quarter)` | A quartile |
| `QUARTILE.INC(range, quarter)` | The same as QUARTILE |
| `QUARTILE.EXC(range, quarter)` | A quartile that excludes both ends |
| `STDEV(value1, [value2], …)` | The standard deviation of a sample |
| `STDEV.S(value1, …)` | The standard deviation of a sample |
| `STDEV.P(value1, …)` | The standard deviation of an entire population |
| `STDEVP(value1, …)` | The same as STDEV.P |
| `VAR(value1, [value2], …)` | The variance of a sample |
| `VAR.S(value1, …)` | The variance of a sample |
| `VAR.P(value1, …)` | The variance of an entire population |
| `VARP(value1, …)` | The same as VAR.P |
| `AVEDEV(value1, …)` | The average distance from the average |
| `DEVSQ(value1, …)` | The sum of squared distances from the average |
| `GEOMEAN(value1, …)` | The geometric mean |
| `HARMEAN(value1, …)` | The harmonic mean |
| `SKEW(value1, …)` | How lopsided a distribution is |
| `CORREL(range1, range2)` | How closely two sets of numbers are related, from -1 to 1 |
| `PEARSON(range1, range2)` | The same as CORREL |
| `RSQ(y_values, x_values)` | The square of the correlation |
| `COVAR(range1, range2)` | The covariance of a population |
| `COVARIANCE.P(range1, range2)` | The same as COVAR |
| `COVARIANCE.S(range1, range2)` | The covariance of a sample |
| `SLOPE(y_values, x_values)` | The slope of the line of best fit |
| `INTERCEPT(y_values, x_values)` | Where the line of best fit meets the axis |
| `STEYX(y_values, x_values)` | The standard error of the line of best fit |
| `FORECAST(x, y_values, x_values)` | A value predicted from the line of best fit |
| `FORECAST.LINEAR(x, y_values, x_values)` | The same as FORECAST |
| `NORM.DIST(x, mean, deviation, cumulative)` | The normal distribution |
| `NORM.INV(probability, mean, deviation)` | The value at a probability of the normal distribution |
| `NORM.S.DIST(z, cumulative)` | The standard normal distribution |
| `NORM.S.INV(probability)` | The value at a probability of the standard normal distribution |
| `NORMDIST(x, mean, deviation, cumulative)` | The same as NORM.DIST |
| `NORMINV(probability, mean, deviation)` | The same as NORM.INV |
| `NORMSDIST(z)` | The cumulative standard normal distribution |
| `NORMSINV(probability)` | The same as NORM.S.INV |

## Finance

| Function | What it returns |
|---|---|
| `PMT(rate, periods, present_value, [future_value], [due])` | The regular payment on a loan |
| `IPMT(rate, period, periods, value)` | The interest part of a payment |
| `PPMT(rate, period, periods, value)` | The principal part of a payment |
| `CUMIPMT(rate, periods, value, start, end, type)` | Interest paid between two periods |
| `CUMPRINC(rate, periods, value, start, end, type)` | Principal paid between two periods |
| `PV(rate, periods, payment, [future_value], [due])` | The present value of regular payments |
| `FV(rate, periods, payment, [present_value], [due])` | The future value of regular payments |
| `NPER(rate, payment, value, [future])` | The number of payments |
| `RATE(periods, payment, value, [future])` | The interest rate for each period |
| `NPV(rate, value1, …)` | The net present value of a series of cash flows |
| `IRR(values, [guess])` | The internal rate of return of a series of cash flows |
| `MIRR(values, finance_rate, reinvest_rate)` | The return with separate rates for borrowing and reinvesting |
| `XNPV(rate, values, dates)` | The present value of dated payments |
| `XIRR(values, dates, [guess])` | The return of dated payments |
| `EFFECT(nominal_rate, periods)` | The effective yearly rate |
| `NOMINAL(effective_rate, periods)` | The nominal yearly rate |
| `SLN(cost, salvage, life)` | Straight-line depreciation |
| `SYD(cost, salvage, life, period)` | Sum-of-years depreciation |
| `DDB(cost, salvage, life, period, [factor])` | Double-declining depreciation |

## Database

| Function | What it returns |
|---|---|
| `DSUM(table, column, criteria)` | Adds a column of the rows that match |
| `DAVERAGE(table, column, criteria)` | Averages a column of the rows that match |
| `DCOUNT(table, column, criteria)` | Counts numbers in the rows that match |
| `DCOUNTA(table, column, criteria)` | Counts filled cells in the rows that match |
| `DMAX(table, column, criteria)` | The largest value in the rows that match |
| `DMIN(table, column, criteria)` | The smallest value in the rows that match |

## Number systems

| Function | What it returns |
|---|---|
| `BIN2DEC(text)` | Binary to decimal |
| `DEC2BIN(number, [places])` | Decimal to binary |
| `DEC2HEX(number, [places])` | Decimal to hexadecimal |
| `HEX2DEC(text)` | Hexadecimal to decimal |
| `BASE(number, base, [length])` | A number as text in another base |
| `BITAND(number1, number2)` | Bitwise AND |
| `BITOR(number1, number2)` | Bitwise OR |
| `BITXOR(number1, number2)` | Bitwise XOR |

## Checking values

| Function | What it returns |
|---|---|
| `ISBLANK(value)` | Whether a cell is empty |
| `ISNUMBER(value)` | Whether a value is a number |
| `ISTEXT(value)` | Whether a value is text |
| `ISNONTEXT(value)` | Whether a value isn’t text |
| `ISLOGICAL(value)` | Whether a value is TRUE or FALSE |
| `ISEVEN(number)` | Whether a number is even |
| `ISODD(number)` | Whether a number is odd |
| `ISERROR(value)` | Whether a value is an error |
| `ISERR(value)` | Whether a value is an error other than #N/A |
| `ISNA(value)` | Whether a value is #N/A |
| `ISREF(value)` | Whether a value is a reference |
| `ISFORMULA(cell)` | Whether a cell contains a formula |
| `N(value)` | A value as a number |
| `NA()` | The error #N/A |
| `TYPE(value)` | A number for the kind of value |
| `ERROR.TYPE(value)` | A number for the kind of error |
