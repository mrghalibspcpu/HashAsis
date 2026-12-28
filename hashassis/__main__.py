"""CLI: `hashasis` — serve, chat, calculate, briefing."""
from __future__ import annotations
import argparse, sys

def main(argv=None):
    p = argparse.ArgumentParser(prog="hashasis", description="HashAsis — Hash Assistant")
    sub = p.add_subparsers(dest="cmd")
    sub.add_parser("serve", help="start local server (web app + API)")
    c = sub.add_parser("chat", help="interactive terminal chat")
    c.add_argument("text", nargs="*", help="one-shot message")
    sub.add_parser("briefing", help="print morning briefing")
    calc = sub.add_parser("calc", help="calculate an expression")
    calc.add_argument("expr", nargs="+")
    args = p.parse_args(argv)

    if args.cmd == "serve" or args.cmd is None and not sys.argv[1:]:
        from .server import main as serve
        serve(); return
    if args.cmd == "briefing":
        from .tools.calendar_tool import briefing
        print(briefing()); return
    if args.cmd == "calc":
        from .tools.calculator import calculate
        val, spoken, expr = calculate(" ".join(args.expr))
        print(spoken); return
    if args.cmd == "chat":
        from .core.brain import Brain
        b = Brain()
        if args.text:
            print(b.think(" ".join(args.text))["text"]); return
        print("HashAsis ready. Type 'quit' to exit.")
        while True:
            try: line = input("You: ").strip()
            except (EOFError, KeyboardInterrupt): break
            if line.lower() in ("quit", "exit"): break
            if line: print("HashAsis:", b.think(line)["text"])
        return
    p.print_help()

if __name__ == "__main__":
    main()
