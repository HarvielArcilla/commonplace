# Runs a notebook's Python for commonplace, one cell at a time, and says
# what each gives back. Asked in lines of JSON; answers in lines of JSON,
# each after a mark, so anything else written to the terminal (by a program
# a cell starts, say) is told apart and shown as it is. With IPython here,
# cells run in it, as they would in Jupyter; without, in plain Python.

import ast
import base64
import builtins
import io
import json
import os
import queue
import signal
import sys
import threading
import time
import types

MARK = sys.argv[1]
sys.argv = ['']
sys.path[0] = ''
wire = os.fdopen(os.dup(1), 'wb', 0)
lock = threading.RLock()


def send(**msg):
    line = (MARK + json.dumps(msg, default=str) + '\n').encode('utf-8', 'replace')
    with lock:
        flush_all()
        wire.write(line)


class Out(io.TextIOBase):
    """What's printed, sent a moment at a time rather than a word."""

    encoding = 'utf-8'
    errors = 'replace'

    def __init__(self, name):
        self.stream = name
        self.held = []
        self.buffer = Raw(self)

    def writable(self):
        return True

    def isatty(self):
        return False

    def write(self, s):
        if not isinstance(s, str):
            raise TypeError('write() argument must be str, not ' + type(s).__name__)
        with lock:
            self.held.append(s)
        return len(s)

    def flush(self):
        with lock:
            text, self.held = ''.join(self.held), []
            if text:
                wire.write((MARK + json.dumps({'what': 'text', 'name': self.stream, 'text': text}) + '\n').encode('utf-8', 'replace'))


class Raw(io.RawIOBase):
    def __init__(self, out):
        self.out = out

    def writable(self):
        return True

    def write(self, b):
        self.out.write(bytes(b).decode('utf-8', 'replace'))
        return len(b)


def flush_all():
    sys_out.flush()
    sys_err.flush()


sys_out, sys_err = Out('stdout'), Out('stderr')
sys.stdout, sys.stderr = sys_out, sys_err


def keep_flushing():
    while True:
        time.sleep(0.05)
        flush_all()


# ---- showing things -------------------------------------------------------------

REPRS = {
    'text/html': '_repr_html_', 'image/png': '_repr_png_', 'image/jpeg': '_repr_jpeg_', 'image/svg+xml': '_repr_svg_',
    'text/markdown': '_repr_markdown_', 'text/latex': '_repr_latex_', 'application/json': '_repr_json_',
}


def tidy(data):
    return {k: base64.b64encode(v).decode() if isinstance(v, (bytes, bytearray)) else v for k, v in data.items() if v is not None}


def bundle(value):
    data, meta = {}, {}
    whole = getattr(type(value), '_repr_mimebundle_', None)
    if whole and not isinstance(value, type):
        try:
            got = whole(value, include=None, exclude=None)
            data, meta = got if isinstance(got, tuple) else (got or {}, {})
        except Exception:
            data, meta = {}, {}
    if not isinstance(value, type):
        for kind, name in REPRS.items():
            if kind in data or not hasattr(type(value), name):
                continue
            try:
                got = getattr(value, name)()
            except Exception:
                continue
            if isinstance(got, tuple):
                got, meta[kind] = got
            if got is not None:
                data[kind] = got
    if 'text/plain' not in data:
        import pprint
        data['text/plain'] = pprint.pformat(value, compact=True) if type(value) in (dict, list, tuple, set) else repr(value)
    return tidy(data), meta


def display(*values, **_):
    for v in values:
        if is_figure(v):
            show_figure(v)
            continue
        data, meta = bundle(v)
        send(what='show', data=data, metadata=meta)


def is_figure(v):
    mpl = sys.modules.get('matplotlib.figure')
    return bool(mpl) and isinstance(v, mpl.Figure)


