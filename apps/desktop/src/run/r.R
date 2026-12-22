# Runs a notebook's R for commonplace, one cell at a time, and says what
# each gives back. Told what to run in lines ("run <id> <file>"); answers in
# lines of JSON, each after a mark. What R prints goes straight out, and is
# shown as it is. Plots are kept as pictures in a folder of this run's own.

.cp <- local({
  args <- commandArgs(TRUE)
  mark <- args[1]
  dir <- args[2]
  asked <- file("stdin", "r", encoding = "UTF-8")
  count <- 0L

  quoted <- function(s) {
    s <- enc2utf8(paste(as.character(s), collapse = "\n"))
    s <- gsub("\\", "\\\\", s, fixed = TRUE)
    s <- gsub("\"", "\\\"", s, fixed = TRUE)
    s <- gsub("\n", "\\n", s, fixed = TRUE)
    s <- gsub("\r", "\\r", s, fixed = TRUE)
    s <- gsub("\t", "\\t", s, fixed = TRUE)
    paste0("\"", gsub("[[:cntrl:]]", "", s), "\"")
  }
  send <- function(...) {
    flush(stdout())
    fields <- list(...)
    line <- paste0(mark, "{", paste0("\"", names(fields), "\":", unlist(fields), collapse = ","), "}\n")
    # (Bytes as they are: Windows would otherwise change the letters.)
    writeLines(line, stdout(), sep = "", useBytes = TRUE)
    flush(stdout())
  }

  table_html <- function(x) {
    safe <- function(s) gsub(">", "&gt;", gsub("<", "&lt;", gsub("&", "&amp;", s, fixed = TRUE), fixed = TRUE), fixed = TRUE)
    most <- 30L
    shown <- utils::head(as.data.frame(x), most)
    cells <- vapply(shown, function(col) safe(if (is.list(col)) vapply(col, function(v) paste(class(v)[1], length(v)), "") else format(col, digits = 5)), character(nrow(shown)))
    cells <- matrix(cells, nrow = nrow(shown))
    rows <- if (nrow(shown)) paste0("<tr><th>", safe(rownames(shown)), "</th>", apply(cells, 1, function(r) paste0("<td>", trimws(r), "</td>", collapse = "")), "</tr>", collapse = "") else ""
    paste0("<table><thead><tr><th></th>", paste0("<th>", safe(names(shown)), "</th>", collapse = ""), "</tr></thead><tbody>", rows, "</tbody></table>",
      if (nrow(x) > most) paste0("<p>", nrow(x), " rows, ", ncol(x), " columns</p>") else "")
  }

  show <- function(value) {
    if (is.data.frame(value) && ncol(value)) {
      html <- tryCatch(table_html(value), error = function(e) NULL)
      if (!is.null(html)) {
        plain <- utils::capture.output(print(utils::head(as.data.frame(value), 30L)))
        send(what = quoted("result"), count = count, data = paste0("{\"text/html\":", quoted(html), ",\"text/plain\":", quoted(plain), "}"))
        return(invisible())
      }
    }
    if (isS4(value)) methods::show(value) else print(value)
  }

  variables <- function() {
    names <- utils::head(ls(globalenv()), 200L)
    rows <- vapply(names, function(n) {
      v <- get(n, globalenv())
      if (is.function(v)) return("")
      about <- if (!is.null(dim(v))) paste(dim(v), collapse = " \u00d7 ") else if (is.atomic(v) && length(v) == 1L) substr(format(v), 1, 60) else paste(length(v), if (length(v) == 1L) "item" else "items")
      paste0("[", quoted(n), ",", quoted(class(v)[1]), ",", quoted(about), "]")
    }, "")
    paste0("[", paste(rows[nzchar(rows)], collapse = ","), "]")
  }

  pictures <- function(path) {
    if (grDevices::dev.cur() > 1L) grDevices::graphics.off()
    found <- sort(list.files(dir, pattern = paste0("^", path, "-")))
    for (f in found) send(what = quoted("picture"), file = quoted(f))
  }

  run <- function(id, file) {
    count <<- count + 1L
    send(what = quoted("start"), id = quoted(id), count = count)
    name <- paste0("plot", count)
    options(device = function(...) grDevices::png(file.path(dir, paste0(name, "-%03d.png")), width = 1400, height = 900, res = 200))
    ok <- tryCatch({
      withCallingHandlers({
        for (e in parse(file, encoding = "UTF-8", keep.source = TRUE)) {
          got <- withVisible(eval(e, globalenv()))
          if (got$visible) show(got$value)
          flush(stdout())
        }
      }, warning = function(w) {
        flush(stdout())
        message("Warning: ", conditionMessage(w))
        invokeRestart("muffleWarning")
      })
      TRUE
    }, error = function(e) {
      said <- conditionMessage(e)
      call <- conditionCall(e)
      where <- if (is.null(call) || identical(call[[1]], as.name("eval")) || identical(call[[1]], as.name("parse"))) "" else paste0("in ", paste(utils::head(deparse(call), 2L), collapse = " "))
      send(what = quoted("error"), name = quoted("Error"), value = quoted(gsub(file, "the cell", said, fixed = TRUE)), trace = paste0("[", if (nzchar(where)) quoted(where), "]"))
      FALSE
    }, interrupt = function(e) {
      send(what = quoted("error"), name = quoted("Stopped"), value = "\"\"", trace = "[]")
      FALSE
    })
    pictures(name)
    send(what = quoted("done"), id = quoted(id), ok = if (ok) "true" else "false", variables = tryCatch(variables(), error = function(e) "[]"))
  }

  environment()
})
options(crayon.enabled = FALSE, width = 100, menu.graphics = FALSE)
if (is.null(getOption("repos")) || identical(unname(getOption("repos")["CRAN"]), "@CRAN@")) options(repos = c(CRAN = "https://cloud.r-project.org"))
.cp$send(what = "\"ready\"", version = .cp$quoted(paste(R.version$major, R.version$minor, sep = ".")))
while (length(.line <- tryCatch(readLines(.cp$asked, 1L), interrupt = function(e) "again"))) {
  .part <- regmatches(.line, regexec("^run (\\S+) (.*)$", .line))[[1]]
  if (length(.part)) .cp$run(.part[2], .part[3])
}
