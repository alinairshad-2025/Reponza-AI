"""Real stdout/stderr/exit codes captured by running small programs with the same command the sandbox uses
(Python 3.12). Used by the run-analysis tests."""
SAMPLES = {'chained': {'exit': 1,
             'stderr': 'Traceback (most recent call last):\n'
                       '  File "/tmp/main.py", line 2, in <module>\n'
                       '    1/0\n'
                       '    ~^~\n'
                       'ZeroDivisionError: division by zero\n'
                       '\n'
                       'The above exception was the direct cause of the following exception:\n'
                       '\n'
                       'Traceback (most recent call last):\n'
                       '  File "/tmp/main.py", line 4, in <module>\n'
                       '    raise ValueError("bad value") from e\n'
                       'ValueError: bad value\n',
             'stdout': ''},
 'custom': {'exit': 1,
            'stderr': 'Traceback (most recent call last):\n'
                      '  File "/tmp/main.py", line 3, in <module>\n'
                      '    raise MyErr("boom")\n'
                      'MyErr: boom\n',
            'stdout': ''},
 'eof': {'exit': 1,
         'stderr': 'Traceback (most recent call last):\n'
                   '  File "/tmp/main.py", line 1, in <module>\n'
                   '    x = input()\n'
                   '        ^^^^^^^\n'
                   'EOFError: EOF when reading a line\n',
         'stdout': ''},
 'exit3': {'exit': 3, 'stderr': '', 'stdout': ''},
 'indent_after': {'exit': 1,
                  'stderr': '  File "/tmp/main.py", line 2\n'
                            '    return 1\n'
                            '    ^\n'
                            'IndentationError: expected an indented block after function definition on line '
                            '1\n',
                  'stdout': ''},
 'indent_unexpected': {'exit': 1,
                       'stderr': '  File "/tmp/main.py", line 2\n'
                                 '    y = 2\n'
                                 'IndentationError: unexpected indent\n',
                       'stdout': ''},
 'keyerror': {'exit': 1,
              'stderr': 'Traceback (most recent call last):\n'
                        '  File "/tmp/main.py", line 2, in <module>\n'
                        '    print(d["a"])\n'
                        '          ~^^^^^\n'
                        "KeyError: 'a'\n",
              'stdout': ''},
 'lib': {'exit': 1,
         'stderr': 'Traceback (most recent call last):\n'
                   '  File "/tmp/main.py", line 2, in <module>\n'
                   '    json.loads("{bad")\n'
                   '  File "/usr/lib/python3.12/json/__init__.py", line 346, in loads\n'
                   '    return _default_decoder.decode(s)\n'
                   '           ^^^^^^^^^^^^^^^^^^^^^^^^^^\n'
                   '  File "/usr/lib/python3.12/json/decoder.py", line 337, in decode\n'
                   '    obj, end = self.raw_decode(s, idx=_w(s, 0).end())\n'
                   '               ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^\n'
                   '  File "/usr/lib/python3.12/json/decoder.py", line 353, in raw_decode\n'
                   '    obj, end = self.scan_once(s, idx)\n'
                   '               ^^^^^^^^^^^^^^^^^^^^^^\n'
                   'json.decoder.JSONDecodeError: Expecting property name enclosed in double quotes: line 1 '
                   'column 2 (char 1)\n',
         'stdout': ''},
 'name': {'exit': 1,
          'stderr': 'Traceback (most recent call last):\n'
                    '  File "/tmp/main.py", line 1, in <module>\n'
                    '    print(undefined_name)\n'
                    '          ^^^^^^^^^^^^^^\n'
                    "NameError: name 'undefined_name' is not defined\n",
          'stdout': ''},
 'ok': {'exit': 0, 'stderr': '', 'stdout': 'hi\n'},
 'recursion': {'exit': 1,
               'stderr': 'Traceback (most recent call last):\n'
                         '  File "/tmp/main.py", line 3, in <module>\n'
                         '    f(0)\n'
                         '  File "/tmp/main.py", line 2, in f\n'
                         '    return f(n+1)\n'
                         '           ^^^^^^\n'
                         '  File "/tmp/main.py", line 2, in f\n'
                         '    return f(n+1)\n'
                         '           ^^^^^^\n'
                         '  File "/tmp/main.py", line 2, in f\n'
                         '    return f(n+1)\n'
                         '           ^^^^^^\n'
                         '  [Previous line repeated 996 more times]\n'
                         'RecursionError: maximum recursion depth exceeded\n',
               'stdout': ''},
 'stdin': {'exit': 0, 'stderr': '', 'stdout': 'name? Hello Alina\n'},
 'syntax_colon': {'exit': 1,
                  'stderr': '  File "/tmp/main.py", line 1\n'
                            '    def f()\n'
                            '           ^\n'
                            "SyntaxError: expected ':'\n",
                  'stdout': ''},
 'syntax_paren': {'exit': 1,
                  'stderr': '  File "/tmp/main.py", line 1\n'
                            '    print("a"\n'
                            '         ^\n'
                            "SyntaxError: '(' was never closed\n",
                  'stdout': ''},
 'timeout': {'exit': 124, 'stderr': '', 'stdout': 'start\n'},
 'zerodiv': {'exit': 1,
             'stderr': 'Traceback (most recent call last):\n'
                       '  File "/tmp/main.py", line 4, in <module>\n'
                       '    print(f(1, 0))\n'
                       '          ^^^^^^^\n'
                       '  File "/tmp/main.py", line 2, in f\n'
                       '    return a / b\n'
                       '           ~~^~~\n'
                       'ZeroDivisionError: division by zero\n',
             'stdout': ''}}
