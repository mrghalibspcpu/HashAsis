"""Safe calculator tool (inspired by OpenJarvis builtin/calculator.rs)."""
from __future__ import annotations
import ast, re

_WORDS = {"plus": "+", "minus": "-", "multiply": "*", "multiplied": "*",
          "times": "*", "divide": "/", "divided": "/", "by": "",
          "percent": "/100*100", "percent of": "*"}
# percent handled specially below; simple number-word support:
_NUMWORDS = {"zero":0,"one":1,"two":2,"three":3,"four":4,"five":5,"six":6,"seven":7,
             "eight":8,"nine":9,"ten":10,"eleven":11,"twelve":12,"twenty":20,
             "thirteen":13,"fourteen":14,"fifteen":15,"sixteen":16,"seventeen":17,"eighteen":18,"nineteen":19,"thirty":30,"forty":40,"fifty":50,"sixty":60,"seventy":70,"eighty":80,
             "ninety":90,"hundred":100,"thousand":1000}

def words_to_numbers(text: str) -> str:
    toks = text.split()
    out, used = [], False
    i = 0
    while i < len(toks):
        if toks[i] in _NUMWORDS:
            val = _NUMWORDS[toks[i]]
            # compound like "twenty five", "one hundred"
            j = i + 1
            while j < len(toks) and toks[j] in _NUMWORDS:
                if _NUMWORDS[toks[j]] >= 100:
                    val = (val or 1) * _NUMWORDS[toks[j]]
                else:
                    val += _NUMWORDS[toks[j]]
                j += 1
            out.append(str(val)); used = True; i = j
        else:
            out.append(toks[i]); i += 1
    return " ".join(out) if used else text

def clean_expression(raw: str) -> str | None:
    t = raw.lower().strip()
    t = re.sub(r"^(calculate|compute|what is|what's|how much is|solve|equals?)\b", "", t).strip()
    # percent of: "20 percent of 500" -> 20/100*500
    m = re.fullmatch(r"([\d.]+)\s*(?:percent|%)\s*(?:of)?\s*([\d.]+)", t)
    if m:
        return f"({m.group(1)}/100*{m.group(2)})"
    t = words_to_numbers(t)
    t = t.replace("x", "*").replace("×", "*").replace("÷", "/").replace(",", "")
    for w, sym in [("plus","+"),("minus","-"),("multiplied by","*"),("multiply","*"),
                   ("multiplied","*"),("times","*"),("divided by","/"),("divide","/"),
                   ("modulo","%"),("power","**"),("percent","/100")]:
        t = re.sub(rf"\b{w}\b", sym, t)
    t = re.sub(r"[^0-9+\-*/().% ]", "", t).strip()
    if not re.search(r"\d", t):
        return None
    return t

class _Eval(ast.NodeVisitor):
    OPS = {ast.Add: lambda a,b: a+b, ast.Sub: lambda a,b: a-b,
           ast.Mult: lambda a,b: a*b, ast.Div: lambda a,b: a/b,
           ast.Mod: lambda a,b: a%b, ast.Pow: lambda a,b: a**b, ast.FloorDiv: lambda a,b: a//b}
    def visit_Expression(self, n): return self.visit(n.body)
    def visit_Constant(self, n):
        if isinstance(n.value, (int, float)): return n.value
        raise ValueError("bad constant")
    def visit_UnaryOp(self, n):
        v = self.visit(n.operand)
        if isinstance(n.op, ast.USub): return -v
        if isinstance(n.op, ast.UAdd): return v
        raise ValueError("bad unary")
    def visit_BinOp(self, n):
        return self.OPS[type(n.op)](self.visit(n.left), self.visit(n.right))
    def generic_visit(self, n): raise ValueError(f"disallowed {type(n).__name__}")

def calculate(raw: str):
    """Return (result_float_or_None, spoken_text, expression_used)."""
    expr = clean_expression(raw)
    if not expr:
        return None, "I could not find numbers to calculate, sir. Try: calculate 25 times 4.", ""
    try:
        val = _Eval().visit(ast.parse(expr, mode="eval"))
    except Exception:
        return None, "That calculation did not work, sir. Please try again.", ""
    if isinstance(val, float) and val.is_integer():
        val = int(val)
    shown = f"{val:,}" if isinstance(val, int) else f"{val:.6g}"
    spoken = f"{val:,}".replace(",", " thousand ") if False else shown
    # friendlier spoken: plain number, TTS handles commas badly
    plain = str(val) if isinstance(val, int) else f"{val:.6g}"
    return val, f"The answer is {plain}.", expr