def picture(fig):
    # (Twice as fine as it's shown, for screens that can.)
    out = io.BytesIO()
    fig.savefig(out, format='png', dpi=fig.dpi * 2, bbox_inches='tight')
    png = out.getvalue()
    return png, {'width': int.from_bytes(png[16:20], 'big') // 2, 'height': int.from_bytes(png[20:24], 'big') // 2}


def show_figure(fig):
    said = repr(fig)
    png, size = picture(fig)
    send(what='show', data={'image/png': base64.b64encode(png).decode(), 'text/plain': said}, metadata={'image/png': size})


def show_figures(*_, **__):
    plt = sys.modules.get('matplotlib.pyplot')
    if not plt:
        return
    try:
        for n in plt.get_fignums():
            fig = plt.figure(n)
            if fig.get_axes() or fig.texts or fig.images:
                show_figure(fig)
    finally:
        plt.close('all')


class Figures:
    """Matplotlib draws here: pictures, shown under the cell. (A module made
    when it's asked for, so nothing loads Matplotlib before a cell does.)"""

    def find_spec(self, name, path=None, target=None):
        if name == 'commonplace_figures':
            from importlib.machinery import ModuleSpec
            return ModuleSpec(name, self)

    def create_module(self, spec):
        return None

    def exec_module(self, module):
        from matplotlib.backend_bases import FigureManagerBase
        from matplotlib.backends.backend_agg import FigureCanvasAgg
        module.FigureCanvas = FigureCanvasAgg
        module.FigureManager = FigureManagerBase
        module.show = show_figures


sys.meta_path.append(Figures())
os.environ['MPLBACKEND'] = 'module://commonplace_figures'


def drawn(value):
    """Whether it's a figure, or what plotting gives back (lines, bars,
    axes): seen as a picture already, or shown as one now."""
    if 'matplotlib' not in sys.modules:
        return False
    if is_figure(value):
        plt = sys.modules.get('matplotlib.pyplot')
        if not plt or getattr(value, 'number', None) not in plt.get_fignums():
            show_figure(value)
        return True
    try:
        while type(value).__name__ in ('ndarray', 'list', 'tuple') and len(value):
            value = value[-1]
    except TypeError:
        return False
    return (type(value).__module__ or '').startswith('matplotlib')

# ---- running ----------------------------------------------------------------------

main = types.ModuleType('__main__')
main.__dict__.update(__builtins__=builtins, __doc__=None)
sys.modules['__main__'] = main
count = 0


def no_input(prompt='', *_):
    raise RuntimeError('Cells can’t ask for typing here. Put the answer in the code instead.')


builtins.input = no_input


class Plain:
    """Python by itself."""

    def __init__(self):
        builtins.display = display
        self.files = {}

    def ready(self, code):
        # The few of Jupyter's own commands that notebooks lean on.
        lines = code.split('\n')
        for i, line in enumerate(lines):
            bare = line.strip()
            pad = line[:len(line) - len(line.lstrip())]
            if bare.startswith('%matplotlib') or bare in ('%load_ext autoreload', '%autoreload 2', '%%capture'):
                lines[i] = pad + 'pass'
            elif bare.startswith(('!', '%pip ')):
                command = [sys.executable, '-m'] + bare[1:].split() if bare[0] == '%' else bare[1:]
                lines[i] = pad + '(__import__("subprocess").run(%r, shell=%r), None)[1]' % (command, bare[0] == '!')
            elif bare in ('%%time', '%%timeit'):
                lines[i] = ''
        return '\n'.join(lines)

    def run(self, code):
        import linecache
        name = '<cell %d>' % count
        code = self.ready(code)
        linecache.cache[name] = (len(code), None, code.splitlines(True), name)
        try:
            tree = ast.parse(code, name)
            last = None
            if tree.body and isinstance(tree.body[-1], ast.Expr) and not code.rstrip().endswith(';'):
                last = ast.Expression(tree.body.pop().value)
            exec(compile(tree, name, 'exec'), main.__dict__)
            if last is not None:
                value = eval(compile(last, name, 'eval'), main.__dict__)
                if value is not None and not drawn(value):
                    main._ = value
                    data, meta = bundle(value)
                    send(what='result', data=data, metadata=meta, count=count)
            return True
        except BaseException as err:
            self.explain(err, name)
            return False

    def explain(self, err, name):
        import traceback
        trace = err.__traceback__
        while trace and trace.tb_frame.f_code.co_filename == __file__:
            trace = trace.tb_next
        said = ''.join(traceback.format_exception(type(err), err, trace)).rstrip('\n')
        send(what='error', name=type(err).__name__, value=str(err), trace=said.split('\n'))


def in_ipython():
    from IPython.core.displayhook import DisplayHook
    from IPython.core.displaypub import DisplayPublisher
    from IPython.core.interactiveshell import InteractiveShell

    class Publisher(DisplayPublisher):
        def publish(self, data, metadata=None, source=None, *, transient=None, update=False, **_):
            send(what='show', data=tidy(data), metadata=metadata or {}, id=(transient or {}).get('display_id'), update=bool(update))

        def clear_output(self, wait=False):
            send(what='clear', wait=bool(wait))

    class Hook(DisplayHook):
        def write_output_prompt(self):
            pass

        def __call__(self, result=None):
            if self.quiet() or not drawn(result):
                super().__call__(result)

        def write_format_data(self, format_dict, md_dict=None):
            send(what='result', data=tidy(format_dict), metadata=md_dict or {}, count=count)

        def finish_displayhook(self):
            pass

    class Shell(InteractiveShell):
        displayhook_class = Hook
        display_pub_class = Publisher

        def enable_gui(self, gui=None):
            pass

        def enable_matplotlib(self, gui=None):
            return 'inline', 'inline'  # (it already is)

        def _showtraceback(self, etype, evalue, stb):
            send(what='error', name=getattr(etype, '__name__', str(etype)), value=str(evalue), trace='\n'.join(stb).split('\n'))

    shell = Shell.instance(user_module=main, user_ns=main.__dict__)
    shell.history_manager.enabled = False
    shell.colors = 'Neutral'
    try:
        # (So a notebook may set what it likes of Jupyter's own way of drawing.)
        from matplotlib_inline.config import InlineBackend
        shell.configurables.append(InlineBackend.instance(parent=shell))
    except ImportError:
        pass
    shell.display_formatter.formatters['image/png'].for_type_by_name('matplotlib.figure', 'Figure', picture)

    class Interactive:
        def run(self, code):
            shell.execution_count = count
            result = shell.run_cell(code, store_history=False)
            return result.success

    return Interactive()


# ---- what there is ---------------------------------------------------------------------

def variables():
    out = []
    for name, v in list(main.__dict__.items()):
        if name.startswith('_') or name in ('In', 'Out', 'exit', 'quit', 'get_ipython', 'open') or isinstance(v, (types.ModuleType, types.FunctionType, types.BuiltinFunctionType, type)):
            continue
        about = ''
        try:
            shape = getattr(v, 'shape', None)
            if isinstance(shape, tuple):
                about = ' × '.join(str(n) for n in shape)
            elif isinstance(v, (bool, int, float, complex, str)) or v is None:
                about = repr(v)[:60] if not isinstance(v, str) else repr(v[:60])
            elif hasattr(v, '__len__'):
                about = '%d %s' % (len(v), 'item' if len(v) == 1 else 'items')
        except Exception:
            pass
        out.append([name, type(v).__name__, about])
        if len(out) == 200:
            break
    return out


# ---- asked ---------------------------------------------------------------------------

asked = queue.Queue()
questions = io.TextIOWrapper(os.fdopen(os.dup(0), 'rb'), encoding='utf-8')
# (Nothing it starts waits to be typed to.)
os.dup2(os.open(os.devnull, os.O_RDONLY), 0)


def listen():
    for line in questions:
        msg = json.loads(line)
        if msg['what'] == 'stop':
            import _thread
            _thread.interrupt_main()
        else:
            asked.put(msg)
    os._exit(0)


threading.Thread(target=keep_flushing, daemon=True).start()
threading.Thread(target=listen, daemon=True).start()
try:
    runner = in_ipython()
except ImportError:
    runner = Plain()
send(what='ready', version=sys.version.split()[0], ipython=not isinstance(runner, Plain))

while True:
    try:
        msg = asked.get(timeout=0.5)
    except queue.Empty:
        continue
    except KeyboardInterrupt:
        continue
    count += 1
    ok = False
    send(what='start', id=msg['id'], count=count)
    try:
        ok = runner.run(msg['code'])
        show_figures()
    except KeyboardInterrupt:
        send(what='error', name='KeyboardInterrupt', value='', trace=[])
    except BaseException as err:
        send(what='error', name=type(err).__name__, value=str(err), trace=[])
    signal.signal(signal.SIGINT, signal.default_int_handler)
    send(what='done', id=msg['id'], ok=bool(ok), variables=variables())
