% Runs a notebook's Octave (and MATLAB written to run in it) for
% commonplace, one cell at a time, and says what each gives back. Told what
% to run in lines ("run <id> <file>"); answers in lines of JSON, each after a
% mark. What Octave prints goes straight out, and is shown as it is. Figures
% are kept as pictures in a folder of this run's own.
%
% Everything is inside functions that stay (mlock), and cells run outside
% them, so a cell that says "clear all" clears what the cells made and
% nothing of this.
1;

function s = cp_quoted (s)
  mlock ();
  s = strrep (s, "\\", "\\\\");
  s = strrep (s, "\"", "\\\"");
  s = strrep (s, "\n", "\\n");
  s = strrep (s, "\r", "\\r");
  s = strrep (s, "\t", "\\t");
  s = ["\"", regexprep(s, '[\x00-\x1f]', ''), "\""];
endfunction

function cp_send (mark, varargin)
  mlock ();
  fflush (stdout); fflush (stderr);
  parts = cell (1, numel (varargin) / 2);
  for i = 1:numel (parts)
    parts{i} = [cp_quoted(varargin{2*i-1}), ":", varargin{2*i}];
  endfor
  fputs (stdout, [mark, "{", strjoin(parts, ","), "}\n"]);
  fflush (stdout);
endfunction

function s = cp_variables ()
  mlock ();
  all = evalin ("base", "whos");
  rows = {};
  for i = 1:min (numel (all), 200)
    v = all(i);
    if (strcmp (v.name, "ans")) continue; endif
    if (prod (v.size) == 1 && any (strcmp (v.class, {"double", "single", "logical"})))
      about = strtrim (evalin ("base", ["disp (", v.name, ")"]));
    elseif (strcmp (v.class, "char") && prod (v.size) <= 60 && v.size(1) <= 1)
      about = evalin ("base", v.name);
    else
      about = strjoin (arrayfun (@num2str, v.size, "uniformoutput", false), " × ");
    endif
    rows{end+1} = ["[", cp_quoted(v.name), ",", cp_quoted(v.class), ",", cp_quoted(about(1:min (end, 60))), "]"];
  endfor
  s = ["[", strjoin(rows, ","), "]"];
endfunction

% The figures there are, and then none: each cell begins with no figure.
function cp_figures (mark, dir, count)
  mlock ();
  figs = sort (get (0, "children"));
  for i = 1:numel (figs)
    name = sprintf ("plot%d-%03d.png", count, i);
    try
      set (figs(i), "paperunits", "inches", "paperposition", [0, 0, 7, 4.5]);
      print (figs(i), fullfile (dir, name), "-dpng", "-r200");
      cp_send (mark, "what", "\"picture\"", "file", cp_quoted (name));
    catch err
      fprintf (stderr, "The figure couldn't be drawn: %s\n", err.message);
    end_try_catch
  endfor
  close ("all");
endfunction

function cp_run (mark, dir, id, file, count)
  mlock ();
  cp_send (mark, "what", "\"start\"", "id", cp_quoted (id), "count", num2str (count));
  ok = "true";
  try
    evalin ("base", fileread (file));
  catch err
    ok = "false";
    said = regexprep (err.message, '^parse error:\s*|\s*near line 1, column \d+$', ''); % (a cell is one line to it)
    where = {};
    for i = 1:numel (err.stack)
      f = err.stack(i);
      if (strncmp (f.name, "cp_", 3)) break; endif
      if (! isempty (f.name)) where{end+1} = cp_quoted (sprintf ("in %s, line %d", f.name, f.line)); endif
    endfor
    cp_send (mark, "what", "\"error\"", "name", "\"Error\"", "value", cp_quoted (strtrim (said)), "trace", ["[", strjoin(where, ","), "]"]);
  end_try_catch
  cp_figures (mark, dir, count);
  try, vars = cp_variables (); catch, vars = "[]"; end_try_catch
  cp_send (mark, "what", "\"done\"", "id", cp_quoted (id), "ok", ok, "variables", vars);
endfunction

function cp_loop (mark, dir)
  mlock ();
  more ("off");
  page_screen_output (false);
  warning ("off", "backtrace");
  set (0, "defaultfigurevisible", "off");
  if (isempty (getenv ("DISPLAY")) && ! ispc () && ! ismac () && any (strcmp (available_graphics_toolkits (), "gnuplot")))
    was = warning ();
    warning ("off", "all"); % (that gnuplot is an older way to draw)
    graphics_toolkit ("gnuplot");
    warning (was);
  endif
  count = 0;
  cp_send (mark, "what", "\"ready\"", "version", cp_quoted (version ()));
  while (ischar (asked = fgetl (stdin)))
    part = regexp (asked, '^run (\S+) (.*)$', "tokens", "once");
    if (! isempty (part))
      count++;
      cp_run (mark, dir, part{1}, part{2}, count);
    endif
  endwhile
endfunction

cp_loop (argv (){end-1}, argv (){end});
